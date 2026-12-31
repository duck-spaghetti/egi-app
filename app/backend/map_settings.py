"""Validate the complete Map request and optional read-only tile source."""
from dataclasses import dataclass
import os
from pathlib import Path
import re

from pydantic import SecretStr


def required(name):
    """Reject missing settings and unedited template placeholders without echoing them."""
    value = os.environ.get(name, '').strip()
    if not value or re.search(r'<[^>]+>', value):
        raise RuntimeError(f'Missing or invalid {name}')
    return value


@dataclass(frozen=True)
class TileSettings:
    """Bind the remote origin, trusted local receipt and per-instance cache budget."""
    uri: SecretStr
    receipt: Path
    cache_bytes: int


@dataclass(frozen=True)
class MapSettings:
    """Keep ordinary local launches independent of storage and complete-mode checks."""
    complete: bool = False
    tiles: TileSettings | None = None

    @classmethod
    def load(cls, canonical, territory, *, catalogue=False):
        """Read only explicitly enabled capabilities and reject conflicting profiles."""
        flag = os.environ.get('EGI_MAP_REQUIRE_COMPLETE', '0')
        if flag not in ('0', '1'):
            raise RuntimeError('Invalid EGI_MAP_REQUIRE_COMPLETE')
        complete = flag == '1'
        source = os.environ.get('EGI_MAP3D_SOURCE', 'local')
        if source not in ('local', 'storage'):
            raise RuntimeError('Invalid EGI_MAP3D_SOURCE')
        if complete or source == 'storage':
            if not canonical:
                raise RuntimeError('Map requires EGI_DATA_MODE=canonical')
            if not catalogue:
                required('EGI_DATABASE_URL')
            required('EGI_MAP3D_ROOT')
        if complete:
            if required('EGI_LOCAL_LAYERS') != '1':
                raise RuntimeError('Complete Map requires EGI_LOCAL_LAYERS=1')
            if not catalogue:
                required('EGI_ADDRESS_CATALOG_DATABASE_URL')
            for name in ('EGI_TRANSPORT_ROOT',
                         'EGI_RAIL_ROOT', 'EGI_OSM_RAIL_ROOT', 'EGI_CYCLEWAYS_ROOT'):
                required(name)
        if source == 'local':
            return cls(complete)
        if territory != 'roma':
            raise RuntimeError('Unsupported EGI_MAP3D_SOURCE territory')
        if os.environ.get('EGI_STORAGE_ENABLED', '0') != '0' or any(
                os.environ.get(name) for name in ('EGI_STORAGE_PROFILE', 'EGI_ORIGINALS_BUCKET',
                                                 'EGI_EXTRACTIONS_BUCKET', 'EGI_BACKUP_BUCKET')):
            raise RuntimeError('Conflicting Map and archive storage settings')
        uri = required('EGI_STORAGE')
        if not re.fullmatch(r's3://[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]\?profile=[a-zA-Z0-9][\w-]{0,63}', uri, re.ASCII):
            raise RuntimeError('Invalid EGI_STORAGE')
        budget = os.environ.get('EGI_PMTILES_CACHE_MIB', '16')
        if not re.fullmatch(r'[0-9]{1,3}', budget) or int(budget) > 128:
            raise RuntimeError('Invalid EGI_PMTILES_CACHE_MIB')
        receipt = Path(required('EGI_MAP3D_RECEIPT'))
        return cls(complete, TileSettings(SecretStr(uri), receipt, int(budget) * 1024**2))
