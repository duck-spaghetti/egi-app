"""Translate the private worksheet into revisioned catalogue operations."""

from dataclasses import dataclass
from typing import Literal
from uuid import UUID

from fastapi import HTTPException
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from ...db.catalogue import PURGE_BASELINE, Target


class Command(BaseModel):
    """Refuse caller-selected identities and undeclared arguments."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, hide_input_in_errors=True)


class NewPreparation(Command):
    """Reuse the request key only when retrying the same creation."""
    request_id: UUID
    title: str = Field(min_length=1, max_length=120, pattern=r"^[^\x00-\x1f]+$")


class Rename(NewPreparation):
    """Keep the original creation intent distinct from every new title decision."""

    id: UUID
    rev: int = Field(strict=True, ge=0)
    reason: str = Field(min_length=1, max_length=500)


class Manage(Command):
    """Guard both trash and restoration against intervening changes."""
    id: UUID
    rev: int = Field(strict=True, ge=0)
    action: Literal["trash", "restore", "purge"]


class Freeze(Command):
    """Pin one current private selection, including an empty one."""
    id: UUID
    request_id: UUID
    rev: int = Field(strict=True, ge=0)


class Entry(Command):
    """A working item carries its own exact prior head on every correction."""
    key: str = Field(min_length=1, max_length=250)
    expected: UUID | None
    kind: Literal["record", "organization", "location", "service"]
    state: Literal["partial", "held", "suspended", "ready", "trash"]
    body: dict
    decisions: dict | None = None
    proposal: UUID | None = None
    shared_revision: UUID | None = None


class Save(Command):
    """Save a single revision with one to a thousand explicit item changes."""
    id: UUID
    request_id: UUID
    rows: list[Entry] = Field(min_length=1, max_length=1000)
    reason: str = Field(min_length=1, max_length=500)


def ordinary(row):
    """Keep the protected report workspace out of reusable worksheets."""
    if row.get("intake_for") is not None:
        raise HTTPException(403)
    return row


def read_sheet(db, uid, version=None):
    """Keep every item page and its revision in the same bound snapshot."""
    result = None
    items = []
    while True:
        page = ordinary(db.execute("SELECT api.preparation_read(%s,%s,500,%s)",
                                   (uid, version, len(items))).fetchone()[0])
        if result is None:
            result = page
        items.extend(page["items"])
        if len(page["items"]) < 500:
            break
    return {**result, "items": items}


def history(db, uid):
    """Expose revision and version metadata without private session or actor identifiers."""
    entries = []
    while True:
        page = db.execute("SELECT * FROM api.preparation_history(%s,NULL,500,%s)",
                          (uid, len(entries))).fetchall()
        for row, in page:
            entries.append(dict(action=row["action"], revision=row["revision"], at=row["created_at"],
                                note=row["reason"], version=row["details"].get("version_id"), rows=[]))
        if len(page) < 500:
            return entries


def preparation(row, items, events):
    """Build the same authorized library and worksheet summary at the same revision."""
    rows = []
    counts = {}
    dependencies = set()
    for service in items:
        if service["kind"] != "service" or service["state"] == "trash":
            continue
        extension = service["body"].get("extensions")
        document = extension.get("document") if isinstance(extension, dict) else None
        if not isinstance(document, dict):
            continue
        for kind in ("organization", "location"):
            link = document.get(kind)
            if isinstance(link, dict) and isinstance(link.get("item_version"), str):
                dependencies.add((service["key"] + "/" + kind, kind, link["item_version"]))
    for item in items:
        if item["state"] == "trash" or (item["key"], item["kind"], item["item_version"]) in dependencies:
            continue
        state = "ready" if item["state"] == "ready" else "source" if item["kind"] == "record" else "later"
        counts[state] = counts.get(state, 0) + 1
        rows.append(dict(row=len(rows) + 1, key=item["key"], item_id=item["item_id"], state=state,
                         name=item["body"].get("name", ""), version=item["item_version"],
                         kind=item["kind"], status=item["state"], body=item["body"]))
    return dict(id=row["preparation_id"], displayName=row["title"], source=row["title"],
                rev=row["revision"], version=row["latest_version"], trashed=bool(row["trashed_at"]),
                rows=rows, counts=counts, pending=False, history=events, proposals=[])


def documentary_guard(entry, prior):
    """Only permit deferral through general save. The review endpoint owns documentary claims."""
    previous = prior["body"].get("extensions") if prior else None
    current = entry.body.get("extensions")
    if not any(isinstance(ext, dict) and "document" in ext for ext in (current, previous)):
        return
    if (not prior or not isinstance(previous, dict) or not isinstance(current, dict)
            or "document" not in previous or entry.state != "partial" or entry.kind != "service"
            or entry.expected is None or any((entry.decisions, entry.proposal, entry.shared_revision))):
        raise HTTPException(422)
    if prior["state"] != "partial":
        raise HTTPException(409)
    changed = {key: value for key, value in previous.items() if key != "deferred"}
    if "deferred" in current:
        if type(current["deferred"]) is not bool:
            raise HTTPException(422)
        changed["deferred"] = current["deferred"]
    if {**prior["body"], "extensions": changed} != entry.body:
        raise HTTPException(422)


@dataclass(frozen=True)
class Worksheet:
    """Bind the session first, even for an HTML shell or an empty library."""

    target: Target

    def open(self, digest, uid=None):
        """Check direct access before rendering any operator page."""
        with self.target.editor(digest, "preparation_read", purpose="read") as (db, identity):
            if uid is None:
                return identity
            row = ordinary(db.execute("SELECT api.preparation_read(%s,NULL,1,0)", (uid,)).fetchone()[0])
            return row["title"]

    def library(self, digest, uid=None, version=None):
        """Read a library or one exact selection. A denial never becomes an empty sheet."""
        required = ("preparation_list", "preparation_read", "preparation_history", "adapter_baseline")
        with self.target.editor(digest, *required, purpose="read") as (db, _):
            preps = []
            if uid:
                selected = read_sheet(db, uid, version)
                preps.append(preparation(selected, selected["items"], history(db, uid)))
            else:
                if version:
                    raise HTTPException(422)
                for row, in db.execute("SELECT * FROM api.preparation_list(true)"):
                    if row.get("intake_for") is not None:
                        continue
                    items = [] if row["trashed_at"] else read_sheet(db, row["preparation_id"])["items"]
                    preps.append(preparation(row, items, []))
            can_purge = db.execute("SELECT * FROM api.adapter_baseline()").fetchone() == PURGE_BASELINE
        return dict(preps=preps, can_purge=can_purge, catalogs=[], inboxes=[], terms={}, actions={
            "source": "Solo fonte", "ready": "Pronte", "later": "Da lavorare"})

    def create(self, digest, command: NewPreparation):
        """Create a private revision zero. No catalogue or source is required."""
        with self.target.editor(digest, "preparation_create") as (db, _):
            uid = db.execute("SELECT api.preparation_create(%s,%s)",
                             (command.request_id, command.title)).fetchone()[0]
            return {"id": uid}

    def rename(self, digest, command: Rename):
        """Rename exactly the reviewed revision, including a retry after a lost response."""
        with self.target.editor(digest, "preparation_rename") as (db, _):
            args = command.id, command.request_id, command.rev, command.title, command.reason
            return {"rev": db.execute("SELECT api.preparation_rename(%s,%s,%s,%s,%s)", args).fetchone()[0]}

    def manage(self, digest, command: Manage):
        """Restore, trash or permanently retire the exact revision the operator confirmed."""
        with self.target.editor(digest, "preparation_trash", "adapter_baseline") as (db, _):
            remove = command.action == "trash"
            if command.action == "purge":
                if db.execute("SELECT * FROM api.adapter_baseline()").fetchone() != PURGE_BASELINE:
                    raise HTTPException(409)
                remove = None
            rev = db.execute("SELECT api.preparation_trash(%s,%s,%s,%s)",
                             (command.id, command.rev, remove, command.action)).fetchone()[0]
            return {"rev": rev}

    def freeze(self, digest, command: Freeze):
        """Record a private version without adopting or publishing anything."""
        with self.target.editor(digest, "preparation_read", "preparation_freeze") as (db, _):
            ordinary(db.execute("SELECT api.preparation_read(%s,NULL,1,0)", (command.id,)).fetchone()[0])
            version = db.execute("SELECT api.preparation_freeze(%s,%s,%s,'Versione privata')",
                                 (command.id, command.request_id, command.rev)).fetchone()[0]
            return {"version": version}

    def save(self, digest, command: Save):
        """Preserve omitted fields versus explicit nulls and reject direct manual services."""
        batch = []
        for entry in command.rows:
            if entry.kind == "service" and entry.expected is None and not (entry.proposal or entry.decisions):
                raise HTTPException(422)
            batch.append(entry.model_dump(mode="json", exclude_unset=True))
        with self.target.editor(digest, "preparation_read", "preparation_save") as (db, _):
            if any(row.kind == "service" or "extensions" in row.body for row in command.rows):
                items = {row["key"]: row for row in read_sheet(db, command.id)["items"]}
                for entry in command.rows:
                    documentary_guard(entry, items.get(entry.key))
            else:
                ordinary(db.execute("SELECT api.preparation_read(%s,NULL,1,0)", (command.id,)).fetchone()[0])
            return db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                              (command.id, command.request_id, Jsonb(batch), command.reason)).fetchone()[0]
