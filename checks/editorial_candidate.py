"""Evaluate the proposed 018 contract only on a fresh isolated fixture, never as an app pin."""

from contextlib import contextmanager
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tarfile
import unittest
from uuid import UUID, uuid4

import psycopg
from psycopg.types.json import Jsonb

from app.backend.api.community.catalogue_reports import Reports, VisitorRequest
from app.backend.api.moderation import auth
from app.backend.api.moderation.catalogue_access import Broker
from app.backend.db.catalogue import COLUMNS, EXECUTIONS, Target, Unavailable
from checks.catalogue_fixture import DATABASE, PG, PORT, ROOT, OwnedCluster, Trial
from checks.unified_fixture import installation


CANDIDATE = "e9e5caa7758ed937ba63fa34079809d4679e07b7"
PIN = ("egi_catalogue", "018_editorial_safeguards", "d047d404b86bc34dc0c9aaa15a6657201a48bea5")
SIGNATURES = "fbe83f67589996e017ade575b6fddb93ebfb5116b7f7e6f886e48efc2f9066d5"
GRANTS = {**EXECUTIONS, "app_editor": EXECUTIONS["app_editor"] | {"preparation_rename", "report_prepare"}}


def extract(provider, directory):
    """Export the exact candidate into a new owned data directory."""
    git = ["git", "--no-replace-objects", "-C", provider]
    if subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip() != CANDIDATE:
        raise RuntimeError("Unexpected 018 checkout")
    with subprocess.Popen([*git, "archive", CANDIDATE, "sql", "deploy", "revert", "verify",
                           "sqitch.plan", "sqitch.conf"], stdout=subprocess.PIPE) as archive:
        with tarfile.open(fileobj=archive.stdout, mode="r|") as files:
            files.extractall(directory, filter="data")
        if archive.wait():
            raise RuntimeError("Candidate export failed")


@dataclass(frozen=True)
class Probe(Target):
    """Exercise editor contracts in this test process only, without modifying Target or its pin."""

    def attest(self, db, profile, required=()):
        """Require one exact candidate tuple and the full expected effective permission set."""
        if (self.database != DATABASE or self.port != PORT or self.services != self.socket / "app.conf"
                or not (self.socket / "resource.json").is_file()
                or db.info.transaction_status != psycopg.pq.TransactionStatus.IDLE):
            raise Unavailable("private_trial_required")
        with db.transaction():
            db.execute("SET TRANSACTION READ ONLY")
            self._identity(db, profile)
            result = db.execute("SELECT * FROM api.adapter_baseline()")
            if tuple((column.name, column.type_code) for column in result.description) != COLUMNS or result.fetchall() != [PIN]:
                raise Unavailable("wrong_018")
            rows = db.execute("""
                SELECT p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
                       has_function_privilege(p.oid, 'EXECUTE'),
                       has_function_privilege(%s::name, p.oid, 'EXECUTE')
                FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
                WHERE n.nspname='api' AND has_schema_privilege(n.oid, 'USAGE')
            """, ("egi_" + profile,)).fetchall()
            digest = hashlib.sha256(json.dumps(sorted(row[:3] for row in rows), separators=(",", ":")).encode())
            if (len(rows) != 165 or digest.hexdigest() != SIGNATURES
                    or {row[0] for row in rows if row[3]} != GRANTS[profile]
                    or any(row[3] != row[4] for row in rows) or not GRANTS[profile].issuperset(required)):
                raise Unavailable("wrong_018_contract")


@contextmanager
def separate():
    """Never use inherited libpq settings, an existing database or the standard service file."""
    if any(key.startswith("PG") for key in os.environ):
        raise RuntimeError("Clear all libpq overrides")
    provider = Path(os.environ["EGI_CATALOGUE_CANDIDATE_018"])
    with OwnedCluster(ROOT, PG, PORT) as cluster:
        fixture = Trial(cluster, provider, extract=extract)
        fixture.deploy()
        fixture.provision()
        os.environ["PGSERVICEFILE"] = str(fixture.target.services)
        try:
            original = fixture.target
            fixture.target = Probe(original.services, original.socket, original.port, original.database)
            for role in GRANTS:
                try:
                    with original.transaction(role, readonly=True):
                        raise AssertionError("016 consumer accepted 018")
                except Unavailable as error:
                    if str(error) != "baseline_mismatch":
                        raise
                with fixture.target.transaction(role, readonly=True):
                    print(role, len(GRANTS[role]), "candidate only, 016 refused")
            yield fixture, None
        finally:
            os.environ.pop("PGSERVICEFILE", None)


class CandidateTests(unittest.TestCase):
    """Independent DB-side evidence for G1 and G3 without a runtime upgrade."""

    @classmethod
    def setUpClass(cls):
        """Use the verified broker for two unrelated editors and a separate administrator."""
        cls.site = cls.enterClassContext(installation(factory=separate))
        cls.target = cls.site.fixture.target
        cls.cid = UUID(cls.site.example())
        broker = Broker(cls.target)
        cls.debug = auth.token_hash(broker.sign_in("debug", cls.site.password))
        cls.peer = auth.token_hash(broker.sign_in("other", cls.site.other))

    def call(self, operation, args, actor=None):
        """Commit each action separately, binding a fresh session in the transaction."""
        with self.target.editor(actor or self.debug) as (db, _):
            return db.execute(operation, args).fetchone()[0]

    def test_rename(self):
        """Keep creation idempotent and reject a stale, unauthorized or trashed rename."""
        key, request = uuid4(), uuid4()
        create = "SELECT api.preparation_create(%s,'Roma')"
        rename = "SELECT api.preparation_rename(%s,%s,%s,%s,'Test')"
        uid = self.call(create, (key,))
        for _ in range(2):
            self.assertEqual(self.call(rename, (uid, request, 0, "Roma Nord")), 1)
        self.assertEqual(self.call(create, (key,)), uid)
        with self.assertRaises(psycopg.errors.SerializationFailure):
            self.call(rename, (uid, uuid4(), 0, "Stale"))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.call(rename, (uid, uuid4(), 1, "Peer"), self.peer)
        trash = "SELECT api.preparation_trash(%s,%s,%s,'Test')"
        self.assertEqual(self.call(trash, (uid, 1, True)), 2)
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.call(rename, (uid, uuid4(), 2, "Trash"))
        self.assertEqual(self.call(trash, (uid, 2, False)), 3)
        self.assertEqual(self.call("SELECT api.preparation_read(%s)->>'title'", (uid,)), "Roma Nord")

    def test_report(self):
        """Prove the assigned workspace, exact acceptance and continued review on reopen."""
        reports = Reports(self.target)
        reports.set_enabled(self.site.admin, self.cid, True, "Synthetic")
        proof = VisitorRequest()
        report = reports.submit(self.cid, proof, "new_service", name="Sportello Girasole",
                                contact=dict(consent=True, email="hidden@example.invalid"))
        entry = reports.detail(self.debug, self.cid, report)["entries"][0]["entry_id"]
        prepare = "SELECT api.report_prepare(%s,%s,%s,0,%s,'Verify')"
        args = self.cid, report, entry, uuid4()
        opened = self.call(prepare, args)
        self.assertEqual(self.call(prepare, args), opened)
        self.assertEqual(reports.status(proof.code), "reviewing")
        sheet = opened["preparation_id"]
        read = "SELECT api.preparation_read(%s)"
        result = self.call(read, (sheet,))
        self.assertIsNone(result["intake_for"])
        self.assertNotIn("hidden@example.invalid", str(result))
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.call(read, (sheet,), self.peer)
        row = dict(key=str(report), expected=opened["item_version"], kind="service", state="ready",
                   body=dict(name="Girasole", original_language="it"))
        saved = self.call("SELECT api.preparation_save(%s,%s,%s,'Review')", (sheet, uuid4(), Jsonb([row])))
        frozen = self.call("SELECT api.preparation_freeze(%s,%s,%s,'Check')", (sheet, uuid4(), saved["revision"]))
        stage = "SELECT api.adoption_stage(%s,%s,%s,%s,%s)"
        overview = "SELECT api.catalogue_overview(%s)"
        revision = self.call(overview, (self.cid,))["revision"]
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.call(stage, (self.cid, sheet, frozen, uuid4(), revision))
        act = "SELECT api.report_action(%s,%s,%s,%s,%s,'Review',%s)"
        self.call(act, (self.cid, report, entry, 1, "accept", saved["items"][0]["item_version"]))
        self.assertEqual(reports.status(proof.code), "accepted")
        revision = self.call(overview, (self.cid,))["revision"]
        staged = self.call(stage, (self.cid, sheet, frozen, uuid4(), revision))
        self.assertEqual(staged["selected"], 1)
        self.call("SELECT api.adoption_apply(%s,%s,%s,'Reviewed')", (self.cid, staged["adoption_id"], staged["token"]))
        self.call(act, (self.cid, report, entry, 2, "reopen", None))
        self.assertEqual(reports.status(proof.code), "reviewing")
        self.call(act, (self.cid, report, entry, 3, "dismiss", None))
        self.assertEqual(reports.status(proof.code), "archived")
        self.assertIsNone(self.call(overview, (self.cid,))["active_release"])
