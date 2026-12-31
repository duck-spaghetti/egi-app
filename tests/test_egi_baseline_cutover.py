"""APP-07 partial rehearsal for two real pointer pairs and a retained privacy decision."""

import fcntl
import hashlib
import json
from pathlib import Path
import subprocess
import unittest

from app.backend.api.transport.network import select_roots
from app.backend.api.transport.timetable import Edition, FEEDS
from app.backend.db.catalogue import PROVIDER
from checks.catalogue_handoff import COMBINED, Partner
from checks.catalogue_samples import publish_sample
from checks.unified_fixture import installation


DAYS = ("2026-01-05", "2026-01-06")
FILES = ("active.json", "pending.json")


class PointerRecovery(unittest.TestCase):
    """Switch synthetic editions, interrupt both pairs and recheck restrictions after a restart."""

    def setUp(self):
        """Start the triplet on a new private socket and retain its exact source identities."""
        self.site = self.enterContext(installation())
        self.partner = Partner(self.site.fixture, COMBINED)
        self.roots = [self.site.fixture.path / ("test-" + feed) for feed in FEEDS]
        workdir = Path(__file__).resolve().parents[1]
        app = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=workdir, text=True).strip()
        dirty = subprocess.check_output(["git", "status", "--porcelain", "--", "app", "checks", "community", "tests"],
                                        cwd=workdir, text=True)
        print("Pointer trial", app, PROVIDER, COMBINED, "modified inputs" if dirty else "committed inputs")

    def install(self, name):
        """Run the two real converters on separate synthetic originals for both days."""
        return [[self.partner.run("convert", feed, day, pointer, "cutover-" + name + "-" + day)
                 for day, pointer in zip(DAYS, FILES, strict=True)] for feed in FEEDS]

    def immutable(self, pairs):
        """Retain the complete network, source, receipt and direct SQL manifest for each version."""
        return {str(entry): hashlib.sha256(entry.read_bytes()).digest()
                for root, versions in zip(self.roots, pairs, strict=True) for version in versions
                for entry in [*(root / "versions" / version).iterdir(),
                              *(root / "captures").glob(version[:-2] + ".*")] if entry.is_file()}

    def versions(self, app, expected):
        """Exercise the exact network selectors and bounded SQL reader in the running App."""
        pool = app.state.resources.timetables
        for index, day in enumerate(DAYS):
            selections = select_roots(self.roots, day)
            for feed, network, pair in zip(FEEDS, selections, expected, strict=True):
                if pair is None:
                    self.assertIsNone(network)
                    continue
                self.assertIsNotNone(network)
                self.assertEqual(network.manifest["version"], pair[index])
                edition = Edition.from_network(feed, network.manifest, network.network)
                pool.probe(edition)
                self.assertEqual(pool.departures(edition, ["unknown-stop"], None), [])

    def test_interrupted_rollback(self):
        """Never serve a torn root, undo a restriction or lose a previous projection."""
        old = self.install("one")
        digests = self.immutable(old)
        self.assertTrue(digests)
        cid, release = publish_sample(self.site.fixture.target, self.site.admin)
        url = "/api/cataloghi/" + str(cid)
        with self.site.client() as client:
            self.versions(client.app, old)
            card, = client.get(url).json()["rows"]
            new = self.install("two")
            self.assertEqual(len(set(sum(old + new, []))), 8)
            self.versions(client.app, new)
            with self.site.fixture.target.editor(self.site.admin, "withdraw_listing") as (db, _):
                db.execute("SELECT api.withdraw_listing(%s,%s,%s,'Test restriction')",
                           (cid, card["service_id"], card["version"]))
            observed = new.copy()
            for i, feed in enumerate(FEEDS):
                root = self.roots[i]
                with (root / "poll.lock").open("a") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    self.assertEqual(self.partner.run("restore-pair", feed, old[i], False)["result"], "busy")
                self.assertEqual(self.partner.run("restore-pair", feed, old[i], True)["result"], "interrupted")
                self.assertEqual([json.loads((root / p).read_text())["version"] for p in FILES], [old[i][0], new[i][1]])
                observed[i] = None
                self.versions(client.app, observed)
            for i, feed in enumerate(FEEDS):
                result = self.partner.run("restore-pair", feed, None, False)
                self.assertEqual([result["active"], result["pending"]], old[i])
                self.assertFalse((self.roots[i] / ".rollback-pointers.json").exists())
            self.versions(client.app, old)
        with self.site.client("public") as fresh:
            self.versions(fresh.app, old)
            for i, feed in enumerate(FEEDS):
                result = self.partner.run("restore-pair", feed, new[i], False)
                self.assertEqual(result["result"], "restored")
            self.versions(fresh.app, new)
            for view in ("community", "map"):
                response = fresh.get(url, params={"view": view})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["release_id"], str(release))
                self.assertEqual(response.json()["rows"], [])
        self.assertEqual(self.immutable(old), digests)
