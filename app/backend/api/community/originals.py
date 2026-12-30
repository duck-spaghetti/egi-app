"""Authorize one explicit editorial upload without exposing a writer or a storage descriptor."""

import hashlib
from urllib.parse import unquote
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Request
from starlette.concurrency import run_in_threadpool

from app.editorial_transfer import Capture, Document, MAX_ORIGINAL, Operator, Reserve, TransferError
from ...http import Failure, bounded_bytes
from .desk import API
from .unified import community
from .worksheet import NewPreparation, Worksheet

router = APIRouter()


def acquire(settings, digest, document, data):
    """Reuse the scoped creation and link receipts even after edits or a lost response."""
    channel = Operator(settings.operator)
    target = settings.target
    reservation = channel.request(target, digest, Reserve(document=document))
    key = UUID(reservation["key"])
    command = NewPreparation(request_id=uuid5(key, "create"), title=reservation["title"])
    uid = Worksheet(target).create(digest, command)["id"]
    order = Capture(document=document, preparation=uid, source=reservation["source"])
    received = channel.request(target, digest, order, data=data)
    if received["key"] != str(key):
        raise TransferError()
    acquisition = UUID(received["acquisition"])
    with target.editor(digest, "preparation_link", "preparation_original") as (db, _):
        linked = db.execute("SELECT api.preparation_link(%s,%s,0,%s)",
                            (uid, acquisition, uuid5(key, "link"))).fetchone()[0]
        descriptor = db.execute("SELECT api.preparation_original(%s,%s)", (uid, acquisition)).fetchone()[0]
        if (descriptor["sha256"], descriptor["size"]) != (document.sha256, document.size):
            raise TransferError(409)
        return dict(id=uid, acquisition=acquisition, rev=linked["revision"])


@router.post(API + "/upload")
async def upload(request: Request):
    """Accept bounded CSV or JSON originals only from a verified same-origin editor."""
    module = community(request)
    digest = module.digest(request, write=True)
    if not module.settings.operator:
        raise HTTPException(503)
    fields = ("content-type", "x-egi-filename", "x-egi-request", "x-egi-sha256")
    if (request.url.query or any(len(request.headers.getlist(key)) != 1 for key in fields)
            or request.headers["content-type"] != "application/octet-stream"):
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
    return await run_in_threadpool(acquire, module.settings, digest, document, data)
