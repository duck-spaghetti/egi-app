"""Next departures: scheduled times plus realtime predictions and service alerts.

next_departures(stop_ids, ...) returns, per line direction calling at the given
stops, the next scheduled times from "now" (Europe/Rome), including trips of
yesterday's service day that run after midnight, from the exact SQL edition in unified mode.
The historical reader uses the selected local SQLite file. When the realtime snapshot written by the importer's realtime
poller (realtime/latest.json) is fresh, each direction also gets predicted times;
alerts touching the lines or stops are attached. Read-only.
"""

from __future__ import annotations

import hashlib
import json
from threading import RLock
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from .freshness import recent
from .nearby import local_route, display_code, stop_index
from .network import ROOT, load_active, select_roots, verify_pointer
from .timetable import FEEDS, Edition
from ...db.catalogue import Unavailable

ROME = ZoneInfo("Europe/Rome")
_realtime_cache: dict = {}
_realtime_lock = RLock()
_AUTO = object()
MAX_STOPS = 200  # a busy place: ~50 lines × a few same-named stops


def clock(minutes: int) -> str:
    """Format minutes after midnight as HH:MM, wrapping past 24:00."""
    return f"{(minutes // 60) % 24:02d}:{minutes % 60:02d}"


def query_departures(path: Path, stop_ids: list[str], route_ids: set[str] | None):
    """Yield (stop_id, route_id, direction_id, headsign, service_id, [minutes])."""
    marks = ",".join("?" * len(stop_ids))
    sql = (
        "SELECT d.stop_id, p.route_id, p.direction_id, p.headsign, s.service_id, d.minutes"
        " FROM departures d JOIN patterns p ON p.id = d.pattern_id"
        f" JOIN services s ON s.id = d.service WHERE d.stop_id IN ({marks})"
    )
    db = sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)
    try:
        for stop, route, direction, headsign, service, minutes in db.execute(sql, stop_ids):
            if route_ids is None or route in route_ids:
                yield stop, route, direction, headsign, service, [int(m) for m in minutes.split(",")]
    finally:
        db.close()


def load_realtime(root: Path, version=None, feed=None) -> dict | None:
    """Key by actual bytes and edition. Unversioned predictions cannot join a SQL edition."""
    path = root / "realtime" / "latest.json"
    try:
        payload = path.read_bytes()
        key = (str(root.resolve()), feed, version, hashlib.sha256(payload).digest())
        with _realtime_lock:
            if key in _realtime_cache:
                return _realtime_cache[key]
        data = json.loads(payload)
    except (OSError, ValueError, RecursionError):
        return None
    if (not isinstance(data, dict) or data.get("format") != "egi-realtime/1"
            or feed is not None and (data.get("feed"), data.get("version")) != (feed, version)
            or version is not None and "version" in data and data["version"] != version
            or not isinstance(data.get("predictions"), dict) or not isinstance(data.get("feeds"), dict)
            or not isinstance(data.get("feeds", {}).get("trip_updates", {}), dict)
            or not isinstance(data.get("alerts", []), list)):
        return None
    with _realtime_lock:
        while len(_realtime_cache) >= 4:
            _realtime_cache.pop(next(iter(_realtime_cache)))
        _realtime_cache[key] = data
    return data


def realtime_status(snapshot: dict | None, now_epoch: float) -> str:
    """Bound trip updates require both clocks. Historical fixtures have acquisition time only."""
    if not snapshot or "trip_updates" not in snapshot["feeds"]:
        return "none"
    valid = recent(snapshot["feeds"]["trip_updates"], now_epoch, publisher="feed" in snapshot)
    return "live" if valid else "stale"


def forecasts(predictions, stops, now_epoch):
    """Keep only complete trip tuples, bounded epochs and valid signed GTFS delays."""
    for stop in stops:
        rows = predictions.get(stop)
        if not isinstance(rows, list):
            continue
        for row in rows:
            if (isinstance(row, list) and len(row) == 3 and isinstance(row[0], str) and row[0]
                    and "\x00" not in row[0] and type(row[1]) in (int, float)
                    and now_epoch - 30 <= row[1] <= now_epoch + 172800
                    and (row[2] is None or type(row[2]) is int and -(2**31) <= row[2] < 2**31)):
                yield stop, row


def trip_patterns(path: Path, trip_ids: list[str]) -> dict[str, tuple]:
    """trip_id → (route_id, direction_id, headsign) from the version's trips table."""
    if not trip_ids:
        return {}
    db = sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)
    try:
        out = {}
        for start in range(0, len(trip_ids), 500):
            chunk = trip_ids[start:start + 500]
            sql = (
                "SELECT t.trip_id, p.route_id, p.direction_id, p.headsign FROM trips t"
                f" JOIN patterns p ON p.id = t.pattern_id WHERE t.trip_id IN ({','.join('?' * len(chunk))})"
            )
            out.update({row[0]: row[1:] for row in db.execute(sql, chunk)})
        return out
    finally:
        db.close()


def active_alerts(snapshot: dict | None, routes: set[str], stops: set[str], now_epoch: float) -> list[dict]:
    """Alerts in force now that name one of the routes or stops."""
    if not snapshot or "feed" in snapshot and not recent(snapshot["feeds"].get("alerts"), now_epoch):
        return []
    found = []
    for alert in snapshot.get("alerts", []):
        if (not isinstance(alert, dict) or not all(isinstance(alert.get(k), list) for k in ("periods", "routes", "stops"))
                or not all(isinstance(v, str) for v in alert["routes"] + alert["stops"])
                or not all(isinstance(alert.get(k), str) for k in ("id", "header", "description", "url"))):
            continue
        in_force = any(
            isinstance(p, dict) and all(t is None or type(t) in (float, int) for t in (p.get("start"), p.get("end")))
            and (p.get("start") or 0) <= now_epoch <= (p.get("end") or float("inf"))
            for p in alert["periods"]
        )
        if in_force and (routes.intersection(alert["routes"]) or stops.intersection(alert["stops"])):
            found.append({k: alert[k] for k in ("id", "header", "description", "url", "routes", "stops")})
    return found


def next_departures(
    stop_ids: list[str],
    route_ids: set[str] | None = None,
    limit: int = 3,
    root: Path | None = None,
    now: datetime | None = None,
    *, reader=None, feed=None, selection=_AUTO,
) -> dict:
    """Next `limit` scheduled times per (stop, line, direction) from now.

    Returns {"availability", "service_date", "now", "departures": [...]}, where each
    departure has stop_id, route_id, code, mode, direction_id, headsign and times
    [{"time": "HH:MM", "in_min": n}]. Directions with no further trip today are
    listed with an empty times list, so "no more trips" is explicit.
    """
    moment = (now or datetime.now(ROME)).astimezone(ROME)
    today = moment.date()
    now_min = moment.hour * 60 + moment.minute
    now_epoch = moment.timestamp()
    snapshot = None
    result = {
        "availability": "unavailable",
        "service_date": today.isoformat(),
        "now": clock(now_min),
        "realtime": {"status": "none", "fetched_at": None},
        "alerts": [],
        "departures": [],
    }
    try:
        if selection is None:
            return result
        if selection is _AUTO:
            selection = load_active(root or ROOT, today.isoformat())
            if reader is not None:
                verify_pointer(root or ROOT, selection, feed, getattr(reader, "target", None))
        manifest, _status, network = selection
        snapshot = load_realtime(root or ROOT, manifest["version"], feed if reader else None)
        status = realtime_status(snapshot, now_epoch)
        stops = list(dict.fromkeys(stop_ids[:MAX_STOPS]))
        if reader is not None:
            edition = Edition.from_network(feed, manifest, network)
            schedule = reader.departures(edition, stops, route_ids)
        else:
            if "timetable" in manifest or "storage_manifest" in manifest:
                return result
            path = (root or ROOT) / "versions" / manifest["version"] / "departures.sqlite"
            if not path.is_file():
                return result
            schedule = query_departures(path, stops, route_ids)
        dates = network["service_dates"]
        active_today = set(dates.get(today.isoformat(), []))
        active_yesterday = set(dates.get((today - timedelta(days=1)).isoformat(), []))
        groups: dict[tuple, list[int]] = {}
        for stop, route, direction, headsign, service, minutes in schedule:
            if route not in network["routes"] or not local_route(network["routes"][route]):
                continue
            key = (stop, route, direction, headsign)
            times = groups.setdefault(key, [])
            if service in active_today:
                times.extend(m for m in minutes if m >= now_min)
            if service in active_yesterday:
                times.extend(m - 1440 for m in minutes if m - 1440 >= now_min)
        predicted: dict[tuple, list] = {}
        if status == "live":
            rows = list(forecasts(snapshot["predictions"], stops, now_epoch))
            ids = sorted({row[0] for _, row in rows})
            patterns = reader.predictions(edition, ids) if reader is not None else trip_patterns(path, ids)
            for stop, (trip_id, epoch, delay) in rows:
                pattern = patterns.get(trip_id)
                if not pattern or epoch < now_epoch - 30 or (route_ids is not None and pattern[0] not in route_ids):
                    continue
                if pattern[0] not in network["routes"] or not local_route(network["routes"][pattern[0]]):
                    continue
                predicted.setdefault((stop, *pattern), []).append((epoch, delay))
                groups.setdefault((stop, *pattern), [])
    except (OSError, OverflowError, AttributeError, ValueError, KeyError, TypeError, sqlite3.Error, Unavailable):
        return result
    fetched = (snapshot or {}).get("feeds", {}).get("trip_updates", {}).get("fetched_at")
    result["realtime"] = dict(status=status, fetched_at=fetched if isinstance(fetched, str) else None)
    colors = stop_index(manifest["version"], network, root or ROOT).colors
    departures = []
    for (stop, route, direction, headsign), times in groups.items():
        mode = network["routes"][route]["mode"]
        upcoming = sorted(set(times))[:limit]
        arrivals = predicted.get((stop, route, direction, headsign), [])
        live = sorted(arrivals, key=lambda row: row[0])[:limit]
        departures.append(
            {
                "stop_id": stop,
                "route_id": route,
                "code": display_code(network["routes"][route]["code"], mode),
                "mode": mode,
                "color": colors.get(route),
                "direction_id": direction,
                "headsign": headsign,
                "times": [{"time": clock(m), "in_min": m - now_min} for m in upcoming],
                "realtime": [
                    {
                        "time": datetime.fromtimestamp(epoch, ROME).strftime("%H:%M"),
                        "in_min": max(0, round((epoch - now_epoch) / 60)),
                        "delay_min": round(delay / 60) if delay is not None else None,
                    }
                    for epoch, delay in live
                ],
            }
        )
    def first(d):
        """Minutes to the next departure: predicted if any, else scheduled."""
        upcoming = (d["realtime"] or d["times"])[:1]
        return upcoming[0]["in_min"] if upcoming else 10**6

    departures.sort(key=lambda d: (first(d), d["code"], d["headsign"], d["stop_id"],
                                    d["route_id"], d["direction_id"]))
    result.update(
        availability="available",
        departures=departures,
        alerts=active_alerts(
            snapshot, {d["route_id"] for d in departures} | (route_ids or set()), set(stop_ids), now_epoch
        ),
    )
    return result


def next_departures_all(
    stop_ids: list[str],
    route_ids: set[str] | None,
    limit: int,
    roots,
    now: datetime | None = None,
    *, reader=None, selections=None,
) -> dict:
    """Preserve each feed and edition on every result, even if opaque IDs overlap."""
    now = (now or datetime.now(ROME)).astimezone(ROME)
    if reader is not None and selections is None:
        selections = select_roots(roots, now.date().isoformat(), feeds=FEEDS, target=getattr(reader, "target", None))
    results, sources = [], []
    for i, root in enumerate(roots):
        if reader is None:
            results.append(next_departures(stop_ids, route_ids, limit, root, now))
            continue
        choice = selections[i]
        feed = FEEDS[i]
        result = next_departures(stop_ids, route_ids, limit, root, now, reader=reader, feed=feed,
                                 selection=choice)
        identity = dict(feed=feed, version=choice.manifest["version"] if choice else None)
        sources.append(dict(identity, availability=result["availability"], realtime=result["realtime"]))
        for key in ("departures", "alerts"):
            result[key] = [dict(row, **identity) for row in result[key]]
        results.append(result)
    merged = dict(results[0])
    merged["availability"] = "available" if any(r["availability"] == "available" for r in results) else results[0]["availability"]
    merged["departures"] = [d for r in results for d in r["departures"]]
    merged["alerts"] = [a for r in results for a in r["alerts"]]
    if sources:
        merged["sources"] = sources
    return merged
