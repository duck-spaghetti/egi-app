"""Verify human scope, persist the writer intent and map it to an immutable local version."""

from contextlib import contextmanager
from dataclasses import asdict, dataclass
import hashlib
import json
import re
from uuid import UUID, uuid5

from egi_archive.objects import ObjectRef
from psycopg.types.json import Jsonb
from sync.baseline import session

from app.editorial_transfer import BUCKET, TransferError
from .storage import directory, encode, ensure, first, read


@dataclass(frozen=True)
class Originals:
    """Bind the one provisioned source and two stores to this operator installation."""

    editor: object
    registry: object
    source: UUID
    primary: object
    secondary: object

    @contextmanager
    def writer(self):
        """Refuse a replaced postmaster on the exact connection used for each writer step."""
        with session("evidence_writer", self.registry.target) as db:
            self.registry._require_primary(db)
            yield db

    def authorize(self, digest, preparation=None):
        """Require admission and all live grants even for a completed replay."""
        with self.editor.editor(digest, "source_list", "preparation_list") as (db, identity):
            self.registry._require_primary(db)
            actor = identity["actor_id"]
            sources = db.execute("SELECT * FROM api.source_list()")
            if not any(row["source_id"] == str(self.source) and (row["admission"] or {}).get("approved")
                       for row, in sources):
                raise TransferError(403)
            if preparation:
                sheets = db.execute("SELECT * FROM api.preparation_list(false)")
                if not any(row["preparation_id"] == str(preparation) and row["created_by"] == actor
                           and not row["intake_for"] for row, in sheets):
                    raise TransferError(403)
        snapshot = self.registry.channel.authorized_snapshot(self.registry)
        grants = {(row["kind"], row["resource_id"], row["capability"]) for row in snapshot["registry"]["grants"]
                  if row["actor_id"] == actor}
        resources = [("source", self.source)]
        if preparation:
            resources.append(("preparation", preparation))
        if any((kind, str(key), right) not in grants for kind, key in resources
               for right in ("read", "edit", "evidence")):
            raise TransferError(403)
        return actor

    def reserve(self, digest, document):
        """Bind each request to one intent and reuse a sheet only within this actor and source."""
        actor = self.authorize(digest)
        identity = uuid5(self.source, actor + "/" + document.sha256)
        requests = directory(directory(self.primary, "orders"), actor)
        ensure(requests / str(document.request_id), encode({"source": str(self.source), **document.model_dump(mode="json")}))
        title = first(directory(self.primary, "titles") / str(identity), document.name.encode()).decode()
        if not title.lower().endswith("." + document.format):
            raise TransferError(409)
        return dict(source=str(self.source), key=str(identity), title=title)

    def bind(self, digest, order):
        """Check the target before issuing a transfer token and again before committing bytes."""
        if order.source != self.source:
            raise TransferError(403)
        reservation = self.reserve(digest, order.document)
        actor = self.authorize(digest, order.preparation)
        key = UUID(reservation["key"])
        link = directory(self.primary, "bindings") / str(key)
        ensure(link, encode({"actor": actor, "preparation": str(order.preparation), **reservation}))
        return key, actor, reservation["title"]

    def capture(self, digest, order, data):
        """Retain the two exact copies before issuing a receipt or linking the preparation."""
        doc = order.document
        if len(data) != doc.size or hashlib.sha256(data).hexdigest() != doc.sha256:
            raise TransferError(422)
        key, actor, title = self.bind(digest, order)
        body, ref = self.description(doc, key, actor, title, str(order.preparation))
        with self.writer() as db:
            operation = db.execute("SELECT api.evidence_begin(%s,%s,%s)",
                                   (self.source, key, Jsonb(body))).fetchone()[0]
        with self.writer() as db:
            status = db.execute("SELECT api.evidence_status(%s)", (operation,)).fetchone()[0]
        if status["status"] not in ("pending", "complete"):
            raise TransferError(409)
        for root in (self.primary, self.secondary):
            path = directory(directory(root, "objects"), str(self.source)) / doc.sha256
            mapping = directory(root, "versions") / str(operation)
            if status["status"] == "pending":
                ensure(path, data)
                ensure(mapping, encode(asdict(ref)))
            if read(path) != data or read(mapping, 2048) != encode(asdict(ref)):
                raise TransferError()
        self.authorize(digest, order.preparation)
        with self.writer() as db:
            receipt = db.execute("SELECT api.evidence_finish(%s,%s)", (operation, Jsonb(asdict(ref)))).fetchone()[0]
        if (receipt["sha256"], receipt["byte_length"], receipt["media_type"]) != (doc.sha256, doc.size, ref.media_type):
            raise TransferError()
        return {"acquisition": receipt["acquisition_id"], "key": str(key)}

    def description(self, doc, key, actor, title, preparation):
        """Reconstruct the original immutable writer intent and its pinned object reference."""
        media = "text/csv" if doc.format == "csv" else "application/json"
        ref = ObjectRef(doc.sha256, doc.size, media, "local-test", BUCKET, f"{self.source}/{doc.sha256}")
        edition = dict(delivery=str(key), member=title, format=doc.format, encoding="UTF8")
        body = dict(operation="original", resource=title, sha256=doc.sha256, byte_length=doc.size,
                    media_type=media, acquired_at=None, edition=edition,
                    provenance=dict(origin="editor", actor=actor, preparation=preparation))
        return body, ref

    def reuse(self, digest, order):
        """Verify both archived copies of a completed acquisition without touching its preparation."""
        if order.source != self.source:
            raise TransferError(403)
        actor = self.authorize(digest)
        doc = order.document
        key = uuid5(self.source, actor + "/" + doc.sha256)
        try:
            binding = json.loads(read(self.primary / "bindings" / str(key), 2048))
        except FileNotFoundError:
            return {}
        if binding.get("actor") != actor or binding.get("source") != str(self.source) or binding.get("key") != str(key):
            raise TransferError()
        title = binding["title"]
        if not title.lower().endswith("." + doc.format):
            raise TransferError(409)
        body, ref = self.description(doc, key, actor, title, str(UUID(binding["preparation"])))
        # A binding can survive an interrupted upload. Do not retain a newly opened intent.
        with self.writer() as db, db.transaction(force_rollback=True):
            operation = db.execute("SELECT api.evidence_begin(%s,%s,%s)",
                                   (self.source, key, Jsonb(body))).fetchone()[0]
            status = db.execute("SELECT api.evidence_status(%s)", (operation,)).fetchone()[0]
        if status["status"] != "complete":
            return {}
        receipt = status["receipt"]
        if (receipt["sha256"], receipt["byte_length"], receipt["media_type"]) != (doc.sha256, doc.size, ref.media_type):
            raise TransferError()
        for root in (self.primary, self.secondary):
            data = read(root / "objects" / str(self.source) / doc.sha256)
            if (len(data) != doc.size or hashlib.sha256(data).hexdigest() != doc.sha256
                    or read(root / "versions" / str(operation), 2048) != encode(asdict(ref))):
                raise TransferError()
        self.authorize(digest)
        return dict(acquisition=receipt["acquisition_id"])

    def descriptor(self, digest, order):
        """Bind read permission to the workspace and the exact licensed acquisition."""
        with self.editor.editor(digest, "preparation_original", purpose="read") as (db, _):
            self.registry._require_primary(db)
            args = order.preparation, order.acquisition
            return db.execute("SELECT api.preparation_original(%s,%s)", args).fetchone()[0]

    def retrieve(self, digest, order):
        """Reauthorize after reading the pinned version and never return a descriptor."""
        self.registry.channel.authorized_snapshot(self.registry)
        ref = self.descriptor(digest, order)
        sha = ref["sha256"]
        if not isinstance(sha, str) or not re.fullmatch("[a-f0-9]{64}", sha):
            raise TransferError()
        if (ref["region"], ref["bucket"], ref["key"]) != ("local-test", BUCKET, f"{self.source}/{sha}"):
            raise TransferError(403)
        data = read(self.primary / "objects" / str(self.source) / sha)
        if len(data) != ref["size"] or hashlib.sha256(data).hexdigest() != sha:
            raise TransferError()
        self.registry.channel.authorized_snapshot(self.registry)
        if self.descriptor(digest, order) != ref:
            raise TransferError(409)
        return data
