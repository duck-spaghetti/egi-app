"""Exercise the installed-reader boundary using an in-memory origin and a real release layout."""
from dataclasses import dataclass, replace
import hashlib
import io
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.backend.main import create_app
from app.backend.map_settings import MapSettings, TileSettings
from tests.test_map3d import VERSION
from tests.test_map_readiness import fixture, readers

PREFIX = f'public/maps/roma/versions/{VERSION}/'
URL = f'/map3d/{VERSION}/basemap.pmtiles'


@dataclass
class Profile:
    """Supply the provider's immutable profile fields."""
    client: object
    prefix: str = PREFIX
    writable: bool = False


class Provider:
    """Exercise the injected resolver and every conditional object read."""

    @classmethod
    def from_env(cls, env, *, prefix, read_only, resolve):
        """Require one scoped reader and reject other options."""
        if env != {'EGI_STORAGE': 's3://example?profile=private-input'} or not read_only:
            raise ValueError('invalid binding')
        provider = cls()
        provider.client = resolve('private-input', 'example').client
        provider.prefix = prefix
        provider.writable = False
        return provider

    def open(self, key, *, byte_range):
        """Match the stream interface of the optional distribution."""
        params = dict(Bucket='example', Key=key)
        if byte_range:
            params['Range'] = 'bytes=%s-%s' % byte_range
        result = self.client.get_object(**params)
        stream = result['Body']
        stream.remaining = result['ContentLength']
        return stream


def get_object(**params):
    """Simulate the provider rejecting changed objects."""
    if params['IfMatch'] != '"abcdef"':
        raise OSError('private-input')
    value = params.get('Range', 'bytes=0-1023')
    left, right = map(int, value[6:].split('-'))
    data = (bytes(range(256)) * 4)[left:right + 1]
    return dict(Body=io.BytesIO(data), ContentLength=len(data), ETag='"abcdef"',
                ContentRange=f'bytes {left}-{right}/1024')


class OriginTests(unittest.TestCase):
    """Refuse inconsistent releases before serving or falling back to local PMTiles."""

    def setUp(self):
        """Create a receipt over exact bytes, retaining local files to detect fallback."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.local = fixture(Path(folder.name))
        root = self.local.map3d_root
        self.active = root / 'active.json'
        self.manifest = root / 'versions' / VERSION / 'manifest.json'
        raw = self.active.read_bytes()
        self.manifest.write_bytes(raw)
        data = json.loads(raw)
        self.active.write_text(json.dumps(dict(data, activated_at='today')))
        self.receipt = root / 'receipt.json'
        files = {k: dict(v, etag='abcdef') for k, v in data['files'].items() if k.endswith('.pmtiles')}
        self.document = dict(version=VERSION, bucket='example', prefix=PREFIX, files=files,
                             manifest_sha256=hashlib.sha256(raw).hexdigest())
        self.receipt.write_text(json.dumps(self.document))
        settings = TileSettings(SecretStr('s3://example?profile=private-input'), self.receipt, 0)
        self.cfg = replace(self.local, map_settings=MapSettings(True, settings))
        self.client = Mock()
        self.client.get_object.side_effect = get_object
        self.resolve = Mock(return_value=Profile(self.client))
        self.overrides = dict(readers(), tile_profile=self.resolve)
        provider = SimpleNamespace(Storage=Provider, load_profile=None)
        self.enterContext(patch.dict('sys.modules', {'egi_archive.storage': provider}))

    def refused(self):
        """Assert startup fails with only the setting name visible."""
        with self.assertRaisesRegex(RuntimeError, 'EGI_(MAP3D_SOURCE|STORAGE)') as error:
            with TestClient(create_app(self.cfg, self.overrides)):
                self.fail('unexpected readiness')
        self.assertNotIn('private-input', str(error.exception))

    def test_scoped_probes_and_no_local_dependency(self):
        """Check probes, local-only metadata, HTTP ranges and startup independence."""
        with TestClient(create_app(self.local, self.overrides)):
            self.resolve.assert_not_called()
        for key in self.document['files']:
            (self.manifest.parent / key).unlink()
        with TestClient(create_app(self.cfg, self.overrides)) as http:
            calls = self.client.get_object.call_args_list
            self.assertCountEqual([c.kwargs['Key'] for c in calls], [PREFIX + k for k in self.document['files']])
            self.assertTrue(all(c.kwargs['Range'] == 'bytes=0-126' for c in calls))
            self.assertNotIn('private-input', http.get('/map3d/active').text)
            self.assertEqual(http.get(URL.replace('basemap.pmtiles', 'landmarks.geojson')).status_code, 200)
            result = http.get(URL, headers={'Range': 'bytes=1-2'})
            self.assertEqual((result.status_code, result.content), (206, b'\x01\x02'))
            self.assertEqual(http.get(URL).status_code, 200)
            self.assertTrue(all(c.kwargs['IfMatch'] == '"abcdef"' for c in calls))
            data = json.loads(self.active.read_bytes())
            data['files']['landmarks.geojson']['bytes'] += 1
            self.active.write_text(json.dumps(data))
            self.assertEqual(http.get(URL).status_code, 404)
        self.client.close.assert_called_once()

    def test_caches_are_private_and_released_on_shutdown(self):
        """No instance may satisfy another reader's request from its cache."""
        tiles = replace(self.cfg.map_settings.tiles, cache_bytes=32768)
        cfg = replace(self.cfg, map_settings=MapSettings(True, tiles))
        first = create_app(cfg, self.overrides)
        other = Mock()
        other.get_object.side_effect = get_object
        second = create_app(cfg, dict(readers(), tile_profile=lambda *_: Profile(other)))
        headers = {'Range': 'bytes=1-2'}
        with TestClient(first) as a:
            cache = first.state.resources.map3d.tiles.cache
            self.assertEqual(a.get(URL, headers=headers).headers['X-PMTiles-Cache'], 'MISS')
            with TestClient(second) as b:
                self.assertEqual(b.get(URL, headers=headers).headers['X-PMTiles-Cache'], 'MISS')
            other.close.assert_called_once()
            self.assertEqual(a.get(URL, headers=headers).headers['X-PMTiles-Cache'], 'HIT')
        self.assertFalse(cache.ready)

    def test_receipt_and_original_bytes(self):
        """Reject foreign, missing or surplus fields before resolving credentials."""
        for change in (dict(prefix='public/'), dict(bucket='another'), dict(version='other'),
                       dict(files={}), dict(unexpected=True)):
            self.receipt.write_text(json.dumps(dict(self.document, **change)))
            self.refused()
        self.receipt.write_text(json.dumps(self.document))
        self.manifest.write_bytes(self.manifest.read_bytes() + b' ')
        self.refused()
        self.resolve.assert_not_called()

    def test_profile_and_precondition(self):
        """Even a read-only wrapper around an ingest credential is refused."""
        for profile in (Profile(self.client, writable=True), Profile(self.client, prefix='public/')):
            self.resolve.return_value = profile
            self.refused()
        self.client.get_object.assert_not_called()
        self.resolve.return_value = Profile(self.client)
        self.document['files']['basemap.pmtiles']['etag'] = '1234'
        self.receipt.write_text(json.dumps(self.document))
        self.refused()
        self.assertEqual(self.client.close.call_count, 3)

    def test_origin_errors_never_return_local_bytes(self):
        """Changed origin metadata, short reads and unavailable objects all fail closed."""
        with TestClient(create_app(self.cfg, self.overrides)) as http:
            for failure in (dict(ETag='"changed"'), dict(ContentRange='bytes 0-1/2048'),
                            dict(Body=io.BytesIO(b'x')), OSError('private-input')):
                def changed(**params):
                    """Change an otherwise valid origin result."""
                    if isinstance(failure, Exception):
                        raise failure
                    return {**get_object(**params), **failure}
                self.client.get_object.side_effect = changed
                result = http.get(URL, headers={'Range': 'bytes=0-1'})
                self.assertEqual((result.status_code, result.content, result.headers['cache-control']),
                                 (503, b'', 'no-store'))
