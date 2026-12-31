"""Reproduce the APP-06 cache collisions on synthetic copies of the old reader fixture.

Run explicitly with python -B -m unittest checks.transport_isolation.
These are known failures on the input pin. APP-06 must carry these assertions
into native adapter acceptance on real feed pairs.
"""

from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import tempfile
import unittest
from zoneinfo import ZoneInfo

from app.backend.api.transport import departures, nearby, network


FIXTURE = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "transport-root"
NOW = datetime(2026, 1, 5, 7, 50, tzinfo=ZoneInfo("Europe/Rome"))


def prediction(root, minutes):
    """Write a different generation while keeping the file timestamp fixed."""
    path = root / "realtime" / "latest.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps({
        "format": "egi-realtime/1",
        "feeds": {"trip_updates": {"fetched_epoch": NOW.timestamp()}},
        "predictions": {"s1": [["tb", NOW.timestamp() + minutes * 60, 60]]},
        "alerts": [],
    }))
    os.utime(path, (NOW.timestamp(), NOW.timestamp()))


def bus(root):
    """Ask the current reader for the single bus direction of this root."""
    answer = departures.next_departures(["s1"], {"bus"}, root=root, now=NOW)
    row, = answer["departures"]
    return row


class IsolationTests(unittest.TestCase):
    """Require independent results even with overlapping identifiers and timestamps."""

    def setUp(self):
        """Start each counterexample with fresh in-process caches and disposable files."""
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.first = shutil.copytree(FIXTURE, folder / "roma_mobilita")
        self.second = shutil.copytree(FIXTURE, folder / "trenitalia")
        self.clear()
        self.addCleanup(self.clear)

    @staticmethod
    def clear():
        """Discard the legacy in-process state between independent demonstrations."""
        network.read_network.cache_clear()
        nearby._indexes.clear()
        departures._realtime_cache.update(mtime=None, data=None)

    def test_colour_by_root(self):
        """Look up a second network with the same version but different route metadata."""
        version = json.loads((self.second / "active.json").read_text())["version"]
        path = self.second / "versions" / version / "network.json"
        data = json.loads(path.read_text())
        for feature in data["features"]:
            props = feature["properties"]
            if props["kind"] == "route" and props["route_id"] == "bus":
                props["color"] = "#010203"
        self.assertEqual(bus(self.second)["color"], "#AABBCC")
        path.write_text(json.dumps(data))
        self.assertEqual(bus(self.first)["color"], "#AABBCC")
        self.assertEqual(bus(self.second)["color"], "#010203")

    def test_predictions_by_root(self):
        """Prevent the first feed from lending its predictions to the second."""
        prediction(self.first, 14)
        prediction(self.second, 15)
        self.assertEqual(bus(self.first)["realtime"][0]["in_min"], 14)
        self.assertEqual(bus(self.second)["realtime"][0]["in_min"], 15)

    def test_changed_generation(self):
        """Notice a changed prediction for the same feed with identical mtime and size."""
        prediction(self.first, 14)
        self.assertEqual(bus(self.first)["realtime"][0]["in_min"], 14)
        prediction(self.first, 17)
        self.assertEqual(bus(self.first)["realtime"][0]["in_min"], 17)
