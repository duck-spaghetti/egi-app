"""Inspect trusted retained manifests and exact originals without normalizing sources.

Capture reads the three retained manifest layouts. JSON browsing is structural;
unsupported record boundaries remain explicit rather than becoming service rows.
All paths originate in server-selected captures, never request parameters.
"""
from dataclasses import dataclass
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import re

from ...http import unique_object, reject_constant
from .worksheet import exact_json


class Unavailable(ValueError):
    """An original or manifest cannot be inspected with verified integrity."""


def retained(root: Path, relative: str, digest=None, size=None) -> bytes:
    """Read a bounded regular file below a trusted root, rejecting links and drift."""
    path = Path(relative)
    if path.is_absolute() or not path.parts or any(p in ('.', '..') for p in path.parts):
        raise Unavailable('invalid_path')
    root = root.resolve(strict=True)
    target = root
    for part in path.parts:
        target = target / part
        if target.is_symlink():
            raise Unavailable('invalid_path')
    if not target.is_file() or not target.resolve().is_relative_to(root):
        raise Unavailable('missing_original')
    with target.open('rb') as stream:
        raw = stream.read(8 * 1024 * 1024 + 1)
    if len(raw) > 8 * 1024 * 1024:
        raise Unavailable('preview_capacity_exceeded')
    if (size is not None and len(raw) != size) or (digest and hashlib.sha256(raw).hexdigest() != digest):
        raise Unavailable('integrity_failure')
    return raw


def decode(raw: bytes):
    """Decode retained JSON strictly, preserving duplicate-key and numeric failures."""
    try:
        return json.loads(raw.decode('utf-8-sig'), object_pairs_hook=unique_object,
                          parse_constant=reject_constant, parse_float=Decimal)
    except (ValueError, UnicodeError) as error:
        raise Unavailable('unreadable_json') from error


@dataclass(frozen=True)
class Capture:
    """A server-selected manifest binding; it conveys no actor or source permission."""

    key: str
    title: str
    root: Path
    manifest: str

    def inventory(self):
        """Project native receipt fields only; no source content or statuses are inferred."""
        doc = decode(retained(self.root, self.manifest))
        if not isinstance(doc, dict):
            raise Unavailable('unsupported_manifest')
        if 'resources' in doc:
            members = doc['resources']
        elif 'originals' in doc:
            members = doc['originals']
        elif 'artifact' in doc and 'sha256' in doc:
            members = [{**doc, 'path': doc['artifact']}]
        else:
            raise Unavailable('unsupported_manifest')
        if not isinstance(members, list) or not all(isinstance(item, dict) for item in members):
            raise Unavailable('unsupported_manifest')
        rows = []
        for item in members:
            path = item.get('path')
            if (not isinstance(path, str) or not path or not isinstance(item.get('sha256'), str)
                    or not re.fullmatch(r'[a-f0-9]{64}', item['sha256'])
                    or type(item.get('bytes')) is not int or item['bytes'] < 0):
                raise Unavailable('incomplete_manifest')
            metadata = {}
            metadata_available = True
            if item.get('metadata'):
                try:
                    if not isinstance(item['metadata'], str):
                        raise Unavailable('unsupported_metadata')
                    metadata = decode(retained(self.root, item['metadata']))
                    if not isinstance(metadata, dict):
                        raise Unavailable('unsupported_metadata')
                except (Unavailable, OSError):
                    metadata, metadata_available = {}, False
            rows.append({'key': hashlib.sha256(path.encode()).hexdigest(), 'path': path,
                'sha256': item['sha256'], 'bytes': item['bytes'], 'http_status': item.get('http_status'),
                'url': item.get('final_url', item.get('requested_url', item.get('request_url', metadata.get('url', metadata.get('requested_url'))))),
                'acquired_at': item.get('completed_at', item.get('retrieved_at', metadata.get('retrieved_at'))),
                'metadata': item.get('metadata'), 'metadata_available': metadata_available})
        return doc, rows

    def original(self, key):
        """Resolve an opaque artifact key exclusively through this capture's manifest."""
        _, rows = self.inventory()
        item = next((row for row in rows if row['key'] == key), None)
        if item is None:
            raise Unavailable('unknown_artifact')
        return item, retained(self.root, item['path'], item['sha256'], item['bytes'])


def pointer_value(document, pointer):
    """Resolve an RFC6901 path through a JSON document without coercing object keys."""
    if not isinstance(pointer, str) or (pointer and not pointer.startswith('/')) or len(pointer) > 4000:
        raise Unavailable('invalid_pointer')
    value = document
    try:
        for token in pointer.split('/')[1:] if pointer else []:
            if any(part not in ('0', '1') for part in re.findall(r'~(.)', token)) or token.endswith('~'):
                raise Unavailable('invalid_pointer')
            key = token.replace('~1', '/').replace('~0', '~')
            if isinstance(value, list):
                if not key.isdecimal() or str(int(key)) != key:
                    raise Unavailable('invalid_pointer')
                value = value[int(key)]
            elif isinstance(value, dict):
                value = value[key]
            else:
                raise Unavailable('invalid_pointer')
        return value
    except (KeyError, IndexError, ValueError) as error:
        raise Unavailable('invalid_pointer') from error


def json_page(raw, pointer='', search='', offset=0):
    """Page immediate structural children; labels/IDs never claim extracted offerings."""
    value = pointer_value(decode(raw), pointer)
    entries = list(value.items()) if isinstance(value, dict) else list(enumerate(value)) if isinstance(value, list) else []
    rows = []
    for key, child in entries:
        text = exact_json(child)
        if search.casefold() not in (str(key) + ' ' + text).casefold():
            continue
        child_pointer = pointer + '/' + str(key).replace('~', '~0').replace('/', '~1')
        rows.append({'key': str(key), 'pointer': child_pointer, 'summary': text[:180],
                     'container': isinstance(child, (dict, list))})
    excerpt = exact_json(value)
    return {'rows': rows[offset:offset + 50], 'total': len(rows), 'offset': offset,
            'previous': max(0, offset - 50) if offset else None,
            'next': offset + 50 if offset + 50 < len(rows) else None,
            'parent': pointer.rsplit('/', 1)[0] if pointer else None,
            'excerpt': excerpt[:25000], 'excerpt_complete': len(excerpt) <= 25000}
