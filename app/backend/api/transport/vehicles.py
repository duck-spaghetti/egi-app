"""Read the latest vehicle snapshot by area and line without request state or writes."""
from datetime import datetime
import json
import math
import time
from pathlib import Path

from .departures import ROME
from .freshness import recent
from .network import load_active, verify_pointer
from ...db.catalogue import Unavailable
from .timetable import FEEDS

MAX_BYTES = 2 * 1024 * 1024


def positions(root: Path, bounds, lines=(), now=None, *, unified=False, reader=None):
    """Filter egi-vehicles/1 in memory; stale/malformed data never freezes buses."""
    now = time.time() if now is None else now
    result = {'availability': 'unavailable', 'stale': True, 'feed_timestamp': None,
              'now': now, 'vehicles': [], 'licence': 'CC BY-SA', 'attribution': 'Roma Mobilità'}
    try:
        with (root / 'realtime/vehicles.json').open('rb') as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            return result
        snapshot = json.loads(raw)
        if snapshot['format'] != 'egi-vehicles/1' or not isinstance(snapshot['vehicles'], list):
            return result
        if unified:
            selected = load_active(root, datetime.fromtimestamp(now, ROME).date().isoformat())
            verify_pointer(root, selected, FEEDS[0], getattr(reader, "target", None))
            if reader is None:
                return result
            edition = reader.confirm(FEEDS[0], selected.manifest, selected.network)
            if (snapshot.get("feed"), snapshot.get("version")) != (edition.feed, edition.version):
                return result
            result.update(feed=edition.feed, version=edition.version)
        stamp = snapshot["feed_timestamp"]
        if type(stamp) not in (int, float) or not 0 <= stamp < 2**63:
            return result
        stale = not recent(snapshot, now)
        result.update(availability='available', stale=stale, feed_timestamp=stamp)
        if stale:
            return result
        west, south, east, north = bounds
        wanted = set(lines)
        for item in snapshot['vehicles']:
            lat, lon = item['lat'], item['lon']
            if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (lat, lon)):
                continue
            if not west <= lon <= east or not south <= lat <= north or (wanted and item.get('code') not in wanted):
                continue
            timestamp = item.get('timestamp')
            age = now-timestamp if isinstance(timestamp, (int, float)) and math.isfinite(timestamp) and timestamp <= now else None
            result['vehicles'].append({k: item.get(k) for k in ('id','lat','lon','bearing','code','route_id','trip_id','direction')})
            result['vehicles'][-1].update(timestamp=timestamp, age=age)
        return result
    except (OSError, ValueError, KeyError, TypeError, RecursionError, AttributeError, OverflowError, Unavailable):
        result.update(availability='unavailable', stale=True, vehicles=[])
        return result
