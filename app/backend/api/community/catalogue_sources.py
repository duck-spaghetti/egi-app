"""Resolve evidence only through independently authorized acquisitions and exact selectors."""

from io import BytesIO
from tempfile import TemporaryFile
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from psycopg.types.json import Jsonb
from pydantic import Field, StrictInt, StrictStr

from app.editorial_transfer import BUCKET, Operator, Retrieve, TransferError
from .desk import API
from .revisions import reading, sheet_action, sheet_db
from .unified import community
from .worksheet import Command


router = APIRouter()


class Link(Command):
    """Attach a producer-committed acquisition without triggering any producer work."""

    id: UUID
    acquisition: UUID
    request_id: UUID
    revision: int = Field(strict=True, ge=0)

    def perform(self, target, digest):
        """Check both preparation and evidence rights even on a retried link."""
        with sheet_db(target, digest, self.id, "preparation_link", write=True) as db:
            return db.execute("SELECT api.preparation_link(%s,%s,%s,%s)",
                              (self.id, self.acquisition, self.revision, self.request_id)).fetchone()[0]


class Value(Command):
    """Keep JSON string keys distinct from numeric indices and CSV column numbers."""

    id: UUID
    edition: UUID
    member: str = Field(min_length=1, max_length=256)
    record: str = Field(min_length=1, max_length=256)
    path: list[StrictStr | Annotated[StrictInt, Field(ge=0)]] = Field(max_length=100)

    def perform(self, target, digest):
        """Return the exact value and locator without dereferencing any external URL."""
        with sheet_db(target, digest, self.id, "edition_value") as db:
            return db.execute("SELECT api.edition_value(%s,%s,%s,%s,%s)",
                              (self.id, self.edition, self.member, self.record, Jsonb(self.path))).fetchone()[0]


@router.post(API + "/link")
async def link(request: Request):
    """Keep a new link separate from capture, analysis, editing and publishing."""
    return await sheet_action(request, Link)


@router.post(API + "/value")
async def value(request: Request):
    """Use a bounded JSON selector to avoid transmitting private keys in query strings."""
    return await sheet_action(request, Value)


@router.get(API + "/{uid}/inputs")
def inputs(request: Request, uid: UUID, run: UUID | None = None, offset: int = Query(0, ge=0)):
    """List visible originals and recipes, or one run's authorized records and assertions."""
    with reading(request, uid, "preparation_inputs") as db:
        return db.execute("SELECT api.preparation_inputs(%s,%s,100,%s)", (uid, run, offset)).fetchone()[0]


@router.get(API + "/{uid}/editions")
def editions(request: Request, uid: UUID, delivery: UUID | None = None):
    """Return only editions that still have all their authorized members."""
    with reading(request, uid, "edition_receipts") as db:
        return [row for row, in db.execute("SELECT * FROM api.edition_receipts(%s,%s)", (uid, delivery))]


@router.get(API + "/{uid}/passages/{assertion}")
def passage(request: Request, uid: UUID, assertion: UUID):
    """Recheck the specific acquisition as well as the preparation before showing an excerpt."""
    with reading(request, uid, "preparation_passage") as db:
        return db.execute("SELECT api.preparation_passage(%s,%s)", (uid, assertion)).fetchone()[0]


def authorized(target, digest, uid, acquisition, extraction):
    """Keep server storage coordinates internal to the read operation."""
    with sheet_db(target, digest, uid, "preparation_original") as db:
        return db.execute("SELECT api.preparation_original(%s,%s,%s)",
                          (uid, acquisition, extraction)).fetchone()[0]


class OriginalReader:
    """Pass only a verified worksheet/acquisition pair to the configured local service."""

    def __init__(self, module, digest, uid, acquisition, fallback):
        """Keep the caller's authority within this request alone."""
        self.settings = module.settings
        self.digest = digest
        self.order = Retrieve(preparation=uid, acquisition=acquisition)
        self.fallback = fallback

    def open(self, ref):
        """Keep conventional read-only buckets separate from operator-issued originals."""
        if (ref.region, ref.bucket) != ("local-test", BUCKET):
            if self.fallback is None:
                raise TransferError()
            return self.fallback.open(ref)
        channel = Operator(self.settings.operator)
        return BytesIO(channel.request(self.settings.target, self.digest, self.order))


def storage_for(request, extraction, uid, acquisition, descriptor=None):
    """Resolve only a registered reader or a sheet-scoped private operator request."""
    stores = request.app.state.preparation_storage
    fallback = None
    if stores and stores.profile == "read":
        fallback = stores.extractions if extraction else stores.originals
    module = community(request)
    if not extraction and module.settings.operator:
        if descriptor is None or (descriptor["region"], descriptor["bucket"]) == ("local-test", BUCKET):
            return OriginalReader(module, module.digest(request), uid, acquisition, fallback)
    return fallback


@router.get(API + "/{uid}/originals/{acquisition}")
def metadata(request: Request, uid: UUID, acquisition: UUID, extraction: UUID | None = None):
    """Describe the expected object. A descriptor by itself does not prove availability."""
    module = community(request)
    data = authorized(module.settings.target, module.digest(request), uid, acquisition, extraction)
    allowed = ("acquisition_id", "extraction_id", "sha256", "size", "media_type", "acquired_at", "edition")
    return dict({name: data[name] for name in allowed}, reader=storage_for(request, extraction, uid, acquisition, data) is not None)


def copy_object(store, descriptor, stream):
    """Verify every byte before HTTP starts. No database transaction spans storage I/O."""
    try:
        from egi_archive.objects import ObjectRef, copy_verified
        ref = ObjectRef(**{key: descriptor[key] for key in ("sha256", "size", "media_type", "region", "bucket", "key")})
        copy_verified(store, ref, stream)
        stream.seek(0)
    except TransferError:
        raise
    except Exception:
        raise HTTPException(503) from None


class PrivateDownload(StreamingResponse):
    """Close the verified private spool even on cancellation before the first byte."""

    def __init__(self, stream, acquisition, size):
        """Generate a safe download name without passing through user-controlled metadata."""
        self.stream = stream
        super().__init__(iter(lambda: stream.read(65536), b""), media_type="application/octet-stream", headers={
            "Content-Disposition": f'attachment; filename="{acquisition}.bin"',
            "Content-Length": str(size), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        })

    async def __call__(self, scope, receive, send):
        """Release the temporary file independently of client lifetime."""
        try:
            await super().__call__(scope, receive, send)
        finally:
            self.stream.close()


@router.get(API + "/{uid}/originals/{acquisition}/download")
def download(request: Request, uid: UUID, acquisition: UUID, extraction: UUID | None = None):
    """Resolve from SQL before and after the verified copy, including current restrictions."""
    module = community(request)
    args = module.settings.target, module.digest(request), uid, acquisition, extraction
    data = authorized(*args)
    store = storage_for(request, extraction, uid, acquisition, data)
    if store is None:
        raise HTTPException(503)
    stream = TemporaryFile(mode="w+b")
    try:
        copy_object(store, data, stream)
        if authorized(*args) != data:
            raise HTTPException(409)
        return PrivateDownload(stream, extraction or acquisition, data["size"])
    except BaseException:
        stream.close()
        raise
