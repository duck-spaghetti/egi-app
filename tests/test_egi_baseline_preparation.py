"""APP-02 exercise a working copy, two committed members and independent restrictions."""

import hashlib
import unittest
from uuid import uuid4

import pyotp

from app.backend.api.community.desk import API
from checks import unified_native
from checks.catalogue_handoff import COMBINED, Partner, deliver_edition
from checks.unified_fixture import installation


def key():
    """Issue a new intent key for each logically distinct action."""
    return str(uuid4())


class PrivateStore:
    """Open actual files delivered by the isolated importer under one fixed fixture bucket."""

    def __init__(self, path, bucket):
        """Keep all object paths inside this disposable trial."""
        self.root = path / "archive" / "objects" / bucket
        self.last = None

    def open(self, ref):
        """Reject a wrong descriptor or region before opening any bytes."""
        if (ref.region, ref.bucket) != ("local-test", self.root.name):
            raise ValueError("unexpected_bucket")
        self.last = (self.root / ref.key).resolve(strict=True)
        if not self.last.is_relative_to(self.root):
            raise ValueError("unexpected_object")
        return self.last.open("rb")


class PreparationTests(unittest.TestCase):
    """Use the verified browser login and a private installation for every operation."""

    @classmethod
    def setUpClass(cls):
        """Provision the source and verify the producer's committed receipts."""
        from egi_archive.resources import StorageResources
        cls.site = cls.enterClassContext(installation())
        fixture = cls.site.fixture
        cls.partner = Partner(fixture, COMBINED)
        cls.source, cls.prep, _, cls.receipt = deliver_edition(fixture, fixture.target, cls.site.admin, cls.partner)
        cls.originals = PrivateStore(fixture.path, "originals")
        stores = StorageResources("read", cls.originals, PrivateStore(fixture.path, "extractions"))
        cls.client = cls.enterClassContext(cls.site.client(storage=stores))
        cls.headers = unified_native.login(cls.client, cls.site.admin_password, "testadmin",
                                           code=pyotp.TOTP(cls.site.admin_secret).now())
        cls.path = f"{API}/{cls.prep}"

    def send(self, operation, status=200, **body):
        """Require the expected HTTP status and avoid logging the body on error."""
        result = self.client.post(API + "/" + operation, headers=self.headers, json=body)
        self.assertEqual(result.status_code, status, operation + " " + str(result.status_code))
        return result.json()

    def test_compare_recover_and_conflicts(self):
        """Preserve old versions and distinguish an absent field from a replacement."""
        uid = self.send("create", title="Prima prova", request_id=key())["id"]
        body = dict(name="Centro", original_language="it")
        entry = dict(kind="organization", key="org", state="ready", expected=None, body=body)
        first = self.send("save", id=uid, request_id=key(), rows=[entry], reason="First")
        frozen = self.send("freeze", id=uid, request_id=key(), rev=first["revision"])
        head = first["items"][0]
        changed = dict(entry, expected=head["item_version"], body=dict(body, description="Centro di ascolto"))
        second = self.send("save", id=uid, request_id=key(), rows=[changed], reason="Second")
        self.send("save", 409, id=uid, request_id=key(), rows=[dict(entry, key="other"), changed], reason="Stale")
        latest = self.send("freeze", id=uid, request_id=key(), rev=second["revision"])
        compared = self.client.get(f"{API}/{uid}/compare", params=dict(previous=frozen["version"],
                                                                      current=latest["version"])).json()
        self.assertEqual([x["outcome"] for x in compared], ["changed"])
        history = self.client.get(f"{API}/{uid}/history/" + head["item_id"]).json()
        self.assertEqual([x["reason"] for x in history], ["Second", "First"])
        args = dict(id=uid, current=history[0]["version"], origin=history[1]["version"], fields=["description"])
        preview = self.send("preview", **args)
        self.assertFalse(preview["changes"]["description"]["restored_present"])
        stale = self.send("preview", **args)
        undo = dict(id=uid, preview_id=preview["preview_id"], reason="Undo")
        applied = self.send("recover", **undo)
        self.assertEqual(self.send("recover", **undo)["item_version"], applied["item_version"])
        self.send("recover", 409, **dict(undo, preview_id=stale["preview_id"]))
        restored = self.client.get(API, params={"uid": uid}).json()["preps"][0]
        self.assertEqual(len(restored["rows"]), 1)
        self.assertNotIn("description", restored["rows"][0]["body"])

    def test_edition_source_and_digest(self):
        """Select CSV and JSON fields and require matching content before yielding a download."""
        data = self.receipt
        originals = self.client.get(self.path + "/inputs").json()
        self.assertEqual(len(originals["observations"]), 2)
        records = self.client.get(self.path + "/inputs", params={"run": originals["runs"][0]["run_id"]}).json()
        self.assertEqual(len(records["records"]), 2)
        assertion = records["records"][0]["assertions"][0]["assertion_id"]
        self.assertEqual(self.client.get(self.path + "/passages/" + assertion).status_code, 200)
        self.assertEqual(self.client.get(self.path + "/editions").json(), [data["sealed"]])
        for member, selector, expected in (("locations", [1], "A,B"), ("schools", ["name"], "Caffè")):
            resolved = self.send("value", id=str(self.prep), edition=data["sealed"]["edition_id"],
                                 member=member, record=member, path=selector)
            self.assertEqual(resolved["value"], expected)
        path = self.path + "/originals/" + data["first"]
        metadata = self.client.get(path).json()
        self.assertFalse({"key", "bucket", "region"} & metadata.keys())
        download = self.client.get(path + "/download")
        self.assertEqual(download.status_code, 200)
        self.assertEqual(download.content, b'1,"A,B"')
        self.assertEqual(hashlib.sha256(download.content).hexdigest(), metadata["sha256"])
        extraction = self.client.get(path + "/download", params={"extraction": data["extraction"]})
        self.assertEqual(extraction.content, b"[]")
        current = self.originals.last
        current.write_bytes(b'1,"A,C"')
        try:
            self.assertEqual(self.client.get(path + "/download").status_code, 503)
        finally:
            current.write_bytes(download.content)

    def test_link_does_not_transfer_rights(self):
        """An original can be linked twice without granting access to a peer."""
        uid = self.send("create", request_id=key(), title="Other context")["id"]
        args = dict(id=uid, acquisition=self.receipt["first"], request_id=key(), revision=0)
        first = self.send("link", **args)
        self.assertEqual(first["revision"], 1)
        self.assertEqual(self.send("link", **args), first)
        other = f"{API}/{uid}/originals/" + self.receipt["first"]
        self.assertEqual(self.client.get(other + "/download").content, b'1,"A,B"')
        with self.site.client() as peer:
            headers = unified_native.login(peer, self.site.other, "other")
            for path in (other, other + "/download", self.path + "/inputs"):
                self.assertEqual(peer.get(path).status_code, 403)
            own = peer.post(API + "/create", json=dict(title="Private", request_id=key()), headers=headers).json()["id"]
            self.assertEqual(peer.post(API + "/link", json=dict(args, id=own), headers=headers).status_code, 403)


def load_tests(loader, tests, pattern):
    """Include blank sheets, restart, trash, stale revisions and second-user denial."""
    tests.addTests(loader.loadTestsFromModule(unified_native))
    return tests
