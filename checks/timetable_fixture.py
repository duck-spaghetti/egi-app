"""Generate and deliver exact synthetic timetables through the independent loader process."""

from contextlib import closing
import sqlite3

from app.backend.api.transport.timetable import Edition
from checks.catalogue_fixture import ROOT
from checks.catalogue_handoff import Partner, COMBINED


FIXTURE = ROOT / "tests" / "fixtures" / "transport-root"
VERSION = "e" * 64 + "-6"
MANIFEST = {"version": VERSION, "format": "egi-transport/6", "sha256": "e" * 64,
            "quality": {"patterns": 1000, "departure_rows": 100000}}


def seed(path):
    """Match the provider's 1,000 patterns, 100,000 trips, 10,000 stops and 800,000 minutes."""
    with closing(sqlite3.connect(path)) as db:
        db.executescript("""
            CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            INSERT INTO meta VALUES('schema','1');
            CREATE TABLE services(id INTEGER PRIMARY KEY, service_id TEXT NOT NULL UNIQUE);
            INSERT INTO services VALUES(1,'weekday');
            CREATE TABLE patterns(id INTEGER PRIMARY KEY,route_id TEXT NOT NULL,direction_id TEXT NOT NULL,
                                  headsign TEXT NOT NULL);
            CREATE TABLE trips(trip_id TEXT PRIMARY KEY,pattern_id INTEGER NOT NULL REFERENCES patterns(id))
                WITHOUT ROWID;
            CREATE TABLE departures(stop_id TEXT NOT NULL,pattern_id INTEGER NOT NULL REFERENCES patterns(id),
                                    service INTEGER NOT NULL REFERENCES services(id),minutes TEXT NOT NULL,
                                    PRIMARY KEY(stop_id,pattern_id,service)) WITHOUT ROWID;
        """)
        db.executemany("INSERT INTO patterns VALUES(?,?,?,?)",
                       ((i, f"R{i}", str(i % 2), f"Terminus {i}") for i in range(1, 1001)))
        db.executemany("INSERT INTO trips VALUES(?,?)", ((f"T{i}", i % 1000 + 1) for i in range(100000)))
        db.executemany("INSERT INTO departures VALUES(?,?,1,'355,410,470,580,640,950,1441,1510')",
                       ((f"S{i // 10}", i % 1000 + 1) for i in range(100000)))
        db.commit()


class TimetableFixture:
    """Hold synthetic producer files inside the private SQL trial only."""

    def __init__(self, fixture):
        """Extract only the combined candidate checked by the three-revision handoff."""
        self.root = fixture.path
        self.partner = Partner(fixture, COMBINED)

    def load(self, feed, manifest, path, *, replay=False):
        """Send a local immutable edition using the registered transport_loader in another process."""
        return self.partner.run("transport", feed, manifest, str(path.relative_to(self.root)), replay)

    def seed(self, feed):
        """Build the same controlled local oracle per feed and commit the exact matching SQL rows."""
        edition = Edition(feed, VERSION, 1000, 100000, 100000, 800000)
        path = self.root / (feed + ".sqlite")
        seed(path)
        outcome = self.load(feed, MANIFEST, path)
        if outcome != "created":
            raise AssertionError("Synthetic edition was not created")
        return edition, path
