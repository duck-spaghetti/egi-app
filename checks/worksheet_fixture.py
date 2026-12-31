"""Supply reviewed sample acquisitions from a separate producer in disposable trials only."""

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


def application():
    """Limit this browser-test factory to the disposable cluster that owns the originals."""
    from app.backend.config import Configuration
    from app.backend.main import create_app
    from checks.catalogue_fixture import DATABASE, PORT
    socket = Path(os.environ["EGI_CATALOGUE_SOCKET"]).resolve(strict=True)
    record = json.loads((socket / "resource.json").read_text())
    if (record["phase"] != "running" or record["path"] != str(socket)
            or record["inode"] != socket.stat().st_ino or record["uid"] != os.getuid()
            or os.environ["EGI_CATALOGUE_DATABASE"] != DATABASE or os.environ["EGI_CATALOGUE_PORT"] != str(PORT)
            or Path(os.environ["PGSERVICEFILE"]) != socket / "app.conf"):
        raise RuntimeError("The test storage needs an owned temporary cluster")
    return create_app(Configuration.load(), {"preparation_storage": stores(socket)})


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
