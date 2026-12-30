"""Check independent timestamps, malformed updates and exact edition selection in App."""

import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import Mock

from app.backend.api.transport.departures import next_departures
from app.backend.api.transport.network import load_active
from app.backend.api.transport.timetable import Edition, FEEDS, Timetables
from app.backend.api.transport.vehicles import positions
from tests.test_departures import FIXTURE, at


class RealtimeEditionTests(unittest.TestCase):
    """Allow a forecast only on top of the selected timetable and its own clocks."""

    def setUp(self):
        """Use the isolated synthetic network and a reader for one bus."""
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.root = shutil.copytree(FIXTURE, folder / "roma_mobilita")
        self.network = load_active(self.root)
        self.now = at("2026-01-05T07:50")
        self.stamp = int(self.now.timestamp())
        self.reader = Mock(spec=Timetables)
        self.reader.confirm.return_value = Edition.from_network(FEEDS[0], self.network.manifest, self.network.network)
        self.reader.departures.return_value = [("s1", "bus", "0", "West", "svc", [480])]
        self.reader.predictions.return_value = {"tb": ("bus", "0", "West")}
        self.identity = dict(feed=FEEDS[0], version=self.network.manifest["version"])
        self.clock = dict(feed_timestamp=self.stamp, fetched_epoch=self.stamp)
        self.snapshot = dict(
            format="egi-realtime/1", **self.identity,
            feeds={name: self.clock.copy() for name in ("trip_updates", "alerts")},
            predictions={"s1": [["tb", self.stamp + 240, 30]]},
            alerts=[dict(id="a", periods=[{}], routes=["bus"], stops=[], header="Test", description="", url="")],
        )
        self.folder = self.root / "realtime"
        self.folder.mkdir()

    def read(self):
        """Demand that a broken optional stream never removes the scheduled departure."""
        (self.folder / "latest.json").write_text(json.dumps(self.snapshot))
        result = next_departures(["s1"], {"bus"}, root=self.root, now=self.now,
                                 reader=self.reader, feed=FEEDS[0])
        self.assertEqual(result["availability"], "available")
        bus, = result["departures"]
        self.assertEqual(bus["times"], [{"time": "08:00", "in_min": 10}])
        return bool(bus["realtime"]), bool(result["alerts"])

    def test_equal_arrivals_with_unknown_delay(self):
        """Keep same-second arrivals in source order without comparing missing and numeric delays."""
        self.snapshot["predictions"]["s1"] = [["tb", self.stamp + 240, value] for value in (None, 60)]
        self.assertEqual(self.read(), (True, True))
        result = next_departures(["s1"], {"bus"}, root=self.root, now=self.now,
                                 reader=self.reader, feed=FEEDS[0])
        self.assertEqual([row["delay_min"] for row in result["departures"][0]["realtime"]], [None, 1])

    def test_components_expire_independently(self):
        """No fresh acquisition can renew old publisher timestamps or vice versa."""
        self.assertEqual(self.read(), (True, True))
        for name in ("trip_updates", "alerts"):
            for field in ("feed_timestamp", "fetched_epoch"):
                for bad in (self.stamp + 1, self.stamp - 181, None, False, 10**400):
                    with self.subTest(name=name, field=field, bad=bad):
                        self.snapshot["feeds"][name][field] = bad
                        self.assertEqual(self.read(), (name != "trip_updates", name != "alerts"))
                self.snapshot["feeds"][name][field] = self.stamp - 180
                self.assertEqual(self.read(), (True, True))

    def test_invalid_predictions_and_alerts(self):
        """Ignore malformed trip lists, oversized delays and invalid alert fields locally."""
        for value in (None, 42, [["tb", self.stamp + 240, 10**400]], [["tb", self.stamp, float("nan")]]):
            self.snapshot["predictions"]["s1"] = value
            self.assertEqual(self.read(), (False, True))
        self.snapshot["alerts"][0]["header"] = {}
        self.assertEqual(self.read(), (False, False))

    def vehicle_view(self, **identity):
        """Read the same viewport against a new observation, with the supplied edition tags."""
        snapshot = dict(format="egi-vehicles/1", vehicles=[dict(id="b", lat=41.9, lon=12.5)],
                        **self.clock, **identity)
        (self.folder / "vehicles.json").write_text(json.dumps(snapshot))
        return positions(self.root, (12, 41, 13, 42), now=self.stamp, unified=True, reader=self.reader)

    def test_bound_vehicles(self):
        """Wrong tags, missing tags and a rollback journal all withhold positions."""
        current = self.vehicle_view(**self.identity)
        self.assertEqual((current["feed"], current["version"]), (FEEDS[0], self.identity["version"]))
        self.assertEqual([row["id"] for row in current["vehicles"]], ["b"])
        for identity in ({}, dict(self.identity, feed=FEEDS[1]), dict(self.identity, version="a" * 64 + "-6")):
            self.assertEqual(self.vehicle_view(**identity)["vehicles"], [])
        (self.root / ".rollback-pointers.json").write_text("{}")
        self.assertEqual(self.vehicle_view(**self.identity)["vehicles"], [])

    def test_unavailable_edition_is_hidden(self):
        """Withhold map, nearby stops and vehicles when the file has no exact SQL edition."""
        from app.backend.api.transport.network import select_roots
        from app.backend.api.transport.timetable import TimetableUnavailable

        self.reader.confirm.side_effect = TimetableUnavailable("P0002")
        self.assertEqual(select_roots([self.root], "2026-01-05", feeds=FEEDS, reader=self.reader), [None])
        result = self.vehicle_view(**self.identity)
        self.assertEqual((result["availability"], result["vehicles"]), ("unavailable", []))
        self.assertEqual(self.reader.confirm.call_count, 2)
        self.reader.confirm.side_effect = None
        self.assertIsNotNone(select_roots([self.root], "2026-01-05", feeds=FEEDS, reader=self.reader)[0])
