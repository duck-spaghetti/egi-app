"""Translate a confirmed mapping of an existing authorized original into private proposals."""

import csv
from collections import Counter
from dataclasses import dataclass
from tempfile import TemporaryFile
from typing import Literal
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Query, Request
from psycopg.types.json import Jsonb
from pydantic import Field

from .catalogue_sources import authorized, copy_object, storage_for
from .desk import API, change
from .document_mapping import ADDRESS_FIELDS, Association, Associations, cell, joined_values, resolve
from .document_rows import ALIAS, MAX_BYTES, Table, parse
from .revisions import sheet_db
from .tools.wand import contacts
from .unified import community
from .worksheet import Command, read_sheet

router = APIRouter()
RECIPE = "community-table"
GROUP_COLUMN = "Ambito"
Grouping = Literal["seat", "organization", "course"]


class MappingPlan(Command):
    """Select source and rules, accepting the earlier direct-copy shape for existing callers."""

    id: UUID
    acquisition: UUID
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    columns: dict[str, str] | None = Field(default=None, min_length=1, max_length=len(ALIAS))
    associations: Associations | None = Field(default=None, min_length=1, max_length=len(ALIAS))
    delimiter: Literal[",", ";", "|", "\t"] | None = None
    scope: str | None = Field(default=None, min_length=1, max_length=250)
    grouping: Grouping | None = None
    revision: int | None = Field(default=None, ge=0, strict=True)


class Mapping(MappingPlan):
    """Commit a mapping plan under a stable retry key."""

    request_id: UUID


def scope_of(record):
    """Read the explicit scope column without deriving a category from prose."""
    return str(record.values.get(GROUP_COLUMN) or "").strip()


def scopes(table):
    """Offer scope selection only when the file contains a short, complete list."""
    counts = Counter(map(scope_of, table.rows))
    if "" in counts or len(counts) > 12 or any(len(value) > 250 for value in counts):
        return {}
    return dict(counts)


def load_table(target, digest, store, uid, acquisition, delimiter=None):
    """Verify rights and bytes before parsing, then repeat authorization after disk I/O."""
    args = target, digest, uid, acquisition, None
    descriptor = authorized(*args)
    if store is None:
        raise HTTPException(503)
    if descriptor["size"] > MAX_BYTES:
        raise HTTPException(413)
    if not descriptor["edition"]:
        raise HTTPException(422)
    with TemporaryFile(mode="w+b") as output:
        copy_object(store, descriptor, output)
        try:
            raw = output.read()
            table = parse(raw, descriptor["edition"], delimiter)
        except (csv.Error, KeyError, ValueError, RecursionError, OverflowError):
            raise HTTPException(422) from None
    if authorized(*args) != descriptor:
        raise HTTPException(409)
    return descriptor, table, raw


@router.get(API + "/{uid}/originals/{acquisition}/table")
def preview(request: Request, uid: UUID, acquisition: UUID, delimiter: str | None = None,
            scope: str | None = Query(None, min_length=1, max_length=250)):
    """Preview a bounded portion of a verified file before committing any interpretation."""
    module = community(request)
    data, table, _ = load_table(module.settings.target, module.digest(request), storage_for(request, None, uid, acquisition),
                              uid, acquisition, delimiter)
    groups = scopes(table)
    if scope is not None and scope not in groups:
        raise HTTPException(422)
    rows = [record for record in table.rows if scope is None or scope_of(record) == scope]
    mapping = table.suggestions()
    description = mapping.get("description")
    noisy = sum("cookie" in str(record.values.get(description) or "").casefold() for record in rows)
    if noisy:
        mapping.pop("description")
    return dict(columns=table.columns, count=len(rows), delimiter=table.delimiter,
                mapping=mapping, format=data["edition"]["format"], sha256=data["sha256"], scopes=groups, descriptions_to_review=noisy,
                sample=[record.values for record in rows[:10]])


@router.get(API + "/{uid}/originals/{acquisition}/column")
def column_values(request: Request, uid: UUID, acquisition: UUID, column: str = Query(min_length=1, max_length=250),
                  scope: str | None = Query(None, min_length=1, max_length=250),
                  delimiter: str | None = None, offset: int = Query(0, ge=0, le=3000)):
    """Return one bounded page of original cells in source order without applying mappings."""
    module = community(request)
    _, table, _ = load_table(module.settings.target, module.digest(request),
                             storage_for(request, None, uid, acquisition), uid, acquisition, delimiter)
    if column not in table.columns or (scope is not None and scope not in scopes(table)):
        raise HTTPException(422)
    rows = [(number, record) for number, record in enumerate(table.rows, 1)
            if scope is None or scope_of(record) == scope]
    page = []
    size = 0
    for number, record in rows[offset:offset + 18]:
        value = record.values.get(column)
        size += len(str(value).encode("utf-8"))
        if size > 262144 and page:
            break
        page.append(dict(number=number, value=value))
    next_offset = offset + len(page)
    return dict(rows=page, total=len(rows), next_offset=next_offset if next_offset < len(rows) else None)


def validate_mapping(options, table):
    """Ensure every requested link is legal and belongs to the verified table."""
    if options.scope is not None and options.scope not in scopes(table):
        raise HTTPException(422)
    if (options.columns is None) == (options.associations is None):
        raise HTTPException(422)
    if options.associations is not None:
        if "name" not in options.associations or options.associations.keys() - ALIAS.keys():
            raise HTTPException(422)
        for field, sources in options.associations.items():
            columns = {source.column for source in sources}
            if len(columns) != len(sources) or columns - set(table.columns):
                raise HTTPException(422)
            if field not in ADDRESS_FIELDS | {"address"} and any(source.mode == "address" for source in sources):
                raise HTTPException(422)
            if field not in {"contacts", "offer", "hours", "description", "access"} and any(
                    source.mode == "append" for source in sources):
                raise HTTPException(422)
        return
    columns = options.columns
    if ("name" not in columns or columns.keys() - ALIAS.keys()
            or set(columns.values()) - set(table.columns) or len(set(columns.values())) != len(columns)):
        raise HTTPException(422)


def selected_rows(options, table):
    """Retain the original source row number after any interview scope filter."""
    for number, record in enumerate(table.rows, 1):
        if options.scope is None or scope_of(record) == options.scope:
            yield number, record


def proposal(values, number, *, allow_unnamed=False):
    """Keep the original interpretation private until a human confirms an actual service."""
    name = values["name"]
    body = dict(name=name or (f"Riga {number} da verificare" if allow_unnamed else ""), original_language="it")
    if values.get("description"):
        body["description"] = values["description"]
    if values.get("access"):
        body["application_process"] = values["access"]
    return body


@dataclass(frozen=True)
class Import:
    """Save one processing recipe, its verified observations and private drafts atomically."""

    options: Mapping
    table: Table

    def intent(self, step):
        """Use a stable child request for each member of this one transactional intent."""
        return uuid5(self.options.request_id, step)

    def inputs(self):
        """Index the CSV header separately, without creating an offering for it."""
        prefix = str(self.options.acquisition) + "/"
        if self.table.header:
            yield self.table.header.observation(prefix + "header", []), {}
        associations = self.options.associations
        columns = self.options.columns if associations is None else None
        source_columns = (columns.values() if columns is not None else
                          dict.fromkeys(source.column for links in associations.values() for source in links))
        for i, record in selected_rows(self.options, self.table):
            row = record.observation(prefix + str(i).zfill(5), source_columns)
            if associations is None:
                values = {key: cell(record, name) for key, name in columns.items()}
                result = {}
            else:
                result = resolve(record, associations)
                values = {key: field["value"] for key, field in result.items()}
            row.update(kind="service", normalized=values, proposal=proposal(values, i, allow_unnamed=associations is not None))
            yield row, result

    def write(self, db, descriptor, original):
        """Persist the mapping and bind each proposed item to a verified documentary record."""
        options = self.options
        rules = dict(format=descriptor["edition"]["format"])
        rules.update(options.model_dump(mode="json", include={"columns", "associations"}, exclude_none=True))
        if options.associations is not None:
            rules["mapping_version"] = 1
        params = dict(acquisition_id=str(options.acquisition), sha256=descriptor["sha256"])
        if self.table.delimiter:
            params["delimiter"] = self.table.delimiter
        interview = options.model_dump(include={"scope", "grouping"}, exclude_none=True)
        if interview:
            rules["interview"] = interview
        run = db.execute("SELECT api.preparation_run(%s,%s,%s,%s,%s,%s)",
                         (options.id, options.request_id, RECIPE, str(options.request_id),
                          Jsonb(rules), Jsonb(params))).fetchone()[0]
        inputs = list(self.inputs())
        index = db.execute("SELECT api.preparation_ingest(%s,%s,%s,%s,NULL,%s,%s)",
                           (options.id, self.intent("index"), run["run_id"], options.acquisition,
                            original, Jsonb([row for row, _ in inputs]))).fetchone()[0]
        drafts = []
        for ordinal, ((record, result), refs) in enumerate(zip(inputs, index["records"], strict=True)):
            if "proposal" not in record:
                continue
            doc = dict(acquisition_id=str(options.acquisition), run_id=run["run_id"],
                       record=record["key"], columns=options.columns, ordinal=ordinal)
            if options.associations is not None:
                doc["columns"] = {key: field["column"] for key, field in result.items() if field["value"]}
                doc["associations"] = rules["associations"]
                doc["derived"] = [key for key, field in result.items() if field["value"] and field["mode"] == "address"]
            if interview:
                doc["interview"] = interview
                doc["original_name"] = descriptor["edition"]["member"]
            body = dict(record["proposal"], extensions={"document": doc, "worksheet": record["normalized"]})
            contact = result.get("contacts", {})
            if contact.get("sources") or contact.get("mode") == "append":
                body["extensions"]["worksheet_mapping"] = {
                    "contact_fields": mapped_contacts(contact["value"]),
                }
            drafts.append(dict(key=record["key"], kind="service", state="partial", expected=None,
                               body=body, proposal=refs["proposal"]))
        for offset in range(0, len(drafts), 1000):
            saved = db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                               (options.id, self.intent("rows-" + str(offset)), Jsonb(drafts[offset:offset + 1000]),
                                "Associazione delle colonne")).fetchone()[0]
        return dict(count=len(drafts), revision=saved["revision"], run_id=run["run_id"])


def mapped_contacts(value):
    """Expose typed values from explicitly combined contact sources."""
    return [entry for entry in contacts(value)[1] if entry["label"] != "Nota o referente"]


def prior_associations(ext):
    """Use the latest mapping, retaining older import and website associations."""
    document = ext["document"]
    previous = ext.get("worksheet_mapping", {}).get("associations")
    if previous is None:
        previous = document.get("associations")
    if previous is None:
        previous = {field: [{"column": source, "mode": "copy"}]
                    for field, source in document["columns"].items()}
    rules = {field: list(links) for field, links in previous.items() if field != "site"}
    original_site = previous.get("site", [])
    if ext.get("worksheet_mapping", {}).get("associations") is None:
        original_site = ext.get("worksheet_website", {}).get("associations", original_site)
    for link in original_site:
        current = rules.setdefault("contacts", [])
        if not any(existing["column"] == link["column"] for existing in current):
            current.append({"column": link["column"], "mode": "append"})
    return rules


def amendment(db, options, table):
    """Plan a mapping update against each existing row head and its original values."""
    work = read_sheet(db, options.id)
    if work["current_revision"] != options.revision:
        raise HTTPException(409)
    records = {f"{options.acquisition}/{number:05}": (number, record)
               for number, record in selected_rows(options, table)}
    rules = {field: [link.model_dump() for link in links] for field, links in options.associations.items()}
    plan = []
    for item in work["items"]:
        ext = item["body"].get("extensions", {})
        document = ext.get("document", {})
        if (item["kind"] != "service" or item["state"] == "trash"
                or document.get("acquisition_id") != str(options.acquisition)):
            continue
        source = records.get(document.get("record"))
        if source is None or item["key"] != document["record"]:
            raise HTTPException(409)
        number, record = source
        previous = prior_associations(ext)
        proposed = resolve(record, options.associations)
        old = resolve(record, {key: [Association(**link) for link in links]
                               for key, links in previous.items()})
        fields = {}
        values = ext["worksheet"]
        former = ext.get("worksheet_mapping", {}).get("values", {})
        applied = {}
        for field in sorted(previous.keys() | rules.keys()):
            if previous.get(field) == rules.get(field):
                continue
            result = fields[field] = dict(proposed.get(field, {"value": "", "status": "missing"}))
            current = values.get(field, "")
            if result["value"] == current:
                continue
            baseline = former.get(field, old.get(field, {}).get("value", ""))
            protected_address = document.get("protected") and field in ADDRESS_FIELDS | {"address"}
            if (current == baseline and item["state"] == "partial"
                    and not protected_address and not (field == "name" and not result["value"])):
                applied[field] = result["value"]
            elif field == "contacts":
                known = {link["column"] for link in previous.get(field, [])}
                additions = [link for link in options.associations.get(field, [])
                             if link.mode == "append" and link.column not in known]
                text = resolve(record, {field: additions})[field]["value"]
                if text:
                    applied[field] = joined_values([current, text])
                    result["value"] = applied[field]
                else:
                    result.update(value=current, status="preserved")
            else:
                result.update(value=current, status="preserved")
        plan.append((item, number, fields, applied))
    if not plan:
        raise HTTPException(409)
    return plan, rules


def amend_columns(db, options, table):
    """Keep row identities, manual values and prior review states when changing a mapping."""
    plan, rules = amendment(db, options, table)
    drafts = []
    for item, _, _, applied in plan:
        ext = item["body"]["extensions"]
        current = ext.setdefault("worksheet_mapping", {})
        current.update(associations=rules, values={**current.get("values", {}), **applied})
        if "contacts" in applied:
            current["contact_fields"] = mapped_contacts(applied["contacts"])
        ext["worksheet"].update(applied)
        if "name" in applied:
            item["body"]["name"] = applied["name"]
        origins = ext.get("worksheet_tool_origins", {})
        for field in applied.keys() - {"contacts"}:
            origins.pop(field, None)
        if applied.keys() & (ADDRESS_FIELDS | {"address"}):
            ext.pop("worksheet_geocoding", None)
        drafts.append(dict(key=item["key"], kind="service", state=item["state"],
                           expected=item["item_version"], body=item["body"]))
    for offset in range(0, len(drafts), 1000):
        result = db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                            (options.id, uuid5(options.request_id, str(offset)), Jsonb(drafts[offset:offset+1000]),
                             "Modifica delle associazioni")).fetchone()[0]
    return {"count": len(plan), "revision": result["revision"]}


def prepare(target, digest, store, options):
    """Build the table from verified bytes only. No storage access occurs inside a transaction."""
    data, table, raw = load_table(target, digest, store, options.id, options.acquisition, options.delimiter)
    if data["sha256"] != options.sha256:
        raise HTTPException(409)
    validate_mapping(options, table)
    required = ("preparation_original", "preparation_save")
    if options.revision is None:
        required += ("preparation_run", "preparation_ingest")
    with sheet_db(target, digest, options.id, *required, write=True) as db:
        current = db.execute("SELECT api.preparation_original(%s,%s)", (options.id, options.acquisition)).fetchone()[0]
        if current != data:
            raise HTTPException(409)
        if options.revision is not None:
            return amend_columns(db, options, table)
        return Import(options, table).write(db, data, raw)


def sample_mapping(target, digest, store, options):
    """Return original row numbers, proposed values and source excerpts without creating a run."""
    data, table, _ = load_table(target, digest, store, options.id, options.acquisition, options.delimiter)
    if data["sha256"] != options.sha256:
        raise HTTPException(409)
    validate_mapping(options, table)
    if options.associations is None:
        raise HTTPException(422)
    if options.revision is not None:
        with sheet_db(target, digest, options.id) as db:
            plan, _ = amendment(db, options, table)
        sample = sorted(plan, key=lambda row: not bool(row[3]))[:3]
        return dict(count=len(plan), amended=sum(bool(row[3]) for row in plan),
                    preserved=sum(any(field["status"] == "preserved" for field in row[2].values()) for row in plan),
                    rows=[dict(number=number, fields=fields) for _, number, fields, _ in sample])
    group_samples = {}
    first = []
    uncertain = None
    count = 0
    for number, record in selected_rows(options, table):
        count += 1
        result = resolve(record, options.associations)
        item = dict(number=number, scope=scope_of(record), fields=result)
        if len(first) < 3:
            first.append(item)
        if len(group_samples) < 3:
            group_samples.setdefault(item["scope"], item)
        if uncertain is None and any(field["status"] == "review" for field in result.values()):
            uncertain = item
    sample = {item["number"]: item for item in group_samples.values()}
    if uncertain is not None and len(sample) < 3:
        sample[uncertain["number"]] = uncertain
    for item in first:
        if len(sample) < 3:
            sample.setdefault(item["number"], item)
    return dict(count=count, rows=list(sample.values()))


@router.post(API + "/columns/preview")
async def preview_columns(request: Request):
    """Authorize a same-origin sample request and run the same rules as import."""
    target = community(request).settings.target

    def apply(digest, options):
        """Resolve storage only for the selected original in this session."""
        store = storage_for(request, None, options.id, options.acquisition)
        return sample_mapping(target, digest, store, options)

    return await change(request, MappingPlan, apply)


@router.post(API + "/columns")
async def map_columns(request: Request):
    """Confirm one explicit mapping for the linked original and workspace."""
    target = community(request).settings.target
    def apply(digest, options):
        """Select the reader only after validating the exact worksheet and acquisition."""
        store = storage_for(request, None, options.id, options.acquisition)
        return prepare(target, digest, store, options)

    return await change(request, Mapping, apply)
