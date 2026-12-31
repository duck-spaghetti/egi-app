"""Supply reviewed sample acquisitions from a separate producer in disposable trials only."""

from contextlib import asynccontextmanager
import json
import os
from pathlib import Path
from uuid import UUID, uuid4

from app.backend.api.moderation import auth
from app.backend.api.moderation.catalogue_access import Broker, Grants, replace_grants
from checks.catalogue_handoff import COMBINED, Partner

SAMPLES = Path(__file__).resolve().parents[1] / "tests/fixtures/worksheet"
FILES = ("Roma-demo.csv", "Elenco.json", "Fonte-comune.json")


class PrivateStore:
    """Open actual files delivered by the isolated importer under one fixed fixture bucket."""

    def __init__(self, path, bucket):
        """Keep all object paths inside this disposable trial."""
        self.root = path / "archive" / "objects" / bucket
        self.last = None

    def open(self, ref):
        """Reject a wrong descriptor or region before opening any bytes."""
        if (ref.region, ref.bucket) != ("local-test", self.root.name):
            raise ValueError("unexpected_bucket")
        self.last = (self.root / ref.key).resolve(strict=True)
        if not self.last.is_relative_to(self.root):
            raise ValueError("unexpected_object")
        return self.last.open("rb")


def stores(path):
    """Expose only the read interface over the two temporary file buckets."""
    from egi_archive.resources import StorageResources
    return StorageResources("read", PrivateStore(path, "originals"), PrivateStore(path, "extractions"))


def owned_socket():
    """Refuse fixture use outside the disposable cluster that owns the originals."""
    from checks.catalogue_fixture import DATABASE, PORT
    socket = Path(os.environ["EGI_CATALOGUE_SOCKET"]).resolve(strict=True)
    record = json.loads((socket / "resource.json").read_text())
    if (record["phase"] != "running" or record["path"] != str(socket)
            or record["inode"] != socket.stat().st_ino or record["uid"] != os.getuid()
            or os.environ["EGI_CATALOGUE_DATABASE"] != DATABASE or os.environ["EGI_CATALOGUE_PORT"] != str(PORT)
            or Path(os.environ["PGSERVICEFILE"]) != socket / "app.conf"):
        raise RuntimeError("The test storage needs an owned temporary cluster")
    return socket


def application():
    """Connect the disposable original stores for the worksheet browser test."""
    from app.backend.config import Configuration
    from app.backend.main import create_app

    return create_app(Configuration.load(), {"preparation_storage": stores(owned_socket())})


def tool_application():
    """Keep the live workflow native while supplying known local geography results."""
    from app.backend.main import create_app
    from tests.test_geocoder_anncsu import Catalogue

    owned_socket()
    app = create_app()
    lifespan = app.router.lifespan_context

    class Civic(Catalogue):
        """Locate the synthetic Salvia address in the selected fixture snapshot."""

        names = {"123": "Via Salvia", "234": "Via Carlo Ulivo", "345": "Via Pietro Ulivo"}

        def suggest(self, **values):
            """Offer competing full names for one shortened synthetic address."""
            query = values["query"].casefold()
            keys = [key for key, name in self.names.items()
                    if name.casefold()+" 12" == query]
            if query == "via ulivo 12":
                keys = ["234", "345"]
            return {"snapshot_id": "snapshot-one", "suggestions": [
                {"kind": "civic", "street_id": key, "snapshot_id": "snapshot-one",
                 "address": {"street": self.names[key], "civic": "12"}} for key in keys]}

        def map_point(self, **values):
            """Replace only the fixture street name, preserving point and attribution."""
            point = super().map_point(**values)
            point["address"]["street"] = self.names[values["street_id"]]
            return point

    class Transit:
        """Return one nearby synthetic line from a known position."""

        def nearby_transit(self, points):
            """Require the geocoder's exact EPSG:4326 candidate."""
            if points != {"row": (12.50001, 41.90001)}:
                raise AssertionError("Unexpected point for the transport fixture")
            return dict(availability="available", places={"row": [{"code": "8", "stop_name": "Salvia"}]})

    @asynccontextmanager
    async def geography(application):
        """Inject only the two local data readers after the native app starts."""
        async with lifespan(application):
            resources = application.state.resources
            resources.address_catalog = Civic()
            resources.transport_for = lambda _, **selection: Transit()
            yield

    app.router.lifespan_context = geography
    return app


def originals(site, *, files=FILES, partner=None):
    """Create one original-only worksheet per delivery and grant its editor evidence access."""
    fixture = site.fixture
    fixture.check_database()
    target = fixture.target
    partner = partner or Partner(fixture, COMBINED)
    source = UUID(partner.run("register"))
    with target.editor(site.admin, "source_admit") as (db, _):
        db.execute("SELECT api.source_admit(%s,'Synthetic sample')", (source,))
    broker = Broker(target)
    digest = auth.token_hash(broker.sign_in("debug", site.password))
    try:
        with target.editor(digest, purpose="read") as (_, identity):
            actor = UUID(identity["actor_id"])
        replace_grants(target, site.admin, [
            Grants("source", source, actor, ("read", "evidence")),
            Grants("source", source, UUID(fixture.actors["evidence_writer"]), ("edit", "evidence", "manage")),
        ])
        inputs = [(name, (SAMPLES / name).read_bytes().decode()) for name in files if name in FILES]
        delivered = partner.run("worksheet", source, inputs)
        linked = {}
        for name, acquisition in delivered:
            with target.editor(digest, "preparation_create", "preparation_link") as (db, _):
                pid = db.execute("SELECT api.preparation_create(%s,%s)", (uuid4(), name)).fetchone()[0]
                db.execute("SELECT api.preparation_link(%s,%s,0,%s)", (pid, acquisition, uuid4()))
                linked[name] = (str(pid), acquisition)
        return linked
    finally:
        broker.close(digest)
