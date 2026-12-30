"""APP-02 exercise a working copy, two committed members and independent restrictions."""

import hashlib
import unittest
from uuid import uuid4

import pyotp

from app.backend.api.community.desk import API
from checks import unified_native
from checks.worksheet_fixture import PrivateStore
from checks.catalogue_handoff import COMBINED, Partner, deliver_edition
from checks.unified_fixture import installation


def key():
    """Issue a new intent key for each logically distinct action."""
    return str(uuid4())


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


class DocumentaryTests(unittest.TestCase):
    """Drive the standalone samples through the canonical App and the new database only."""

    @classmethod
    def setUpClass(cls):
        """Start synthetic file buckets and two independent catalogues before the web runtime."""
        from checks.worksheet_fixture import originals, stores
        cls.site = cls.enterClassContext(installation())
        cls.cid = cls.site.example()
        cls.south = cls.site.example("south", "South")
        cls.deliveries = originals(cls.site)
        cls.archive = stores(cls.site.fixture.path)
        cls.client = cls.enterClassContext(cls.site.client(storage=cls.archive))
        cls.headers = unified_native.login(cls.client, cls.site.password)
        cls.visitor = cls.enterClassContext(cls.site.client("public"))

    def command(self, name, status=200, **values):
        """Submit a CSRF-bound private command and reject any unexpected HTTP outcome."""
        result = self.client.post(API + "/" + name, headers=self.headers, json=values)
        self.assertEqual(result.status_code, status, name + " " + str(result.status_code))
        return result.json()

    def sheet(self, uid):
        """Reload only the actor's current authorized selection."""
        return self.client.get(API, params={"uid": uid}).json()["preps"][0]

    def read_original(self, name, count):
        """Check exact bytes, successful retry and denial before interpreting anything."""
        from checks.worksheet_fixture import SAMPLES
        uid, acquisition = self.deliveries[name]
        path = f"{API}/{uid}/originals/{acquisition}"
        content = (SAMPLES / name).read_bytes()
        table = self.client.get(path + "/table").json()
        self.assertEqual(table["sha256"], hashlib.sha256(content).hexdigest())
        self.assertEqual(self.client.get(path + "/download").content, content)
        self.assertEqual(table["count"], count)
        with self.site.client(storage=self.archive) as peer:
            unified_native.login(peer, self.site.other, "other")
            self.assertEqual(peer.get(path + "/table").status_code, 403)
        args = dict(id=uid, acquisition=acquisition, columns=table["mapping"], sha256=table["sha256"],
                    delimiter=table["delimiter"], request_id=key())
        self.command("columns", 409, **dict(args, sha256="0" * 64))
        self.command("columns", 422, **dict(args, columns={"name": "absent"}))
        self.assertEqual(self.sheet(uid)["rows"], [])
        receipt = self.command("columns", **args)
        self.assertEqual(receipt, self.command("columns", **args))
        self.assertEqual(receipt["count"], count)
        self.command("columns", 409, **dict(args, request_id=key()))
        self.assertEqual(len(self.sheet(uid)["rows"]), count)
        records = self.client.get(f"{API}/{uid}/inputs", params={"run": receipt["run_id"]}).json()["records"]
        self.assertEqual(len(records), count + int(name.endswith(".csv")))
        for row in records:
            loc = row["locator"]
            self.assertEqual(content[loc["start_byte"]:loc["end_byte"]].decode(), loc["quote"])
        return uid, args

    def confirm(self, uid, row, protected=False, **changes):
        """Confirm the actual version, including a reason and explicit position policy."""
        v = dict(row["body"]["extensions"]["worksheet"], **changes)
        args = dict(id=uid, item=row["item_id"], expected=row["version"], request_id=key(),
                    values=v, reason="Review", protected=protected)
        result = self.command("confirm", **args)
        self.assertEqual(self.command("confirm", **args), result)
        self.command("confirm", 409, **dict(args, request_id=key()))
        return self.sheet(uid)["rows"][row["row"] - 1]

    def locate(self, uid, row):
        """Check the observation and its subsequent independent confirmation on one version."""
        site = row["body"]["places"][0]
        address = row["body"]["extensions"]["document"]["address_id"]
        args = dict(id=uid, item=row["item_id"])
        job = self.command("position", **args, expected=row["version"], binding=site["binding_id"],
                           address=address, request_id=key())
        check = dict(args, job=job["job_id"])
        self.assertIsNone(job["cached"])
        self.command("observe", 422, **check, longitude=12.48, latitude=None, accuracy="manual", attribution="Trial")
        observed = self.command("observe", **check, longitude=12.48, latitude=41.9, accuracy="manual",
                                attribution="Synthetic coordinates")
        self.command("position-review", **check, observation=observed["observation_id"],
                     approve=True, reason="Independent review of test input")
        return check, observed["observation_id"]

    def editorial(self, catalogue, operation, **args):
        """Use the verified publication and comparison commands under the same editor."""
        from app.backend.api.community.editorial import EDIT
        result = self.client.post(EDIT + "/" + operation, headers=self.headers,
                                  json=dict(catalogue_id=catalogue, **args))
        self.assertEqual(result.status_code, 200, operation + " " + str(result.status_code))
        return result.json()

    def view(self, catalogue, path):
        """Read a private catalogue at a named point in its lifecycle."""
        from app.backend.api.community.editorial import EDIT
        result = self.client.get(f"{EDIT}/{catalogue}/{path}")
        self.assertEqual(result.status_code, 200)
        return result.json()

    def adopt(self, catalogue, uid, version):
        """Stage, inspect and apply the two ready cards, leaving private dependencies unlisted."""
        revision = self.view(catalogue, "overview")["catalogue"]["revision"]
        stage = self.editorial(catalogue, "stage", preparation_id=uid, version=version,
                               request_id=key(), revision=revision)
        comparison = self.view(catalogue, "adoptions/" + stage["adoption_id"])
        self.assertEqual((comparison["selected"], comparison["pending"]), (2, 0))
        self.editorial(catalogue, "apply", adoption_id=stage["adoption_id"], token=stage["token"], reason="Test")
        return self.view(catalogue, "snapshot")["rows"]

    def public(self, end):
        """Exercise the same URLs as both a visitor and the authenticated operator."""
        import csv
        from io import StringIO
        url = "/api/cataloghi/" + self.cid
        export = "/community/cataloghi/" + self.cid + "/erogazioni.csv"
        for client in (self.visitor, self.client):
            if end is None:
                self.assertEqual(client.get(url).status_code, 403)
                self.assertEqual(client.get(export).status_code, 403)
                self.assertEqual(client.get("/api/public/areas").json(), [])
                continue
            community = client.get(url).json()
            mapped = client.get(url + "?view=map").json()
            self.assertEqual(community["release_id"], mapped["release_id"])
            rows = {r["name"]: r for r in community["rows"]}
            self.assertEqual(set(rows), {"Centro Blu", "Mensa Aurora"})
            self.assertEqual(len(mapped["rows"]), 2)
            self.assertEqual({r["id"]: r["version"] for r in mapped["rows"]},
                             {r["service_id"]: r["version"] for r in rows.values()})
            blu = rows["Centro Blu"]
            self.assertIn("09:00–" + end, blu["hours"])
            card = next(r for r in mapped["rows"] if r["id"] == blu["service_id"])
            self.assertIn(end, str(card["hours_display"]["days"]))
            self.assertEqual(card["place"]["binding_id"], blu["binding_id"])
            self.assertEqual(rows["Mensa Aurora"]["address"], "Via del Corso 22")
            self.assertNotIn("worksheet", str(community))
            self.assertNotIn("extensions", str(mapped))
            full = list(csv.DictReader(StringIO(client.get(export).content.decode("utf-8-sig"))))
            self.assertEqual(len(full), 2)
            subset = client.post(export, headers=unified_native.ORIGIN, json=[blu["id"]])
            only, = list(csv.DictReader(StringIO(subset.content.decode("utf-8-sig"))))
            self.assertEqual((only["name"], only["hours"]), ("Centro Blu", blu["hours"]))
        if end:
            from uuid import UUID
            reader = self.client.app.state.resources.community.public
            with reader.selection(UUID(self.cid), "it") as selected:
                self.assertEqual(len(list(selected.hsds("service_at_location", 1))), 2)
            return rows

    def release(self, previous, public_end):
        """Ensure neither a frozen candidate nor approval can advance the active release."""
        revision = self.view(self.cid, "overview")["catalogue"]["revision"]
        candidate = self.editorial(self.cid, "candidate", request_id=key(), revision=revision,
                                   reason="Ready", previous=previous)
        self.public(public_end)
        proof = self.editorial(self.cid, "review", **candidate, approved=True, prior_approval=None, reason="Approve")
        self.public(public_end)
        self.editorial(self.cid, "activate", **candidate, **proof, previous=previous, reason="Publish")
        return candidate["release_id"]

    def test_independent_editions(self):
        """Keep two JSON inputs separate, including literal path zero and protected positions."""
        for name in ("Elenco.json", "Fonte-comune.json"):
            uid, _ = self.read_original(name, 2)
            row = self.sheet(uid)["rows"][1]
            protected = self.confirm(uid, row, protected=True)
            self.assertNotIn("places", protected["body"])
            self.assertEqual(protected["status"], "ready")

    def test_two_releases(self):
        """Reproduce P04–P10 downstream of a real, precommitted original in a private file bucket."""
        uid, columns = self.read_original("Roma-demo.csv", 4)
        one, two, *waiting = self.sheet(uid)["rows"]
        from copy import deepcopy
        forged = deepcopy(one["body"])
        forged["extensions"]["document"]["columns"]["name"] = "via"
        change = dict(key=one["key"], kind="service", expected=one["version"], state="partial", body=forged)
        self.command("save", 422, id=uid, request_id=key(), rows=[change], reason="Changed evidence")
        self.command("save", 422, id=uid, request_id=key(), rows=[dict(change, body=one["body"], state="ready")],
                     reason="Unreviewed")
        self.assertEqual(self.sheet(uid)["rows"][0], one)
        first = self.confirm(uid, one)
        job, observation = self.locate(uid, first)
        corrected = self.confirm(uid, first, street="Via del Corso", number="22")
        self.command("position-review", 409, **job, observation=observation, approve=False, reason="Stale")
        self.locate(uid, corrected)
        self.confirm(uid, two)
        self.command("columns", **columns)
        sheet = self.sheet(uid)
        self.assertEqual(sheet["counts"], {"ready": 2, "later": 2})
        self.assertEqual(sheet["rows"][2:], waiting)
        version = self.command("freeze", id=uid, rev=sheet["rev"], request_id=key())["version"]
        for catalogue in (self.cid, self.south):
            rows = self.adopt(catalogue, uid, version)
            self.assertEqual(len(rows), 2)
        self.public(None)
        first_release = self.release(None, None)
        first_rows = self.public("12:00")
        blu = self.sheet(uid)["rows"][1]
        updated = self.confirm(uid, blu, hours="Martedì 9-13")
        self.assertEqual(updated["body"]["places"], blu["body"]["places"])
        next_version = self.command("freeze", id=uid, rev=self.sheet(uid)["rev"], request_id=key())["version"]
        working = self.adopt(self.cid, uid, next_version)
        self.assertIn("13:00", next(r for r in working if r["name"] == "Centro Blu")["hours"])
        self.public("12:00")
        self.release(first_release, "12:00")
        second_rows = self.public("13:00")
        self.assertEqual(first_rows["Mensa Aurora"]["version"], second_rows["Mensa Aurora"]["version"])
        self.assertNotEqual(first_rows["Centro Blu"]["version"], second_rows["Centro Blu"]["version"])
        self.assertEqual(first_rows["Centro Blu"]["binding_id"], second_rows["Centro Blu"]["binding_id"])
        south = self.view(self.south, "snapshot")["rows"]
        self.assertIn("12:00", next(r for r in south if r["name"] == "Centro Blu")["hours"])
