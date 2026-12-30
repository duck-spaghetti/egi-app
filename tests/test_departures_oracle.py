"""Preserve the complete Rome SQLite response as a control for the future SQL reader."""

from datetime import datetime
from pathlib import Path
import unittest
from zoneinfo import ZoneInfo

from app.backend.api.transport.departures import next_departures, query_departures, trip_patterns


ROOT = Path(__file__).resolve().parent / "fixtures" / "transport-root"
VERSION = "35b8e3b18d2dceace4df77e11a84f0b1c48fcd20a8d292898c21c1af40db08fe-6"
ROME = ZoneInfo("Europe/Rome")
# Route, display code, direction, colour and scheduled local time for the sole service day.
LINES = {
    "bus": ("Bus 1", "0", "#AABBCC", "08:00"),
    "tram": ("8", "0", None, "12:30"),
    "metro": ("MA", "1", "#E27439", "00:01"),
}
# Explicit order and minutes remaining. None means a known direction has no more departures.
BOARD = {
    "2026-01-05T07:50": [("bus", 10), ("tram", 280), ("metro", 971)],
    "2026-01-05T12:31": [("metro", 690), ("tram", None), ("bus", None)],
    "2026-01-05T23:59": [("metro", 2), ("tram", None), ("bus", None)],
    "2026-01-06T00:00": [("metro", 1), ("tram", None), ("bus", None)],
    "2026-01-06T00:01": [("metro", 0), ("tram", None), ("bus", None)],
    "2026-01-06T00:02": [("tram", None), ("bus", None), ("metro", None)],
}
SELECTIONS = (
    (("s1",), None),
    (("s1",), ("metro",)),
    (("s1",), ()),
    (("s2",), None),
    (("s1", "s2"), ("bus", "tram")),
    (("s1", "s1", "xx"), None),
)


def scheduled_cases():
    """Yield the same 36 inputs and independent expected responses for either reader."""
    for instant, board in BOARD.items():
        moment = datetime.fromisoformat(instant).replace(tzinfo=ROME)
        for stops, routes in SELECTIONS:
            departures = []
            for line, remaining in board:
                if "s1" not in stops or (routes is not None and line not in routes):
                    continue
                code, direction, color, clock = LINES[line]
                times = [] if remaining is None else [{"time": clock, "in_min": remaining}]
                departures.append({
                    "stop_id": "s1", "route_id": line, "code": code, "mode": line,
                    "color": color, "direction_id": direction, "headsign": "West",
                    "times": times, "realtime": [],
                })
            yield moment, list(stops), None if routes is None else set(routes), {
                "availability": "available", "service_date": instant[:10], "now": instant[11:],
                "realtime": {"status": "none", "fetched_at": None}, "alerts": [],
                "departures": departures,
            }


class DepartureOracleTests(unittest.TestCase):
    """Check the format-6 reference independently of importer and SQL availability."""

    def test_scheduled_responses(self):
        """Keep terminal omissions, empty filters, yesterday's service and minute zero."""
        cases = list(scheduled_cases())
        self.assertEqual(len(cases), 36)
        for moment, stops, routes, expected in cases:
            with self.subTest(moment=moment, stops=stops, routes=routes):
                observed = next_departures(stops, routes, root=ROOT, now=moment)
                self.assertEqual(observed, expected)
                for row in observed["departures"]:
                    for time in row["times"]:
                        self.assertIs(type(time["in_min"]), int)

    def test_logical_rows(self):
        """Keep the original opaque trip mappings and grouped boarding minutes."""
        path = ROOT / "versions" / VERSION / "departures.sqlite"
        self.assertEqual(trip_patterns(path, ["tb", "tm", "tt", "unknown"]), {
            "tb": ("bus", "0", "West"), "tm": ("metro", "1", "West"),
            "tt": ("tram", "0", "West"),
        })
        rows = sorted(query_departures(path, ["s1", "s2"], None))
        self.assertEqual(rows, [
            ("s1", "bus", "0", "West", "svc", [480]),
            ("s1", "metro", "1", "West", "svc", [1441]),
            ("s1", "tram", "0", "West", "svc", [750]),
        ])
        for row in rows:
            self.assertIs(type(row[-1][0]), int)
        self.assertEqual(list(query_departures(path, ["s2"], None)), [])
