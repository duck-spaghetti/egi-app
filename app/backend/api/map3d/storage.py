"""Bind one read-only Rome tile release to an app, leaving all other files local."""
from dataclasses import replace
import hashlib
import json
import re
from urllib.parse import urlsplit

from ...http import reject_constant, unique_object
from .service import Map3d
from .tiles import TileSource


def document(raw):
    """Refuse duplicate keys and non-finite numeric values in trusted release metadata."""
    return json.loads(raw, object_pairs_hook=unique_object, parse_constant=reject_constant)


def release(dataset, settings):
    """Verify the original manifest bytes and the complete PMTiles subset before any I/O to storage."""
    active = dataset.active()
    if not active or document((dataset.root / 'active.json').read_bytes()) != active:
        raise ValueError('invalid_active_map')
    version = active['version']
    folder = (dataset.root / 'versions' / version).resolve()
    path = (folder / 'manifest.json').resolve()
    if not folder.is_relative_to(dataset.root.resolve()) or path.parent != folder:
        raise ValueError('invalid_manifest_path')
    raw = path.read_bytes()
    receipt = document(settings.receipt.read_bytes())
    if (set(receipt) != {'version', 'prefix', 'bucket', 'manifest_sha256', 'files'}
            or receipt['version'] != version or receipt['prefix'] != f'public/maps/roma/versions/{version}/'
            or receipt['bucket'] != urlsplit(settings.uri.get_secret_value()).netloc
            or receipt['manifest_sha256'] != hashlib.sha256(raw).hexdigest()
            or document(raw) != {key: value for key, value in active.items() if key != 'activated_at'}):
        raise ValueError('mismatched_tile_receipt')
    files = receipt['files']
    expected = {key: info for key, info in active['files'].items() if key.endswith('.pmtiles')}
    if not expected or files.keys() != expected.keys():
        raise ValueError('mismatched_tile_set')
    for key, info in files.items():
        if (set(info) != {'bytes', 'sha256', 'etag'} or not re.fullmatch(r'[a-z0-9_-]+\.pmtiles', key)
                or not re.fullmatch(r'[a-fA-F0-9]+(?:-[0-9]+)?', info['etag'])
                or expected[key] != {'bytes': info['bytes'], 'sha256': info['sha256']}):
            raise ValueError('mismatched_tile_metadata')
    return receipt, active


class PinnedReads:
    """Expose only conditional reads of exact receipt keys to the provider."""

    def __init__(self, client, receipt):
        """Keep the original ETags distinct from the browser-facing digest."""
        self.client = client
        self.bucket = receipt['bucket']
        self.objects = {receipt['prefix'] + key: info for key, info in receipt['files'].items()}

    def get_object(self, **params):
        """Apply the origin precondition to both whole objects and range requests."""
        key = params['Key']
        if params['Bucket'] != self.bucket or key not in self.objects:
            raise ValueError('unexpected_tile_key')
        info = self.objects[key]
        tag = '"' + info['etag'] + '"'
        result = self.client.get_object(**params, IfMatch=tag)
        if (result.get('ETag') != tag or ('Range' in params
                and not result.get('ContentRange', '').endswith('/' + str(info['bytes'])))):
            result['Body'].close()
            raise OSError('unexpected_tile_response')
        return result


def storage_reader(settings, receipt, lifetime, resolver):
    """Resolve the installed provider only when storage was explicitly selected."""
    try:
        from egi_archive.storage import Storage, load_profile
    except ImportError:
        raise RuntimeError('EGI_MAP3D_SOURCE=storage requires the compatible archive extra') from None

    def resolve(name, bucket):
        """Reject an ingest identity even when the SDK could narrow its effective access."""
        profile = (resolver or load_profile)(name, bucket)
        lifetime.callback(profile.client.close)
        if profile.writable is not False or profile.prefix != receipt['prefix']:
            raise ValueError('invalid_tile_profile')
        return replace(profile, client=PinnedReads(profile.client, receipt))

    return Storage.from_env({'EGI_STORAGE': settings.uri.get_secret_value()},
                            prefix=receipt['prefix'], read_only=True, resolve=resolve)


def remote_map(root, settings, lifetime, resolver=None):
    """Bind the reader to the verified release before probing any objects."""
    receipt, active = release(Map3d(root), settings)
    storage = storage_reader(settings, receipt, lifetime, resolver)
    tiles = TileSource(storage, receipt['version'], receipt['files'], cache_bytes=settings.cache_bytes,
                       manifest=active)
    lifetime.callback(tiles.cache.clear)
    return Map3d(root, tiles=tiles)
