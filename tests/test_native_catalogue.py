"""Exercise immutable native reading, structural navigation and default-deny mounts."""
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from app.backend.api.preparations.native_catalogue import Capture, Unavailable, json_page, retained
from app.backend.api.preparations.native_pages import mounts


class NativeCatalogueTests(unittest.TestCase):
    """The catalogue reads exact artifacts without requiring normalized service rows."""

    def setUp(self):
        """Own a disposable retained capture with more than one page of records."""
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.root = Path(self.folder.name)
        self.raw = ('[{"name":"Primo","value":41.000000000000000001},' +
                    ','.join(json.dumps({'name': f'Riga {i}'}) for i in range(1, 120)) + ']').encode()
        (self.root / 'original.json').write_bytes(self.raw)
        self.member = {'path': 'original.json', 'sha256': hashlib.sha256(self.raw).hexdigest(),
                       'bytes': len(self.raw), 'http_status': 200}
        self.capture = Capture('fixture', 'Fixture', self.root, 'manifest.json')

    def manifest(self, value):
        """Write only fixture metadata, leaving the original artifact unchanged."""
        (self.root / 'manifest.json').write_text(json.dumps(value))

    def test_native_receipt_layouts_and_exact_original_identity(self):
        """Each retained native manifest shape resolves the same unchanged bytes."""
        for doc in ({'originals': [self.member]}, {'resources': [self.member]},
                    {**self.member, 'artifact': 'original.json'}):
            self.manifest(doc)
            _, members = self.capture.inventory()
            item, raw = self.capture.original(members[0]['key'])
            self.assertEqual(raw, self.raw)
            self.assertEqual(item['sha256'], hashlib.sha256(self.raw).hexdigest())
            with self.assertRaises(Unavailable):
                self.capture.original('untrusted-path')

    def test_pages_search_decimal_pointer_and_inert_raw_text(self):
        """First/middle/last rows remain reachable and decimals never round in display."""
        first = json_page(self.raw)
        self.assertIn('41.000000000000000001', first['rows'][0]['summary'])
        self.assertEqual(len(first['rows']), 50)
        self.assertEqual(json_page(self.raw, offset=50)['rows'][0]['pointer'], '/50')
        self.assertEqual(json_page(self.raw, offset=100)['rows'][-1]['pointer'], '/119')
        self.assertEqual(json_page(self.raw, search='Riga 119')['total'], 1)
        self.assertEqual(json_page(b'{"a/b":{"~key":"<script>evil()</script>"}}', '/a~1b/~0key')['excerpt'], '"<script>evil()</script>"')
        for pointer in ('/999', '/01', '/~2', '/~'):
            with self.assertRaises(Unavailable):
                json_page(self.raw, pointer)

    def test_corruption_symlinks_escape_and_malformed_json_are_not_repaired(self):
        """Integrity failures cannot silently retrieve or invent another original."""
        self.manifest({'originals': [self.member]})
        _, rows = self.capture.inventory()
        (self.root / 'original.json').write_bytes(b'changed')
        with self.assertRaises(Unavailable):
            self.capture.original(rows[0]['key'])
        (self.root / 'link').symlink_to(self.root / 'original.json')
        for path in ('../original.json', '/etc/passwd', 'link'):
            with self.assertRaises(Unavailable):
                retained(self.root, path)
        for raw in (b'{"a":1,"a":2}', b'{"a":NaN}', b'\xff'):
            with self.assertRaises(Unavailable):
                json_page(raw)

    def test_actor_mounts_are_default_deny_and_revocation_is_reread(self):
        """Neither staff status nor a forged capture key adds local mount authority."""
        config = self.root / 'mounts.json'
        rows = [{'key': 'fixture', 'title': 'Fixture', 'root': str(self.root),
                 'manifest': 'manifest.json', 'actors': ['allowed']}]
        config.write_text(json.dumps(rows))
        self.assertEqual(mounts(None, 'allowed'), [])
        self.assertEqual(mounts(config, 'foreign'), [])
        self.assertEqual(len(mounts(config, 'allowed')), 1)
        rows[0]['actors'] = []
        config.write_text(json.dumps(rows))
        self.assertEqual(mounts(config, 'allowed'), [])

    def test_missing_response_metadata_does_not_hide_verified_originals(self):
        """Independent metadata loss is diagnosed without losing source-byte access."""
        for metadata in ('missing.json', '../outside.json', 12):
            self.manifest({'originals': [{**self.member, 'metadata': metadata}]})
            _, rows = self.capture.inventory()
            self.assertFalse(rows[0]['metadata_available'])
            self.assertEqual(self.capture.original(rows[0]['key'])[1], self.raw)
