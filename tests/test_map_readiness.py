"""Check complete mode failures and resource lifetimes against real local files."""
from dataclasses import replace
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from app.backend.config import Configuration, profile
from app.backend.main import create_app
from app.backend.map_settings import MapSettings
from tests.test_map3d import data_set


def fixture(root):
    """Provide one immutable network of each type and a complete synthetic 3D version."""
    roots = [root / name for name in ('bus', 'rail', 'osm', 'bike')]
    for folder, fmt in zip(roots, ('egi-transport/6', 'egi-transport/6', 'egi-osmrail/1', 'egi-cycleways/1')):
        version = 'a' * 64 + '-' + fmt[-1]
        path = folder / 'versions' / version
        path.mkdir(parents=True)
        (folder / 'active.json').write_text(json.dumps(dict(version=version, format=fmt)))
        (path / 'network.json').write_text(json.dumps(dict(format=fmt, service_dates={}, features=[])))
    tiles = root / 'map'
    data_set(tiles)
    manifest = json.loads((tiles / 'active.json').read_bytes())
    for name, info in manifest['files'].items():
        info['sha256'] = hashlib.sha256((tiles / 'versions' / manifest['version'] / name).read_bytes()).hexdigest()
    (tiles / 'active.json').write_text(json.dumps(manifest))
    return Configuration(profile(), canonical=True, local_layers=True, transport_roots=tuple(roots[:2]),
                         osm_root=roots[2], cycle_root=roots[3], map3d_root=tiles,
                         error_dir=root / 'errors', map_settings=MapSettings(complete=True))


def readers():
    """Model the two independent read contracts and observable cleanup."""
    reader, addresses = Mock(), Mock()
    reader.snapshot.return_value = dict(territory={'code': 'roma'}, services=[])
    addresses.suggest.return_value = dict(schema_version=1, suggestions=[])
    return dict(reader=reader, address_catalog=addresses, geocoder=Mock())


class ReadinessTests(unittest.TestCase):
    """Verify that errors precede service and never reveal provider diagnostics."""

    def setUp(self):
        """Create a fresh immutable fixture for this test."""
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.cfg = fixture(Path(directory.name))
        self.overrides = readers()

    def refused(self, key, cfg=None):
        """Ensure no client can enter the lifespan with missing data."""
        with self.assertRaisesRegex(RuntimeError, key) as caught:
            with TestClient(create_app(cfg or self.cfg, self.overrides)):
                self.fail('unexpected readiness')
        self.assertNotIn('private-input', str(caught.exception))

    def test_denied_read_redaction_and_retry(self):
        """Both a directory refusal and a failed catalogue probe are fatal."""
        for role, operation, key in [('reader', 'snapshot', 'EGI_DATABASE_URL'),
                                     ('address_catalog', 'suggest', 'EGI_ADDRESS_CATALOG_DATABASE_URL')]:
            call = getattr(self.overrides[role], operation)
            call.side_effect = ValueError('private-input')
            self.refused(key)
            call.side_effect = None
        app = create_app(self.cfg, self.overrides)
        for _ in range(2):
            with TestClient(app) as client:
                self.assertEqual(client.get('/map3d/active').json()['availability'], 'available')
        for resource in ('reader', 'geocoder'):
            self.assertEqual(self.overrides[resource].close.call_count, 4)

    def test_independent_layers(self):
        """Missing scheduled, unscheduled and cycleway layers cannot mask one another."""
        cfg = self.cfg
        missing = cfg.map3d_root / 'absent'
        self.refused('EGI_TRANSPORT_ROOT', replace(cfg, transport_roots=(missing, cfg.transport_roots[1])))
        self.refused('EGI_RAIL_ROOT', replace(cfg, transport_roots=(cfg.transport_roots[0], missing)))
        self.refused('EGI_OSM_RAIL_ROOT', replace(cfg, osm_root=missing))
        self.refused('EGI_CYCLEWAYS_ROOT', replace(cfg, cycle_root=missing))

    def test_restart_after_layer_removal(self):
        """A previous successful startup must not hide a missing immutable network."""
        app = create_app(self.cfg, self.overrides)
        with TestClient(app):
            pass
        for root, name in zip((*self.cfg.transport_roots, self.cfg.osm_root, self.cfg.cycle_root),
                              ('TRANSPORT', 'RAIL', 'OSM_RAIL', 'CYCLEWAYS'), strict=True):
            path = next(root.glob('versions/*/network.json'))
            original = path.read_bytes()
            path.unlink()
            self.refused(f'EGI_{name}_ROOT')
            path.write_bytes(original)

    def test_incomplete_or_unreadable_assets(self):
        """Reject a partial local dataset, including individual optional bridge pairs."""
        root = self.cfg.map3d_root
        path = root / 'active.json'
        data = json.loads(path.read_bytes())
        tile = root / 'versions' / data['version'] / 'basemap.pmtiles'
        original = tile.read_bytes()
        tile.write_bytes(original[:10])
        self.refused('EGI_MAP3D_ROOT')
        tile.write_bytes(original)
        index = 'bridge-mesh/index.json.gz'
        folder = tile.parent / index
        folder.parent.mkdir()
        folder.write_bytes(original)
        data['files'][index] = data['files']['basemap.pmtiles']
        path.write_text(json.dumps(data))
        self.refused('EGI_MAP3D_ROOT')
        with patch.object(Path, 'open', side_effect=PermissionError('private-input')):
            from app.backend.api.map3d.service import Map3d
            with self.assertRaises(ValueError):
                Map3d(root).validate()

    def test_late_setup_failure_closes_resources(self):
        """A failure after assembly must also release instance-owned clients."""
        with patch('app.backend.main.mount_selected', side_effect=RuntimeError('test')):
            self.refused('test')
        for resource in ('reader', 'geocoder'):
            self.overrides[resource].close.assert_called_once()
