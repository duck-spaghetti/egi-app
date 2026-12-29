"""Verify the HTTP boundary with no local PMTiles or network calls."""
import hashlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from fastapi.testclient import TestClient

from app.backend.api.map3d.service import Map3d, REQUIRED
from app.backend.api.map3d.tiles import TileSource
from app.backend.api.preview.subjects import StaticSubjectSource
from app.backend.config import Configuration, profile
from app.backend.main import create_app

VERSION = '20261201T011256Z'
PREFIX = f'public/maps/roma/versions/{VERSION}/'
BASE = f'/map3d/{VERSION}/'
DATA = bytes(range(256)) * 32


class TileTests(unittest.TestCase):
    """Use a pinned storage reader and real application handlers."""

    def setUp(self):
        """Create only the manifest and the non-tile assets on disk."""
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        folder = root / 'versions' / VERSION
        folder.mkdir(parents=True)
        for name in REQUIRED:
            if not name.endswith('.pmtiles'):
                (folder / name).write_bytes(DATA)
        meta = {'sha256': hashlib.sha256(DATA).hexdigest(), 'bytes': len(DATA)}
        files = {name: meta for name in REQUIRED}
        self.manifest = {'format': 1, 'version': VERSION, 'files': files}
        (root / 'active.json').write_text(json.dumps(self.manifest))
        self.reader = Mock(prefix=PREFIX, writable=False)
        self.reader.open.side_effect = self.read
        self.tiles = TileSource(self.reader, VERSION, {k: meta for k in files if k.endswith('.pmtiles')})
        cfg = Configuration(profile(), error_dir=root / 'errors', map3d_root=root)
        app = create_app(cfg, {'source': StaticSubjectSource([]), 'map3d': Map3d(root, tiles=self.tiles)})
        self.client = self.enterContext(TestClient(app))

    def read(self, key, *, byte_range):
        """Return exactly the bytes from the storage interface."""
        data = DATA if byte_range is None else DATA[byte_range[0]:byte_range[1]+1]
        stream = io.BytesIO(data)
        stream.remaining = len(data)
        return stream

    def test_ranges_and_assets(self):
        """Pin the source and verify the full and partial response contracts."""
        self.assertEqual(self.client.get('/map3d/active').json()['version'], VERSION)
        self.assertEqual(self.client.get(BASE + 'landmarks.geojson').content, DATA)
        self.reader.open.assert_not_called()
        for header, span in [('bytes=0-4095', (0, 4095)), ('bytes=-2', (8190, 8191)),
                             ('bytes=8190-', (8190, 8191)), ('bytes=10-9000', (10, 8191))]:
            r = self.client.get(BASE + 'basemap.pmtiles', headers={'Range': header})
            self.reader.open.assert_called_with(PREFIX + 'basemap.pmtiles', byte_range=span)
            self.assertEqual(r.status_code, 206)
            self.assertEqual(r.content, DATA[span[0]:span[1]+1])
            self.assertEqual(r.headers['content-range'], f'bytes {span[0]}-{span[1]}/8192')
            self.assertEqual(r.headers['content-encoding'], 'identity')
            self.assertEqual(int(r.headers['content-length']), len(r.content))
        self.assertEqual(self.client.get(BASE + 'basemap.pmtiles').content, DATA)

    def test_refused_requests(self):
        """Reject unauthorized keys, stale releases, malformed ranges and excess scopes."""
        for url in (BASE+'other.pmtiles', '/map3d/x/basemap.pmtiles', BASE+'nested/basemap.pmtiles'):
            self.assertEqual(self.client.get(url).status_code, 404)
        for header in ['bytes=8192-', 'bytes=3-1', 'bytes=0-1,4-5', 'bytes=-0', 'bytes=-']:
            r = self.client.get(BASE+'basemap.pmtiles', headers={'Range': header})
            self.assertEqual(r.status_code, 416)
            self.assertEqual(r.headers['content-range'], 'bytes */8192')
        self.reader.open.assert_not_called()
        self.assertFalse(self.tiles.matches(dict(self.manifest, version='20261202T011256Z')))
        self.assertFalse(self.tiles.matches(dict(self.manifest, files={})))
        self.reader.writable = True
        with self.assertRaises(ValueError):
            TileSource(self.reader, VERSION, self.tiles.files)

    def test_unavailable(self):
        """Suppress provider errors and never cache incomplete bytes or fall back."""
        self.reader.open.side_effect = ValueError('provider detail')
        resp = self.client.get(BASE+'basemap.pmtiles')
        self.assertEqual((resp.status_code, resp.content, resp.headers['cache-control']), (503, b'', 'no-store'))
        self.reader.open.side_effect = lambda *a, **k: self.read('x', byte_range=(0, 1))
        self.assertEqual(self.client.get(BASE+'basemap.pmtiles').status_code, 503)
