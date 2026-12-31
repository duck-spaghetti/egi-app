"""Authorize tool previews, local jobs and private worksheet updates."""

from contextlib import contextmanager
from typing import Annotated, Literal
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Request
from pydantic import Field
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from ...preview.taxonomy import public_vocabulary
from ..desk import API, change
from ..document_mapping import address_parts
from ..document_review import prior_body, record_for
from ..document_rows import ALIAS, MAX_ROWS
from ..unified import community
from ..worksheet import Command, ordinary, read_sheet
from .geocoder import Job, locate
from .information import OFFERINGS, declarations, existing_codes
from .wand import FIELDS, address_of, course_levels, propose

router = APIRouter(prefix=API + "/tools")


class Row(Command):
    """Select one exact worksheet item revision."""

    item: UUID
    version: UUID


class Selection(Command):
    """Bound the selected rows and retain their order from the operator."""

    id: UUID
    rows: list[Row] = Field(min_length=1, max_length=200)


OfferLabel = Annotated[str, Field(min_length=1, max_length=120, pattern=r"^[^;\x00-\x1f]+$")]


class CommonOffer(Command):
    """Propose one common service offering in the current preparation."""

    id: UUID
    revision: int = Field(strict=True, ge=0)
    offer: Annotated[str, Field(min_length=1, max_length=120)] | None


class SaveCommonOffer(CommonOffer):
    """Require the operator's confirmed preview and retry key."""

    request_id: UUID
    inherited: int = Field(strict=True, ge=0)


class CardOffers(Row):
    """Keep row additions and the exception tied to the exact common rule."""

    id: UUID
    request_id: UUID
    rule: UUID | None
    excluded: bool
    additions: list[OfferLabel] = Field(max_length=20)


class Information(Selection):
    """Read a selected worksheet scope for a single question family."""

    rows: list[Row] = Field(min_length=1, max_length=MAX_ROWS)
    field: Literal["prestations"] = "prestations"


class InformationChoice(Command):
    """Approve one declared offering, or opt in to an explicit extension."""

    item: UUID
    code: Annotated[str, Field(min_length=1, max_length=120)]
    extend: bool = False


class ApplyInformation(Information):
    """Confirm the exact reviewed additions against the sampled row heads."""

    request_id: UUID
    rule: UUID | None
    choices: list[InformationChoice] = Field(min_length=1, max_length=MAX_ROWS * 20)


class DiscardJob(Command):
    """Discard one job from its owner's preparation queue."""

    id: UUID
    job_id: UUID


DayDash = Literal["list", "range"]


class Wand(Selection):
    """Select a working field or a literal original column."""

    view: Literal["working", "original"]
    column: Annotated[str, Field(min_length=1, max_length=250)]
    day_dash: DayDash | None = None
    row_day_dashes: dict[UUID, DayDash] = Field(default_factory=dict, max_length=200)


class ApplyWand(Wand):
    """Apply selected proposals with the operator's single request identity."""

    request_id: UUID
    remember_day_dash: bool = False


class Start(Selection):
    """Deduplicate a background request from its explicit confirmation."""

    request_id: UUID


class ApplyGeo(Selection):
    """Approve results from one specific job for the selected revisions."""

    job_id: UUID
    request_id: UUID
    choices: dict[UUID, Annotated[int, Field(ge=0, le=9)]] = Field(default_factory=dict, max_length=200)


class ChooseGeo(Row):
    """Choose one server-listed alternative for the exact result row."""

    id: UUID
    job_id: UUID
    choice: int = Field(ge=0, le=9)


class HistoryRow(Row):
    """Restore a historic working state of the same stable item."""

    restore: UUID


class RestoreWorking(Command):
    """Group a reversible working edit under one versioned write."""

    id: UUID
    request_id: UUID
    operation: Literal["undo", "redo"]
    rows: list[HistoryRow] = Field(min_length=1, max_length=1000)


@contextmanager
def sheet(target, digest, uid, *capabilities, write=False):
    """Verify the current actor and private ordinary worksheet."""
    with target.editor(digest, "preparation_read", *capabilities, purpose="write" if write else "read") as (db, identity):
        ordinary(db.execute("SELECT api.preparation_read(%s,NULL,1,0)", (uid,)).fetchone()[0])
        yield db, identity["actor_id"]


def selected(db, options):
    """Resolve actual server heads and reject trash, duplicates and stale revisions."""
    items = {str(item["item_id"]): item for item in read_sheet(db, options.id)["items"]}
    if len({row.item for row in options.rows}) != len(options.rows):
        raise HTTPException(422)
    result = []
    for ref in options.rows:
        item = items.get(str(ref.item))
        if not item or item["item_version"] != str(ref.version) or item["state"] == "trash":
            raise HTTPException(409)
        ext = item["body"].get("extensions", {})
        if item["kind"] != "service" or not isinstance(ext.get("document"), dict) or not isinstance(ext.get("worksheet"), dict):
            raise HTTPException(422)
        result.append((ref, item, ext))
    return result


def entry(item):
    """Keep the original documentary state and exact optimistic precondition."""
    return dict(key=item["key"], expected=item["item_version"], kind="service",
                state=item["state"], body=item["body"])


def commit(db, options, items, reason):
    """Write all approved worksheet changes as one revision."""
    if not items:
        raise HTTPException(422)
    return db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                      (options.id, options.request_id, Jsonb(items), reason)).fetchone()[0]

def original_values(db, uid, record, document, headers):
    """Pair an indexed CSV record with its exact header, or return the JSON object."""
    values = record["record"]["literal"]
    if isinstance(values, dict):
        return values
    if isinstance(values, list):
        run = UUID(document["run_id"])
        if run not in headers:
            first = db.execute("SELECT api.preparation_inputs(%s,%s,1,0)", (uid, run)).fetchone()[0]["records"]
            headers[run] = first[0]["record"]["literal"] if first and first[0]["key"].endswith("/header") else []
        return dict(zip(headers[run], values))
    return {}


def source_cell(db, uid, record, document, column, headers):
    """Read an exact original value from the indexed CSV or JSON record."""
    value = original_values(db, uid, record, document, headers).get(column)
    return "" if value is None else str(value)


def latest_rule(db, uid, code):
    """Read the preparation's most recent explicit rule for this tool."""
    for offset in range(0, 100000, 100):
        runs = db.execute("SELECT api.preparation_inputs(%s,NULL,100,%s)", (uid, offset)).fetchone()[0]["runs"]
        for run in runs:
            if run["code"] == code:
                return run
        if len(runs) < 100:
            return None
    return None


def saved_day_dash(db, uid):
    """Return the last explicit interpretation selected for this preparation."""
    rule = latest_rule(db, uid, "community-wand-hours")
    return rule["parameters"].get("day_dash") if rule else None


def offering_terms():
    """Expose the same enabled offers and need labels used by the local Map taxonomy."""
    vocabulary = public_vocabulary()
    needs = {entry["slug"]: entry["label"] for entry in vocabulary["needs"]}
    return [{**offer, "category": needs[offer["need"]]} for offer in vocabulary["offers"]]


def common_offer(db, uid):
    """Read both current answers and labels saved by the initial interview."""
    rule = latest_rule(db, uid, "community-common-offer")
    if not rule:
        return None
    data = rule["parameters"]
    term = data.get("offer")
    if "offer" not in data:
        term = next((entry["code"] for entry in offering_terms()
                     if entry["label"].casefold() == (data["label"] or "").casefold()), None)
    category = next((entry["category"] for entry in offering_terms() if entry["code"] == term), None)
    return {"id": rule["run_id"], "label": data.get("label"), "offer": term, "category": category}


@router.get("/{uid}/interview")
def interview(request: Request, uid: UUID):
    """Read the preparation answer and the choices available in this interview."""
    module = community(request)
    with sheet(module.settings.target, module.digest(request), uid, "preparation_inputs") as (db, _):
        return {"rule": common_offer(db, uid), "offers": offering_terms()}


def plan_common_offer(db, options):
    """Count eligible imported cards, preserving exceptions for the same answer."""
    work = read_sheet(db, options.id)
    if work["current_revision"] != options.revision:
        raise HTTPException(409)
    term = next((entry for entry in offering_terms() if entry["code"] == options.offer), None)
    if options.offer is not None and term is None:
        raise HTTPException(422)
    rule = common_offer(db, options.id)
    same = rule and options.offer == rule["offer"] and bool(term) == bool(rule["label"])
    rows = [item["body"].get("extensions", {}) for item in work["items"]
            if item["kind"] == "service" and item["state"] != "trash"]
    documentary = [ext for ext in rows if isinstance(ext.get("document"), dict)]
    excluded = sum(1 for ext in documentary if same and ext.get("worksheet_prestations", {}).get("excluded_rule") == rule["id"])
    inherited = len(documentary) - excluded if term else 0
    return {"label": term["label"] if term else None, "inherited": inherited,
            "total": len(documentary), "rule": rule, "same": same}


@router.post("/interview/preview")
async def interview_preview(request: Request):
    """Show the exact impact before a common offering is recorded."""
    target = community(request).settings.target

    def preview(digest, options):
        """Read the working selection without saving a rule."""
        with sheet(target, digest, options.id, "preparation_inputs") as (db, _):
            return plan_common_offer(db, options)

    return await change(request, CommonOffer, preview)


@router.post("/interview/apply")
async def interview_apply(request: Request):
    """Record the common offering once, without rewriting the imported card bodies."""
    target = community(request).settings.target

    def apply(digest, options):
        """Recheck the previewed count before storing the preparation rule."""
        with sheet(target, digest, options.id, "preparation_inputs", "preparation_run", write=True) as (db, _):
            plan = plan_common_offer(db, options)
            if plan["inherited"] != options.inherited or not plan["total"]:
                raise HTTPException(409)
            rule = plan["rule"]
            if plan["same"]:
                return {"revision": options.revision, "rule": rule}
            saved = db.execute("SELECT api.preparation_run(%s,%s,%s,%s,%s,%s)",
                               (options.id, options.request_id, "community-common-offer", "1",
                                Jsonb({"field": "prestations"}), Jsonb({"offer": options.offer, "label": plan["label"]}))).fetchone()[0]
            return {"revision": saved["revision"], "rule": {"id": saved["run_id"], "label": plan["label"], "offer": options.offer}}

    return await change(request, SaveCommonOffer, apply)


@router.post("/interview/card")
async def interview_card(request: Request):
    """Save only the working row's offering additions and common-rule exception."""
    target = community(request).settings.target

    def apply(digest, options):
        """Protect the exact worksheet head and keep the original offer intact."""
        with sheet(target, digest, options.id, "preparation_inputs", "preparation_save", write=True) as (db, _):
            rule = common_offer(db, options.id)
            if (rule and rule["id"] or None) != (str(options.rule) if options.rule else None):
                raise HTTPException(409)
            selection = Selection(id=options.id, rows=[Row(item=options.item, version=options.version)])
            _, item, ext = selected(db, selection)[0]
            additions = {value.casefold(): value for value in options.additions}
            common = rule and rule["label"]
            if len(additions) != len(options.additions) or (common or "").casefold() in additions:
                raise HTTPException(422)
            offers = ext.setdefault("worksheet_prestations", {})
            offers.update(excluded_rule=rule["id"] if common and options.excluded else None,
                          additions=list(additions.values()))
            if "evidence" in offers:
                offers["evidence"] = {label: evidence for label, evidence in offers["evidence"].items()
                                      if label.casefold() in additions}
            return commit(db, options, [entry(item)], "Prestazioni · Scelte della scheda")

    return await change(request, CardOffers, apply)


def information_sources(db, uid, items):
    """Read authorized source pages once and verify each record belongs to its row."""
    pages = {}
    headers = {}
    size = 40
    for ref, item, ext in items:
        document = ext["document"]
        run = UUID(document["run_id"])
        ordinal = document["ordinal"]
        if type(ordinal) is not int or not 0 <= ordinal <= MAX_ROWS:
            raise HTTPException(403)
        offset, index = divmod(ordinal, size)
        page = (run, offset)
        if page not in pages:
            pages[page] = db.execute("SELECT api.preparation_inputs(%s,%s,%s,%s)",
                                     (uid, run, size, offset * size)).fetchone()[0]["records"]
        records = pages[page]
        if not offset and records and records[0]["key"].endswith("/header"):
            headers[run] = records[0]["record"]["literal"]
        record = records[index] if index < len(records) else None
        if (not record or record["key"] != document["record"] or record["key"] != item["key"]
                or record["locator"]["acquisition_id"] != document["acquisition_id"]
                or not (record.get("proposal") or {}).get("selected_version")):
            raise HTTPException(403)
        yield ref, item, ext, original_values(db, uid, record, document, headers)


def information_rows(db, options, rule):
    """Read only source columns implicated in the offering decision."""
    result = []
    for ref, item, ext, raw in information_sources(db, options.id, selected(db, options)):
        document = ext["document"]
        sources = []
        mapping = ext.get("worksheet_mapping", {}).get("associations") or document.get("associations", {})
        for field in ("name", "offer", "hours", "description", "organization", "access"):
            columns = [link["column"] for link in mapping.get(field, [])]
            if column := document.get("columns", {}).get(field):
                columns.append(column)
            columns.extend(name for name in raw if name.strip().casefold() in ALIAS[field])
            sources.extend((column, str(raw[column])) for column in dict.fromkeys(columns) if raw.get(column))
        found = declarations(sources)
        choices = ext.get("worksheet_prestations", {})
        labels = [*choices.get("additions", []),
                  *(value.get("label") or value.get("code", "") for value in item["body"].get("prestations", []))]
        existing = existing_codes(labels)
        inherited = rule and rule["label"] and (rule.get("offer") or next(iter(existing_codes([rule["label"]])), None))
        excluded = inherited and choices.get("excluded_rule") == rule["id"]
        entries = []
        for code, label in OFFERINGS.items():
            evidence = found.get(code, [])
            status = ("present" if code in existing or code == inherited and not excluded else
                      "excluded" if code == inherited and excluded else "proposal" if evidence else "missing")
            entries.append(dict(code=code, label=label, status=status, evidence=evidence,
                                inherited=code == inherited and not excluded))
        result.append((item, {"item": str(ref.item), "version": str(ref.version), "name": item["body"]["name"],
                              "offers": entries}))
    codes = {offer["code"] for _, row in result for offer in row["offers"] if offer["status"] != "missing"}
    for _, row in result:
        row["offers"] = [offer for offer in row["offers"] if offer["code"] in codes]
    return result


@router.post("/information/preview")
async def information_preview(request: Request):
    """Return offering proposals and documentary excerpts without changing the worksheet."""
    target = community(request).settings.target

    def preview(digest, options):
        with sheet(target, digest, options.id, "preparation_inputs") as (db, _):
            rule = common_offer(db, options.id)
            return {"rule": rule and rule["id"], "rows": [row for _, row in information_rows(db, options, rule)]}

    return await change(request, Information, preview, max_bytes=2**20)


@router.post("/information/apply")
async def information_apply(request: Request):
    """Add only confirmed proposals, keeping inherited offerings and exclusions intact."""
    target = community(request).settings.target

    def apply(digest, options):
        with sheet(target, digest, options.id, "preparation_inputs", "preparation_history", "preparation_save", write=True) as (db, _):
            rule = common_offer(db, options.id)
            if (rule and rule["id"]) != (str(options.rule) if options.rule else None):
                raise HTTPException(409)
            rows = {row["item"]: (item, row["offers"]) for item, row in information_rows(db, options, rule)}
            confirmed = {(str(choice.item), choice.code) for choice in options.choices}
            proposed = {offer["code"] for _, offers in rows.values() for offer in offers if offer["status"] == "proposal"}
            if len(confirmed) != len(options.choices) or any(row not in rows for row, _ in confirmed):
                raise HTTPException(422)
            changes = {}
            for choice in options.choices:
                item, offers = rows[str(choice.item)]
                offer = next((offer for offer in offers if offer["code"] == choice.code), None)
                if offer is None:
                    raise HTTPException(422)
                allowed = offer["status"] == "proposal" and not choice.extend
                if not allowed and not (choice.extend and offer["status"] == "missing" and choice.code in proposed):
                    raise HTTPException(409)
                if str(choice.item) not in changes:
                    record_for(db, options.id, choice.item, item["body"]["extensions"]["document"])
                ext = item["body"]["extensions"].setdefault("worksheet_prestations", {})
                additions = ext.setdefault("additions", [])
                if len(additions) >= 20:
                    raise HTTPException(422)
                additions.append(offer["label"])
                ext.setdefault("evidence", {})[offer["label"]] = (
                    {"kind": "estensione"} if choice.extend else {"kind": "dichiarata", "passages": offer["evidence"]})
                changes[str(choice.item)] = entry(item)
            entries = list(changes.values())
            if len(entries) <= 1000:
                return commit(db, options, entries, "Individua informazioni · Prestazioni")
            saved = []
            for offset in range(0, len(entries), 1000):
                result = db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                                    (options.id, uuid5(options.request_id, str(offset)), Jsonb(entries[offset:offset+1000]),
                                     "Individua informazioni · Prestazioni")).fetchone()[0]
                saved.extend(result["items"])
            return {"revision": result["revision"], "items": saved}

    return await change(request, ApplyInformation, apply, max_bytes=8 * 2**20)


def wand(target, digest, options, *, apply=False):
    """Generate the same deterministic proposals at preview and apply time."""
    is_hours = options.view == "original" or options.column == "hours"
    required = ["preparation_inputs"] if is_hours else []
    if options.view == "original":
        required.append("preparation_history")
    remember = apply and options.remember_day_dash
    if apply:
        required.append("preparation_save")
    if remember:
        if not options.day_dash or not is_hours:
            raise HTTPException(422)
        required.append("preparation_run")
    with sheet(target, digest, options.id, *required, write=apply) as (db, _):
        preview, changes = [], []
        headers = {}
        rule = saved_day_dash(db, options.id) if is_hours else None
        for ref, item, ext in selected(db, options):
            values, doc = ext["worksheet"], ext["document"]
            field, before = options.column, ""
            if options.view == "original":
                record = record_for(db, options.id, ref.item, doc)
                before = source_cell(db, options.id, record, doc, options.column, headers)
                fields = [key for key, column in doc.get("columns", {}).items()
                          if column == options.column and key in FIELDS]
                field = fields[0] if len(fields) == 1 else ""
            elif field in FIELDS:
                before = address_of(values) if field == "address" else values.get(field, "")
            current = address_of(values) if field == "address" else values.get(field, "")
            choice = options.row_day_dashes.get(ref.item) or options.day_dash or rule if field == "hours" else None
            suggestion = (course_levels(values.get("offer", ""), values.get("hours", ""), current)
                          if field == "course_levels" else propose(field, before, choice))
            if field == "course_levels":
                before = suggestion.original
            status = suggestion.status
            if field not in FIELDS:
                status = "unsupported"
            elif options.view == "original" and suggestion.value != current and before != current:
                status = "review"
            elif status == "changed" and (item["state"] != "partial" or field == "address" and doc.get("protected")):
                status = "review"
            preview.append(dict(item=str(ref.item), version=str(ref.version), name=item["body"]["name"],
                                field=FIELDS.get(field), original=before,
                                value=suggestion.value, current=current, status=status, parsed=suggestion.parsed,
                                day_dash=choice))
            if apply and status == "changed":
                values[field] = suggestion.value
                if field in {"address", "street", "number", "city", "postal_code"}:
                    ext.pop("worksheet_geocoding", None)
                ext.setdefault("worksheet_tool_origins", {})[field] = {
                    "tool": "wand-v1", "column": options.column, "previous": current,
                    "input_version": str(ref.version), "parsed": suggestion.parsed, "day_dash": choice,
                }
                changes.append(entry(item))
        if apply:
            if len(changes) != len(options.rows):
                raise HTTPException(409)
            if remember:
                if not any(row["field"] == FIELDS["hours"] for row in preview):
                    raise HTTPException(422)
                db.execute("SELECT api.preparation_run(%s,%s,%s,%s,%s,%s)",
                           (options.id, uuid5(options.request_id, "hours-rule"), "community-wand-hours",
                            "1", Jsonb({"field": "hours"}), Jsonb({"day_dash": options.day_dash}))).fetchone()
            return commit(db, options, changes, "Bacchetta magica")
        return {"rows": preview, "saved_day_dash": rule}


@router.post("/wand/preview")
async def wand_preview(request: Request):
    """Preview a selected column without writing a worksheet revision."""
    target = community(request).settings.target
    return await change(request, Wand, lambda digest, options: wand(target, digest, options))


@router.post("/wand/apply")
async def wand_apply(request: Request):
    """Apply only the selected proposals still supported by the exact row versions."""
    target = community(request).settings.target
    return await change(request, ApplyWand, lambda digest, options: wand(target, digest, options, apply=True))


@router.post("/geocoder")
async def geocoder_start(request: Request):
    """Queue authorized rows and release the request before local geographic reads."""
    module = community(request)
    target = module.settings.target
    queue = request.app.state.community_tool_jobs

    def snapshot(digest, options):
        """Freeze authorized inputs without storing the browser credential in a result."""
        with sheet(target, digest, options.id) as (db, actor):
            rows = [dict(item=str(ref.item), version=str(ref.version), name=item["body"]["name"],
                         address="" if ext["document"].get("protected") else address_of(ext["worksheet"]),
                         postal_code="" if ext["document"].get("protected") else ext["worksheet"].get("postal_code", ""),
                         protected=bool(ext["document"].get("protected")), editable=item["state"] == "partial")
                    for ref, item, ext in selected(db, options)]
        return options, actor, rows

    options, actor, rows = await change(request, Start, snapshot)
    signature = tuple((row["item"], row["version"]) for row in rows)
    queue.prune()
    key = (actor, options.id, options.request_id)
    if key in queue.jobs:
        if queue.jobs[key].signature != signature:
            raise HTTPException(409)
        return queue.jobs[key].summary()
    if len(queue.jobs) >= 32 or len(queue.tasks) >= 4:
        raise HTTPException(429)
    job = Job(options.request_id, options.id, actor, signature, len(rows))

    queue.start(job, rows, request.app.state.resources)
    return job.summary()


def job_access(module, digest, uid, *, with_versions=False):
    """Read the operator and optionally the current item heads."""
    with sheet(module.settings.target, digest, uid) as (db, actor):
        versions = ({str(item["item_id"]): item["item_version"] for item in read_sheet(db, uid)["items"]
                     if item["state"] != "trash"} if with_versions else None)
        return actor, versions


@router.post("/jobs/discard")
async def discard_job(request: Request):
    """Remove an owned job without changing accepted worksheet evidence."""
    module = community(request)

    def authorized(digest, options):
        """Resolve the actor before allowing deletion from the in-memory queue."""
        actor, _ = job_access(module, digest, options.id)
        return actor, options

    actor, options = await change(request, DiscardJob, authorized)
    await request.app.state.community_tool_jobs.discard((actor, options.id, options.job_id))
    return {"discarded": True}


@router.get("/{uid}/jobs")
async def jobs(request: Request, uid: UUID):
    """List progress only for the current operator and accessible preparation."""
    module = community(request)
    actor, _ = await run_in_threadpool(job_access, module, module.digest(request), uid)
    queue = request.app.state.community_tool_jobs
    queue.prune()
    return [job.summary() for (owner, prep, _), job in reversed(list(queue.jobs.items()))
            if owner == actor and prep == uid]


@router.get("/{uid}/jobs/{job_id}")
async def job_results(request: Request, uid: UUID, job_id: UUID):
    """Read one reviewable job and flag stale results against current worksheet heads."""
    module = community(request)
    actor, versions = await run_in_threadpool(job_access, module, module.digest(request), uid, with_versions=True)
    queue = request.app.state.community_tool_jobs
    queue.prune()
    job = queue.jobs.get((actor, uid, job_id))
    if not job or job.status != "finished":
        raise HTTPException(404)
    return job.snapshot(versions)


@router.post("/history")
async def restore_working(request: Request):
    """Restore only the reversible fields of a partial documentary work item."""
    target = community(request).settings.target
    editable = ("worksheet", "worksheet_tool_origins", "worksheet_geocoding", "deferred")

    def apply(digest, options):
        """Keep current evidence and reject stale or unrelated revisions."""
        with sheet(target, digest, options.id, "preparation_history", "preparation_save", write=True) as (db, _):
            items = []
            for ref, item, ext in selected(db, options):
                previous = prior_body(db, options.id, ref.item, ref.restore)
                old = previous.get("extensions", {})
                if (item["state"] != "partial" or ext["document"] != old.get("document")
                        or not isinstance(old.get("worksheet"), dict)):
                    raise HTTPException(409)
                for key in editable:
                    if key in old:
                        ext[key] = old[key]
                    else:
                        ext.pop(key, None)
                items.append(entry(item))
            return commit(db, options, items, "Annulla modifica" if options.operation == "undo" else "Ripeti modifica")

    return await change(request, RestoreWorking, apply)


@router.post("/geocoder/choice")
async def geocoder_choice(request: Request):
    """Resolve a selected alternative without changing the worksheet."""
    target = community(request).settings.target
    queue = request.app.state.community_tool_jobs

    def authorize(digest, options):
        """Recheck the documentary item and obtain the private job owner."""
        with sheet(target, digest, options.id) as (db, actor):
            scope = Selection(id=options.id, rows=[Row(item=options.item, version=options.version)])
            _, item, ext = selected(db, scope)[0]
            if item["state"] != "partial" or ext["document"].get("protected"):
                raise HTTPException(409)
            return options, actor

    options, actor = await change(request, ChooseGeo, authorize)
    queue.prune()
    job = queue.jobs.get((actor, options.id, options.job_id))
    row = next((r for r in job.rows if r["item"] == str(options.item)
                and r["version"] == str(options.version)), None) if job and job.status == "finished" else None
    alternatives = row.get("alternatives", ()) if row else ()
    if options.choice >= len(alternatives):
        raise HTTPException(409)
    key = (str(options.item), str(options.version), options.choice)
    if key not in job.choices:
        alternative = alternatives[options.choice]
        result = await locate(request.app.state.resources, {**row, "address": f"{alternative} Roma"})
        if result["status"] == "found":
            job.choices[key] = result
        else:
            return result
    return job.choices[key]


@router.post("/geocoder/apply")
async def geocoder_apply(request: Request):
    """Keep approved geographic evidence in the working draft, separate from the canonical site."""
    target = community(request).settings.target
    queue = request.app.state.community_tool_jobs
    queue.prune()
    finished = {key: (tuple(job.rows), dict(job.choices)) for key, job in queue.jobs.items() if job.status == "finished"}

    def apply(digest, options):
        """Apply only available results that match the same address and item version."""
        with sheet(target, digest, options.id, "preparation_save", write=True) as (db, actor):
            finished_job = finished.get((actor, options.id, options.job_id))
            if finished_job is None:
                raise HTTPException(409)
            rows, alternatives = finished_job
            results = {(row["item"], row["version"]): row for row in rows}
            changes = []
            for ref, item, ext in selected(db, options):
                result = results.get((str(ref.item), str(ref.version)))
                values = ext["worksheet"]
                if (not result or item["state"] != "partial" or ext["document"].get("protected")
                        or result["address"] != address_of(values)):
                    raise HTTPException(409)
                choice = options.choices.get(ref.item)
                if choice is not None:
                    alternative = alternatives.get((str(ref.item), str(ref.version), choice))
                    if not alternative:
                        raise HTTPException(409)
                    result = {**result, **alternative}
                    if "address" in values:
                        values["address"] = result["normalized_address"]
                    else:
                        values.update(address_parts(result["normalized_address"]))
                if result["status"] != "found" and not (result.get("estimated") and result["point"]["precision"] == "street"):
                    raise HTTPException(409)
                ext["worksheet_geocoding"] = {key: result.get(key) for key in
                                              ("point", "transport", "lines", "transport_sources", "postal_code",
                                               "postal_source", "estimated", "normalized_address", "requested_civic")}
                ext["worksheet_geocoding"]["address"] = address_of(values)
                changes.append(entry(item))
            return commit(db, options, changes, "Geocoder · Riscontri accettati")

    return await change(request, ApplyGeo, apply)
