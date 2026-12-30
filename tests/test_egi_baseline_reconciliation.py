"""APP-03/04 private HTTP rehearsal with real role, selection and activation checks."""

import unittest
from uuid import uuid4

import pyotp

from app.backend.api.community.desk import API
from app.backend.api.community.editorial import EDIT
from checks.unified_fixture import installation
from checks.unified_native import ORIGIN, login


def key():
    """Issue a synthetic request ID only for a newly chosen intent."""
    return str(uuid4())


class Editorial(unittest.TestCase):
    """Drive the same HTTP contracts as Community on disposable PostgreSQL."""

    @classmethod
    def setUpClass(cls):
        """Use a verified administrator, a scoped operator and an unprivileged peer."""
        cls.site = cls.enterClassContext(installation())
        cls.cid = cls.site.example()
        cls.client = cls.enterClassContext(cls.site.client())
        cls.auth = login(cls.client, cls.site.password)
        cls.root = EDIT + "/" + cls.cid

    def send(self, operation, status=200, **body):
        """Keep assertions free from secrets and request bodies."""
        response = self.client.post(EDIT + "/" + operation, headers=self.auth,
                                    json=dict(catalogue_id=self.cid, **body))
        self.assertEqual(response.status_code, status, operation + " " + str(response.status_code))
        return response.json()

    def get(self, path):
        """Require one authorized response rather than interpreting a denial as empty."""
        response = self.client.get(self.root + path)
        self.assertEqual(response.status_code, 200, path + " " + str(response.status_code))
        return response.json()

    def test_create_and_scope(self):
        """Only an administrator with a verified second factor creates the first catalogue."""
        body = dict(request_id=key(), title="Nord", slug="north")
        url = EDIT + "/create"
        self.assertEqual(self.client.post(url, headers=self.auth, json=body).status_code, 403)
        self.assertEqual(self.client.post(url, headers=ORIGIN, json=body).status_code, 403)
        with self.site.client() as client:
            self.assertEqual(client.get(self.root + "/overview").status_code, 401)
            login(client, self.site.other, "other")
            for path in ("/overview", "/inbox", "/snapshot"):
                self.assertEqual(client.get(self.root + path).status_code, 403)
        with self.site.client() as admin:
            proof = login(admin, self.site.admin_password, "testadmin", code=pyotp.TOTP(self.site.admin_secret).now())
            created = admin.post(url, headers=proof, json=body)
            self.assertEqual(created.status_code, 200)
            self.assertEqual(admin.post(url, headers=proof, json=body).json(), created.json())
            cid = created.json()["catalogue_id"]
            self.assertEqual(self.client.get(EDIT + "/" + cid + "/overview").status_code, 403)
            policy = dict(catalogue_id=cid, revision=0, general=True, enabled=False, new_service=True, reason="Test")
            self.assertEqual(admin.post(EDIT + "/policy", headers=proof, json=policy).status_code, 200)
            self.assertEqual(admin.post(EDIT + "/policy", headers=proof, json=policy).status_code, 409)

    def test_working_review_release(self):
        """Review one proposal, inspect private adoption and only then make it visible."""
        self.assertEqual(self.client.get("/api/public/areas").json(), [])
        self.assertEqual(self.get("/snapshot")["rows"], [])
        report = self.send("manual", request_id=key(), name="Centro Blu")["report_id"]
        path = "/inbox/" + report
        self.assertEqual(self.get("/inbox?scope=general")[0]["report_id"], report)
        detail = self.get(path)
        entry = detail["entries"][0]["entry_id"]
        args = dict(report_id=report, reason="Checked")
        self.send("relocate", **args, revision=0, lat=41.9, lon=12.4)
        args["entry_id"] = entry
        self.send("decision", 409, **args, revision=0, decision="defer")
        for rev, decision in enumerate(("defer", "resume", "dismiss", "reopen"), 1):
            self.send("decision", **args, revision=rev, decision=decision)
        item = self.get(path + "/item")
        self.assertEqual(self.client.get(API, params={"uid": item["preparation_id"]}).status_code, 403)
        body = dict(name="Centro Blu", original_language="it", delivery_mode="online",
                    contacts=[dict(channel="web", value="https://example.invalid", is_public=True)])
        corrected = self.send("correct", **args, revision=5, request_id=key(), expected=item["version"], body=body)
        self.send("decision", **args, revision=6, version=corrected["version"], decision="accept")
        item = self.get(path + "/item")
        frozen = self.send("intake-freeze", request_id=key(), revision=item["revision"], reason="Ready")
        overview = self.get("/overview")["catalogue"]
        stage = self.send("stage", **frozen, request_id=key(), revision=overview["revision"])
        pending = self.get("/adoptions/" + stage["adoption_id"])
        self.assertEqual((pending["pending"], pending["selected"]), (0, 1))
        self.assertEqual(self.get("/snapshot")["rows"], [])
        apply = dict(adoption_id=stage["adoption_id"], token=stage["token"], reason="Verified")
        self.send("apply", 409, **dict(apply, token=key()))
        self.send("apply", **apply)
        working = self.get("/snapshot")["rows"]
        self.assertEqual([row["name"] for row in working], ["Centro Blu"])
        self.assertEqual(self.client.get("/api/public/areas").json(), [])
        release = self.publish(None)
        public = "/api/cataloghi/" + self.cid
        first = self.client.get(public).json()
        self.assertEqual(first["release_id"], release)
        self.assertEqual(first["rows"], working)
        row = first["rows"][0]
        hold = self.send("withdraw", listing_id=row["service_id"], version=row["version"], reason="Withdrawal")
        self.assertEqual(self.client.get(public).json()["rows"], [])
        self.send("reinstate", **hold, reason="Checked again")
        self.assertEqual(self.client.get(public).json()["rows"], working)
        second = self.publish(release)
        third = self.publish(second, restore=release)
        self.assertEqual(len({release, second, third}), 3)
        history = self.get("/overview")["releases"]
        self.assertEqual(history[0]["restored_from"], release)

    def publish(self, previous, restore=None):
        """Compare candidate and prior public selection, reject superseded approvals and stale activation."""
        revision = self.get("/overview")["catalogue"]["revision"]
        freeze = dict(request_id=key(), revision=revision, reason="Checked", previous=previous, restore=restore)
        release = self.send("candidate", **freeze)
        self.assertEqual(self.send("candidate", **freeze), release)
        candidate = release["release_id"]
        changes = self.get("/releases/" + candidate + ("?previous=" + previous if previous else ""))
        self.assertTrue(changes)
        self.assertTrue(self.get("/snapshot?mode=preview&release=" + candidate)["rows"])
        reviewed = self.send("review", **release, approved=False, prior_approval=None, reason="Inspect")
        proof = self.send("review", **release, approved=True, prior_approval=reviewed["approval_id"], reason="Approve")
        self.assertEqual(self.get("/overview")["catalogue"]["active_release"], previous)
        self.send("activate", 409, **release, **reviewed, previous=previous, reason="Stale")
        self.send("activate", **release, **proof, previous=previous, reason="Publish")
        self.send("activate", 409, **release, **proof, previous=previous, reason="Repeat")
        return candidate


class Comparison(unittest.TestCase):
    """Make independent, reversible human decisions over two real acquisition versions."""

    @classmethod
    def setUpClass(cls):
        """Keep two catalogues, an unprivileged user and the source grants separate."""
        from checks.worksheet_fixture import originals, stores
        cls.site = cls.enterClassContext(installation())
        cls.north = cls.site.example()
        cls.south = cls.site.example("south", "Sud")
        cls.deliveries = originals(cls.site, files=("Roma-demo.csv", "Elenco.json"))
        cls.client = cls.enterClassContext(cls.site.client(storage=stores(cls.site.fixture.path)))
        cls.auth = login(cls.client, cls.site.password)

    def send(self, operation, status=200, **body):
        """Exercise the desk with its own CSRF-bound identity."""
        response = self.client.post(EDIT + "/" + operation, headers=self.auth,
                                    json=dict(catalogue_id=self.cid, **body))
        self.assertEqual(response.status_code, status, operation + " " + str(response.status_code))
        return response.json()

    def get(self, path):
        """Retrieve an authorized comparison, snapshot or current revision."""
        result = self.client.get(EDIT + "/" + self.cid + "/" + path)
        self.assertEqual(result.status_code, 200)
        return result.json()

    def prepare(self, name, index):
        """Admit one documentary service from a file, keeping other rows in progress."""
        uid, acquisition = self.deliveries[name]

        def post(op, **body):
            """Make a new private worksheet intent."""
            result = self.client.post(API + "/" + op, headers=self.auth,
                                      json=dict(id=uid, request_id=key(), **body))
            self.assertEqual(result.status_code, 200, op + " " + str(result.status_code))
            return result.json()

        def read():
            """Read the head produced by the web adapter."""
            return self.client.get(API, params={"uid": uid}).json()["preps"][0]

        table = self.client.get(f"{API}/{uid}/originals/{acquisition}/table").json()
        post("columns", acquisition=acquisition, sha256=table["sha256"],
             delimiter=table["delimiter"], columns=table["mapping"])
        row = read()["rows"][index]
        post("confirm", item=row["item_id"], expected=row["version"], values=row["body"]["extensions"]["worksheet"],
             protected=False, reason="Checked sample")
        selected = read()
        version = post("freeze", rev=selected["rev"])["version"]
        return dict(preparation_id=uid, version=version), selected["rows"][index]

    def stage(self, sheet, row, *pairs):
        """Request only the chosen member and explicitly name additional comparisons."""
        revision = self.get("overview")["catalogue"]["revision"]
        stage = self.send("stage", **sheet, pins=[row["version"]], pairs=pairs, revision=revision, request_id=key())
        view = self.get("adoptions/" + stage["adoption_id"])
        self.assertEqual(view["token"], stage["token"])
        self.assertEqual(view["selected"], 1)
        return dict(adoption_id=stage["adoption_id"], token=stage["token"]), view

    def test_decisions_are_local(self):
        """Cancel an uncommitted union, distinguish in Roma and merge by field in Sud."""
        a, blue = self.prepare("Roma-demo.csv", 1)
        b, portico = self.prepare("Elenco.json", 0)
        pair = [blue["item_id"], portico["item_id"]]
        service = dict(name=blue["name"], original_language="it", description=portico["body"]["description"])
        choices = {"name": {"mode": "source", "from": blue["version"]},
                   "description": {"mode": "source", "from": portico["version"]}}
        merge = dict(decision="same", items=pair, body=service, choices=choices, reason="Cross-check")
        for self.cid in (self.north, self.south):
            first, view = self.stage(a, blue)
            self.assertEqual(view["pending"], 0)
            self.send("apply", **first, reason="First source")
            pending, view = self.stage(b, portico, pair)
            case, = view["cases"]
            self.assertEqual(case["kind"], "duplicate")
            self.assertEqual({case["left_version"], case["right_version"]}, {blue["version"], portico["version"]})
            self.send("apply", 409, **pending, reason="Not resolved")
            self.send("resolve", 422, **pending, **dict(merge, body=dict(service, name="Unrelated")))
            verdict = self.send("resolve", **pending, **merge)["result"]
            self.send("apply", 409, **pending, reason="Stale token")
            pending["token"] = verdict["token"]
            self.assertEqual(verdict["pending"], 0)
            self.assertEqual(len(self.get("snapshot")["rows"]), 1)
            if self.cid == self.north:
                self.send("cancel", **pending, reason="Undo proposed union")
                pending, _ = self.stage(b, portico, pair)
                verdict = self.send("resolve", **pending, decision="distinct", items=pair, reason="Different")["result"]
                pending["token"] = verdict["token"]
            self.send("apply", **pending, reason="Checked")
            self.assertIsNone(self.get("overview")["catalogue"]["active_release"])
        self.cid = self.north
        self.assertEqual({r["name"] for r in self.get("snapshot")["rows"]}, {"Portico Blu", "Centro Blu"})
        self.cid = self.south
        only, = self.get("snapshot")["rows"]
        self.assertEqual((only["name"], only["description"]), (blue["name"], portico["body"]["description"]))
