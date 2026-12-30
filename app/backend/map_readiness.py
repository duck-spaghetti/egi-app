"""Probe selected Map capabilities once, without starting an importer or exposing inputs."""
from contextlib import contextmanager
from datetime import datetime
import json
import re
from zoneinfo import ZoneInfo

from .api.cycleways import network as cycleways
from .api.transport import network, osm_rail
from .api.transport.timetable import Edition, FEEDS


@contextmanager
def checking(setting):
    """Replace dependency errors with a safe prerequisite name at the startup boundary."""
    try:
        yield
    except Exception:
        raise RuntimeError(f'Map prerequisite unavailable: {setting}') from None


def check_network(root, manifest, data):
    """Recheck the file even when an immutable network is still in the reader cache."""
    path = root / 'versions' / manifest['version'] / 'network.json'
    with path.open('rb') as stream:
        if not stream.read(1):
            raise ValueError('empty network')
    if not isinstance(data['features'], list):
        raise ValueError('invalid network')


def check_readers(resources):
    """Exercise each reader separately, since the combined transport response can mask a gap."""
    cfg = resources.configuration
    if not cfg.community:
        with checking('EGI_DATABASE_URL'):
            snapshot = resources.reader.snapshot()
            if (snapshot['territory']['code'] != cfg.policy.territory_code
                    or not isinstance(snapshot['services'], list)):
                raise ValueError('invalid directory')
    with checking('address_suggest' if cfg.community else 'EGI_ADDRESS_CATALOG_DATABASE_URL'):
        result = resources.address_catalog.suggest(query='vi')
        if result['schema_version'] != 1 or not isinstance(result['suggestions'], list):
            raise ValueError('invalid address catalogue')
    today = datetime.now(ZoneInfo('Europe/Rome')).date().isoformat()
    for feed, setting, root in zip(FEEDS, ('EGI_TRANSPORT_ROOT', 'EGI_RAIL_ROOT'),
                                   cfg.transport_roots, strict=True):
        with checking(setting):
            active = network.load_active(root)
            editions = [active]
            if (root / 'pending.json').exists() or (root / 'pending.json').is_symlink():
                editions.append(network.load_pointer(root, 'pending.json'))
                network.load_active(root, today)
            for selected in editions:
                if "storage_manifest" in selected.manifest:
                    if not cfg.community or not isinstance(selected.network["features"], list):
                        raise ValueError("invalid_storage_network")
                else:
                    check_network(root, selected.manifest, selected.network)
                if not isinstance(selected.network['service_dates'], dict):
                    raise ValueError('invalid timetable')
                if cfg.community:
                    network.verify_pointer(root, selected, feed, getattr(resources.timetables, "target", None))
                    resources.timetables.probe(Edition.from_network(feed, selected.manifest, selected.network))
    with checking('EGI_OSM_RAIL_ROOT'):
        check_network(cfg.osm_root, *osm_rail.load_active(cfg.osm_root))
    with checking('EGI_CYCLEWAYS_ROOT'):
        manifest = json.loads((cfg.cycle_root / 'active.json').read_bytes())
        if manifest['format'] != cycleways.FORMAT or not re.fullmatch(r'[a-f0-9]{64}-1', manifest['version']):
            raise ValueError('invalid cycleways manifest')
        check_network(cfg.cycle_root, manifest, cycleways.read_network(str(cfg.cycle_root), manifest['version']))


def validate(resources):
    """Keep the original lazy availability behavior unless a capability is required."""
    settings = resources.configuration.map_settings
    if resources.community:
        with checking('catalogue services and published choices'):
            resources.community.validate()
    if settings.complete:
        check_readers(resources)
    if settings.complete or settings.tiles:
        with checking('EGI_MAP3D_ROOT'):
            resources.map3d.validate()
    if settings.tiles:
        with checking('EGI_STORAGE'):
            tiles = resources.map3d.tiles
            for key in tiles.files:
                tiles.fetch(key, (0, 126))
