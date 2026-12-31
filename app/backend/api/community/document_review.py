"""Confirm documentary fields and linked entities on the exact working revision."""

from dataclasses import dataclass
import re
from typing import Annotated
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import Field, StrictBool

from .desk import API
from .document_rows import ALIAS
from .revisions import sheet_action, sheet_db
from .worksheet import Command

router = APIRouter()
WEEKDAYS = ("lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica")
HOURS = re.compile(r"(\w+)\s+([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\s*[-–]\s*([01]?\d|2[0-3])(?:[:.]([0-5]\d))?")
Text = Annotated[str, Field(max_length=4000)]


def schedule(text):
    """Interpret a single explicitly confirmed weekly range, retaining overnight intervals."""
    hit = HOURS.fullmatch(text.casefold())
    if not hit or hit[1] not in WEEKDAYS:
        raise HTTPException(422)
    start = f"{int(hit[2]):02d}:{hit[3] or '00'}"
    end = f"{int(hit[4]):02d}:{hit[5] or '00'}"
    if start == end:
        raise HTTPException(422)
    slot = dict(opens=start, closes=end, end_day_offset=int(end < start))
    day = dict(weekday=WEEKDAYS.index(hit[1]) + 1, state="intervals", intervals=[slot])
    return [{"timezone": "Europe/Rome", "scope": "service", "days": [day]}]


def prior_body(db, uid, item, expected):
    """Resolve the actual previous head for idempotent retries, leaving conflict checks to SQL."""
    offset = 0
    while True:
        page = db.execute("SELECT * FROM api.preparation_history(%s,%s,100,%s)",
                          (uid, item, offset)).fetchall()
        for row, in page:
            if row["item_version"] == str(expected):
                return row["body"]
        if len(page) < 100:
            raise HTTPException(409)
        offset += 100


def record_for(db, uid, item, document):
    """Require a visible, unchanged input row and its exact location in the original."""
    try:
        run = UUID(document["run_id"])
        offset = document["ordinal"]
        if type(offset) is not int or not 0 <= offset <= 3000:
            raise ValueError()
        data = db.execute("SELECT api.preparation_inputs(%s,%s,1,%s)", (uid, run, offset)).fetchone()[0]
        record, = data["records"]
        if (record["key"] != document["record"] or record["locator"]["acquisition_id"] != document["acquisition_id"]
                or not record["proposal"] or not record["proposal"]["selected_version"]):
            raise ValueError()
        initial = prior_body(db, uid, item, record["proposal"]["selected_version"])
        selected = initial["extensions"]["document"]
        for field in ("run_id", "ordinal", "record", "columns", "acquisition_id"):
            if selected[field] != document[field]:
                raise ValueError()
        return record
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(403) from None


def support(record, document, values, fields):
    """Claim documentary support only for fields still equal to the selected source cells."""
    original = record["subject"]["normalized"]
    assertions = {a["field"]: a["assertion_id"] for a in record["assertions"]}
    chosen = [f for f in fields if values.get(f)]
    if not chosen or any(values[f] != original.get(f) for f in chosen):
        return None
    ids = [assertions.get(document["columns"].get(f)) for f in chosen]
    return {"mode": "source", "assertions": ids} if all(ids) else None


def save(db, uid, intent, entry, reason):
    """Write a typed dependency or an offering without weakening the item precondition."""
    return db.execute("SELECT api.preparation_save(%s,%s,%s,%s)",
                      (uid, intent, Jsonb([entry]), reason)).fetchone()[0]


@dataclass
class ReviewContext:
    """Track stable dependent versions without publishing them as separate offerings."""

    command: object
    db: object
    document: dict
    record: dict
    previous: dict

    def choose(self, *fields):
        """Keep unchanged supporting decisions or mark explicit authored replacements."""
        return support(self.record, self.document, self.command.values, fields)

    def dependency(self, kind, body, selected, columns):
        """Only create a new organization or site pin if its own contents changed."""
        command = self.command
        prior = self.document.get(kind)
        if prior and not self.document.get("protected") and all(
                command.values.get(k, "") == self.previous.get(k, "") for k in columns):
            return prior["revision_id"]
        entry = dict(kind=kind, key=self.document["record"] + "/" + kind,
                     expected=prior["item_version"] if prior else None, state="held", body=body,
                     decisions={k: v for k, v in selected.items() if v})
        outcome = save(self.db, command.id, uuid5(command.request_id, kind), entry, command.reason)
        self.document[kind] = outcome["items"][0]
        return self.document[kind]["revision_id"]

    def references(self, body):
        """Bind one physical site, retaining the original address and stable identity on correction."""
        v = self.command.values
        doc = self.document
        if v.get("organization"):
            org = dict(name=v["organization"], original_language="it")
            ref = self.dependency("organization", org, {"name": self.choose("organization")}, ("organization",))
            body["organizations"] = [dict(revision_id=ref, role="provider")]
        else:
            body.pop("organizations", None)
        if self.command.protected:
            body.pop("places", None)
            body["delivery_mode"] = "unknown"
            return
        if not v.get("street") or not v.get("city"):
            raise HTTPException(422)
        original = self.record["subject"]["normalized"]
        address = dict(address_id=str(uuid5(self.command.item, "address")),
                       line1=" ".join(filter(None, [v["street"], v.get("number")])), city=v["city"],
                       original=" ".join(filter(None, [original.get(k) for k in ("street", "number", "city")])))
        if not address["original"]:
            address.pop("original")
        location = dict(name=v["name"], original_language="it", location_type="physical", addresses=[address])
        decisions = {"name": self.choose("name"), "addresses": self.choose("street", "number", "city")}
        pin = self.dependency("location", location, decisions, ("name", "street", "number", "city"))
        doc["address_id"] = address["address_id"]
        body["delivery_mode"] = "in_person"
        body["places"] = [dict(binding_id=str(uuid5(self.command.item, "binding")), location_revision=pin)]

    def confirm(self, body):
        """Turn supported work into a complete, explicitly checked private service."""
        v = self.command.values
        if not v.get("name") or not v.get("offer"):
            raise HTTPException(422)
        self.references(body)
        body["name"] = v["name"]
        body["prestations"] = [dict(code=label, label=label) for entry in v["offer"].split(";")
                               if (label := entry.strip())]
        if not body["prestations"]:
            raise HTTPException(422)
        for key, field in (("description", "description"), ("application_process", "access"), ("schedules", "hours")):
            if v.get(field):
                body[key] = schedule(v[field]) if field == "hours" else v[field]
            else:
                body.pop(key, None)
        mapping = {"name": "name", "description": "description", "application_process": "access",
                   "prestations": "offer", "schedules": "hours"}
        choices = {k: decision for k, f in mapping.items() if k in body and (decision := self.choose(f))}
        if "schedules" in choices:
            choices["schedules.1"] = choices["schedules"]
            day = body["schedules"][0]["days"][0]["weekday"]
            choices[f"schedules.1.day.{day}.interval.1"] = choices["schedules"]
        if not choices and not self.document.get("confirmed"):
            raise HTTPException(422)
        self.document["confirmed"] = True
        self.document["protected"] = self.command.protected
        body["extensions"]["worksheet"] = v
        body["extensions"].pop("deferred", None)
        return choices


class Review(Command):
    """Accept only a reviewed documentary candidate and its explicit previous item head."""

    id: UUID
    item: UUID
    expected: UUID
    request_id: UUID
    values: dict[str, Text]
    reason: str = Field(min_length=1, max_length=500)
    protected: StrictBool

    def perform(self, target, digest):
        """Check evidence and commit all dependent entities and the service in one transaction."""
        if self.values.keys() - ALIAS.keys():
            raise HTTPException(422)
        with sheet_db(target, digest, self.id, "preparation_inputs", "preparation_history",
                      "preparation_save", write=True) as db:
            body = prior_body(db, self.id, self.item, self.expected)
            extension = body.get("extensions", {})
            doc = extension.get("document") if isinstance(extension, dict) else None
            if (not isinstance(doc, dict) or not isinstance(extension.get("worksheet"), dict)
                    or not isinstance(doc.get("columns"), dict)):
                raise HTTPException(422)
            record = record_for(db, self.id, self.item, doc)
            review = ReviewContext(self, db, doc, record, extension["worksheet"])
            decisions = review.confirm(body)
            entry = dict(kind="service", key=doc["record"], state="ready", expected=str(self.expected),
                         decisions=decisions, body=body)
            return save(db, self.id, self.request_id, entry, self.reason)


@router.post(API + "/confirm")
async def confirm(request: Request):
    """Require human confirmation before any documentary offering becomes ready."""
    return await sheet_action(request, Review)
