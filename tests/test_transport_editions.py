"""Verify direct format-6 manifests without launching the producer or connecting to a database."""

import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch

from app.backend.api.transport.departures import next_departures
from app.backend.api.transport.network import load_active, read_network, select_roots
from app.backend.api.transport.timetable import Edition, FEEDS, TimetableUnavailable
from tests.test_departures import FIXTURE, at


class EditionFixture:
    """Treat selected networks, SQL identity and historical files as separate evidence."""

    def setUp(self):
        """Add a direct manifest to a private fixture that also has a stray historical file."""
        parent = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
        self.root = shutil.copytree(FIXTURE, parent / "synthetic")
        self.addCleanup(read_network.cache_clear)
        self.pointer = self.root / "active.json"
        self.data = json.loads(self.pointer.read_bytes())
        self.folder = self.root / "versions" / self.data["version"]
        self.network = self.folder / "network.json"
        self.data["receipt_sha256"] = "0" * 64
        self.data["sql_counts"] = dict(patterns=3, trips=3, departure_rows=3, minute_count=3)
        self.data["timetable"] = {
            "schema": "egi-timetable/1", "converter": "gtfs-rome/1",
            "configuration": {"modes": {"0": "tram", "1": "metro", "2": "rail", "3": "bus"},
                              "timezone": "Europe/Rome", "minute_limit": 2880, "full_detail_zoom": 17,
                              "simplification_m": {"11": 50.0, "13": 12.0, "15": 3.0}},
            "network_sha256": hashlib.sha256(self.network.read_bytes()).hexdigest(),
            "logical_sha256": "1" * 64,
        }
        self.write()

    def write(self):
        """Write matching test pointers and immutable definitions."""
        for target in (self.pointer, self.folder / "manifest.json"):
            target.write_text(json.dumps(self.data))


class DirectEditionTests(EditionFixture, unittest.TestCase):
    """Check native recipes without requiring the optional S1 distribution."""

    def test_exact_projection(self):
        """Check feed, trip and minute totals even on empty selections."""
        manifest, _, network = load_active(self.root)
        edition = Edition.from_network(FEEDS[0], manifest, network)
        self.assertEqual((edition.trips, edition.minutes), (3, 3))
        for trips, minutes in ((4, 3), (3, 4)):
            with self.assertRaises(TimetableUnavailable):
                edition.verify([(manifest["sha256"], manifest["format"], 3, trips, 3, minutes)])
        with self.assertRaises(TimetableUnavailable):
            Edition.from_network(FEEDS[1], manifest, network)
        for key in ("patterns", "trips", "departure_rows", "minute_count"):
            with self.subTest(key=key), self.assertRaises(TimetableUnavailable):
                counts = {**manifest["sql_counts"], key: False}
                Edition.from_network(FEEDS[0], {**manifest, "sql_counts": counts}, network)

    def test_network_change_after_cache_hit(self):
        """Reject a changed network even when the previous generation is cached."""
        self.assertIsNotNone(select_roots([self.root], "2026-01-05")[0])
        self.network.write_bytes(self.network.read_bytes() + b" ")
        self.assertEqual(select_roots([self.root], "2026-01-05"), [None])

    def test_unknown_recipe_or_binding(self):
        """A missing or invalid proof must not silently become a historical edition."""
        for key in ("logical_sha256", "schema", "configuration", "network_sha256", "converter"):
            old = self.data["timetable"].pop(key)
            self.write()
            with self.subTest(removed=key):
                self.assertEqual(select_roots([self.root], "2026-01-05"), [None])
            self.data["timetable"][key] = old
        self.write()
        (self.root / ".storage-binding.json").symlink_to(self.root / "absent")
        self.assertEqual(select_roots([self.root], "2026-01-05"), [None])

    def test_no_stray_fallback(self):
        """Never serve a new edition from a stray SQLite file when SQL is absent."""
        with patch("sqlite3.connect", side_effect=AssertionError("unexpected SQLite access")):
            result = next_departures(["s1"], root=self.root, now=at("2026-01-05T07:50"))
            self.assertEqual(result["availability"], "unavailable")
