"""Translate a confirmed mapping of an existing authorized original into private proposals."""

import csv
from dataclasses import dataclass
from tempfile import TemporaryFile
from typing import Literal
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import Field

from .catalogue_sources import authorized, copy_object, storage_for
from .desk import API, change
from .document_rows import ALIAS, MAX_BYTES, Table, parse
from .revisions import sheet_db
from .unified import community
from .worksheet import Command

router = APIRouter()
RECIPE = "community-table"


class Mapping(Command):
    """Select named columns on one specific delivery, without accepting original bytes from a client."""

    id: UUID
    acquisition: UUID
    request_id: UUID
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    columns: dict[str, str] = Field(min_length=1, max_length=len(ALIAS))
    delimiter: Literal[",", ";", "|", "\t"] | None = None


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
def preview(request: Request, uid: UUID, acquisition: UUID, delimiter: str | None = None):
    """Preview a bounded portion of a verified file before committing any interpretation."""
    module = community(request)
    data, table, _ = load_table(module.settings.target, module.digest(request), storage_for(request, None, uid, acquisition),
                              uid, acquisition, delimiter)
    return dict(columns=table.columns, count=len(table.rows), delimiter=table.delimiter,
                mapping=table.suggestions(), sha256=data["sha256"],
                sample=[record.values for record in table.rows[:10]])


def fields(record, columns):
    """Preserve empty mapped cells without losing opaque identifiers or zeroes."""
    return {key: str(record.values[name]).strip() if record.values.get(name) is not None else ""
            for key, name in columns.items()}


def proposal(values):
    """Keep the original interpretation private until a human confirms an actual service."""
    body = dict(name=values["name"], original_language="it")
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
        records = []
        prefix = str(self.options.acquisition) + "/"
        if self.table.header:
            records.append(self.table.header.observation(prefix + "header", []))
        for i, record in enumerate(self.table.rows, 1):
            values = fields(record, self.options.columns)
            row = record.observation(prefix + str(i).zfill(5), self.options.columns.values())
            row.update(kind="service", normalized=values, proposal=proposal(values))
            records.append(row)
        return records

    def write(self, db, descriptor, original):
        """Persist the mapping and bind each proposed item to a verified documentary record."""
        options = self.options
        rules = dict(columns=options.columns, format=descriptor["edition"]["format"])
        params = dict(acquisition_id=str(options.acquisition), sha256=descriptor["sha256"])
        if self.table.delimiter:
            params["delimiter"] = self.table.delimiter
        run = db.execute("SELECT api.preparation_run(%s,%s,%s,%s,%s,%s)",
                         (options.id, options.request_id, RECIPE, str(options.request_id),
                          Jsonb(rules), Jsonb(params))).fetchone()[0]
        rows = self.inputs()
        index = db.execute("SELECT api.preparation_ingest(%s,%s,%s,%s,NULL,%s,%s)",
                           (options.id, self.intent("index"), run["run_id"], options.acquisition,
                            original, Jsonb(rows))).fetchone()[0]
        drafts = []
        for record, refs in zip(rows, index["records"], strict=True):
            if "proposal" not in record:
                continue
            doc = dict(acquisition_id=str(options.acquisition), run_id=run["run_id"],
                       record=record["key"], columns=options.columns, ordinal=len(drafts) + int(bool(self.table.header)))
            body = dict(record["proposal"], extensions={"document": doc, "worksheet": record["normalized"]})
            drafts.append(dict(key=record["key"], kind="service", state="partial", expected=None,
                               body=body, proposal=refs["proposal"]))
        for offset in range(0, len(drafts), 1000):
            saved = db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                               (options.id, self.intent("rows-" + str(offset)), Jsonb(drafts[offset:offset + 1000]),
                                "Associazione delle colonne")).fetchone()[0]
        return dict(count=len(drafts), revision=saved["revision"], run_id=run["run_id"])


def prepare(target, digest, store, options):
    """Build the table from verified bytes only. No storage access occurs inside a transaction."""
    data, table, raw = load_table(target, digest, store, options.id, options.acquisition, options.delimiter)
    if data["sha256"] != options.sha256:
        raise HTTPException(409)
    if ("name" not in options.columns or options.columns.keys() - ALIAS.keys()
            or set(options.columns.values()) - set(table.columns)
            or len(set(options.columns.values())) != len(options.columns)):
        raise HTTPException(422)
    required = ("preparation_original", "preparation_run", "preparation_ingest", "preparation_save")
    with sheet_db(target, digest, options.id, *required, write=True) as db:
        current = db.execute("SELECT api.preparation_original(%s,%s)", (options.id, options.acquisition)).fetchone()[0]
        if current != data:
            raise HTTPException(409)
        return Import(options, table).write(db, data, raw)


@router.post(API + "/columns")
async def map_columns(request: Request):
    """Confirm one explicit mapping for the linked original and workspace."""
    target = community(request).settings.target
    def apply(digest, options):
        """Select the reader only after validating the exact worksheet and acquisition."""
        store = storage_for(request, None, options.id, options.acquisition)
        return prepare(target, digest, store, options)

    return await change(request, Mapping, apply)
