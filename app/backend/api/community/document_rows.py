"""Discover rows and exact byte locators without reserializing the original source."""

import csv
from dataclasses import dataclass
from io import StringIO
import json
import re

from app.editorial_transfer import MAX_ORIGINAL
from ...http import reject_constant, unique_object


ALIAS = {
    "name": ("nome", "name", "denominazione", "servizio"),
    "organization": ("ente", "organization", "organizzazione"),
    "address": ("indirizzo", "address"),
    "street": ("via", "street"),
    "number": ("civico", "number", "numero"),
    "city": ("comune", "city", "città"),
    "postal_code": ("cap", "postal code", "postal_code"),
    "offer": ("prestazione", "prestazioni", "offerta", "offer"),
    "description": ("descrizione", "description"),
    "hours": ("orari", "orario", "hours"),
    "access": ("accesso", "access", "modalità di accesso"),
    "contacts": ("contatti", "contacts", "recapiti", "contatto"),
    "site": ("url sede", "sito web", "website"),
}
MAX_ROWS = 3000
MAX_COLUMNS = 200
MAX_BYTES = MAX_ORIGINAL


@dataclass(frozen=True)
class Record:
    """One complete logical CSV row or top-level JSON object, before mapping."""

    start: int
    end: int
    quote: str
    values: dict
    path: list | None = None

    def observation(self, key, fields):
        """Give SQL only assertions verifiable in this exact excerpt."""
        facts = {}
        for column in fields:
            value = self.values.get(column)
            if value is None or value == "":
                continue
            if self.path is not None or value in self.quote:
                facts[column] = value
            elif value.replace('"', '""') in self.quote:
                facts[column] = value.replace('"', '""')
        row = dict(key=key, start=self.start, end=self.end, quote=self.quote, facts=facts)
        if self.path is not None:
            row["path"] = self.path
        return row


@dataclass(frozen=True)
class Table:
    """Keep the original column order and isolate the header from service candidates."""

    columns: list[str]
    rows: list[Record]
    delimiter: str | None
    header: Record | None

    def suggestions(self):
        """Suggest exact, unambiguous aliases. Only an explicit user confirmation applies them."""
        mapping = {}
        for field, names in ALIAS.items():
            hits = [column for column in self.columns if column.strip().casefold() in names]
            if len(hits) == 1:
                mapping[field] = hits[0]
        return mapping


def csv_rows(text, encoding, delimiter):
    """Use logical reader boundaries, retaining embedded newlines, quotes and original CRLF."""
    physical = list(StringIO(text, newline=""))
    reader = csv.reader(physical, delimiter=delimiter, strict=True)
    offset = line = 0
    columns = None
    rows = []
    for values in reader:
        raw = "".join(physical[line:reader.line_num])
        line = reader.line_num
        start = offset
        offset += len(raw.encode(encoding))
        if not values:
            continue
        if columns is None:
            columns = values
            columns[0] = columns[0].removeprefix("\ufeff")
            header = Record(start, offset, raw, {})
            continue
        if len(columns) != len(values) or len(rows) >= MAX_ROWS:
            raise ValueError("invalid_csv_record")
        rows.append(Record(start, offset, raw, dict(zip(columns, values, strict=True))))
    if not columns:
        raise ValueError("invalid_header")
    return Table(columns, rows, delimiter, header)


def json_rows(text, encoding):
    """Decode a flat array with typed indices and byte offsets even for escaped Unicode."""
    decoder = json.JSONDecoder(object_pairs_hook=unique_object, parse_constant=reject_constant)
    space = re.compile(r"[ \t\r\n]*")
    index = space.match(text).end()
    if text[index:index + 1] != "[":
        raise ValueError("array_required")
    rows, columns = [], {}
    previous = end = 0
    while True:
        index = space.match(text, index + 1).end()
        value, following = decoder.raw_decode(text, index)
        if not isinstance(value, dict) or not value or len(rows) >= MAX_ROWS:
            raise ValueError("invalid_json_row")
        if any(isinstance(v, (list, dict)) for v in value.values()):
            raise ValueError("flat_values_required")
        columns.update(dict.fromkeys(value))
        start = end + len(text[previous:index].encode(encoding))
        raw = text[index:following]
        end = start + len(raw.encode(encoding))
        rows.append(Record(start, end, raw, value, [len(rows)]))
        previous = following
        index = space.match(text, following).end()
        if text[index:index + 1] == "]" and space.match(text, index + 1).end() == len(text):
            break
        if text[index:index + 1] != ",":
            raise ValueError("invalid_json_separator")
    return Table(list(columns), rows, None, None)


def parse(data, edition, delimiter=None):
    """Keep malformed, unsupported and oversized originals recoverable without partial writes."""
    encoding = {"UTF8": "utf-8", "LATIN1": "latin-1"}.get(edition.get("encoding"))
    if not encoding or len(data) > MAX_BYTES:
        raise ValueError("unsupported_original")
    text = data.decode(encoding)
    if "\x00" in text:
        raise ValueError("unsupported_original")
    if edition["format"] == "json" and delimiter is None:
        table = json_rows(text, encoding)
    elif edition["format"] == "csv":
        sep = delimiter or max(",;\t|", key=text.partition("\n")[0].count)
        if sep not in (",", ";", "\t", "|"):
            raise ValueError("invalid_separator")
        table = csv_rows(text, encoding, sep)
    else:
        raise ValueError("unsupported_format")
    if (not table.rows or len(table.columns) > MAX_COLUMNS or len(set(table.columns)) != len(table.columns)
            or any(not name.strip() or len(name) > 250 for name in table.columns)
            or any(r.end - r.start > 262144 for r in table.rows)):
        raise ValueError("invalid_table")
    json.dumps([row.values for row in table.rows], ensure_ascii=False, allow_nan=False).encode()
    if any(isinstance(value, str) and "\x00" in value for row in table.rows for value in row.values.values()):
        raise ValueError("invalid_cell")
    if any("\x00" in name for name in table.columns):
        raise ValueError("invalid_column")
    return table
