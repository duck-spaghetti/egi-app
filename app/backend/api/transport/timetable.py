"""Bound exact-edition timetable readers and keep partial forecasts out of the application."""

from collections import deque
from contextlib import contextmanager
from dataclasses import dataclass
import os
from threading import Condition
from time import monotonic

import psycopg
from psycopg import pq
from psycopg.adapt import PyFormat, Transformer

from ...db.catalogue import Unavailable
from .editions import FEEDS, manifest_feed
from .network import FORMAT, VERSION


QUERIES = {
    b"stops": b"SELECT * FROM api.transport_departures($1::text,$2::text,$3::text[])",
    b"routes": b"SELECT * FROM api.transport_departures($1::text,$2::text,$3::text[],$4::text[])",
    b"trips": b"SELECT * FROM api.transport_trip_patterns($1::text,$2::text,$3::text[])",
}
REQUIRED = ("transport_version", "transport_departures", "transport_trip_patterns")


class TimetableUnavailable(Unavailable):
    """A missing or incompatible edition is different from zero matching rows."""


@dataclass(frozen=True)
class Edition:
    """Bind the feed to exactly the selected immutable version and its validated totals."""

    feed: str
    version: str
    patterns: int
    departure_rows: int
    trips: int | None = None
    minutes: int | None = None

    def __post_init__(self):
        """Refuse a malformed feed, digest, suffix or normalized count before SQL."""
        if (self.feed not in FEEDS or not isinstance(self.version, str) or not VERSION.fullmatch(self.version)
                or any(type(n) is not int or n < 0 for n in (self.patterns, self.departure_rows))
                or any(n is not None and (type(n) is not int or n < 0) for n in (self.trips, self.minutes))):
            raise TimetableUnavailable("invalid_edition")

    @classmethod
    def from_network(cls, feed, manifest, network):
        """Verify format and comparable counts. Raw GTFS stop times include duplicate minutes."""
        if (manifest["format"] != FORMAT or manifest["version"] != manifest["sha256"] + "-6"
                or network["format"] != FORMAT or not isinstance(network["quality"], dict)
                or not network["quality"].items() <= manifest["quality"].items()
                or not {"routes", "stops", "trips"}.issubset(network["quality"])):
            raise TimetableUnavailable("manifest_mismatch")
        totals = manifest["quality"]
        try:
            actual = manifest_feed(manifest)
        except (ValueError, KeyError, TypeError):
            raise TimetableUnavailable("invalid_recipe") from None
        if actual:
            counts = manifest["sql_counts"]
            if (actual != feed or not isinstance(counts, dict)
                    or set(counts) != {"patterns", "departure_rows", "trips", "minute_count"}
                    or any(type(n) is not int or n < 0 for n in counts.values())
                    or any(counts[k] != totals[k] for k in ("patterns", "departure_rows"))):
                raise TimetableUnavailable("invalid_counts")
            return cls(feed, manifest["version"], counts["patterns"], counts["departure_rows"],
                       counts["trips"], counts["minute_count"])
        return cls(feed, manifest["version"], totals["patterns"], totals["departure_rows"])

    def verify(self, rows):
        """Accept a complete zero edition, never an absent row or inconsistent totals."""
        if not rows:
            raise TimetableUnavailable("P0002")
        if len(rows) != 1:
            raise TimetableUnavailable("ambiguous_edition")
        sha, fmt, patterns, trips, departures, minutes = rows[0]
        if ((sha, fmt, patterns, departures) != (self.version[:-2], FORMAT, self.patterns, self.departure_rows)
                or any(type(n) is not int or n < 0 for n in (patterns, trips, departures, minutes))
                or patterns > trips or departures > minutes or (patterns == 0) != (trips == 0)
                or (departures == 0) != (minutes == 0) or (not patterns and departures)
                or self.trips is not None and trips != self.trips
                or self.minutes is not None and minutes != self.minutes):
            raise TimetableUnavailable("edition_mismatch")


class Reader:
    """Own one session, prepared binary statements and an independent type adapter."""

    def __init__(self, target):
        """Connect through the dedicated service and attest before preparing any query."""
        self.target = target
        self.edition = None
        self.db = psycopg.connect(target.service("transport_reader", os.environ), autocommit=True, connect_timeout=3)
        try:
            self.attest()
            self.db.execute("SET default_transaction_read_only TO on")
            self.db.execute("SET statement_timeout TO '5s'")
            self.pg = self.db.pgconn
            self.types = Transformer()
            for name, query in QUERIES.items():
                if self.pg.prepare(name, query).status != pq.ExecStatus.COMMAND_OK:
                    raise TimetableUnavailable("prepare_failed")
        except BaseException:
            self.close()
            raise

    def attest(self):
        """Recheck the specific idle connection on each new lease, including after recovery."""
        self.target.service("transport_reader", os.environ)
        self.target.attest(self.db, "transport_reader", REQUIRED)

    def check_version(self, edition):
        """Confirm the exact published metadata on the leased SQL connection."""
        result = self.db.execute("SELECT * FROM api.transport_version(%s,%s)", (edition.feed, edition.version))
        edition.verify(result.fetchall())

    def bind(self, edition, *, recheck=False):
        """Probe metadata and both empty lists before the first query on a new edition."""
        if self.edition == edition:
            if recheck:
                self.check_version(edition)
            return
        self.check_version(edition)
        self.edition = edition
        for name in QUERIES:
            self.submit(name, [], [] if name == b"routes" else None)
            if self.receive():
                raise TimetableUnavailable("invalid_empty_result")

    def submit(self, name, keys, routes=None):
        """Submit bound parameters without waiting, so both forecast halves can run together."""
        values = [self.edition.feed, self.edition.version, keys]
        if routes is not None:
            values.append(routes)
        params = self.types.dump_sequence(values, [PyFormat.BINARY] * len(values))
        self.pg.nonblocking = 0
        self.pg.send_query_prepared(name, params, self.types.formats, 1)

    def receive(self):
        """Require one complete result and an idle connection. Errors retire the whole lease."""
        try:
            result = self.pg.get_result()
            if result is None or result.status != pq.ExecStatus.TUPLES_OK:
                state = result.error_field(pq.DiagnosticField.SQLSTATE) if result is not None else None
                raise TimetableUnavailable(state.decode("ascii") if state else "transport_read_failed")
            self.types.set_pgresult(result)
            rows = self.types.load_rows(0, result.ntuples, tuple)
            if self.pg.get_result() is not None or self.pg.transaction_status != pq.TransactionStatus.IDLE:
                raise TimetableUnavailable("incomplete_result")
            return rows
        finally:
            self.pg.nonblocking = 1

    def close(self):
        """Discard the whole connection, including any outstanding binary result."""
        self.db.close()


def patterns(readers, ids):
    """Dispatch a full sorted 500-ID batch before receiving either result."""
    if len(ids) == 500:
        first, second = readers
        first.submit(b"trips", ids[:250])
        second.submit(b"trips", ids[250:])
        return {row[0]: row[1:] for reader in readers for row in reader.receive()}
    readers[0].submit(b"trips", ids)
    return {row[0]: row[1:] for row in readers[0].receive()}


class Timetables:
    """Limit total readers while reserving a complete pair atomically and in arrival order."""

    def __init__(self, target, capacity=2, wait=2.0):
        """A pool is local to one App instance, with no background worker or producer access."""
        if capacity < 2 or wait <= 0:
            raise ValueError("invalid_timetable_capacity")
        self.target, self.capacity, self.wait = target, capacity, wait
        self.condition = Condition()
        self.idle, self.queue = [], deque()
        self.leased = self.peak = 0
        self.closed = False

    def reserve(self, count):
        """Never hold a single lease while waiting for the second half of a pair."""
        ticket = object()
        deadline = monotonic() + self.wait
        with self.condition:
            self.queue.append(ticket)
            try:
                while not self.closed:
                    if self.queue[0] is ticket and self.leased + count <= self.capacity:
                        self.leased += count
                        self.peak = max(self.peak, self.leased)
                        return [self.idle.pop() for _ in range(min(count, len(self.idle)))]
                    left = deadline - monotonic()
                    if left <= 0:
                        raise TimetableUnavailable("reader_queue_full")
                    self.condition.wait(left)
                raise TimetableUnavailable("reader_pool_closed")
            finally:
                self.queue.remove(ticket)
                self.condition.notify_all()

    @contextmanager
    def lease(self, edition, count=1, *, recheck=False):
        """Validate all leased sessions, discard every half on any failure or cancellation."""
        if count not in (1, 2):
            raise ValueError("invalid_lease_size")
        readers = self.reserve(count)
        reusable = False
        try:
            for reader in readers:
                reader.attest()
            while len(readers) < count:
                readers.append(Reader(self.target))
            for reader in readers:
                reader.bind(edition, recheck=recheck)
            yield readers
            reusable = all(r.pg.transaction_status == pq.TransactionStatus.IDLE and not r.db.closed for r in readers)
        except psycopg.Error as error:
            raise TimetableUnavailable(error.sqlstate or "transport_unavailable") from None
        finally:
            with self.condition:
                if reusable and not self.closed:
                    self.idle.extend(readers)
                else:
                    for reader in readers:
                        reader.close()
                self.leased -= count
                self.condition.notify_all()

    def confirm(self, feed, manifest, network):
        """Validate file-only map and vehicle selections, including a warm but retired edition."""
        edition = Edition.from_network(feed, manifest, network)
        with self.lease(edition, recheck=True):
            return edition

    def probe(self, edition):
        """Require a prepared pair for an explicitly selected root."""
        with self.lease(edition, 2):
            pass

    def departures(self, edition, stops, routes):
        """Preserve null and explicitly empty route filters and return exact service IDs."""
        with self.lease(edition) as pair:
            reader = pair[0]
            reader.submit(b"stops" if routes is None else b"routes", list(dict.fromkeys(stops)),
                          None if routes is None else sorted(set(routes)))
            return reader.receive()

    def predictions(self, edition, trip_ids):
        """Never expose a partial batch, even when a later lease fails."""
        ids = sorted(set(trip_ids))
        found = {}
        for start in range(0, len(ids) or 1, 500):
            batch = ids[start:start + 500]
            with self.lease(edition, 2 if len(batch) == 500 else 1) as readers:
                found.update(patterns(readers, batch))
        return found

    def close(self):
        """Wake waiters and relinquish idle readers. Active leases close on return."""
        with self.condition:
            self.closed = True
            for reader in self.idle:
                reader.close()
            self.idle.clear()
            self.condition.notify_all()
