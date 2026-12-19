"""Build a tiny synthetic PMTiles v3 archive for isolated renderer journeys."""
import atexit
import gzip
import hashlib
import json
from pathlib import Path
import struct
import tempfile

from app.backend.api.map3d.service import REQUIRED


def synthetic_map_root():
    """Create local empty vector tiles without importing retained geographic data."""
    directory = tempfile.TemporaryDirectory(prefix='egi-map-assets-')
    atexit.register(directory.cleanup)
    root = Path(directory.name)
    version = '20260101T000000Z'
    folder = root / 'versions' / version
    folder.mkdir(parents=True)
    # One gzip-compressed empty vector tile at zoom zero, overzoomed by the renderer.
    tile = gzip.compress(b'', mtime=0)
    # Directory: one entry, tile ID 0, run length 1, tile length, offset + 1.
    directory_bytes = gzip.compress(bytes([1, 0, 1, len(tile), 1]), mtime=0)
    metadata = gzip.compress(b'{"vector_layers":[]}', mtime=0)
    header = bytearray(127)
    header[:8] = b'PMTiles\x03'
    offset = 127
    values = (offset, len(directory_bytes), offset + len(directory_bytes), len(metadata),
              offset + len(directory_bytes) + len(metadata), 0,
              offset + len(directory_bytes) + len(metadata), len(tile), 1, 1, 1)
    for index, value in enumerate(values):
        struct.pack_into('<Q', header, 8 + index * 8, value)
    header[96:102] = bytes([1, 2, 2, 1, 0, 0])
    for pos, value in zip((102, 106, 110, 114, 119, 123),
                          (-1800000000, -850000000, 1800000000, 850000000, 125000000, 419000000)):
        struct.pack_into('<i', header, pos, value)
    header[118] = 0
    archive = bytes(header) + directory_bytes + metadata + tile
    files = {}
    for name in REQUIRED:
        content = b'{"type":"FeatureCollection","features":[]}' if name.endswith('.geojson') else archive
        (folder / name).write_bytes(content)
        files[name] = {'bytes': len(content), 'sha256': hashlib.sha256(content).hexdigest()}
    (root / 'active.json').write_text(json.dumps({'format': 1, 'version': version, 'files': files}))
    return root
