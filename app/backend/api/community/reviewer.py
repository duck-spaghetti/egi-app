"""Bind the EGI reviewer to private evidence and the existing Community inbox."""

from hashlib import sha256
import json
from os import getenv
from pathlib import Path
from secrets import token_urlsafe
from time import monotonic
from typing import Annotated, Literal
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Request
from psycopg.errors import InsufficientPrivilege, SerializationFailure
from psycopg.types.json import Jsonb
from pydantic import Field, StringConstraints, model_validator
from starlette.concurrency import run_in_threadpool

from .desk import change
from .document_review import record_for
from .requests import command
from .tools.routes import common_offer, original_values
from .unified import DESK, community
from .worksheet import Command, read_sheet

router = APIRouter()
QUEUE = DESK + "/api/reviewer"
Kind = Literal["preparation", "catalogue"]
Text = Annotated[str, Field(min_length=1, max_length=4000)]
PREPARATION = ("preparation_read", "preparation_history", "preparation_inputs")
CATALOGUE = (*PREPARATION, "catalogue_snapshot", "catalogue_detail", "catalogue_lineage")
CATALOGUE_TEXT = frozenset({"name", "description", "eligibility", "application_process", "fees", "website"})
PREPARATION_TEXT = frozenset({"name", "description", "access", "offer"})


class Citation(Command):
    """Refer to a column and exact passage from an authorized retained row."""

    record: Annotated[str, Field(min_length=1, max_length=250)]
    column: Annotated[str, Field(min_length=1, max_length=250)]
    quote: Annotated[str, StringConstraints(strip_whitespace=False, min_length=1, max_length=4000)]


class Finding(Command):
    """A documentary alert or a proposed change to one explicitly named field."""

    kind: Literal["correction", "alert"]
    field: Annotated[str, Field(min_length=1, max_length=120)]
    before: Annotated[str, StringConstraints(strip_whitespace=False, max_length=4000)] | None = None
    after: Text | None = None
    reason: Text
    citations: list[Citation] = Field(min_length=1, max_length=8)

    @model_validator(mode="after")
    def valid_finding(self):
        if (self.kind == "correction") != (self.after is not None) or self.kind == "correction" and self.before == self.after:
            raise ValueError("invalid_review_finding")
        return self


class Deposit(Command):
    """Write one idempotent queue report against one exact audited card."""

    kind: Kind
    scope: UUID
    item: UUID
    version: UUID
    request_id: UUID
    model: Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9][a-zA-Z0-9 ._+/:-]*$")] | None = None
    findings: list[Finding] = Field(min_length=1, max_length=50)


class AgentScope(Command):
    """Issue a short-lived review capability for explicit cards only."""

    kind: Kind
    scope: UUID
    items: set[UUID] = Field(min_length=1, max_length=50)


class ReviewDecision(Command):
    """A separate human decision in the authorized Community queue."""

    kind: Kind
    scope: UUID
    report: UUID
    entry: UUID
    revision: int = Field(ge=0, strict=True)
    decision: Literal["apply", "defer", "dismiss", "resume"]
    request_id: UUID
    reason: Text


def exact_item(db, scope, item, version=None):
    """Resolve the current service, or its exact independently authorized history."""
    work = read_sheet(db, scope)
    head = next((row for row in work["items"] if row["item_id"] == str(item) and row["kind"] == "service"
                 and row["state"] != "trash"), None)
    if not head:
        raise HTTPException(404)
    if version is None or head["item_version"] == str(version):
        return head
    for offset in range(0, 100000, 100):
        page = db.execute("SELECT * FROM api.preparation_history(%s,%s,100,%s)", (scope, item, offset)).fetchall()
        for row, in page:
            if row["item_version"] == str(version) and row["state"] != "trash":
                return {**head, **row}
        if len(page) < 100:
            break
    raise HTTPException(404)


def preparation_sources(db, scope, item):
    """Recover the same verified original used by the documentary review."""
    ext = item["body"].get("extensions", {})
    doc = ext.get("document")
    # Free-form source passages can contain a withheld address outside the address column.
    if not isinstance(doc, dict) or doc.get("protected"):
        return []
    try:
        with db.transaction():
            record = record_for(db, scope, UUID(item["item_id"]), doc)
            values = original_values(db, scope, record, doc, {})
    except InsufficientPrivilege:
        return []
    except HTTPException as error:
        if error.status_code not in (403, 404, 409):
            raise
        return []
    return [{**{key: doc[key] for key in ("record", "acquisition_id", "run_id", "ordinal")},
             "values": values}]


def catalogue_context(db, scope, item, version=None):
    """Read the exact working listing and only those source pins the caller can see."""
    snapshot = db.execute("SELECT api.catalogue_snapshot(%s,'working',NULL,NULL,NULL,NULL)", (scope,)).fetchone()[0]
    card = db.execute("SELECT api.catalogue_detail(%s,%s,%s)", (Jsonb(snapshot), item, version)).fetchone()[0]
    lineage = db.execute("SELECT api.catalogue_lineage(%s,%s,%s)",
                         (Jsonb(snapshot), item, card["version"])).fetchone()[0]
    pins = {(pin["preparation_id"], pin["item_id"], pin["item_version"]) for pin in lineage["support"]}
    pins.update((pin["preparation_id"], pin["item_id"], pin["item_version"])
                for choice in lineage["choices"] for pin in choice.get("inputs", []))
    sources, body = {}, None
    for prep, member, pin in sorted(pins):
        try:
            with db.transaction():
                source = exact_item(db, UUID(prep), UUID(member), UUID(pin))
                for original in preparation_sources(db, UUID(prep), source):
                    sources[original["record"]] = original
                if source.get("revision_id") == lineage["revision_id"]:
                    body = source["body"]
        except (HTTPException, InsufficientPrivilege):
            continue
    public_sources = []
    release = None
    try:
        with db.transaction():
            public = db.execute("SELECT api.catalogue_snapshot(%s,'public')", (scope,)).fetchone()[0]
            release = public["release_id"]
            released = db.execute("SELECT api.catalogue_detail(%s,%s)",
                                  (Jsonb(public), item)).fetchone()[0]
            public_sources = [{"record": "catalogue:" + released["version"],
                               "values": {key: value for key, value in released.items() if isinstance(value, str)}}]
    except (InsufficientPrivilege, SerializationFailure):
        pass
    return {"card": card, "body": body, "version": card["version"], "sources": list(sources.values()), "public_sources": public_sources, "release": release,
            "lineage": lineage, "limits": [] if sources else ["Nessun originale accessibile per questa versione."]}


def target_context(db, kind, scope, item, version=None):
    if kind == "catalogue":
        return catalogue_context(db, scope, item, version)
    row = exact_item(db, scope, item, version)
    sources = preparation_sources(db, scope, row)
    body = row["body"]
    return {"card": body, "row": row, "body": body.get("extensions", {}).get("worksheet", {}),
            "version": row["item_version"], "sources": sources,
            "limits": [] if sources else ["Nessun originale consultabile tramite la scheda."]}


def verify_finding(context, finding, kind):
    """Validate exact quotations and a literal correction supported by a cited value."""
    # Catalogue moderators do not necessarily have access to supporting preparations.
    evidence = context["public_sources"] if kind == "catalogue" else context["sources"]
    source = {record["record"]: record["values"] for record in evidence}
    literals = []
    for citation in finding.citations:
        known = source.get(citation.record, {}).get(citation.column)
        if known is None or citation.quote not in str(known):
            raise HTTPException(409)
        literals.append(citation.quote)
    if kind == "catalogue" and finding.field not in CATALOGUE_TEXT:
        raise HTTPException(422)
    if finding.kind != "correction":
        if finding.before is not None:
            raise HTTPException(422)
        return
    body = context["body"]
    allowed = CATALOGUE_TEXT if kind == "catalogue" else PREPARATION_TEXT
    if not isinstance(body, dict) or finding.field not in allowed:
        raise HTTPException(422)
    if body.get(finding.field) != finding.before or not any(value.strip() == finding.after for value in literals):
        raise HTTPException(409)
    if kind == "preparation":
        row = context["row"]
        if row["state"] != "partial" and finding.field not in {"name", "description", "access"}:
            raise HTTPException(422)


def agent_identity(request, kind, scope, item):
    """Use a capability restricted to reads and deposits, bound to a live operator session."""
    scheme, _, token = request.headers.get("authorization", "").partition(" ")
    if scheme.lower() != "bearer" or not 1 <= len(token) <= 100 or not token.isascii():
        raise HTTPException(401)
    grants = getattr(request.app.state, "reviewer_grants", {})
    grant = grants.get(sha256(token.encode()).digest())
    if not grant or grant[0] <= monotonic():
        raise HTTPException(401)
    _, digest, allowed = grant
    if kind != allowed.kind or scope != allowed.scope or item not in allowed.items:
        raise HTTPException(403)
    return digest


@router.post(QUEUE + "/session")
async def agent_session(request: Request):
    """Exchange a verified local session proof for narrowly scoped review access."""
    module = community(request)
    digest = module.digest(request, write=True)
    scope = await command(request, AgentScope)

    def authorize():
        function = "catalogue_overview" if scope.kind == "catalogue" else "preparation_read"
        with module.settings.target.editor(digest, function, purpose="read") as (db, _):
            if scope.kind == "catalogue":
                db.execute("SELECT api.catalogue_overview(%s)", (scope.scope,)).fetchone()
            else:
                db.execute("SELECT api.preparation_read(%s,NULL,1,0)", (scope.scope,)).fetchone()

    await run_in_threadpool(authorize)
    grants = getattr(request.app.state, "reviewer_grants", {})
    now = monotonic()
    grants = {key: grant for key, grant in grants.items() if grant[0] > now}
    if len(grants) >= 64:
        raise HTTPException(429)
    token = token_urlsafe(32)
    grants[sha256(token.encode()).digest()] = (now + 3600, digest, scope)
    request.app.state.reviewer_grants = grants
    return {"token": token, "expires_in": 3600}


@router.get("/api/agent/context")
def context(request: Request, kind: Kind, scope: UUID, item: UUID, version: UUID | None = None):
    """Return one authorized card and its available retained source values."""
    module = community(request)
    digest = agent_identity(request, kind, scope, item)
    with module.settings.target.editor(digest, *(CATALOGUE if kind == "catalogue" else PREPARATION),
                                       purpose="read") as (db, _):
        return target_context(db, kind, scope, item, version)


@router.post("/api/agent/findings")
async def deposit(request: Request):
    """Submit authorized, source-checked evidence. This route cannot apply a change."""
    target = community(request).settings.target

    def submit(digest, options):
        catalogue = None
        if options.kind == "catalogue":
            with target.editor(digest, *CATALOGUE, purpose="read") as (db, _):
                catalogue = catalogue_context(db, options.scope, options.item, options.version)
        with target.editor(digest, *PREPARATION, "report_submit") as (db, _):
            current = catalogue or target_context(db, options.kind, options.scope, options.item, options.version)
            entries = []
            for finding in options.findings:
                verify_finding(current, finding, options.kind)
                entry = finding.model_dump(mode="json")
                if options.model:
                    entry["model"] = options.model
                if options.kind == "catalogue":
                    entry["reason"] = "Verifica il campo indicato e il riscontro del catalogo pubblicato."
                entries.append({"reviewer": "egi-review", "item": str(options.item), "name": current["card"]["name"],
                                **entry})
            kind = "listing" if options.kind == "catalogue" else "preparation"
            report = db.execute("SELECT api.report_submit(%s,%s,%s,%s,%s)",
                                (options.scope, options.request_id, kind, Jsonb(entries), options.version)).fetchone()[0]
            return {"report_id": report, "request_id": options.request_id, "scope": options.scope}

    options = await command(request, Deposit, 2**20)
    digest = agent_identity(request, options.kind, options.scope, options.item)
    return await run_in_threadpool(submit, digest, options)


@router.get(QUEUE + "/scopes")
def scopes(request: Request):
    """Offer both target types without exposing any preparation the user cannot edit."""
    module = community(request)
    with module.settings.target.editor(module.digest(request), "catalogues", "preparation_list", "report_inbox",
                                       purpose="read") as (db, _):
        choices = []
        for kind, sql in (("catalogue", "SELECT * FROM api.catalogues(false)"),
                          ("preparation", "SELECT * FROM api.preparation_list(false)")):
            for row, in db.execute(sql).fetchall():
                if row.get("intake_for"):
                    continue
                scope = row[kind + "_id"]
                try:
                    with db.transaction():
                        db.execute("SELECT * FROM api.report_inbox(%s,%s,NULL,true,1,0)",
                                   (scope, kind == "preparation")).fetchall()
                except InsufficientPrivilege:
                    continue
                choices.append({"kind": kind, "id": scope, "title": row["title"]})
        return choices


def reviewer_detail(db, scope, report):
    data = db.execute("SELECT api.report_detail(%s,%s)", (scope, report)).fetchone()[0]
    if not data["entries"] or any(entry["body"].get("reviewer") != "egi-review" for entry in data["entries"]):
        raise HTTPException(404)
    return data


def legacy_model(report_id):
    """Read operator-verified provenance for receipts predating the model field."""
    registry = getenv("EGI_REVIEWER_ATTRIBUTION")
    if not registry:
        return None
    try:
        table = json.loads(Path(registry).read_text(encoding="utf-8"))
        model = table.get(str(report_id))
    except (OSError, ValueError, AttributeError):
        return None
    return model if isinstance(model, str) and 0 < len(model) <= 80 else None


def finding_from(entry):
    return Finding.model_validate({key: value for key, value in entry["body"].items()
                                   if key not in {"reviewer", "item", "name", "model"}})


@router.get(QUEUE + "/{kind}/{scope}")
def inbox(request: Request, kind: Kind, scope: UUID):
    """Read private reviewer findings through the appropriate native inbox."""
    module = community(request)
    with module.settings.target.editor(module.digest(request), "report_inbox", "report_detail", purpose="read") as (db, _):
        reports = []
        for offset in range(0, 100000, 100):
            page = db.execute("SELECT * FROM api.report_inbox(%s,%s,NULL,true,100,%s)",
                              (scope, kind == "preparation", offset)).fetchall()
            for row, in page:
                if row["kind"] != ("preparation" if kind == "preparation" else "listing"):
                    continue
                try:
                    data = reviewer_detail(db, scope, row["report_id"])
                    entries = data["entries"]
                    reports.append({**row, "item": data["item_id"] if kind == "preparation" else data["listing_id"],
                                    "name": entries[0]["body"]["name"],
                                    "findings": [{"id": entry["entry_id"], "state": entry["state"],
                                                  "kind": entry["body"]["kind"], "field": entry["body"]["field"]}
                                                 for entry in entries]})
                except HTTPException as error:
                    if error.status_code != 404:
                        raise
            if len(page) < 100:
                break
        return reports


@router.get(QUEUE + "/{kind}/{scope}/{report}")
def detail(request: Request, kind: Kind, scope: UUID, report: UUID):
    """Recheck open corrections against the live target and currently visible source evidence."""
    module = community(request)
    required = CATALOGUE if kind == "catalogue" else PREPARATION
    with module.settings.target.editor(module.digest(request), "report_detail", *required, purpose="read") as (db, _):
        data = reviewer_detail(db, scope, report)
        if data["kind"] != ("preparation" if kind == "preparation" else "listing"):
            raise HTTPException(404)
        item = UUID(data["item_id"] if kind == "preparation" else data["listing_id"])
        try:
            with db.transaction():
                current = target_context(db, kind, scope, item)
        except (HTTPException, InsufficientPrivilege):
            current = None
        for entry in data["entries"]:
            if entry["state"] != "open" or entry["body"]["kind"] != "correction":
                continue
            try:
                if current is None:
                    raise HTTPException(409)
                verify_finding(current, finding_from(entry), kind)
            except HTTPException:
                entry["stale"] = True
        attributed_model = legacy_model(report)
        for entry in data["entries"]:
            entry["model"] = entry["body"].get("model") or attributed_model
        data["card"] = current["card"] if current and kind == "catalogue" else None
        data["worksheet"] = None
        if current and kind == "preparation":
            row = current["row"]
            data["worksheet"] = {"item_id": row["item_id"], "version": row["item_version"],
                                 "name": row["body"]["name"], "body": row["body"],
                                 "rule": common_offer(db, scope)}
        return data


def apply_value(db, scope, report, finding, request_id, reason, catalogue=None):
    """Validate the live value and source before writing a human-approved change."""
    kind = "preparation" if report["preparation_id"] else "catalogue"
    item = UUID(report["item_id"] if kind == "preparation" else report["listing_id"])
    current = catalogue or target_context(db, kind, scope, item)
    verify_finding(current, finding, kind)
    field = finding.field
    if kind == "catalogue":
        live = db.execute("SELECT api.catalogue_overview(%s)->>'active_release'", (scope,)).fetchone()[0]
        if live != current["release"]:
            raise HTTPException(409)
        body = current["body"]
        body[field] = finding.after
        result = db.execute("SELECT api.revise_listing(%s,%s,%s,%s,%s,%s)",
                            (scope, item, current["version"], Jsonb(body), Jsonb({}), reason)).fetchone()[0]
        return result["listing_version"]
    row, values = current["row"], current["body"]
    values[field] = finding.after
    body = row["body"]
    ext = body["extensions"]
    ext.get("worksheet_tool_origins", {}).pop(field, None)
    if field == "name" or row["state"] == "ready" and field in {"description", "access"}:
        body["application_process" if field == "access" else field] = finding.after
    row = {"key": row["key"], "expected": row["item_version"], "state": row["state"], "kind": "service", "body": body}
    result = db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                        (scope, request_id, Jsonb([row]), reason)).fetchone()[0]
    return result["items"][0]["item_version"]


@router.post(QUEUE + "/decision")
async def decision(request: Request):
    """Commit a correction and its moderation event together under a human session."""
    target = community(request).settings.target

    def decide(digest, options):
        catalogue = None
        if options.kind == "catalogue" and options.decision == "apply":
            with target.editor(digest, "report_detail", *CATALOGUE, purpose="read") as (db, _):
                report = reviewer_detail(db, options.scope, options.report)
                if report["kind"] != "listing":
                    raise HTTPException(404)
                try:
                    with db.transaction():
                        catalogue = catalogue_context(db, options.scope, UUID(report["listing_id"]))
                except (InsufficientPrivilege, HTTPException, SerializationFailure):
                    pass
        required = ("report_detail", "report_action", "preparation_save", "revise_listing", "catalogue_overview",
                    *PREPARATION)
        with target.editor(digest, *required) as (db, _):
            report = reviewer_detail(db, options.scope, options.report)
            if report["kind"] != ("preparation" if options.kind == "preparation" else "listing"):
                raise HTTPException(404)
            entry = next((entry for entry in report["entries"] if entry["entry_id"] == str(options.entry)), None)
            if not entry:
                raise HTTPException(404)
            marker = f" [EGI {options.request_id}]"
            previous = next((event for event in report["history"] if event["entry_id"] == str(options.entry)
                             and event["reason"].endswith(marker)), None)
            if previous:
                expected_action = "resolve" if options.decision == "apply" else options.decision
                if previous["action"] != expected_action or previous["reason"] != options.reason + marker:
                    raise HTTPException(409)
                return {"revision": report["revision"], "status": "registered"}
            if report["revision"] != options.revision:
                raise HTTPException(409)
            reason = options.reason + marker
            action, revision = options.decision, options.revision
            if action == "apply":
                finding = finding_from(entry)
                if finding.kind != "correction" or entry["state"] != "open":
                    raise HTTPException(422)
                try:
                    if options.kind == "catalogue" and catalogue is None:
                        raise HTTPException(409)
                    with db.transaction():
                        version = apply_value(db, options.scope, report, finding,
                                              uuid5(options.request_id, "correction"), reason, catalogue)
                except (HTTPException, InsufficientPrivilege, SerializationFailure) as error:
                    if isinstance(error, HTTPException) and error.status_code not in (403, 404, 409, 422):
                        raise
                    return {"revision": revision, "status": "stale"}
                revision = db.execute("SELECT api.report_action(%s,%s,%s,%s,'correction',%s,%s)",
                                      (options.scope, options.report, options.entry, revision, options.reason, version)).fetchone()[0]
                action = "resolve"
            revision = db.execute("SELECT api.report_action(%s,%s,%s,%s,%s,%s)",
                                  (options.scope, options.report, options.entry, revision, action, reason)).fetchone()[0]
            return {"revision": revision, "status": "registered"}

    return await change(request, ReviewDecision, decide)
