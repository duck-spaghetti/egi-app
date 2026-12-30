"""APP-05 explicit rehearsal suite, outside legacy live-profile discovery."""

import csv
from io import StringIO
import unittest
from uuid import uuid4

from checks.catalogue_samples import publish_sample
from checks.unified_fixture import installation
from checks.unified_native import ORIGIN
from app.backend.api.community.public import cell
from app.backend.api.directory.published import effective


class PublishedTests(unittest.TestCase):
    """Use only the attested public reader after independent synthetic publication."""

    @classmethod
    def setUpClass(cls):
        """Install a published remote catalogue and create an unpublished neighbour."""
        cls.site = cls.enterClassContext(installation())
        cls.target = cls.site.fixture.target
        cls.cid, cls.release = publish_sample(cls.target, cls.site.admin)
        with cls.target.editor(cls.site.admin, "catalogue_create") as (db, _):
            cls.hidden = db.execute("SELECT api.catalogue_create(%s,'private','Private')",
                                    (uuid4(),)).fetchone()[0]
        cls.client = cls.enterClassContext(cls.site.client())
        cls.community = f"/api/cataloghi/{cls.cid}"
        cls.export = f"/community/cataloghi/{cls.cid}/erogazioni.csv"
        cls.params = {"catalogue_id": str(cls.cid)}

    def test_scopes(self):
        """Reject omitted, forged, duplicated and contradictory selectors."""
        public = self.client.get("/api/public/areas").json()
        self.assertEqual([row["id"] for row in public], [str(self.cid)])
        self.assertEqual(self.client.get("/health").json()["services"], 1)
        self.assertEqual(self.client.get("/map").status_code, 303)
        self.assertEqual(self.client.get("/map", params=self.params).status_code, 200)
        self.assertEqual(self.client.get("/map", params={"catalogue_id": self.hidden}).status_code, 404)
        self.assertEqual(self.client.get("/map", params=dict(self.params, territory_id=uuid4())).status_code, 404)
        self.assertEqual(self.client.get("/api/public/services").status_code, 422)
        self.assertEqual(self.client.get(f"/map?catalogue_id={self.cid}&catalogue_id={self.cid}").status_code, 422)
        self.assertEqual(self.client.get(f"/api/cataloghi/{self.hidden}").status_code, 403)
        self.assertEqual(self.client.get(self.community, params={"release_id": str(uuid4())}).status_code, 409)

    def test_identical_delivery(self):
        """Compare all visible identities, denied stale details, CSV and HSDS relationships."""
        directory = self.client.get(self.community)
        self.assertEqual(directory.status_code, 200)
        self.assertNotIn('"token"', directory.text)
        data = directory.json()
        self.assertEqual(data["release_id"], self.release)
        offer, = data["rows"]
        self.assertIsNone(offer["point"])
        self.assertIsNone(offer["binding_id"])
        card, = self.client.get("/api/public/services", params=self.params).json()
        self.assertEqual((card["id"], card["version"]), (offer["service_id"], offer["version"]))
        self.assertEqual(card["release_id"], self.release)
        self.assertEqual(card["canonical_opening"]["status"], "unknown")
        self.assertIsNone(card["place"])
        path = "/api/public/services/" + card["id"]
        self.assertEqual(self.client.get(path, params=self.params).json()["contacts"], card["contacts"])
        self.assertEqual(self.client.get(path, params=dict(self.params, version=uuid4())).status_code, 409)
        result = self.client.get(self.export)
        self.assertEqual(result.status_code, 200)
        records = list(csv.DictReader(StringIO(result.content.decode("utf-8-sig"))))
        self.assertEqual([r["id"] for r in records], [offer["id"]])
        download = self.client.post(self.export, headers=ORIGIN, json=[offer["id"]])
        self.assertEqual(download.content, result.content)
        self.assertEqual(self.client.post(self.export, headers=ORIGIN, json=["stale"]).status_code, 409)
        self.assertEqual(self.client.post(self.export, json=[offer["id"]]).status_code, 403)
        self.assertEqual(len(self.client.post(self.export, headers=ORIGIN, json=[]).text.splitlines()), 1)
        reader = self.client.app.state.resources.community.public
        with reader.selection(self.cid, "fr") as view:
            self.assertEqual(view.header()["count"], 1)
            self.assertEqual(view.detail(card["id"])["name"], "Remote")
            self.assertEqual(view.supplements([card["id"]])[0]["version"], card["version"])
            self.assertIsInstance(view.facets(), dict)
            self.assertEqual(len(list(view.hsds("service", 1))), 1)
            self.assertFalse(list(view.hsds("service_at_location", 1)))

    def test_withdrawal(self):
        """An existing public release immediately respects a withdrawal and reinstatement."""
        card, = self.client.get(self.community).json()["rows"]
        with self.target.editor(self.site.admin, "withdraw_listing") as (db, _):
            withdrawal = db.execute("SELECT api.withdraw_listing(%s,%s,%s,'Private check')",
                                    (self.cid, card["service_id"], card["version"])).fetchone()[0]
        try:
            self.assertEqual(self.client.get(self.community).json()["rows"], [])
            self.assertEqual(self.client.get("/api/public/services", params=self.params).json(), [])
            self.assertEqual(self.client.post(self.export, headers=ORIGIN, json=[card["id"]]).status_code, 409)
        finally:
            with self.target.editor(self.site.admin, "reinstate_listing") as (db, _):
                db.execute("SELECT api.reinstate_listing(%s,%s,'Checked')", (self.cid, withdrawal))
        self.assertEqual(self.client.get(self.community).json()["rows"][0]["id"], card["id"])

    def test_clear_and_formula(self):
        """Honor site-level clears and quote formula-leading spreadsheet cells."""
        common = dict(prestations=["a"], contacts=["b"])
        self.assertEqual(effective(common, {"specific": {"contacts": []}})["contacts"], [])
        self.assertEqual(effective(common, {"specific": {}})["contacts"], ["b"])
        self.assertEqual(cell("  =4+1"), "'  =4+1")
