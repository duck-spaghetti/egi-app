"""Exercise the actual library gateway on an explicitly selected owned B fixture."""
import os
import unittest
from uuid import uuid4

import psycopg

from app.backend.api.community.library import Library, LibraryFailure

DSN = os.getenv('EGI_LIBRARY_APP_TEST_DSN')


@unittest.skipUnless(DSN, 'requires the owned lane-B preparation fixture')
class LibraryNativeTests(unittest.TestCase):
    """Verify scope, exact versions and safe errors through real DB transactions."""

    def setUp(self):
        """Refuse ordinary targets and select an active private synthetic work item."""
        with psycopg.connect(DSN) as db:
            name, socket, port = db.execute(
                "SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
            self.assertTrue(name.startswith('egi_lane_b'))
            self.assertTrue(socket.startswith('/private/tmp/egi-resource-'))
            self.assertIn(int(port), range(55120, 55130))
            self.preparation, self.item = db.execute('''SELECT m.preparation_id,m.item_id
                FROM editorial.preparation_library p JOIN editorial.preparation_members m USING(preparation_id)
                JOIN editorial.preparation_work_heads h USING(item_id)
                JOIN editorial.preparation_work_versions v USING(item_id,version_id)
                WHERE p.title='Concurrent C' AND v.item_state='active' ORDER BY m.item_id LIMIT 1''').fetchone()
        self.library = Library(lambda: psycopg.connect(DSN))

    def test_scoped_read_and_foreign_item(self):
        """Current and historical reads keep membership distinct from canonical IDs."""
        current = self.library.item(self.preparation, self.item)
        historic = self.library.item(self.preparation, self.item, current['item_version_id'])
        self.assertEqual(current, historic)
        with self.assertRaises(LibraryFailure) as failure:
            self.library.item(uuid4(), self.item)
        self.assertEqual((failure.exception.status, failure.exception.code), (404, 'preparation_not_found'))
        self.assertNotIn(str(self.item), str(failure.exception))

    def test_private_save_replay_and_stale_version(self):
        """A durable receipt replays, another stale request conflicts, canon stays intact."""
        with psycopg.connect(DSN) as db:
            before = db.execute('SELECT jsonb_agg(to_jsonb(h) ORDER BY entity_id) FROM governance.working_heads h').fetchone()[0]
        current = self.library.item(self.preparation, self.item)
        arguments = (self.preparation, self.item, current['item_version_id'], {'name': 'Gateway private change'},
                     'Da verificare', 'Explicit fixture correction', uuid4())
        receipt = self.library.save_private(*arguments)
        self.assertEqual(receipt, self.library.save_private(*arguments))
        with self.assertRaises(LibraryFailure) as failure:
            self.library.save_private(*arguments[:-1], uuid4())
        self.assertEqual((failure.exception.status, failure.exception.code), (409, 'preparation_changed'))
        with psycopg.connect(DSN) as db:
            self.assertEqual(before, db.execute('SELECT jsonb_agg(to_jsonb(h) ORDER BY entity_id) FROM governance.working_heads h').fetchone()[0])

    def test_bounds_and_malformed_identifiers(self):
        """Invalid pages/UUIDs never become raw query fragments or database details."""
        for offset, limit in ((-1, 50), (0, 201), (True, 50), (0, 0)):
            with self.assertRaises(LibraryFailure) as failure:
                self.library.items(self.preparation, offset, limit)
            self.assertEqual(failure.exception.status, 422)
        with self.assertRaises(LibraryFailure) as failure:
            self.library.item(self.preparation, 'not a uuid')
        self.assertEqual(failure.exception.code, 'invalid_request')
        self.assertLessEqual(len(self.library.items(self.preparation)['items']), 50)

    def test_root_cannot_use_private_writer(self):
        """The gateway cannot turn a CM root into an independently writable copy."""
        root = next(entry for entry in self.library.preparations()['items'] if entry['binding_kind'] == 'cm_catalogue')
        item = self.library.items(root['preparation_id'])['items'][0]
        with self.assertRaises(LibraryFailure) as failure:
            self.library.save_private(root['preparation_id'], item['item_id'], item['item_version_id'],
                {'name': 'Wrong writer'}, 'Da verificare', 'Rejected fixture', uuid4())
        self.assertEqual(failure.exception.status, 422)
