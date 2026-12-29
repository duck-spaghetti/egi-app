"""Exercise the desk routes against ephemeral tables, never the active library."""
import json
import sqlite3
import unittest
from contextlib import contextmanager
from unittest.mock import patch

from .test_community import private, public


class Library(unittest.TestCase):
    def test_reversible_metadata(self):
        route = "/api/worksheet/manage"
        item = dict(id="sample", rev=1, source="Fonte", history=[], pending=False, rows=[])
        db = sqlite3.connect(":memory:", check_same_thread=False)
        self.addCleanup(db.close)
        db.execute("create table preparations(id text primary key, body text)")
        db.execute("create table history(id, rev, at, body)")
        db.execute("insert into preparations values(?,?)", ("sample", json.dumps(item)))

        class Adapter:
            def execute(self, query, values):
                return db.execute(query.replace("%s", "?"), values)

        @contextmanager
        def temporary(write):
            self.assertTrue(write)
            yield Adapter()

        def apply(action, rev, name="", status=200):
            result = private.post(route, json=dict(id="sample", action=action, rev=rev, name=name))
            self.assertEqual(result.status_code, status, result.text)
            return json.loads(db.execute("select body from preparations").fetchone()[0])

        with patch("community.sheets.api.connection", temporary):
            self.assertEqual(public.post(route, json={}).status_code, 404)
            self.assertEqual(apply("rename", 1, "   ", 422), item)
            renamed = apply("rename", 1, "Nuovo nome")
            self.assertEqual(renamed["displayName"], "Nuovo nome")
            self.assertEqual(apply("trash", 1, status=422), renamed)
            self.assertTrue(apply("trash", 2)["trashed"])
            apply("rename", 3, "Errore", 422)
            restored = apply("restore", 3)
            self.assertFalse(restored["trashed"])
            self.assertEqual(restored["source"], "Fonte")
            self.assertEqual(restored["displayName"], "Nuovo nome")
            self.assertEqual(restored["rev"], 4)
            self.assertEqual(db.execute("select count(*) from history").fetchone()[0], 3)
