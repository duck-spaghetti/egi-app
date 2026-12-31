"""Reproduce the two-feed APP-06 proposal with independent SQLite and SQL readers."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, closing
from datetime import datetime
import gc
from http.client import HTTPConnection
import json
from pathlib import Path
import random
from statistics import median
from threading import local
from time import perf_counter_ns
from urllib.parse import urlparse

from app.backend.api.transport.departures import ROME, query_departures, trip_patterns
from app.backend.api.transport.timetable import FEEDS, Reader, Timetables, patterns
from checks.catalogue_fixture import trial
from checks.timetable_fixture import TimetableFixture

SAMPLES = 120
MODES = ("immediate", "late", "late-after-small", 1, 40, 500)
TRIPS = "SELECT * FROM api.transport_trip_patterns(%s,%s,%b::text[])"
STOPS = "SELECT * FROM api.transport_departures(%s,%s,%s::text[])"
COLLECTIONS = []


def observe(phase, detail):
    """Observe collections without changing the collector's settings."""
    if phase == "start":
        COLLECTIONS.append(detail["generation"])


def elapsed(start):
    """Measure elapsed wall time in milliseconds."""
    return (perf_counter_ns() - start) / 1e6


def stats(times):
    """Calculate median and the 114th value in the 120-sample sets."""
    if len(times) != SAMPLES:
        raise AssertionError("Incomplete series")
    return [median(times), sorted(times)[113]]


def readers(stack, target, edition, count=2):
    """Include actual login, attestation, metadata and empty calls in setup."""
    pair = []
    for _ in range(count):
        reader = Reader(target)
        stack.callback(reader.close)
        reader.bind(edition)
        pair.append(reader)
    return pair


def sql(pair, ids, trips, control):
    """Compare direct binary readers against the two high-level psycopg controls."""
    first = pair[0]
    if control == "pair":
        if trips:
            return patterns(pair, ids)
        first.submit(b"stops", ids)
        return first.receive()
    db = first.db
    params = first.edition.feed, first.edition.version
    if not trips:
        return db.execute(STOPS, (*params, ids), binary=True, prepare=True).fetchall()
    if control == "pipeline" and len(ids) == 500:
        cursors = []
        with ExitStack() as stack:
            for reader, half in zip(pair, (ids[:250], ids[250:]), strict=True):
                pipeline = stack.enter_context(reader.db.pipeline())
                cursors.append(reader.db.execute(TRIPS, (*params, half), binary=True, prepare=True))
                reader.pg.send_flush_request()
                if reader.pg.flush():
                    pipeline.sync()
        rows = [row for cursor in cursors for row in cursor.fetchall()]
    else:
        rows = db.execute(TRIPS, (*params, ids), binary=True, prepare=True).fetchall()
    return {row[0]: row[1:] for row in rows}


def compare(path, pair, ids, trips, index, control):
    """Alternate the engine order and compare every field after stopping both clocks."""
    values, times = {}, {}
    for key in (("pg", "sqlite") if index % 2 else ("sqlite", "pg")):
        pos = len(COLLECTIONS)
        start = perf_counter_ns()
        if key == "pg":
            value = sql(pair, ids, trips, control)
        else:
            value = trip_patterns(path, ids) if trips else list(query_departures(path, ids, None))
        times[key] = elapsed(start)
        if times[key] > 2:
            times[key + "_gc"] = COLLECTIONS[pos:]
        values[key] = value if trips else sorted(value)
    if values["pg"] != values["sqlite"] or len(values["pg"]) != len(ids) * (1 if trips else 10):
        raise AssertionError("Timetable parity failure")
    return times


def sample(target, delivery, mode, index, control="pair", shared=None):
    """Measure cold order, first ingest, next disjoint prediction and warm controls."""
    edition, path = delivery
    record = {}
    with ExitStack() as stack:
        start = perf_counter_ns()
        pair = shared or readers(stack, target, edition, 1 if control == "single" else 2)
        if shared is None:
            if control != "pair":
                for reader in pair:
                    for trips in (False, True):
                        if sql([reader], [], trips, control):
                            raise AssertionError("Expected empty control")
            record["setup"] = elapsed(start)
        if type(mode) is int:
            for n in {1: (1, 40, 500), 40: (40, 1, 500), 500: (500, 1, 40)}[mode]:
                ids = sorted(f"T{(index * 1013 + j * 199) % 100000}" if n == 500
                             else f"S{(index * 53 + j * 233) % 10000}" for j in range(n))
                record[str(n)] = compare(path, pair, ids, n == 500, index, control)
        elif shared:
            shift = 1103 * index if mode == "rotating" else 0
            ids = sorted(f"T{(197 * j + shift) % 100000}" for j in range(500))
            record["500"] = compare(path, pair, ids, True, index, control)
        else:
            if mode != "immediate":
                record["before"] = compare(path, pair, ["S2"], False, index, control)
            if mode == "late-after-small":
                ids = sorted(f"T{i * 197 + 19}" for i in range(32))
                record["small"] = compare(path, pair, ids, True, index, control)
            for name, shift in (("500", 41), ("next", 0)):
                ids = sorted(f"T{j * 197 + shift}" for j in range(500))
                record[name] = compare(path, pair, ids, True, index, control)
        return record


def summary(rows):
    """Keep the per-engine statistics and the ratio for every case, including regressions."""
    out = {}
    for field in rows[0]:
        if field == "setup":
            out[field] = stats([row[field] for row in rows])
            continue
        timings = {k: stats([row[field][k] for row in rows]) for k in ("pg", "sqlite")}
        timings["delta"] = [round(100 * (p / s - 1), 2)
                            for p, s in zip(timings["pg"], timings["sqlite"], strict=True)]
        out[field] = timings
    return out


class MeasuredPool(Timetables):
    """Observe actual queue and checkout separately, without changing reservation rules."""

    def __init__(self, target):
        """Keep per-caller queue observations distinct."""
        super().__init__(target, capacity=2)
        self.times = local()

    def reserve(self, count):
        """Time the same atomic reservation used in the application."""
        start = perf_counter_ns()
        value = super().reserve(count)
        self.times.queue = elapsed(start)
        return value


def pressure(target, deliveries):
    """Exercise six callers sharing two slots. Include queueing and preflight in wall times."""
    pool = MeasuredPool(target)
    try:
        def read(index):
            """Compare every saturated request to the standalone read-only SQLite result."""
            edition, path = deliveries[FEEDS[index % 2]]
            trips = index % 3 != 0
            ids = sorted(f"T{(j * 197 + index * 1013) % 100000}" for j in range(500)) if trips else ["S2"]
            start = perf_counter_ns()
            with pool.lease(edition, 2 if trips else 1) as pair:
                checkout = elapsed(start)
                query_start = perf_counter_ns()
                got = sql(pair, ids, trips, "pair")
                query = elapsed(query_start)
            duration = elapsed(start)
            if trips:
                if got != trip_patterns(path, ids):
                    raise AssertionError("Forecast mismatch")
            elif sorted(got) != sorted(query_departures(path, ids, None)):
                raise AssertionError("Stop mismatch")
            return dict(index=index, queue=pool.times.queue, checkout=checkout, query=query, total=duration)
        with ThreadPoolExecutor(max_workers=6) as executor:
            rows = list(executor.map(read, range(SAMPLES)))
        if pool.peak != 2 or pool.leased or pool.queue:
            raise AssertionError("Pool capacity or release error")
        return {"peak": pool.peak, "callers": 6, "rows": rows,
                "stats": {key: stats([row[key] for row in rows]) for key in ("queue", "checkout", "query", "total")}}
    finally:
        pool.close()


def measure(target, deliveries, output, order):
    """Write all raw observations before summarizing a complete order."""
    series = {(feed, mode): [] for feed in FEEDS for mode in MODES}
    cases = list(series)
    rng = random.Random(30122026)
    if order == "mixed":
        for i in range(SAMPLES):
            rng.shuffle(cases)
            for feed, mode in cases:
                series[feed, mode].append(sample(target, deliveries[feed], mode, i))
    elif order == "grouped":
        for feed, mode in cases:
            series[feed, mode].extend(sample(target, deliveries[feed], mode, i) for i in range(SAMPLES))
    elif order == "controls":
        series = {}
        for feed in FEEDS:
            for control in ("single", "pipeline"):
                for mode in (1, "immediate", "late", "late-after-small"):
                    series[feed, f"{control}-{mode}"] = [
                        sample(target, deliveries[feed], mode, i, control) for i in range(SAMPLES)]
            for mode in ("fixed", "rotating"):
                with ExitStack() as stack:
                    pair = readers(stack, target, deliveries[feed][0])
                    series[feed, mode] = [sample(target, deliveries[feed], mode, i, shared=pair)
                                          for i in range(-10, SAMPLES)][10:]
    for (feed, mode), rows in series.items():
        name = f"{order}-{feed}-{mode}"
        (output / (name + ".json")).write_text(json.dumps(rows))
        print(json.dumps({"case": name, **summary(rows)}), flush=True)


def diagnostic(target, deliveries):
    """Record server execution separately from end-to-end binding, receipt and assembly."""
    records = {}
    for feed, (edition, path) in deliveries.items():
        ids = sorted(f"T{j * 197}" for j in range(500))
        expected = trip_patterns(path, ids)
        with ExitStack() as stack:
            pair = readers(stack, target, edition)
            rows = []
            for _ in range(SAMPLES):
                started = perf_counter_ns()
                pair[0].submit(b"trips", ids[:250])
                pair[1].submit(b"trips", ids[250:])
                sent = elapsed(started)
                pending = perf_counter_ns()
                objects = [r.receive() for r in pair]
                received = elapsed(pending)
                start = perf_counter_ns()
                result = {row[0]: row[1:] for batch in objects for row in batch}
                assembly = elapsed(start)
                if result != expected:
                    raise AssertionError("Diagnostic result mismatch")
                plan = pair[0].db.execute("EXPLAIN (ANALYZE, TIMING OFF, FORMAT JSON) " + TRIPS,
                                          (feed, edition.version, ids[:250])).fetchone()[0][0]
                rows.append(dict(send=sent, receive=received, assemble=assembly, sql250=plan["Execution Time"]))
            records[feed] = rows
            print(json.dumps({"case": "diagnostic-" + feed,
                              **{k: stats([row[k] for row in rows]) for k in rows[0]}}), flush=True)
    return records


def http_trial():
    """Measure a real loopback App, two published timetable roots and one retained HTTP connection."""
    from checks.unified_browser import server
    from checks.unified_fixture import installation

    with installation() as site:
        producer = TimetableFixture(site.fixture).partner
        day = datetime.now(ROME).date().isoformat()
        versions = [producer.run("convert", feed, day, "active.json", "Bus") for feed in FEEDS]
        roots = [str(site.fixture.path / ("test-" + feed)) for feed in FEEDS]
        env = dict(site.environment("public"), EGI_LOCAL_LAYERS="1",
                   EGI_TRANSPORT_ROOT=roots[0], EGI_RAIL_ROOT=roots[1])
        start = perf_counter_ns()
        with server(env) as url, closing(HTTPConnection(urlparse(url).netloc, timeout=5)) as http:
            opening = elapsed(start)
            values = []
            for _ in range(SAMPLES):
                start = perf_counter_ns()
                http.request("GET", "/api/preview/transit/departures?stops=s1&routes=bus")
                response = http.getresponse()
                data = json.loads(response.read())
                values.append(elapsed(start))
                if (response.status != 200 or data["availability"] != "available" or not data["departures"]
                        or [s["version"] for s in data["sources"]] != versions
                        or any(s["availability"] != "available" for s in data["sources"])):
                    raise AssertionError("HTTP returned an incorrect timetable")
            print(json.dumps(dict(case="http", startup=opening, first=values[0], total=stats(values))), flush=True)
            return dict(startup=opening, samples=values)


def main():
    """Always build disposable independent feeds. No operator credentials or external target."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--orders", nargs="+", choices=("mixed", "grouped", "controls", "pressure", "diagnostic", "http"),
                        default=("mixed", "grouped", "controls", "pressure", "diagnostic", "http"))
    args = parser.parse_args()
    args.output.mkdir(mode=0o700, exist_ok=False)
    if "http" in args.orders:
        result = http_trial()
        (args.output / "http.json").write_text(json.dumps(result))
        args.orders = [o for o in args.orders if o != "http"]
        if not args.orders:
            return
    with trial() as (fixture, _):
        loader = TimetableFixture(fixture)
        deliveries = {feed: loader.seed(feed) for feed in FEEDS}
        gc.callbacks.append(observe)
        try:
            for order in args.orders:
                if order == "diagnostic":
                    (args.output / "diagnostic.json").write_text(json.dumps(diagnostic(fixture.target, deliveries)))
                elif order == "pressure":
                    result = pressure(fixture.target, deliveries)
                    (args.output / "pressure.json").write_text(json.dumps(result))
                    print(json.dumps({"case": order, **result["stats"]}), flush=True)
                else:
                    measure(fixture.target, deliveries, args.output, order)
        finally:
            gc.callbacks.remove(observe)


if __name__ == "__main__":
    main()
