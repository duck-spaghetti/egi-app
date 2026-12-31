"""Confirm documentary fields and linked entities on the exact working revision."""

from dataclasses import dataclass
import re
from typing import Annotated
from uuid import UUID, uuid5

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import Field, StrictBool

from .desk import API
from .document_mapping import address_parts
from .document_rows import ALIAS
from .revisions import reading, sheet_action, sheet_db
from .worksheet import Command

router = APIRouter()
WEEKDAYS = ("lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica")
HOURS = re.compile(r"(\w+)\s+([01]?\d|2[0-3])(?:[:.]([0-5]\d))?\s*[-–]\s*([01]?\d|2[0-3])(?:[:.]([0-5]\d))?")
Text = Annotated[str, Field(max_length=4000)]
ADDRESS_KEYS = ("street", "number", "postal_code", "city")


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
        for field in ("run_id", "ordinal", "record", "columns", "acquisition_id", "associations", "derived"):
            if selected.get(field) != document.get(field):
                raise ValueError()
        return record
    except (ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(403) from None


@router.get(API + "/{uid}/document-preview/{item}/{version}")
def document_preview(request: Request, uid: UUID, item: UUID, version: UUID):
    """Check the exact private row and resolve its display address without saving or geocoding."""
    with reading(request, uid, "preparation_inputs", "preparation_history") as db:
        current = db.execute("SELECT * FROM api.preparation_history(%s,%s,1,0)", (uid, item)).fetchone()
        if not current or current[0]["item_version"] != str(version) or current[0]["state"] == "trash":
            raise HTTPException(409)
        extension = current[0]["body"].get("extensions", {})
        document = extension.get("document")
        values = extension.get("worksheet")
        if not isinstance(document, dict) or not isinstance(values, dict):
            raise HTTPException(422)
        record_for(db, uid, item, document)
        if document.get("protected"):
            return {"address": "", "original_address": ""}
        literal = values.get("address", "")
        parts = address_parts(literal) if literal else values
        address = ""
        if parts.get("street") and parts.get("city"):
            street = " ".join(filter(None, (parts["street"], parts.get("number"))))
            town = " ".join(filter(None, (parts.get("postal_code"), parts["city"])))
            address = f"{street}, {town}"
        return {"address": address, "original_address": "" if address else literal or
                " ".join(filter(None, (values.get("street"), values.get("number"), values.get("city"))))}


def support(record, document, values, fields):
    """Claim documentary support only for fields still equal to the selected source cells."""
    original = record["subject"]["normalized"]
    assertions = {a["field"]: a["assertion_id"] for a in record["assertions"]}
    chosen = [f for f in fields if values.get(f)]
    if not chosen or any(values[f] != original.get(f) for f in chosen):
        return None
    ids = [assertions.get(document["columns"].get(f)) for f in chosen]
    return {"mode": "source", "assertions": list(dict.fromkeys(ids))} if all(ids) else None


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
        address_fields = ("address",) if "address" in v else ADDRESS_KEYS
        parts = address_parts(v["address"]) if "address" in v else v
        if not parts.get("street") or not parts.get("city"):
            raise HTTPException(422)
        original = self.record["subject"]["normalized"]
        address = dict(address_id=str(uuid5(self.command.item, "address")),
                       line1=" ".join(filter(None, [parts["street"], parts.get("number")])), city=parts["city"],
                       original=original.get("address") or " ".join(filter(None, [original.get(k) for k in ADDRESS_KEYS])))
        if parts.get("postal_code"):
            address["postal_code"] = parts["postal_code"]
        if not address["original"]:
            address.pop("original")
        location = dict(name=v["name"], original_language="it", location_type="physical", addresses=[address])
        decisions = {"name": self.choose("name"), "addresses": self.choose(*address_fields)}
        pin = self.dependency("location", location, decisions, ("name", *address_fields))
        doc["address_id"] = address["address_id"]
        body["delivery_mode"] = "in_person"
        body["places"] = [dict(binding_id=str(uuid5(self.command.item, "binding")), location_revision=pin)]

    def worksheet_offerings(self, extension):
        """Use reviewed working offerings while retaining the imported text as evidence."""
        from .tools.information import existing_codes
        from .tools.routes import common_offer, offering_terms

        rule = common_offer(self.db, self.command.id)
        if "offering_rule" in self.command.model_fields_set:
            if (rule and rule["id"] or None) != (str(self.command.offering_rule) if self.command.offering_rule else None):
                raise HTTPException(409)
        selection = extension.get("worksheet_prestations", {})
        inherited = rule and rule["label"]
        additions = selection.get("additions", [])
        if not inherited and not additions:
            return None
        labels = list(additions)
        if inherited and selection.get("excluded_rule") != rule["id"]:
            labels.insert(0, inherited)
        elif not labels:
            # An independently entered offer can still qualify the card after an exclusion.
            raw = [value.strip() for value in self.command.values.get("offer", "").split(";") if value.strip()]
            excluded = {inherited.casefold(), (rule["offer"] or "").casefold()}
            labels = [value for value in raw if value.casefold() not in excluded
                      and rule["offer"] not in existing_codes([value])]
            if labels == raw:
                return None
        codes = {entry["label"].casefold(): entry["code"] for entry in offering_terms()}
        return [dict(code=codes.get(label.casefold(), label), label=label) for label in labels]

    def worksheet_contacts(self, extension):
        """Keep unchanged extracted and mapped contacts private on confirmation."""
        origin = extension.get("worksheet_tool_origins", {}).get("contacts", {})
        parsed = origin.get("parsed", []) if origin.get("tool") == "wand-v1" else []
        mapped = extension.get("worksheet_mapping", {}).get("contact_fields", [])
        extra_notes = []
        if mapped:
            from .tools.wand import contacts
            _, mapped_text = contacts(self.previous.get("contacts", ""))
            extra_notes = [field for field in mapped_text if field["label"] == "Nota o referente"]
        channels = {"Telefono": "phone", "Email": "email", "Sito": "web", "Nota o referente": "other"}
        values = {}
        for field in (*parsed, *mapped, *extra_notes):
            if (channel := channels.get(field.get("label"))) and (value := field.get("value")):
                values[channel, value] = None
                if field.get("note"):
                    values["other", field["note"]] = None
        return [dict(channel=channel, value=value, is_public=False) for channel, value in values] or None

    def confirm(self, body):
        """Turn supported work into a complete, explicitly checked private service."""
        v = self.command.values
        worksheet = body["extensions"]
        selected = self.worksheet_offerings(worksheet)
        prestations = selected if selected is not None else [
            dict(code=label, label=label) for entry in v.get("offer", "").split(";") if (label := entry.strip())
        ]
        if not v.get("name") or not prestations:
            raise HTTPException(422)
        self.references(body)
        body["name"] = v["name"]
        body["prestations"] = prestations
        for key, field in (("description", "description"), ("application_process", "access"), ("schedules", "hours")):
            if v.get(field):
                body[key] = schedule(v[field]) if field == "hours" else v[field]
            else:
                body.pop(key, None)
        contacts = None
        if "contacts" in v:
            unchanged = v["contacts"] == self.previous.get("contacts", "")
            if not unchanged:
                worksheet.get("worksheet_mapping", {}).pop("contact_fields", None)
            contacts = self.worksheet_contacts(worksheet) if unchanged else None
            if contacts:
                body["contacts"] = contacts
            elif not unchanged or v["contacts"] and "contacts" not in body:
                if v["contacts"]:
                    body["contacts"] = [dict(channel="other", value=v["contacts"], is_public=False)]
                else:
                    body.pop("contacts", None)
        mapping = {"name": "name", "description": "description", "application_process": "access",
                   "prestations": "offer", "schedules": "hours", "contacts": "contacts"}
        choices = {k: decision for k, f in mapping.items() if k in body and (decision := self.choose(f))}
        if selected is not None:
            choices.pop("prestations", None)
        if contacts:
            choices.pop("contacts", None)
        website = (worksheet["worksheet_website"].get("value") if "worksheet_website" in worksheet
                   else self.previous.get("site"))
        if website and not any(contact.get("value") == website for contact in body.get("contacts", [])):
            body.setdefault("contacts", []).append(dict(channel="web", value=website, is_public=False))
            choices.pop("contacts", None)
        if "schedules" in choices:
            choices["schedules.1"] = choices["schedules"]
            day = body["schedules"][0]["days"][0]["weekday"]
            choices[f"schedules.1.day.{day}.interval.1"] = choices["schedules"]
        if not choices and not self.document.get("confirmed"):
            raise HTTPException(422)
        self.document["confirmed"] = True
        self.document["protected"] = self.command.protected
        worksheet["worksheet"] = {**v, **{key: self.previous[key] for key in ("site", "course_levels") if key in self.previous}}
        body["extensions"].pop("worksheet_geocoding", None)
        body["extensions"].pop("worksheet_tool_origins", None)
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
    offering_rule: UUID | None = None

    def perform(self, target, digest):
        """Check evidence and commit all dependent entities and the service in one transaction."""
        if self.values.keys() - ALIAS.keys():
            raise HTTPException(422)
        if len(self.values.get("contacts", "")) > 2048:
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
