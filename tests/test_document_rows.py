"""Exercise byte-preserving table recognition without a running catalogue."""

import csv
import unittest

from fastapi import HTTPException

from app.backend.api.community.document_review import schedule
from app.backend.api.community.document_rows import MAX_BYTES, parse


CSV = {"encoding": "UTF8", "format": "csv"}
JSON = {"encoding": "UTF8", "format": "json"}


class TableTests(unittest.TestCase):
    """Distinguish physical lines, logical records, original quotes and typed JSON paths."""

    def test_csv_offsets_and_escaped_values(self):
        """Keep original line endings, the BOM and non-ASCII characters in evidence."""
        data = '\ufeffnome;comune;descrizione\r\n"Caffè";Roma;"Servizio\r\n""Gratis"""\r\n\r\nB;Torino;\r\n'.encode()
        table = parse(data, CSV)
        self.assertEqual(len(table.rows), 2)
        self.assertEqual(table.delimiter, ";")
        self.assertEqual(table.suggestions(), {"name": "nome", "city": "comune", "description": "descrizione"})
        for row in [table.header, *table.rows]:
            self.assertEqual(data[row.start:row.end].decode(), row.quote)
        first = table.rows[0]
        self.assertEqual(first.values["descrizione"], 'Servizio\r\n"Gratis"')
        self.assertEqual(first.observation("1", table.columns)["facts"]["descrizione"], 'Servizio\r\n""Gratis""')
        self.assertNotIn("descrizione", table.rows[1].observation("2", table.columns)["facts"])

    def test_latin1_and_ambiguous_names(self):
        """Do not suggest a single name column when two supported aliases appear."""
        data = 'nome|name|comune\nCaffè|Tea|Roma\nDue|Two|Forlì'.encode("latin-1")
        table = parse(data, dict(CSV, encoding="LATIN1"), "|")
        self.assertEqual(table.suggestions(), {"city": "comune"})
        last = table.rows[-1]
        self.assertEqual(data[last.start:last.end].decode("latin-1"), last.quote)

    def test_typed_array(self):
        """Index paths start at zero and Unicode escape sequences retain their source spelling."""
        data = ' \n[ {"nome":"Città", "numero":0},\n{"nome":"\\u00e0", "valido":false} ]\t'.encode()
        table = parse(data, JSON)
        self.assertEqual(table.columns, ["nome", "numero", "valido"])
        for index, row in enumerate(table.rows):
            self.assertEqual(data[row.start:row.end].decode(), row.quote)
            self.assertEqual(row.path, [index])
        self.assertEqual(table.rows[0].observation("0", table.columns)["facts"]["numero"], 0)
        self.assertIs(table.rows[1].observation("1", table.columns)["facts"]["valido"], False)
        self.assertEqual(table.rows[1].values["nome"], "à")

    def test_invalid_shapes(self):
        """Reject ambiguous, malformed, oversized and lossy sources before any processing run."""
        for data in (b"[]", b'[{"x":0,"x":1}]', b'[{"x":[]}]', b'[{"x":null},]', b'[{"x":1}]1',
                     b'[{"x":NaN}]', b'[{"x":1e999}]', b'[{"x":"\\u0000"}]', b'[{"x":"\\ud800"}]'):
            with self.subTest(data=data), self.assertRaises(ValueError):
                parse(data, JSON)
        for data in (b"", b"a\n", b"a,a\n1,2", b"n,c\n1", b'a,b\n"end,b', b"a\n\x00", b"a\n\xff"):
            with self.subTest(data=data), self.assertRaises((csv.Error, ValueError)):
                parse(data, CSV)
        with self.assertRaises(ValueError):
            parse(b"x" * (MAX_BYTES + 1), CSV)

    def test_schedule(self):
        """Preserve overnight ranges without turning incomplete input into assumed times."""
        day = schedule("Martedì 22:30–1:15")[0]["days"][0]
        self.assertEqual(day["weekday"], 2)
        self.assertEqual(day["intervals"], [{"opens": "22:30", "closes": "01:15", "end_day_offset": 1}])
        for malformed in ("Sabato", "Domenica 14", "Martedì 9-9", "Giovedì 9-25"):
            with self.subTest(malformed=malformed), self.assertRaises(HTTPException):
                schedule(malformed)
