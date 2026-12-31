"""Exercise the application configuration through the same file loader as the CLI."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from app.backend.config import Configuration


LOCAL = {
    'EGI_DATA_MODE': 'canonical', 'EGI_DATABASE_URL': 'dbname=directory',
    'EGI_ADDRESS_CATALOG_DATABASE_URL': 'dbname=addresses', 'EGI_MAP_REQUIRE_COMPLETE': '1',
    'EGI_TRANSPORT_ROOT': 'transport', 'EGI_RAIL_ROOT': 'rail', 'EGI_LOCAL_LAYERS': '1',
    'EGI_OSM_RAIL_ROOT': 'untimed', 'EGI_CYCLEWAYS_ROOT': 'cycleways', 'EGI_MAP3D_ROOT': 'map3d',
}
REMOTE = dict(LOCAL, EGI_MAP3D_SOURCE='storage', EGI_MAP3D_RECEIPT='tiles.json',
              EGI_STORAGE='s3://example?profile=read')


class MapSettingsTests(unittest.TestCase):
    """Guarantee explicit activation and safe diagnostics for each profile."""

    def load(self, settings):
        """Construct one instance from a clean process environment."""
        with patch.dict(os.environ, settings, clear=True):
            return Configuration.load()

    def test_required_inputs_and_template(self):
        """Every complete input is mandatory and unfilled placeholders are invalid."""
        for key in LOCAL.keys() - {'EGI_MAP_REQUIRE_COMPLETE'}:
            for value in ('', '<private-value>'):
                with self.subTest(key=key), self.assertRaises(RuntimeError) as error:
                    self.load({**LOCAL, key: value})
                self.assertNotIn('private-value', str(error.exception))
        self.assertFalse(self.load({}).map_settings.complete)
        self.assertTrue(self.load(LOCAL).map_settings.complete)
        self.assertIsNone(self.load(dict(LOCAL, EGI_STORAGE='unused')).map_settings.tiles)

    def test_storage_isolation(self):
        """Storage requires a compatible mode, scope, profile and bounded cache."""
        for key, value in [('EGI_MAP3D_SOURCE', 'secret'), ('EGI_MAP_REQUIRE_COMPLETE', 'x'),
                           ('EGI_STORAGE', 's3://secret@bucket'), ('EGI_STORAGE_ENABLED', '1'),
                           ('EGI_ORIGINALS_BUCKET', 'secret'), ('EGI_STORAGE_PROFILE', 'read'),
                           ('EGI_MAP3D_RECEIPT', ''), ('EGI_DATA_MODE', 'preview'),
                           ('EGI_PMTILES_CACHE_MIB', '-1'), ('EGI_PMTILES_CACHE_MIB', '129')]:
            with self.subTest(key=key), self.assertRaises(RuntimeError) as error:
                self.load({**REMOTE, key: value})
            self.assertNotIn('secret', str(error.exception))
        self.assertEqual(self.load(REMOTE).map_settings.tiles.cache_bytes, 16 * 1024**2)
        for size in (0, 128):
            cfg = self.load(dict(REMOTE, EGI_PMTILES_CACHE_MIB=str(size)))
            self.assertEqual(cfg.map_settings.tiles.cache_bytes, size * 1024**2)
            self.assertNotIn('s3://', repr(cfg.map_settings))

    def test_cli_file_is_explicit_and_environment_wins(self):
        """Run Uvicorn without binding a socket by exiting at application import."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'probe.py').write_text(
                'from app.backend.config import Configuration\n'
                'assert Configuration.load().map_settings.complete\n'
                'raise SystemExit(17)\n')
            env = {'PATH': os.environ['PATH'], 'PYTHONPATH': str(Path(__file__).resolve().parents[1]),
                   'EGI_DATA_MODE': 'canonical'}
            args = [sys.executable, '-m', 'uvicorn', 'probe:app', '--env-file', '.env']
            missing = subprocess.run(args, cwd=root, env=env, capture_output=True, timeout=15)
            self.assertEqual(missing.returncode, 2)
            (root / '.env').write_text('\n'.join(f'{k}={v}' for k, v in
                                               dict(LOCAL, EGI_DATA_MODE='preview').items()))
            run = subprocess.run(args, cwd=root, env=env, capture_output=True, timeout=15)
            self.assertEqual(run.returncode, 17, run.stderr)
            implicit = subprocess.run(args[:-2], cwd=root, env=env, capture_output=True, timeout=15)
            self.assertNotEqual(implicit.returncode, 17)
