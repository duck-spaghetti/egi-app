"""Authorize one explicit editorial upload without exposing a writer or a storage descriptor."""

import hashlib
from urllib.parse import unquote
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from psycopg.errors import InsufficientPrivilege
from starlette.concurrency import run_in_threadpool

from app.editorial_transfer import Capture, Document, MAX_ORIGINAL, Operator, Reserve, Reuse, TransferError
from ...http import Failure, bounded_bytes
from .desk import API
from .revisions import sheet_db
from .unified import community
from .worksheet import NewPreparation, Worksheet

router = APIRouter()


def trashed_preparation(target, digest, title):
    """Look up a recoverable title only among the caller's own visible preparations."""
    with target.editor(digest, "preparation_list", purpose="read") as (db, identity):
        return any(row["trashed_at"] and row["created_by"] == identity["actor_id"] and row["title"] == title
                   for row, in db.execute("SELECT * FROM api.preparation_list(true)"))


def link_original(db, uid, acquisition, revision, request_id, document):
    """Check the authenticated link and the exact stored original in the same transaction."""
    linked = db.execute("SELECT api.preparation_link(%s,%s,%s,%s)",
                        (uid, acquisition, revision, request_id)).fetchone()[0]
    descriptor = db.execute("SELECT api.preparation_original(%s,%s)", (uid, acquisition)).fetchone()[0]
    if (descriptor["sha256"], descriptor["size"]) != (document.sha256, document.size):
        raise TransferError(409)
    return dict(id=uid, acquisition=acquisition, rev=linked["revision"])


def acquire(settings, digest, document, data, force=False, destination=None):
    """Reuse the scoped creation and link receipts even after edits or a lost response."""
    channel = Operator(settings.operator)
    target = settings.target
    reservation = channel.request(target, digest, Reserve(document=document))
    key = UUID(reservation["key"])
    if force or destination:
        reused = channel.request(target, digest, Reuse(document=document, source=reservation["source"]))
        if destination:
            uid, revision = destination
            with sheet_db(target, digest, uid, "preparation_link", "preparation_original", write=True) as db:
                if reused:
                    return link_original(db, uid, UUID(reused["acquisition"]), revision, document.request_id, document)
                current = db.execute("SELECT api.preparation_read(%s,NULL,1,0)", (uid,)).fetchone()[0]
                if current["revision"] != revision:
                    raise TransferError(409)
            order = Capture(document=document, preparation=uid, source=reservation["source"])
            received = channel.request(target, digest, order, data=data)
            if received["key"] != str(key):
                raise TransferError()
            with sheet_db(target, digest, uid, "preparation_link", "preparation_original", write=True) as db:
                return link_original(db, uid, UUID(received["acquisition"]), revision, document.request_id, document)
        if reused:
            with target.editor(digest, "preparation_create", "preparation_link", "preparation_original") as (db, _):
                uid = db.execute("SELECT api.preparation_create(%s,%s)",
                                 (uuid5(document.request_id, "copy"), document.name)).fetchone()[0]
                return link_original(db, uid, UUID(reused["acquisition"]), 0, document.request_id, document)
        raise TransferError(409)
    command = NewPreparation(request_id=uuid5(key, "create"), title=reservation["title"])
    try:
        uid = Worksheet(target).create(digest, command)["id"]
    except InsufficientPrivilege:
        if trashed_preparation(target, digest, reservation["title"]):
            return JSONResponse(status_code=409, content={
                "detail": {"code": "original_in_trash", "title": reservation["title"]},
            })
        if channel.request(target, digest, Reuse(document=document, source=reservation["source"])):
            return JSONResponse(status_code=409, content={"detail": {"code": "original_already_archived"}})
        raise
    order = Capture(document=document, preparation=uid, source=reservation["source"])
    received = channel.request(target, digest, order, data=data)
    if received["key"] != str(key):
        raise TransferError()
    acquisition = UUID(received["acquisition"])
    with target.editor(digest, "preparation_link", "preparation_original") as (db, _):
        return link_original(db, uid, acquisition, 0, uuid5(key, "link"), document)


@router.post(API + "/upload")
@router.post(API + "/{uid}/upload")
async def upload(request: Request, uid: UUID | None = None):
    """Accept bounded CSV or JSON originals only from a verified same-origin editor."""
    module = community(request)
    digest = module.digest(request, write=True)
    if not module.settings.operator:
        raise HTTPException(503)
    fields = ("content-type", "x-egi-filename", "x-egi-request", "x-egi-sha256")
    if (request.url.query or any(len(request.headers.getlist(key)) != 1 for key in fields)
            or request.headers["content-type"] != "application/octet-stream"):
        raise HTTPException(422)
    force_header = request.headers.getlist("x-egi-upload-again")
    revisions = request.headers.getlist("x-egi-revision")
    if (force_header not in ([], ["1"]) or (uid is None and revisions)
            or (uid is not None and (force_header or len(revisions) != 1 or not revisions[0].isascii()
                                    or not revisions[0].isdigit() or len(revisions[0]) > 18))):
        raise HTTPException(422)
    try:
        data = await bounded_bytes(request, MAX_ORIGINAL)
        document = Document(name=unquote(request.headers["x-egi-filename"], errors="strict"),
                            size=len(data), request_id=request.headers["x-egi-request"],
                            sha256=request.headers["x-egi-sha256"])
        data.decode("utf-8")
        if hashlib.sha256(data).hexdigest() != document.sha256 or b"\x00" in data:
            raise ValueError()
    except Failure as error:
        raise HTTPException(error.status) from None
    except ValueError:
        raise HTTPException(422) from None
    destination = (uid, int(revisions[0])) if uid is not None else None
    return await run_in_threadpool(acquire, module.settings, digest, document, data, bool(force_header), destination)
