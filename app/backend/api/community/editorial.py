"""Offer the private queue and release desk only inside the verified Community audience."""

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
from starlette.concurrency import run_in_threadpool

from ..directory.catalogue import Selection
from ..directory.published import community_card
from .catalogue_actions import (
    Activate, Apply, Cancel, Candidate, CreateCatalogue, IntakeFreeze, Policy, Reinstate,
    Resolve, Review, Stage, Withdraw,
)
from .report_actions import (
    CorrectService, Decision, ManualService, PrepareReport, Relocate, ReviseListing, Route,
    report_detail, report_item, requires_sheet,
)
from .requests import command
from .unified import DESK, community


router = APIRouter()
EDIT = DESK + "/api/editorial"
ACTIONS = {
    "create": CreateCatalogue, "policy": Policy, "manual": ManualService,
    "prepare": PrepareReport, "decision": Decision, "correct": CorrectService, "route": Route, "relocate": Relocate,
    "intake-freeze": IntakeFreeze, "stage": Stage, "resolve": Resolve,
    "cancel": Cancel, "apply": Apply, "revise": ReviseListing, "candidate": Candidate,
    "review": Review, "activate": Activate, "withdraw": Withdraw, "reinstate": Reinstate,
}


def execute(target, digest, action):
    """Issue only one allowlisted operation with fresh identity and grants per transaction."""
    with target.editor(digest, *action.requires) as (db, identity):
        if isinstance(action, CorrectService) or (isinstance(action, Decision)
                                                  and action.decision in ("accept", "correction")):
            report = report_detail(db, action.catalogue_id, action.report_id)
            if requires_sheet(report, identity["actor_id"]):
                raise HTTPException(409)
            if isinstance(action, CorrectService):
                return action.perform(db, report)
        return action.perform(db)


@router.post(EDIT + "/{operation}")
async def change(request: Request, operation: str):
    """Handle a bounded command without accepting function names or caller-selected actors."""
    module = community(request)
    digest = module.digest(request, write=True)
    model = ACTIONS.get(operation)
    if not model:
        raise HTTPException(404)
    action = await command(request, model, 2**20)
    return await run_in_threadpool(execute, module.settings.target, digest, action)


def read(request, *functions, catalogue=None):
    """Bind the browser identity to this operation and one consistent read snapshot."""
    module = community(request)
    return module.settings.target.editor(module.digest(request), *functions, purpose="read", resource=catalogue)


@router.get(DESK + "/coda")
@router.get(DESK + "/cataloghi")
@router.get(DESK + "/ia")
def page(request: Request):
    """Do not reveal private catalogue names, queue links or capabilities before login."""
    module = community(request)
    section = {DESK + "/coda": "moderazione", DESK + "/ia": "ia", DESK + "/cataloghi": "cataloghi"}
    with read(request, "catalogues") as (db, identity):
        choices = [value for value, in db.execute("SELECT * FROM api.catalogues(false)")]
        return module.page(request, section[request.url.path], digest=module.digest(request),
                           editorial=True, admin=identity["role"] == "admin", choices=choices,
                           selected=request.query_params.get("catalogue_id", ""))


@router.get(EDIT + "/{cid}/overview")
def overview(request: Request, cid: UUID, offset: int = Query(0, ge=0)):
    """Distinguish current private work, public pointer and pending comparison tokens."""
    with read(request, "catalogue_overview", "release_history", "visitor_policy",
              "preparation_list") as (db, _):
        info = db.execute("SELECT api.catalogue_overview(%s)", (cid,)).fetchone()[0]
        releases = [row for row, in db.execute("SELECT * FROM api.release_history(%s,50,%s)", (cid, offset))]
        settings = db.execute("SELECT api.visitor_policy(%s)", (cid,)).fetchone()[0]
        policy = {key: settings[key] for key in ("revision", "enabled", "new_service", "general")}
        sheets = [dict(id=row["preparation_id"], title=row["title"], revision=row["revision"],
                       version=row["latest_version"], intake=bool(row["intake_for"]))
                  for row, in db.execute("SELECT * FROM api.preparation_list(false)")
                  if row["intake_for"] in (None, str(cid))]
        return dict(catalogue=info, releases=releases, policy=policy, sheets=sheets)


@router.get(EDIT + "/{cid}/snapshot")
def snapshot(request: Request, cid: UUID, mode: Literal["working", "preview", "history"] = "working",
             release: UUID | None = None, lang: str = Query("it", max_length=16)):
    """Keep approved but unactivated releases inside the private editor transaction."""
    if (mode == "working") != (release is None):
        raise HTTPException(422)
    required = ("catalogue_snapshot", "catalogue_rows", "catalogue_header", "catalogue_detail")
    with read(request, *required, catalogue=cid) as (db, _):
        token = db.execute("SELECT api.catalogue_snapshot(%s,%s,%s,NULL,NULL,%s)",
                           (cid, mode, release, lang)).fetchone()[0]
        view = Selection(db, token)
        rows = [community_card(row, site) for row in view.rows() for site in row["places"] or [None]]
        return dict(mode=mode, release_id=release, rows=rows)


@router.get(EDIT + "/{cid}/adoptions/{adoption}")
def comparison(request: Request, cid: UUID, adoption: UUID, offset: int = Query(0, ge=0)):
    """Read both changes and unresolved cases with the current comparison token."""
    with read(request, "adoption_preview", catalogue=cid) as (db, _):
        return db.execute("SELECT api.adoption_preview(%s,%s,100,%s)", (cid, adoption, offset)).fetchone()[0]


@router.get(EDIT + "/{cid}/releases/{release}")
def changes(request: Request, cid: UUID, release: UUID, previous: UUID | None = None,
            offset: int = Query(0, ge=0)):
    """Compare two exact releases of the same catalogue, including the first candidate."""
    with read(request, "release_compare", catalogue=cid) as (db, _):
        return [row for row, in db.execute("SELECT * FROM api.release_compare(%s,%s,%s,100,%s)",
                                           (cid, previous, release, offset))]


@router.get(EDIT + "/{cid}/history")
def history(request: Request, cid: UUID, before: int | None = None):
    """Retain the decision trail including the exact withdrawals available to a moderator."""
    with read(request, "catalogue_history", catalogue=cid) as (db, _):
        return [row for row, in db.execute("SELECT * FROM api.catalogue_history(%s,%s)", (cid, before))]


@router.get(EDIT + "/{cid}/inbox")
def inbox(request: Request, cid: UUID, scope: Literal["all", "general", "territory"] = "all",
          territory: UUID | None = None, offset: int = Query(0, ge=0)):
    """List each visible report once or restrict the queue to one active assignment."""
    if (scope == "territory") != (territory is not None):
        raise HTTPException(422)
    with read(request, "report_inbox", catalogue=cid) as (db, _):
        return [row for row, in db.execute("SELECT * FROM api.report_inbox(%s,false,%s,%s,100,%s)",
                                           (cid, territory, scope == "all", offset))]


@router.get(EDIT + "/{cid}/inbox/{report}")
def detail(request: Request, cid: UUID, report: UUID):
    """Return original evidence and target changes without private contact data."""
    with read(request, "report_detail", catalogue=cid) as (db, identity):
        data = report_detail(db, cid, report)
        data["requires_preparation"] = requires_sheet(data, identity["actor_id"])
    for event in data["history"]:
        if event["action"] == "prepare":
            event.pop("details", None)
    return data


@router.get(EDIT + "/{cid}/inbox/{report}/contact")
def contact(request: Request, cid: UUID, report: UUID):
    """Request contact only on explicit inspection under current evidence rights."""
    module = community(request)
    data = module.reports.detail(module.digest(request), cid, report, contact=True)
    return dict(contact=data["contact"])


@router.get(EDIT + "/{cid}/inbox/{report}/item")
def reviewed_item(request: Request, cid: UUID, report: UUID):
    """Bind the editable head to the authorized incoming report and its protected preparation."""
    with read(request, "report_detail", "catalogue_overview", "preparation_read") as (db, _):
        report_data = report_detail(db, cid, report)
        if report_data["kind"] != "new_service":
            raise HTTPException(404)
        pid, item_id = report_item(db, cid, report_data)
        offset = 0
        while True:
            result = db.execute("SELECT api.preparation_read(%s,NULL,500,%s)", (pid, offset)).fetchone()[0]
            for item in result["items"]:
                if item["item_id"] == item_id and item["key"] == str(report):
                    return dict(version=item["item_version"], body=item["body"], state=item["state"],
                                revision=result["revision"], preparation_id=pid)
            if len(result["items"]) < 500:
                raise HTTPException(404)
            offset += 500
