"""Rehearse APP-01 across three local revisions, real SQL identities and an isolated operator."""

from dataclasses import replace
import hashlib
import json
import os
import secrets
import subprocess
import sys
import tarfile
import unittest
from uuid import UUID, uuid4

import pyotp
from psycopg.types.json import Jsonb

from app.backend.api.community.catalogue_reports import Reports, VisitorRequest
from app.backend.api.moderation import auth
from app.backend.api.moderation.catalogue_access import Broker, Grants, replace_grants
from app.backend.db.catalogue import BASELINE, EXECUTIONS, PROVIDER, Unavailable
from checks.catalogue_adapter_native import refused
from checks.catalogue_fixture import ROOT, trial
from checks.catalogue_preflight import inspect_profile


IMPORTER = "a033260c9a575f8b33c86f505e694bac4d92c27e"


class Partner:
    """Drive the separate producer and test operator from the harness alone."""

    def __init__(self, fixture):
        """Use a private copy of committed modules, never an installed or edited producer."""
        self.fixture = fixture
        self.directory = fixture.path / "producer"
        self.directory.mkdir(mode=0o700)
        (fixture.path / "archive").mkdir(mode=0o700)
        command = ["git", "-C", os.environ["EGI_CATALOGUE_IMPORTER"], "archive", IMPORTER,
                   "sync", "egi_archive", "tests/baseline_fixture.py", "tests/test_egi_baseline_archive.py"]
        with subprocess.Popen(command, stdout=subprocess.PIPE) as archive:
            with tarfile.open(fileobj=archive.stdout, mode="r|") as files:
                files.extractall(self.directory, filter="data")
            if archive.wait():
                raise RuntimeError("Cannot extract importer handoff")

    def run(self, action, *args):
        """Exchange only synthetic step inputs and results with one independent process."""
        self.fixture.check_database()
        request = dict(provider=PROVIDER, pin=BASELINE, action=action, args=args,
                       restored=self.fixture.target.database == "egi_recovered")
        environment = {k: v for k, v in self.fixture.environment.items() if k != "PGSERVICE"}
        result = subprocess.run([sys.executable, "-IB", ROOT / "checks/catalogue_handoff_partner.py"],
                                cwd=self.directory, env=environment, input=json.dumps(request, default=str),
                                stdout=subprocess.PIPE, text=True, timeout=180, check=True)
        return json.loads(result.stdout)

    def request_fence(self):
        """Pass only the nonce from the independently persisted pending head to the app."""
        return UUID(self.run("fence"))

    def reconcile(self, nonce, *, commit_confirmed):
        """Verify and acknowledge the external head even after a rolled-back batch."""
        self.run("reconcile", nonce, commit_confirmed)


class HandoffTests(unittest.TestCase):
    """Check rotations of live rights, public visibility and session state through one restore."""

    def login(self):
        """Sign in with the real broker and a fresh second factor."""
        token = Broker(self.target).sign_in("testadmin", self.password, pyotp.TOTP(self.secret).now())
        return auth.token_hash(token)

    def provision(self, fixture):
        """Create a verified manager and separate scoped grants for the delivered edition."""
        self.password = secrets.token_urlsafe(24)
        self.secret = auth.new_totp_secret()
        invitation, digest = auth.new_token()
        fixture.sql(f"SELECT access.bootstrap_admin('testadmin','Test admin','{digest}');")
        Broker(self.target).accept_password(invitation, self.password, secret=self.secret,
                                            code=pyotp.TOTP(self.secret).now())
        self.admin = self.login()
        self.source = UUID(self.partner.run("register"))
        with self.target.editor(self.admin, "source_admit", "preparation_create") as (db, identity):
            db.execute("SELECT api.source_admit(%s,'Reviewed')", (self.source,))
            self.prep = db.execute("SELECT api.preparation_create(%s,'Members')", (uuid4(),)).fetchone()[0]
        actor = UUID(fixture.actors["importer"])
        self.producer = Grants("source", self.source, actor, ("read", "evidence"))
        replace_grants(self.target, self.admin, [
            self.producer,
            Grants("source", self.source, UUID(identity["actor_id"]), ("read", "evidence")),
            Grants("source", self.source, UUID(fixture.actors["evidence_writer"]), ("edit", "evidence", "manage")),
            Grants("preparation", self.prep, actor, ("read", "edit", "run", "evidence")),
        ])
        self.receipt = self.partner.run("deliver", self.source, self.prep)

    def evidence(self, *, suppressed=False, restored=False):
        """Consume committed selectors and check actual access to original and extraction metadata."""
        data = self.receipt
        with self.target.editor(self.admin, "edition_receipts", "edition_value", "evidence_read",
                                purpose="read") as (db, _):
            items = db.execute("SELECT * FROM api.edition_receipts(%s,%s)", (self.prep, data["delivery"]))
            self.assertEqual(items.fetchall(), [] if suppressed else [(data["sealed"],)])
            for derivative, payload in ((None, b'1,"A,B"'), (data["extraction"], b"[]")):
                obj = db.execute("SELECT api.evidence_read(%s,%s,%s)",
                                 (self.source, data["first"], derivative)).fetchone()[0]
                self.assertEqual(obj["sha256"], hashlib.sha256(payload).hexdigest())
                if restored:
                    self.assertEqual(obj["region"], "recovery-local")
            for member, selector, value in (("locations", [1], "A,B"), ("schools", ["name"], "Caffè")):
                params = self.prep, data["sealed"]["edition_id"], member, member, Jsonb(selector)
                sql = "SELECT api.edition_value(%s,%s,%s,%s,%s)"
                if suppressed and member == "schools":
                    with refused(self), db.transaction():
                        db.execute(sql, params)
                else:
                    self.assertEqual(db.execute(sql, params).fetchone()[0]["value"], value)

    def publish(self):
        """Give both public readers a real approved listing before the recovery point."""
        with self.target.editor(self.admin, "catalogue_create", "catalogue_overview") as (db, _):
            db.execute("SELECT api.register_language('it','Italiano','Italian','ltr')")
            cid = db.execute("SELECT api.catalogue_create(%s,'handoff','Roma')", (uuid4(),)).fetchone()[0]
            prep = db.execute("SELECT api.catalogue_overview(%s)->>'intake_id'", (cid,)).fetchone()[0]
        reports = Reports(self.target)
        reports.set_enabled(self.admin, cid, True, "Open")
        report = reports.submit(cid, VisitorRequest(), "new_service", name="Remote")
        detail = reports.detail(self.admin, cid, report)
        with self.target.editor(self.admin, "preparation_save", "report_action", "adoption_stage") as (db, _):
            body = dict(name="Remote", original_language="it", delivery_mode="online",
                        contacts=[dict(channel="web", value="https://example.invalid", is_public=True)])
            item = dict(key=str(report), expected=detail["item_version"], kind="service", state="ready", body=body)
            saved = db.execute("SELECT api.preparation_save(%s,%s,%s,'Checked')",
                               (prep, uuid4(), Jsonb([item]))).fetchone()[0]
            version = db.execute("SELECT api.preparation_freeze(%s,%s,%s,'Checked')",
                                 (prep, uuid4(), saved["revision"])).fetchone()[0]
            for i, decision in enumerate(("correction", "accept")):
                db.execute("SELECT api.report_action(%s,%s,%s,%s,%s,'Verified',%s)",
                           (cid, report, detail["entries"][0]["entry_id"], i, decision,
                            saved["items"][0]["item_version"]))
            revision = db.execute("SELECT api.catalogue_overview(%s)", (cid,)).fetchone()[0]["revision"]
            stage = db.execute("SELECT api.adoption_stage(%s,%s,%s,%s,%s)",
                               (cid, prep, version, uuid4(), revision)).fetchone()[0]
            db.execute("SELECT api.adoption_apply(%s,%s,%s,'Selected')", (cid, stage["adoption_id"], stage["token"]))
        with self.target.editor(self.admin, "release_freeze") as (db, _):
            revision = db.execute("SELECT api.catalogue_overview(%s)", (cid,)).fetchone()[0]["revision"]
            release = db.execute("SELECT api.release_freeze(%s,%s,%s,NULL,'Checked')",
                                 (cid, uuid4(), revision)).fetchone()[0]
        with self.target.editor(self.admin, "release_review") as (db, _):
            approval = db.execute("SELECT api.release_review(%s,%s,true,'Approved')", (cid, release)).fetchone()[0]
        with self.target.editor(self.admin, "release_activate") as (db, _):
            db.execute("SELECT api.release_activate(%s,%s,%s,NULL,'Publish')", (cid, release, approval))
        self.cid, self.release = cid, str(release)

    def readers(self, *, restored=False):
        """Read the public selection independently as Map and a verified Community user."""
        def rows(db):
            """Compare catalogue, release and exact public listing version on the same snapshot."""
            if restored:
                self.assertEqual(db.execute("SELECT * FROM api.catalogues()").fetchall(), [])
                with refused(self), db.transaction():
                    db.execute("SELECT api.catalogue_snapshot(%s)", (self.cid,))
                return []
            ctx = db.execute("SELECT api.catalogue_snapshot(%s)", (self.cid,)).fetchone()[0]
            self.assertEqual(ctx["release_id"], self.release)
            return [(v["id"], v["version"]) for v, in db.execute("SELECT * FROM api.catalogue_rows(%s)", (Jsonb(ctx),))]

        with self.target.transaction("map_reader", "catalogue_snapshot", "catalogue_rows", snapshot=True) as db:
            public = rows(db)
        with self.target.editor(self.admin, "catalogue_snapshot", "catalogue_rows", purpose="read") as (db, _):
            self.assertEqual(rows(db), public)
        return public

    def restrict(self, listing):
        """Abort a fenced change, then apply real post-snapshot revocation, suppression and hiding."""
        loss = replace(self.producer, rights=("read",))
        invalid = replace(loss, resource=uuid4())
        with refused(self, "22023"):
            replace_grants(self.target, self.admin, [loss, invalid], coordinator=self.partner)
        self.assertIs(self.partner.run("check_rollback", self.source, self.receipt["first"]), True)
        self.evidence()
        nonce = self.partner.request_fence()
        with self.target.editor(self.admin, "registry_begin", "visibility_set") as (db, _):
            db.execute("SELECT api.registry_begin(%s)", (nonce,))
            policy = db.execute("SELECT api.catalogue_overview(%s)", (self.cid,)).fetchone()[0]["policy_version"]
            db.execute("SELECT api.visibility_set(%s,'listing',%s,true,%s,'Protected')", (self.cid, listing, policy))
        self.partner.reconcile(nonce, commit_confirmed=True)
        self.assertEqual(self.readers(), [])
        replace_grants(self.target, self.admin, [loss], coordinator=self.partner)
        self.assertTrue(self.partner.run("denied", self.source, self.receipt["first"]))
        self.partner.run("suppress", self.source, self.receipt["second"])
        self.evidence(suppressed=True)

    def test_isolated_handoff(self):
        """Keep all users disconnected through operator publication, reread, acknowledgement and audit."""
        git = ["git", "--no-optional-locks", "-C", str(ROOT)]
        revision = subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip()
        dirty = subprocess.check_output([*git, "status", "--porcelain", "--", "app", "checks", "scripts"])
        print("App", revision, "(local changes)" if dirty else "", "provider", PROVIDER, "importer", IMPORTER)
        with trial() as (fixture, expected):
            self.target = fixture.target
            self.partner = Partner(fixture)
            self.provision(fixture)
            self.evidence()
            self.publish()
            (listing, version), = self.readers()
            reports = Reports(self.target)
            request = VisitorRequest()
            report = reports.submit(self.cid, request, "listing", text="Correction", version=UUID(version))
            self.assertIs(reports.detail(self.admin, self.cid, report)["listing_changed"], False)
            self.assertEqual(reports.status(request.code), "received")
            self.partner.run("snapshot")
            self.restrict(listing)
            self.assertIs(reports.detail(self.admin, self.cid, report)["listing_changed"], True)
            with refused(self):
                reports.submit(self.cid, VisitorRequest(), "listing", text="Hidden", version=UUID(version))

            dump, = (fixture.path / "archive/verified").rglob("database.dump")
            fixture.restore_dump(dump, "egi_recovered")
            self.target = fixture.target
            self.partner.run("close")
            for role in EXECUTIONS:
                with self.subTest(role=role), self.assertRaisesRegex(Unavailable, "^42501$"):
                    inspect_profile(role, expected, self.target)
            result = self.partner.run("release")
            self.assertEqual(result, {"revoked": 1, "suppressed": 1, "quarantined": 1, "verified_copies": 3})
            print("Operator released the isolated copy after acknowledgement and audit", result)
            for role, grants in EXECUTIONS.items():
                self.assertEqual(inspect_profile(role, expected, self.target), len(grants))
            with refused(self):
                with self.target.editor(self.admin, purpose="read"):
                    self.fail("Restored session survived closure")
            with self.assertRaisesRegex(PermissionError, "^receipt_unavailable$"):
                Reports(self.target).status(request.code)
            self.admin = self.login()
            self.assertTrue(self.partner.run("denied", self.source, self.receipt["first"]))
            self.evidence(suppressed=True, restored=True)
            self.readers(restored=True)
