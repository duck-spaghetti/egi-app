"""Resolve the bounded CSV mapping rules shared by preview and private import."""

import re
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import ConfigDict, Field

from .worksheet import Command


ADDRESS_FIELDS = frozenset({"street", "number", "city", "postal_code"})
STREET = re.compile(r"(?:via|viale|piazza|piazzale|corso|largo|vicolo|lungotevere|strada|salita)\s+\S.*", re.I)
CIVIC = r"[0-9]{1,4}(?:\s*[/\-]\s*[A-Za-z]|[A-Za-z])?"
ADDRESS = re.compile(
    rf"(?P<street>[^,;]+?)[ ,]+(?P<number>{CIVIC})(?:[ ,]+(?:(?P<postal_code>[0-9]{{5}})\s+)?(?P<city>[^\W\d_][^,;\d]*?))?"
)
AMBIGUOUS_CIVIC = re.compile(r"\d\s*(?:/|-|–|\bo\b|\be\b)\s*\d", re.I)


class Association(Command):
    """Choose one literal column and the limited operation to apply to its cell."""

    model_config = ConfigDict(str_strip_whitespace=False)

    column: str = Field(min_length=1, max_length=250)
    mode: Literal["copy", "address", "append"] = "copy"


Associations = dict[str, Annotated[list[Association], Field(min_length=1, max_length=4)]]


def cell(record, column):
    """Read the exact cell value, preserving valid zeroes and opaque identifiers."""
    value = record.values.get(column)
    return str(value).strip() if value is not None else ""


def address_parts(value):
    """Split an explicit Italian address, leaving uncertain components unresolved."""
    if len(value) > 250 or "\n" in value or "\r" in value:
        return {}
    match = ADDRESS.fullmatch(value)
    if match and STREET.fullmatch(match["street"]) and not AMBIGUOUS_CIVIC.search(value):
        return {key: match[key].strip() for key in ADDRESS_FIELDS if match[key]}
    if STREET.fullmatch(value) and not re.search(r"[,;\d]", value):
        return {"street": value}
    return {}


def website(value):
    """Use a website only when the source contains a single supported HTTP(S) URL."""
    if len(value) > 2048 or any(char.isspace() or ord(char) < 32 for char in value):
        return ""
    if value.lower().startswith("www."):
        value = "https://" + value
    try:
        parts = urlsplit(value)
        if parts.scheme in {"http", "https"} and parts.hostname and not parts.username and not parts.password:
            return value
    except ValueError:
        pass
    return ""


def joined_values(values):
    """Keep the source order while omitting literal duplicates and blank cells."""
    return "\n".join(dict.fromkeys(value for value in values if value))


def resolve(record, associations):
    """Read a primary source with fallbacks and explicitly appended values."""
    result = {}
    addresses = {}
    for field, sources in associations.items():
        parts_to_join = []
        primary = None
        for source in sources:
            literal = cell(record, source.column)
            if not literal or (primary and source.mode != "append"):
                continue
            value = literal
            status = "proposed"
            if field == "site":
                value = website(literal)
                status = "proposed" if value else "review"
            elif source.mode == "address":
                if source.column not in addresses:
                    addresses[source.column] = address_parts(literal)
                parts = addresses[source.column]
                if field == "address":
                    status = "proposed" if parts.get("city") and parts.get("street") else "review"
                else:
                    value = parts.get(field, "")
                    status = "proposed" if value else "review"
            match = dict(value=value, column=source.column, mode=source.mode,
                         excerpt=literal[:300], excerpt_limited=len(literal) > 300, status=status)
            parts_to_join.append(match)
            if source.mode != "append":
                primary = match
        if not parts_to_join:
            result[field] = dict(value="", status="missing")
            continue
        result[field] = dict(primary or parts_to_join[0])
        if len(parts_to_join) > 1:
            result[field]["value"] = joined_values(part["value"] for part in parts_to_join)
            result[field]["sources"] = parts_to_join
    return result
