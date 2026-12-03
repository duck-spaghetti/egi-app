"""Parse original CSV and JSON records and retain byte coordinates for worksheet evidence."""
import csv
from decimal import Decimal
from io import StringIO
import json
import re

from .http import unique_object, reject_constant

MAX_FILE = 5 * 1024 * 1024
MAX_ROWS = 1000
MAX_COLUMNS = 256
VERSION = 'community-records/1'
WHITESPACE = re.compile(r'[ \n\r\t]*')


class FileProblem(ValueError):
    """Identify an invalid input with a logical record ordinal when available."""

    def __init__(self, code, record=None):
        """Keep diagnostics independent of private cell contents."""
        super().__init__(code)
        self.code = code
        self.record = record


def csv_index(raw, encoding, delimiter):
    """Return header and logical record boundaries, respecting quoted newlines and BOM."""
    codec = {'UTF8': 'utf-8', 'LATIN1': 'latin-1'}[encoding]
    text = raw.decode(codec)
    bom = 3 if encoding == 'UTF8' and text.startswith('\ufeff') else 0
    stream = StringIO(text.removeprefix('\ufeff') if bom else text, newline='')
    if not delimiter:
        try:
            delimiter = csv.Sniffer().sniff(stream.getvalue()[:8192], delimiters=',;\t').delimiter
        except csv.Error:
            delimiter = ','
    if delimiter not in (',', ';', '\t'):
        raise FileProblem('invalid_delimiter')
    offset = bom

    def lines():
        """Measure the original byte width of every physical line consumed by csv.reader."""
        nonlocal offset
        for line in stream:
            offset += len(line.encode(codec))
            yield line

    reader = csv.reader(lines(), delimiter=delimiter, strict=True)
    records, header = [], None
    start = 0  # The range of the first record includes any original BOM.
    data_count = 0
    header_no = None
    try:
        for row in reader:
            ordinal = len(records)
            if ordinal > MAX_ROWS * 2:
                raise FileProblem('too_many_records', ordinal)
            if row and header is None:
                header, header_no = row, ordinal
                if len(header) > MAX_COLUMNS:
                    raise FileProblem('too_many_columns', ordinal)
            elif row:
                data_count += 1
                if len(row) != len(header):
                    raise FileProblem('inconsistent_row_width', ordinal)
                if data_count > MAX_ROWS:
                    raise FileProblem('too_many_records', ordinal)
            records.append({'start':start, 'end':offset})
            start = offset
    except csv.Error:
        raise FileProblem('malformed_csv', len(records)) from None
    if not data_count:
        raise FileProblem('empty_worksheet')
    return {'parser_version':VERSION, 'settings':{'delimiter':delimiter,'header':True,'header_record':header_no},
            'records':records}


def json_index(raw, path):
    """Locate a selected record array or single object in the exact validated JSON."""
    text = raw.decode('utf-8-sig')
    decoder = json.JSONDecoder(object_pairs_hook=unique_object, parse_constant=reject_constant, parse_float=Decimal)
    doc = decoder.decode(text)
    # PostgreSQL jsonb cannot represent NUL or unpaired surrogate escapes.
    encoded = json.dumps(doc, ensure_ascii=False, allow_nan=False, default=str)
    if '\\u0000' in encoded and any('\x00' in s for s in json_strings(doc)):
        raise FileProblem('invalid_json')
    encoded.encode()
    cursor = WHITESPACE.match(text).end()
    selected = doc
    for key in path:
        if isinstance(selected, dict) and type(key) is str and key in selected:
            cursor += 1
            while True:
                key_value, end = decoder.raw_decode(text, WHITESPACE.match(text,cursor).end())
                cursor = WHITESPACE.match(text, WHITESPACE.match(text,end).end() + 1).end()
                if key_value == key:
                    break
                _, end = decoder.raw_decode(text,cursor)
                cursor = WHITESPACE.match(text,end).end() + 1
        elif isinstance(selected,list) and type(key) is int and 0 <= key < len(selected):
            cursor = WHITESPACE.match(text,cursor + 1).end()
            for _ in range(key):
                _, end = decoder.raw_decode(text,cursor)
                cursor = WHITESPACE.match(text,WHITESPACE.match(text,end).end() + 1).end()
        else:
            raise FileProblem('unknown_record_path')
        selected = selected[key]
    if not isinstance(selected,(dict,list)):
        raise FileProblem('expected_records')
    array = isinstance(selected,list)
    values = selected if array else [selected]
    if not 1 <= len(values) <= MAX_ROWS:
        raise FileProblem('too_many_records' if values else 'empty_worksheet')
    if array:
        cursor = WHITESPACE.match(text,cursor + 1).end()
    byte_cursor = len(raw) - len(text[cursor:].encode())
    records = []
    for ordinal, value in enumerate(values):
        if not isinstance(value,dict):
            raise FileProblem('expected_record_object',ordinal)
        _, end = decoder.raw_decode(text,cursor)
        end_byte = byte_cursor + len(text[cursor:end].encode())
        records.append({'start':byte_cursor,'end':end_byte,'path':[*path,ordinal] if array else path})
        if ordinal+1 < len(values):
            next_cursor = WHITESPACE.match(text,WHITESPACE.match(text,end).end() + 1).end()
            byte_cursor = end_byte + len(text[end:next_cursor].encode())
            cursor = next_cursor
    return {'parser_version':VERSION, 'settings':{'record_path':path}, 'records':records}


def json_strings(value):
    """Visit string values and keys to detect a PostgreSQL-incompatible NUL."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, list):
        for child in value:
            yield from json_strings(child)
    elif isinstance(value, dict):
        for key, child in value.items():
            yield key
            yield from json_strings(child)


def index_file(raw, fmt, encoding, delimiter=None, path=None):
    """Validate one bounded upload and build the trusted registration index."""
    if len(raw)>MAX_FILE:
        raise FileProblem('file_too_large')
    if b'\x00' in raw:
        raise FileProblem('invalid_encoding')
    try:
        if fmt=='csv' and encoding in ('UTF8','LATIN1'):
            return csv_index(raw,encoding,delimiter)
        if fmt=='json' and encoding=='UTF8':
            path = [] if path is None else path
            if not isinstance(path,list) or len(path)>32 or any(type(key) not in (str,int) for key in path):
                raise FileProblem('invalid_record_path')
            return json_index(raw,path)
    except FileProblem:
        raise
    except (UnicodeError, ValueError, RecursionError):
        raise FileProblem('invalid_json' if fmt=='json' else 'invalid_encoding') from None
    raise FileProblem('unsupported_format')
