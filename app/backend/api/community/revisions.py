"""Preserve private worksheet identity, field decisions and actor-bound recovery."""

from contextlib import contextmanager
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import Field

from .desk import API, change
from .unified import community
from .worksheet import Command, ordinary


router = APIRouter()


@contextmanager
def sheet_db(target, digest, uid, *required, write=False):
    """Limit source and history access to a verified ordinary preparation."""
    with target.editor(digest, "preparation_read", *required,
                       purpose="write" if write else "read") as (db, _):
        ordinary(db.execute("SELECT api.preparation_read(%s,NULL,1,0)", (uid,)).fetchone()[0])
        yield db


def reading(request, uid, *required):
    """Start a new read using the browser's own current session."""
    module = community(request)
    return sheet_db(module.settings.target, module.digest(request), uid, *required)


@router.get(API + "/{uid}/history/{item}")
def item_history(request: Request, uid: UUID, item: UUID, offset: int = Query(0, ge=0)):
    """Read one page of item history without disclosing unrelated sessions."""
    with reading(request, uid, "preparation_history") as db:
        rows = db.execute("SELECT * FROM api.preparation_history(%s,%s,100,%s)", (uid, item, offset))
        return [dict(version=row["item_version"], at=row["created_at"], reason=row["reason"],
                     state=row["state"], body=row["body"],
                     origins={key: {"mode": value["mode"], "present": value["present"]}
                              for key, value in row["origins"].items()}) for row, in rows]


@router.get(API + "/{uid}/compare")
def compare(request: Request, uid: UUID, current: UUID, previous: UUID | None = None):
    """Compare two saved selections and preserve missing and non-ready members."""
    with reading(request, uid, "preparation_compare") as db:
        rows = db.execute("SELECT * FROM api.preparation_compare(%s,%s,%s)", (uid, previous, current))
        return [dict(item_id=item, previous=before, current=after, outcome=outcome)
                for item, before, after, outcome in rows]


class Preview(Command):
    """Choose exact versions and a non-empty field subset before restoration."""

    id: UUID
    current: UUID
    origin: UUID
    fields: list[Annotated[str, Field(min_length=1, max_length=128)]] = Field(min_length=1, max_length=100)

    def perform(self, target, digest):
        """Create a short-lived preview. The response distinguishes absence and an explicit clear."""
        with sheet_db(target, digest, self.id, "preparation_recovery_preview", write=True) as db:
            return db.execute("SELECT api.preparation_recovery_preview(%s,%s,%s,%s::text[])",
                              (self.id, self.current, self.origin, self.fields)).fetchone()[0]


class Recovery(Command):
    """Apply a reviewed preview under the same identity and current item head."""

    id: UUID
    preview_id: UUID
    reason: str = Field(min_length=1, max_length=500)

    def perform(self, target, digest):
        """Create a new revision without deleting or rewriting any previous field value."""
        with sheet_db(target, digest, self.id, "preparation_recover", write=True) as db:
            return db.execute("SELECT api.preparation_recover(%s,%s,%s)",
                              (self.id, self.preview_id, self.reason)).fetchone()[0]


async def sheet_action(request, model):
    """Parse a bounded CSRF-checked command before opening the verified session."""
    target = community(request).settings.target
    return await change(request, model, lambda digest, data: data.perform(target, digest))


@router.post(API + "/preview")
async def preview(request: Request):
    """Show old and proposed values before restoring selected fields."""
    return await sheet_action(request, Preview)


@router.post(API + "/recover")
async def recover(request: Request):
    """Require the exact preview the operator just confirmed."""
    return await sheet_action(request, Recovery)
