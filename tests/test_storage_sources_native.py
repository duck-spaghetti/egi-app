"""Run source adapters against generated captures and owned SQL."""

import io
import json
import os
from pathlib import Path
import unittest
from uuid import uuid4

import psycopg

from egi_archive.objects import S3Objects, ArchiveError
from sync.archive_flows import ArchiveFlows, ArchiveScope
from importers.source_archive import SourceArchive
from test_storage_flow_native import SyntheticSDK


@unittest.skipUnless(os.environ.get("SGF_OWNED_SOCKET"), "requires owned SGF harness")
class SourceFlowTests(unittest.TestCase):
    """Use real SQL and source parsers with a network-free object provider."""

    @classmethod
    def setUpClass(cls):
        """Create a dedicated synthetic library actor and scope."""
        params = dict(host=os.environ["SGF_OWNED_SOCKET"], port=55439, dbname="sgf_synthetic")
        with psycopg.connect(**params, user=os.environ["SGF_ADMIN"]) as db:
            db.execute("CREATE ROLE egi_sgf_source LOGIN IN ROLE egi_archive_writer,egi_library_operator")
            actor = db.execute("INSERT INTO governance.actors(database_role,display_name) VALUES('egi_sgf_source','Synthetic source actor') RETURNING actor_id").fetchone()[0]
            cls.library = db.execute("""INSERT INTO editorial.preparation_library(owner_actor_id,title,state,binding_kind,binding_ref)
                VALUES(%s,'Synthetic source library','working','derived','synthetic-source') RETURNING preparation_id""",
                (actor,)).fetchone()[0]
            cls.source = db.execute("SELECT source_id FROM sources.registry WHERE code='sgf-synthetic'").fetchone()[0]
        cls.connections = staticmethod(lambda: psycopg.connect(**params, user="egi_sgf_source"))
        cls.sdk = SyntheticSDK()
        original = S3Objects(cls.sdk, "synthetic-originals", "local-test")
        derived = S3Objects(cls.sdk, "synthetic-extractions", "local-test")
        cls.flows = ArchiveFlows(cls.connections, original, derived)
        cls.adapter = SourceArchive(cls.flows, ArchiveScope("library", cls.library),
                                    "synthetic-source", cls.source, Path(os.environ["SGF_ROOT"]))

    def test_helpinet_and_replay(self):
        """Retain the original and replay the real Helpinet extraction without fetch."""
        rules = dict(source_code="helpinet", dataset_code="synthetic", recipe_version="helpinet/1",
                     directory_url="https://synthetic.invalid/helpinet")
        raw = json.dumps([{"identifier": "group", "servizi": [{"identifier": "service"}]}]).encode()
        calls = []
        def fetch(url):
            """Serve only the explicitly expected synthetic URL."""
            self.assertEqual(url, rules["directory_url"])
            calls.append(url)
            return raw, 200, {}
        capture = self.adapter.acquire("helpinet", rules, uuid4(), fetch)
        key = uuid4()
        receipt, first = self.adapter.extract(capture["acquisition_id"], key, rules)
        count = len(self.sdk.puts)
        replay, second = self.adapter.extract(capture["acquisition_id"], key, rules)
        self.assertEqual(receipt, replay)
        self.assertEqual(first, second)
        self.assertEqual([r["record_kind"] for r in first.records], ["source_group", "service"])
        self.assertEqual(len(self.sdk.puts), count)
        self.assertEqual(len(calls), 1)

    def test_scuolemigranti(self):
        """Run the existing KML parser on a generated placemark."""
        rules = dict(source_code="scuolemigranti", dataset_code="synthetic",
                     recipe_version="mymaps/1", map_id="synthetic")
        raw = b'<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Test</name></Placemark></Document></kml>'
        capture = self.adapter.acquire("scuolemigranti", rules, uuid4(), lambda url: (raw, 200, {}))
        _, result = self.adapter.extract(capture["acquisition_id"], uuid4(), rules)
        self.assertEqual(result.records[0]["name"], "Test")

    def test_failed_parser_retains_capture(self):
        """A failed parser does not fetch again or delete the original."""
        rules = dict(source_code="helpinet", dataset_code="synthetic", recipe_version="helpinet/1",
                     directory_url="https://synthetic.invalid/helpinet")
        capture = self.adapter.acquire("helpinet", rules, uuid4(), lambda url: (b"{broken", 200, {}))
        count = len(self.sdk.puts)
        for _ in range(2):
            with self.assertRaises(ArchiveError):
                self.adapter.extract(capture["acquisition_id"], uuid4(), rules)
        self.assertEqual(len(self.sdk.puts), count)


if __name__ == "__main__":
    unittest.main()
