"""Check both nominated real timetable copies without writing to either operational root."""

import argparse
from contextlib import closing
from datetime import datetime
import hashlib
from itertools import batched
import json
import os
from pathlib import Path
import shutil
import sqlite3
from time import perf_counter

from app.backend.api.transport.departures import ROME, next_departures, query_departures, trip_patterns
from app.backend.api.transport.network import load_active, verify_pointer
from app.backend.api.transport.timetable import Edition, FEEDS, Timetables
from checks.catalogue_fixture import trial
from checks.timetable_fixture import TimetableFixture


def stage(root, feed, target):
    """Match immutable manifests to capture bytes and copy only this exact format-6 version."""
    pointer = root / "active.json"
    manifest = json.loads(pointer.read_bytes())
    version = manifest["version"]
    if version != manifest["sha256"] + "-6" or any(c not in "0123456789abcdef" for c in version[:-2]) or len(version) != 66:
        raise ValueError("Invalid selected version")
    suffix = ".zip" if feed == "roma_mobilita" else ".xml.gz"
    capture = root / "captures" / (manifest["sha256"] + suffix)
    with capture.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != manifest["sha256"]:
            raise ValueError("Mismatched original")
    folder = target / "versions" / version
    folder.mkdir(parents=True)
    for name in ("manifest.json", "network.json", "departures.sqlite"):
        shutil.copyfile(root / "versions" / version / name, folder / name)
    shutil.copyfile(pointer, target / "active.json")
    selected = load_active(target)
    verify_pointer(target, selected)
    if selected.manifest != manifest:
        raise ValueError("Edition changed during copy")
    return selected, folder / "departures.sqlite"


def compare(pool, edition, path, runtime):
    """Compare every trip and all minutes in independently fetched, bounded batches."""
    with closing(sqlite3.connect(path.as_uri() + "?immutable=1&mode=ro", uri=True)) as db:
        trips = [row[0] for row in db.execute("SELECT trip_id FROM trips ORDER BY trip_id")]
        stops = [row[0] for row in db.execute("SELECT DISTINCT stop_id FROM departures ORDER BY stop_id")]
    for batch in batched(trips, 500):
        if pool.predictions(edition, list(batch)) != trip_patterns(path, list(batch)):
            raise AssertionError("Trip mismatch")
    rows = minutes = 0
    for batch in batched(stops, 40):
        expected = sorted(query_departures(path, list(batch), None))
        actual = sorted(pool.departures(edition, list(batch), None))
        if actual != expected:
            raise AssertionError("Departure mismatch")
        rows += len(actual)
        minutes += sum(len(row[-1]) for row in actual)
    if rows != edition.departure_rows or pool.departures(edition, stops[:40], set()):
        raise AssertionError("Unexpected departure totals or empty filter")
    root = path.parents[2]
    choices = load_active(root).network["service_dates"]
    day = next(key for key in sorted(choices) if choices[key])
    for clock in ("00:00", "07:50", "12:31", "23:59"):
        now = datetime.fromisoformat(day + "T" + clock).replace(tzinfo=ROME)
        for group in (stops[:1], stops[:40], stops[-40:]):
            expected = next_departures(group, root=root, now=now)
            actual = next_departures(group, root=runtime, now=now, reader=pool, feed=edition.feed)
            if actual != expected or actual["availability"] != "available":
                raise AssertionError(f"Displayed departures mismatch for {edition.feed}, {clock}, {len(group)} stops")
    return dict(trips=len(trips), stops=len(stops), departure_rows=rows, minutes=minutes, boards=12)


def exercise(root, storage):
    """Use the identified producer and the actual App pool on a disposable catalogue."""
    with trial() as (fixture, _), closing(Timetables(fixture.target)) as pool:
        producer = TimetableFixture(fixture)
        for feed in FEEDS:
            selected, path = stage(root / feed, feed, fixture.path / feed)
            version = selected.manifest["version"]
            runtime = fixture.path / ("stored-" + feed)
            edition = Edition.from_network(feed, selected.manifest, selected.network)
            print(json.dumps({"feed": feed, "version": edition.version}), flush=True)
            for verdict in ("created", "replayed"):
                start = perf_counter()
                result = producer.partner.run("restore-timetable", feed, version, str(storage))
                live = load_active(runtime)
                verify_pointer(runtime, live, feed, fixture.target)
                if live.network != selected.network or live.manifest["version"] != version:
                    raise AssertionError("Reconstructed network mismatch")
                edition = Edition.from_network(feed, live.manifest, live.network)
                if result != verdict:
                    raise AssertionError("Expected a complete SQL load and a real replay")
                print(json.dumps({"feed": feed, "outcome": result, "seconds": perf_counter() - start}), flush=True)
            print(json.dumps({"feed": feed, **compare(pool, edition, path, runtime), "peak": pool.peak}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--storage", required=True, type=Path)
    args = parser.parse_args()
    bucket = args.storage.resolve(strict=True)
    os.environ["EGI_STORAGE"] = bucket.as_uri()
    exercise(args.root.resolve(strict=True), bucket)
