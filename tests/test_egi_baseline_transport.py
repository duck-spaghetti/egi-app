"""APP-06 enforce exact edition selection and a bounded two-reader forecast experiment."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace
from datetime import datetime
import hashlib
import json
import shutil
import sqlite3
import unittest

from app.backend.api.transport.timetable import Edition, TimetableUnavailable, Timetables, FEEDS, patterns
from app.backend.api.transport.departures import (ROME, next_departures, next_departures_all,
                                                    trip_patterns, query_departures)
from app.backend.api.transport.vehicles import positions
from app.backend.api.transport.network import load_active, select_roots, transport_view_all
from checks import transport_isolation
from checks.catalogue_fixture import trial
from checks.timetable_fixture import FIXTURE, TimetableFixture
from tests import test_departures, test_departures_oracle


class TimetableTests(unittest.TestCase):
    """Use a real producer and PostgreSQL on a synthetic, socket-only cluster."""

    @classmethod
    def setUpClass(cls):
        """Install the same fixture in two feeds without allowing feed fallback."""
        cls.fixture, _ = cls.enterClassContext(trial())
        cls.loader = TimetableFixture(cls.fixture)
        cls.pool = Timetables(cls.fixture.target)
        cls.addClassCleanup(cls.pool.close)
        cls.root = shutil.copytree(FIXTURE, cls.fixture.path / "roma_mobilita")
        manifest, _, network = load_active(cls.root)
        path = cls.root / "versions" / manifest["version"] / "departures.sqlite"
        cls.edition = Edition.from_network(FEEDS[0], manifest, network)
        if cls.loader.load(FEEDS[0], manifest, path) != "created":
            raise AssertionError("Fixture not installed")
        cls.large, cls.path = cls.loader.seed(FEEDS[1])

    def test_exact_metadata_and_empty_rows(self):
        """Distinguish a verified miss, missing data and wrong count even on empty batches."""
        self.pool.probe(self.edition)
        self.assertEqual(self.pool.departures(self.edition, [], None), [])
        self.assertEqual(self.pool.departures(self.edition, ["s1"], set()), [])
        self.assertEqual(self.pool.departures(self.edition, ["absent"], None), [])
        self.assertEqual(self.pool.predictions(self.edition, ["absent"]), {})
        with self.assertRaisesRegex(TimetableUnavailable, "P0002"):
            self.pool.departures(replace(self.edition, feed=FEEDS[1]), [], None)
        with self.assertRaisesRegex(TimetableUnavailable, "edition_mismatch"):
            self.pool.predictions(replace(self.edition, minutes=1999), [])
        self.assertEqual(len(self.pool.departures(self.edition, ["s1"], None)), 3)

    def test_complete_forecast(self):
        """Alternate disjoint batches and retire both connections on a failed second half."""
        ids = sorted(f"T{i * 197}" for i in range(500))
        expected = trip_patterns(self.path, ids)
        self.assertEqual(self.pool.predictions(self.large, ids), expected)
        self.assertEqual(self.pool.predictions(self.large, ids[:250] + [f"Z{i}" for i in range(250)]),
                         {k: expected[k] for k in ids[:250]})
        with self.assertRaisesRegex(TimetableUnavailable, "P0002"), self.pool.lease(self.large, 2) as pair:
            pair[1].edition = replace(self.large, version="1" * 64 + "-6")
            patterns(pair, ids)
        self.assertTrue(all(reader.db.closed for reader in pair))
        self.assertEqual(self.pool.predictions(self.large, ids), expected)

    def test_revoked_after_checkout(self):
        """Simulate loss of a reader privilege only inside this private synthetic cluster."""
        ids = sorted(f"T{i * 197}" for i in range(500))
        routine = "FUNCTION api.transport_trip_patterns(text,text,text[])"
        with self.assertRaisesRegex(TimetableUnavailable, "42501"), self.pool.lease(self.large, 2) as readers:
            self.fixture.sql(f"REVOKE EXECUTE ON {routine} FROM egi_transport_reader;")
            try:
                patterns(readers, ids)
            finally:
                self.fixture.sql(f"GRANT EXECUTE ON {routine} TO egi_transport_reader;")
        self.assertTrue(all(reader.db.closed for reader in readers))
        self.assertEqual(self.pool.predictions(self.large, ids), trip_patterns(self.path, ids))

    def test_concurrent_queue_and_cancellation(self):
        """Force queue timeout and cancellation and require a full replacement pair on reuse."""
        pool = Timetables(self.fixture.target, wait=0.1)
        self.addCleanup(pool.close)
        with pool.lease(self.large), ThreadPoolExecutor(max_workers=1) as executor:
            queued = executor.submit(pool.predictions, self.large, [f"T{i}" for i in range(500)])
            with self.assertRaisesRegex(TimetableUnavailable, "reader_queue_full"):
                queued.result(timeout=3)
            self.assertEqual(pool.leased, 1)
        with self.assertRaises(InterruptedError), pool.lease(self.large, 2) as readers:
            readers[0].submit(b"trips", ["T1"])
            raise InterruptedError()
        self.assertTrue(all(reader.db.closed for reader in readers))
        self.assertEqual(len(pool.predictions(self.large, [f"T{i}" for i in range(500)])), 500)
        self.assertEqual(pool.peak, 2)
        pool.close()
        with self.assertRaisesRegex(TimetableUnavailable, "reader_pool_closed"):
            pool.probe(self.large)

    def convert(self, feed, day="2026-01-05", pointer="active.json", label="test"):
        """Derive the exact edition from the producer's captured ZIP or compressed XML."""
        key = self.loader.partner.run("convert", feed, day, pointer, label)
        root = self.fixture.path / ("test-" + feed)
        suffix = ".zip" if feed == FEEDS[0] else ".xml.gz"
        digest = hashlib.sha256((root / "captures" / (key[:-2] + suffix)).read_bytes()).hexdigest()
        self.assertEqual(key, digest + "-6")
        return key, root

    def test_converted_captures(self):
        """Compare every group, direction, trip and minute in both producer projections."""
        for feed in FEEDS:
            key, root = self.convert(feed)
            selected, = select_roots([root], "2026-01-05")
            self.assertEqual(selected.manifest["version"], key)
            self.assertFalse(list(root.rglob("*.sqlite")))
            oracle = self.fixture.path / ("oracle-" + feed) / key
            path = oracle / "versions" / key / "departures.sqlite"
            with closing(sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)) as db:
                stops = [r[0] for r in db.execute("SELECT DISTINCT stop_id FROM departures")]
                trips = [r[0] for r in db.execute("SELECT trip_id FROM trips")]
            rows = sorted(query_departures(path, stops, None))
            self.assertTrue(rows and trips)
            self.assertTrue(all(isinstance(key, str) for row in rows for key in row[:5]))
            edition = replace(Edition.from_network(feed, selected.manifest, selected.network),
                              trips=len(trips), minutes=sum(len(row[-1]) for row in rows))
            self.assertEqual(self.pool.predictions(edition, trips), trip_patterns(path, trips))
            self.assertEqual(sorted(self.pool.departures(edition, stops, None)), rows)
            moment = datetime.fromisoformat(min(selected.network["service_dates"])).replace(tzinfo=ROME)
            self.assertEqual(next_departures(stops, root=root, now=moment, reader=self.pool, feed=feed),
                             next_departures(stops, root=oracle, now=moment))

    def test_hot_unpublished_pointer(self):
        """Keep verified rail service when a new local bus edition is absent in PostgreSQL."""
        root = shutil.copytree(self.root, self.fixture.path / "switched")
        _, rail = self.convert(FEEDS[1])

        def selections():
            """Bind both changing snapshots through the same warm pool as the application."""
            return select_roots([root, rail], "2026-01-05", feeds=FEEDS, target=self.pool.target, reader=self.pool)

        self.assertTrue(all(selections()))
        pointer = root / "active.json"
        original = pointer.read_bytes()
        manifest = json.loads(original)
        digest = "f" * 64
        version = digest + "-6"
        folder = root / "versions"
        shutil.copytree(folder / manifest["version"], folder / version)
        manifest.update(version=version, sha256=digest)
        for path in (pointer, folder / version / "manifest.json"):
            path.write_text(json.dumps(manifest))
        self.assertEqual(load_active(root).manifest["version"], version)
        bus, train = selections()
        self.assertIsNone(bus)
        self.assertIsNotNone(train)
        pointer.write_bytes(original)
        self.assertTrue(all(selections()))

    def test_importer_snapshots(self):
        """Consume actual producer outputs before and after the midnight service switch."""
        first, root = self.convert(FEEDS[0], label="AM")
        self.addCleanup((root / "realtime").rename, self.fixture.path / "completed-realtime")
        second, _ = self.convert(FEEDS[0], "2026-01-06", "pending.json", "PM")
        for day, version in ((5, first), (6, second)):
            when = datetime(2026, 1, day, 7, 50, tzinfo=ROME)
            stamp = int(when.timestamp())
            if day == 6:
                old_board = next_departures(["s1"], {"bus"}, root=root, now=when)
                self.assertEqual(old_board["realtime"]["status"], "none")
                previous = next_departures_all(["s1"], {"bus"}, 3, (root,), when, reader=self.pool)
                self.assertEqual(previous["sources"][0]["realtime"]["status"], "none")
                self.assertFalse(positions(root, (12, 41, 13, 42), now=stamp, unified=True, reader=self.pool)["vehicles"])
            self.loader.partner.run("realtime", stamp)
            board = next_departures_all(["s1"], {"bus"}, 3, (root,), when, reader=self.pool)
            bus, = board["departures"]
            self.assertEqual((bus["feed"], bus["version"]), (FEEDS[0], version))
            self.assertEqual(bus["realtime"], [dict(time="07:55", in_min=5, delay_min=-1)])
            self.assertEqual([a["id"] for a in board["alerts"]], ["a1"])
            point = positions(root, (12, 41, 13, 42), now=stamp, unified=True, reader=self.pool)
            self.assertEqual((point["feed"], point["version"]), (FEEDS[0], version))
            self.assertEqual(point["vehicles"][0]["code"], bus["code"])

    def test_pending_realtime(self):
        """Pin the service day and reject stale forecasts during pending promotion and rollback."""
        feed = FEEDS[0]
        old, root = self.convert(feed)
        new, _ = self.convert(feed, "2026-01-06", "pending.json", "new")
        root = shutil.copytree(root, self.fixture.path / "rotation")
        before = datetime(2026, 1, 5, 7, 50, tzinfo=ROME)
        after = datetime(2026, 1, 6, 7, 50, tzinfo=ROME)
        self.assertEqual(load_active(root, "2026-01-05").manifest["version"], old)
        self.assertEqual(load_active(root, "2026-01-06").manifest["version"], new)
        self.assertEqual(load_active(root, "2026-01-07").manifest["version"], old)
        realtime = root / "realtime/latest.json"
        realtime.parent.mkdir(exist_ok=True)
        for t, key, expected in ((before, old, True), (after, old, False), (after, None, False), (after, new, True)):
            snapshot = dict(format="egi-realtime/1", feed=feed, version=key,
                            feeds={name: dict(fetched_epoch=t.timestamp(), feed_timestamp=t.timestamp())
                                   for name in ("trip_updates", "alerts")},
                            predictions={"s1": [["tb", t.timestamp() + 180, 60]]},
                            alerts=[dict(id="1", header="Test", description="", url="", routes=["bus"],
                                         stops=["s1"], periods=[{}])])
            realtime.write_text(json.dumps(snapshot))
            data = next_departures_all(["s1"], {"bus"}, 3, (root,), t, reader=self.pool)
            self.assertEqual(data["availability"], "available")
            self.assertEqual(bool(data["departures"][0]["realtime"]), expected)
            self.assertEqual(bool(data["alerts"]), expected)
            self.assertEqual(data["departures"][0]["version"], old if t == before else new)
        view = transport_view_all([12, 41, 13, 43], 19, {"bus"}, [root], day="2026-01-06", feeds=(feed,))
        self.assertTrue(view["features"])
        self.assertTrue(all(item["properties"]["version"] == new for item in view["features"]))
        journal = root / ".rollback-pointers.json"
        journal.write_text("{}")
        self.assertEqual(select_roots([root], "2026-01-06"), [None])
        self.assertEqual(next_departures_all(["s1"], None, 3, (root,), after,
                                             reader=self.pool)["availability"], "unavailable")
        journal.rename(root / "finished-test-journal")

    def test_time_changes(self):
        """Compare Rome's spring change and both autumn folds to the same calendar oracle."""
        for day in ("2026-03-29", "2026-10-25"):
            key, root = self.convert(FEEDS[0], day, label="DST")
            historical = self.fixture.path / ("oracle-" + FEEDS[0]) / key
            for hour, fold in ((1, 0), (2, 0), (2, 1), (3, 0)):
                now = datetime.fromisoformat(day).replace(hour=hour, minute=30, fold=fold, tzinfo=ROME)
                instant = datetime.fromtimestamp(now.timestamp(), ROME)
                oracle = next_departures(["s1"], root=historical, now=instant)
                self.assertEqual(oracle["availability"], "available")
                self.assertEqual(next_departures(["s1"], root=root, now=instant, reader=self.pool,
                                                 feed=FEEDS[0]), oracle)

    def test_scheduled_parity(self):
        """Check all 36 complete SQLite answers, including the previous service day."""
        for moment, stops, routes, expected in test_departures_oracle.scheduled_cases():
            with self.subTest(moment=moment, stops=stops, routes=routes):
                actual = next_departures(stops, routes, root=self.root, now=moment,
                                         reader=self.pool, feed=FEEDS[0])
                self.assertEqual(actual, expected)


def load_tests(loader, tests, pattern):
    """Retain the original nine departures tests and the independent response oracle."""
    for module in (test_departures, test_departures_oracle, transport_isolation):
        tests.addTests(loader.loadTestsFromModule(module))
    return tests
