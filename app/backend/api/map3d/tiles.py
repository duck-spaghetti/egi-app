"""Serve the PMTiles subset of one verified version from a read-only storage profile."""
import re

from fastapi.responses import Response

from .range_cache import RangeCache


class TileSource:
    """Bind the tile objects to verified file metadata and a single version."""

    def __init__(self, storage, version, files, *, cache_bytes=0, manifest=None):
        """Refuse writable clients and non-flat or ambiguous file names."""
        if storage.writable or not re.fullmatch(r'[0-9]{8}T[0-9]{6}Z', version) or not files:
            raise ValueError('invalid_tile_source')
        self.prefix = f'public/maps/roma/versions/{version}/'
        if storage.prefix != self.prefix:
            raise ValueError('unexpected_tile_scope')
        self.storage = storage
        self.cache = RangeCache(cache_bytes)
        self.version = version
        self.manifest = manifest
        self.files = {}
        for name, info in files.items():
            if (not re.fullmatch(r'[a-z0-9_-]+[.]pmtiles', name)
                    or type(info['bytes']) is not int or info['bytes'] < 127
                    or not re.fullmatch(r'[a-f0-9]{64}', info['sha256'])):
                raise ValueError('invalid_tile_receipt')
            self.files[name] = {field: info[field] for field in ('bytes', 'sha256')}

    def fetch(self, key, span):
        """Check the origin length before sharing a block or returning a full response."""
        length = span[1] - span[0] + 1 if span else self.files[key]['bytes']
        with self.storage.open(self.prefix + key, byte_range=span) as stream:
            if stream.remaining != length:
                raise OSError('unexpected_length')
            body = stream.read()
            if len(body) != length:
                raise OSError('incomplete_read')
        return body

    def matches(self, manifest):
        """Never mix an updated local manifest with tiles from the previous release."""
        if self.manifest is not None and manifest != self.manifest:
            return False
        return (manifest['version'] == self.version and self.files == {
            k: v for k, v in manifest['files'].items() if k.endswith('.pmtiles')
        })


def interval(value, total):
    """Resolve a single closed, open-ended or suffix byte range to inclusive bounds."""
    match = re.fullmatch(r'bytes=([0-9]{0,19})-([0-9]{0,19})', value.strip(), re.I)
    if not match or not any(match.groups()):
        return None
    left, right = match.groups()
    if not left:
        return (max(0, total - int(right)), total - 1) if int(right) else None
    start = int(left)
    end = min(total - 1, int(right)) if right else total - 1
    return (start, end) if start <= end else None


def tile_response(request, source, name):
    """Return exactly the requested span and fail closed on missing or truncated data."""
    info = source.files[name]
    total = info['bytes']
    tag = '"' + info['sha256'] + '"'
    headers = {'Accept-Ranges': 'bytes', 'ETag': tag, 'Content-Encoding': 'identity',
               'Cache-Control': 'private, max-age=31536000, immutable, no-transform'}
    span = None
    if 'range' in request.headers and request.headers.get('if-range', tag) == tag:
        span = interval(','.join(request.headers.getlist('range')), total)
        if span is None:
            return Response(status_code=416, headers={'Content-Range': f'bytes */{total}',
                                                     'Cache-Control': 'no-store'})
        headers['Content-Range'] = f'bytes {span[0]}-{span[1]}/{total}'
    try:
        body, state = source.cache.read(name, total, span, source.fetch)
        headers['X-PMTiles-Cache'] = state
    except (OSError, ValueError, RuntimeError):
        return Response(status_code=503, headers={'Cache-Control': 'no-store'})
    return Response(body, status_code=206 if span else 200, headers=headers,
                    media_type='application/vnd.pmtiles')
