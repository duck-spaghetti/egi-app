"""Native adapter rehearsals on isolated PostgreSQL 18. No consumer handoff is implied."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, contextmanager
from dataclasses import replace
import hashlib
import json
import os
import secrets
from threading import Barrier
import time
import unittest
from uuid import UUID, uuid4

import httpx
import psycopg
import pyotp
from psycopg.types.json import Jsonb

from app.backend.api.community.catalogue_reports import Reports, VisitorRequest
from app.backend.api.moderation import auth
from app.backend.api.moderation.catalogue_access import Broker, Grants, apply_rights, deactivate, replace_grants
from app.backend.api.moderation.oidc import Oidc, OidcRefused
from app.backend.api.preparations.interpretation.catalogue_queue import CatalogueQueue
from app.backend.db.catalogue import EXECUTIONS, Unavailable, require_signatures
from checks.catalogue_fixture import trial
from checks.catalogue_preflight import inspect_profile
from tests.test_moderation_oidc import CLIENT, ISSUER, Provider


@contextmanager
def refused(test, code="42501"):
    """Fail if the operation succeeds or PostgreSQL rejects it for a different reason."""
    with test.assertRaises(psycopg.Error) as error:
        yield
    test.assertEqual(error.exception.sqlstate, code)


class RegistryTests(unittest.TestCase):
    """Only enable work with a registered, exact 020 chain and an eligible login."""

    def test_upgrade(self):
        """Reject old pins, upgrade a disconnected 014 copy and refuse a future change."""
        with trial(upgrade=True) as (fixture, expected):
            target = fixture.target
            for role in EXECUTIONS:
                with self.subTest(role=role), self.assertRaisesRegex(Unavailable, "^42883$"):
                    with target.transaction(role):
                        self.fail("Entered the work transaction on 013")
            fixture.deploy(through="014_adapter_baseline")
            for role in EXECUTIONS:
                with self.subTest(role=role, prefix=14), self.assertRaisesRegex(Unavailable, "^baseline_mismatch$"):
                    inspect_profile(role, expected, target)
            fixture.restore_prefix()
            target = fixture.target
            for change in ("015_recovery_attestation", "016_visitor_contributions", "017_review_fixes",
                           "018_editorial_safeguards", "019_editorial_lineage"):
                fixture.deploy(through=change)
                for role in EXECUTIONS:
                    with self.subTest(role=role, prefix=change), self.assertRaisesRegex(Unavailable, "^baseline_mismatch$"):
                        inspect_profile(role, expected, target)
            fixture.deploy()
            for role, allowed in EXECUTIONS.items():
                self.assertEqual(inspect_profile(role, expected, target), len(allowed))
            # A second database on the same socket has the logins but no API schema.
            fixture.sql("CREATE DATABASE egi_empty TEMPLATE template0;")
            empty = replace(target, services=fixture.path / "empty.conf", database="egi_empty")
            empty.services.write_text(target.services.read_text().replace(
                f"dbname={target.database}", "dbname=egi_empty"))
            os.environ["PGSERVICEFILE"] = str(empty.services)
            try:
                with self.assertRaisesRegex(Unavailable, "^3F000$"):
                    inspect_profile("app_editor", expected, empty)
            finally:
                os.environ["PGSERVICEFILE"] = str(target.services)
            fixture.later_change()
            for role in EXECUTIONS:
                with self.subTest(role=role), self.assertRaisesRegex(Unavailable, "^0A000$"):
                    with target.transaction(role):
                        self.fail("Entered the work transaction after 020")

    def test_closed_recovery(self):
        """Deny all six services on both new and previously attested connections after closure."""
        with trial() as (fixture, expected), ExitStack() as stack:
            target = fixture.target
            idle = {}
            for role, allowed in EXECUTIONS.items():
                self.assertEqual(inspect_profile(role, expected, target), len(allowed))
                idle[role] = stack.enter_context(psycopg.connect(target.service(role, os.environ)))
                target.attest(idle[role], role)

            # Only the disposable partner process may close this synthetic target.
            backup = fixture.operator_call("backup")
            head = fixture.operator_call("export")
            self.assertIsNone(head["nonce"])
            fixture.operator_call("close", backup, uuid4(), head["digest"])
            self.assertIs(fixture.operator_call("attest_recovery"), True)
            for role, db in idle.items():
                with self.subTest(role=role, reuse=True), self.assertRaisesRegex(Unavailable, "^42501$"):
                    target.attest(db, role)
                with self.subTest(role=role, reuse=False), self.assertRaisesRegex(Unavailable, "^42501$"):
                    with target.transaction(role):
                        self.fail("Consumer work during closed recovery")

    def test_native_sql(self):
        """Check all six actual logins, including the two without a machine registration."""
        with trial(native=True) as (fixture, expected):
            with self.assertRaisesRegex(Unavailable, "^42501$"):
                inspect_profile("transport_reader", expected, fixture.target)
            fixture.register("transport_reader")
            for role in EXECUTIONS:
                with self.subTest(role=role), self.assertRaisesRegex(Unavailable, "^55000$"):
                    inspect_profile(role, expected, fixture.target)


class Secondary:
    """Temporary independent marker and receipt files for the test backup operator."""

    def __init__(self, fixture):
        """Keep the secondary files outside the PostgreSQL data directory."""
        self.fixture = fixture
        self.receipts = fixture.path
        self.marker = fixture.path / "pending"
        self.last = None

    def request(self, target, digest, operation):
        """Simulate a single synchronous coordinator around the real SQL transaction."""
        nonce = self.request_fence()
        committed = False
        try:
            with target.editor(digest, "registry_begin", "set_grants", "deactivate_account") as (db, _):
                db.execute("SELECT api.registry_begin(%s)", (nonce,))
                apply_rights(db, operation)
            committed = True
        finally:
            self.reconcile(nonce, commit_confirmed=committed)

    def request_fence(self):
        """Reserve exclusively and flush a new marker before a loss may start."""
        nonce = uuid4()
        with self.marker.open("x") as stream:
            stream.write(str(nonce))
            stream.flush()
            os.fsync(stream.fileno())
        return nonce

    def reconcile(self, nonce, *, commit_confirmed):
        """Reread the independent head and acknowledge only a matching committed loss."""
        if self.marker.read_text() != str(nonce):
            raise RuntimeError("Wrong pending marker")
        head = self.fixture.operator_call("export")
        if head["nonce"] not in (None, str(nonce)):
            raise RuntimeError("Unrelated outstanding loss")
        receipt = self.receipts / str(nonce)
        with receipt.open("x") as stream:
            json.dump(head, stream)
            stream.flush()
            os.fsync(stream.fileno())
        if json.loads(receipt.read_text()) != head:
            raise RuntimeError("Corrupt registry receipt")
        if head["nonce"] is not None:
            self.fixture.operator_call("ack", nonce, head["digest"])
        self.last = commit_confirmed, head
        self.marker.unlink()


class CatalogueAdapterTests(unittest.TestCase):
    """Use real broker, editor, worker, intake, Map and transport SQL sessions."""

    @classmethod
    def setUpClass(cls):
        """Provision an administrator and a second actor through public invitations."""
        cls.fixture, cls.expected = cls.enterClassContext(trial())
        cls.target = cls.fixture.target
        cls.broker = Broker(cls.target)
        cls.password = secrets.token_urlsafe(20)
        cls.secret = auth.new_totp_secret()
        invitation, digest = auth.new_token()
        cls.fixture.sql(f"SELECT access.bootstrap_admin('testadmin','Test admin','{digest}');")
        cls.admin_account = cls.broker.accept_password(invitation, cls.password, secret=cls.secret,
                                                       code=pyotp.TOTP(cls.secret).now())
        token = cls.broker.sign_in("testadmin", cls.password, pyotp.TOTP(cls.secret).now())
        cls.admin = auth.token_hash(token)
        _, invitation = cls.invite("testeditor")
        cls.broker.accept_password(invitation, cls.password)
        cls.other = auth.token_hash(cls.broker.sign_in("testeditor", cls.password))
        with cls.target.editor(cls.other, purpose="read") as (_, person):
            cls.actor = UUID(person["actor_id"])

    @classmethod
    def invite(cls, login):
        """Create a moderator through the verified administrator and return the test invitation."""
        token, digest = auth.new_token()
        with cls.target.editor(cls.admin, "create_account") as (db, _):
            account = db.execute("SELECT api.create_account(%s,'Other','moderator',%s)",
                                 (login, digest)).fetchone()[0]
        return account, token

    def test_invitations(self):
        """Race two reissues from independent sessions and deactivate the one surviving account."""
        account, original = self.invite("concurrent")
        barrier = Barrier(2)
        second = auth.token_hash(self.broker.sign_in("testadmin", self.password, pyotp.TOTP(self.secret).now()))

        def reissue(admin):
            """Meet after session verification, immediately before replacing the invitation."""
            token, digest = auth.new_token()
            with self.target.editor(admin, "reissue_invitation") as (db, _):
                barrier.wait(timeout=5)
                db.execute("SELECT api.reissue_invitation(%s,%s)", (account, digest))
            return token

        with ThreadPoolExecutor(max_workers=2) as pool:
            candidates = list(pool.map(reissue, (self.admin, second)))
        with self.target.transaction("session_broker", "read_invitation", readonly=True) as db:
            valid = [token for token in candidates if db.execute(
                "SELECT * FROM api.read_invitation(%s)", (auth.token_hash(token),)).fetchone()]
        self.assertEqual(len(valid), 1)
        with refused(self):
            self.broker.accept_password(original, self.password)
        self.assertEqual(self.broker.accept_password(valid[0], self.password), account)
        with refused(self):
            self.broker.accept_password(valid[0], self.password)
        digest = auth.token_hash(self.broker.sign_in("concurrent", self.password))
        secondary = Secondary(self.fixture)
        with refused(self):
            deactivate(self.target, self.other, account, coordinator=secondary)
        with refused(self, "55000"):
            deactivate(self.target, self.admin, self.admin_account, coordinator=secondary)
        deactivate(self.target, self.admin, account, coordinator=secondary)
        with self.assertRaises(PermissionError):
            self.broker.sign_in("concurrent", self.password)
        with refused(self):
            with self.target.editor(digest):
                self.fail("Disabled account")

    def test_oidc(self):
        """Verify signed local identity tokens and use only issuer and subject in the broker."""
        account, invitation = self.invite("external")
        provider = Provider()
        client = Oidc(f"{ISSUER}/.well-known/openid-configuration", CLIENT, "fixture",
                      transport=httpx.MockTransport(provider.handle))
        provider.claims = dict(iss=ISSUER, sub="synthetic", aud=CLIENT, nonce="n", exp=int(time.time()) + 300)

        def login(nonce, token=None):
            """Deliver a synthetic callback with an optional invitation."""
            return asyncio.run(self.broker.sign_in_oidc(client, "code", "https://app.invalid/back",
                                                       nonce, "verifier", invitation=token))

        with self.assertRaises(OidcRefused):
            login("wrong", invitation)
        for token in (login("n", invitation), login("n")):
            with self.target.editor(auth.token_hash(token), purpose="read") as (_, person):
                self.assertEqual(person["account_id"], str(account))
                self.assertEqual(person["method"], "oidc")
        provider.claims.update(sub="unknown")
        with self.assertRaises(PermissionError):
            login("n")

    def test_connection_reuse(self):
        """Check that the next transaction on the same connection needs a new binding."""
        with psycopg.connect(self.target.service("app_editor", os.environ)) as db:
            self.target.attest(db, "app_editor", ("verify_session",))
            with db.transaction():
                db.execute("SELECT api.verify_session(%s,'geography',%s,%s)", (self.admin, uuid4(), uuid4()))
                with refused(self), db.transaction():
                    db.execute("SELECT api.verify_session(%s,'write')", (self.other,))
            self.target.attest(db, "app_editor", ("list_accounts",))
            with refused(self), db.transaction():
                db.execute("SELECT * FROM api.list_accounts()")
            self.target.attest(db, "app_editor", ("verify_session",))
            with db.transaction():
                who = db.execute("SELECT api.verify_session(%s,'write')", (self.other,)).fetchone()[0]
                self.assertEqual((who["actor_id"], who["purpose"]), (str(self.actor), "write"))

    def test_contract(self):
        """Compare every signature and effective privilege for every login at the real pin."""
        for role, allowed in EXECUTIONS.items():
            with self.subTest(role=role):
                self.assertEqual(inspect_profile(role, self.expected, self.target), len(allowed))

    def test_signature_drift(self):
        """Refuse a changed default or result even with the correct names and permissions."""
        rows = [(name, args, result) for name, (args, result, _) in self.expected.items()]
        require_signatures(reversed(rows))
        for args, result in (("p_code_digest text DEFAULT NULL::text", "text"), ("p_code_digest text", "jsonb")):
            changed = [(name, args, result) if name == "visitor_status" else (name, a, r) for name, a, r in rows]
            with self.assertRaisesRegex(Unavailable, "^wrong_signatures$"):
                require_signatures(changed)

    def test_guard(self):
        """Reject a wrong expected DB, unauthorized operation, mixed group and nested preflight."""
        with self.assertRaisesRegex(Unavailable, "wrong_endpoint"):
            with replace(self.target, database="other").transaction("map_reader"):
                self.fail("Unexpected consumer work")
        with self.assertRaisesRegex(Unavailable, "wrong_privileges"):
            with self.target.transaction("app_editor", "registry_ack"):
                self.fail("Backup capability leaked")
        for call in ("visitor_upload_begin", "visitor_cleanup", "visitor_admit", "ai_request", "report_detail"):
            with self.subTest(call=call), self.assertRaisesRegex(Unavailable, "^wrong_privileges$"):
                with self.target.transaction("intake", call):
                    self.fail("Forbidden visitor operation")
        with self.target.transaction("map_reader", readonly=True) as db:
            with self.assertRaisesRegex(Unavailable, "invalid_preflight"):
                self.target.attest(db, "map_reader")
        self.fixture.sql("GRANT egi_intake TO dev_map_reader;")
        try:
            with self.assertRaisesRegex(Unavailable, "wrong_group"):
                inspect_profile("map_reader", self.expected, self.target)
        finally:
            self.fixture.sql("REVOKE egi_intake FROM dev_map_reader;")

    def test_grant_substitution(self):
        """Refuse a group grant swap even when the count and requested call still match."""
        self.fixture.sql("REVOKE EXECUTE ON FUNCTION api.intake_setting FROM egi_intake;"
                         " GRANT EXECUTE ON FUNCTION api.catalogues TO egi_intake;")
        try:
            with self.assertRaisesRegex(Unavailable, "wrong_privileges"):
                with self.target.transaction("intake", "report_submit"):
                    self.fail("Entered the work transaction with changed grants")
        finally:
            self.fixture.sql("REVOKE EXECUTE ON FUNCTION api.catalogues FROM egi_intake;"
                             " GRANT EXECUTE ON FUNCTION api.intake_setting TO egi_intake;")

    def test_sessions(self):
        """Require second factor, enforce purpose, reject closed tokens and unbound reads."""
        with self.assertRaises(PermissionError):
            self.broker.sign_in("testadmin", self.password)
        with self.assertRaises(PermissionError):
            self.broker.sign_in("testeditor", "incorrect")
        with refused(self, "22023"):
            with self.target.editor(self.admin, purpose="other"):
                self.fail("Forged purpose")
        with self.target.editor(self.admin, purpose="read") as (db, _):
            self.assertEqual(db.execute("SHOW transaction_isolation").fetchone()[0], "repeatable read")
            self.assertEqual(db.execute("SHOW transaction_read_only").fetchone()[0], "off")
        with refused(self):
            with self.target.transaction("app_editor", "list_accounts") as db:
                db.execute("SELECT * FROM api.list_accounts()")
        digest = auth.token_hash(self.broker.sign_in("testeditor", self.password))
        self.broker.close(digest)
        with refused(self):
            with self.target.editor(digest):
                self.fail("Closed session")

    def test_reports(self):
        """Keep one private partial item, including after closure and a receipt replay."""
        reports = Reports(self.target)
        with self.target.editor(self.admin, "catalogue_create", "catalogue_overview") as (db, _):
            catalogue = db.execute("SELECT api.catalogue_create(%s,'north','North')", (uuid4(),)).fetchone()[0]
            prep = db.execute("SELECT api.catalogue_overview(%s)->>'intake_id'", (catalogue,)).fetchone()[0]
        self.assertFalse(reports.enabled(catalogue))
        with refused(self):
            reports.new_service(catalogue, uuid4(), "Centro")
        with refused(self):
            reports.set_enabled(self.other, catalogue, True, "Forbidden")
        reports.set_enabled(self.admin, catalogue, True, "Open")
        self.assertTrue(reports.enabled(catalogue))
        key = uuid4()
        receipt = reports.new_service(catalogue, key, "Centro")
        self.assertEqual(receipt, reports.new_service(catalogue, key, "Centro"))
        with refused(self, "40001"):
            reports.new_service(catalogue, key, "Changed")
        reports.set_enabled(self.admin, catalogue, False, "Close")
        with refused(self):
            reports.new_service(catalogue, uuid4(), "New")
        self.assertEqual(receipt, reports.new_service(catalogue, key, "Centro"))
        with refused(self):
            with self.target.transaction("intake", readonly=True) as db:
                db.execute("SELECT * FROM api.report_inbox(%s)", (catalogue,))
        with refused(self):
            reports.inbox(self.other, catalogue)
        self.assertEqual([row["report_id"] for row in reports.inbox(self.admin, catalogue)], [str(receipt)])
        with self.target.editor(self.admin, "preparation_read", purpose="read") as (db, _):
            item, = db.execute("SELECT api.preparation_read(%s)", (prep,)).fetchone()[0]["items"]
            self.assertEqual((item["key"], item["state"], item["body"]), (str(receipt), "partial", {"name": "Centro"}))
        with self.target.transaction("map_reader", "catalogues", snapshot=True, readonly=True) as db:
            self.assertEqual(db.execute("SELECT * FROM api.catalogues()").fetchall(), [])

    def visitor_catalogue(self, slug):
        """Create a fresh closed destination with its own reserved source and Segnalazioni."""
        with self.target.editor(self.admin, "catalogue_create") as (db, _):
            return db.execute("SELECT api.catalogue_create(%s,%s,'Test')", (uuid4(), slug)).fetchone()[0]

    def test_visitor_tracking(self):
        """Keep a general message private and follow its linked child through review and reopening."""
        reports = Reports(self.target)
        catalogue = self.visitor_catalogue("tracked")
        other = self.visitor_catalogue("foreign")
        policy = reports.policy(catalogue)
        for flag in ("enabled", "general", "attachments", "public_ai"):
            self.assertIs(policy[flag], False)
        self.assertNotIn("source_id", policy)
        with self.target.editor(self.admin, "visitor_policy", purpose="read") as (db, _):
            origins = [db.execute("SELECT api.visitor_policy(%s)->>'source_id'", (cid,)).fetchone()[0]
                       for cid in (catalogue, other)]
            self.assertNotEqual(UUID(origins[0]), UUID(origins[1]))
        request = VisitorRequest()
        self.assertFalse(request.code in repr(request))
        self.assertFalse(VisitorRequest().code == request.code)
        reports.set_enabled(self.admin, catalogue, True, "Open")
        with refused(self):
            reports.submit(catalogue, request, "general", text="Sportello")
        with refused(self):
            reports.configure(self.other, catalogue, 0, {"general": True}, "Forbidden")
        for key in ("public_ai", "attachments"):
            with self.assertRaises(ValueError):
                reports.configure(self.admin, catalogue, 0, {key: True}, "Unavailable")
        self.assertEqual(reports.configure(self.admin, catalogue, 0, {"general": True}, "Enable"), 1)
        with refused(self, "40001"):
            reports.configure(self.admin, catalogue, 0, {"general": False}, "Stale")
        contact = {"consent": True, "email": "visitor@example.invalid"}
        with self.assertRaises(ValueError):
            reports.submit(catalogue, request, "general", text="Sportello", contact={"email": contact["email"]})
        with refused(self, "22023"):
            reports.submit(catalogue, request, "general", urls=("https://user@example.invalid",))
        with self.assertRaises(ValueError):
            reports.submit(catalogue, request, "listing", text="Missing version")

        def submit():
            """Retry the same tracked message with both keys unchanged."""
            return reports.submit(catalogue, request, "general", text="Sportello",
                                  urls=("https://example.invalid",), contact=contact)

        with ThreadPoolExecutor(max_workers=2) as pool:
            attempts = [pool.submit(submit) for _ in range(2)]
            report, replay = (attempt.result() for attempt in attempts)
        self.assertEqual(report, replay)
        self.assertEqual(reports.status(request.code), "received")
        with self.assertRaisesRegex(PermissionError, "^receipt_unavailable$"):
            reports.status(VisitorRequest().code)
        with refused(self, "40001"):
            reports.submit(catalogue, request, "general", text="Changed")
        with refused(self, "40001"):
            reports.submit(catalogue, replace(request, request_id=uuid4()), "general", text="Other")
        with refused(self):
            reports.detail(self.other, catalogue, report)
        with refused(self):
            reports.detail(self.admin, other, report)
        detail = reports.detail(self.admin, catalogue, report)
        self.assertIsNone(detail["contact"])
        self.assertIsNone(detail["listing_changed"])
        self.assertIsNone(detail["visitor_child"])
        self.assertIsNone(detail["visitor_parent"])
        self.assertFalse(request.code in json.dumps(detail))
        self.assertFalse(auth.token_hash(request.code) in json.dumps(detail))
        self.assertEqual(reports.detail(self.admin, catalogue, report, contact=True)["contact"], contact)
        self.assertEqual(len(reports.inbox(self.admin, catalogue)), 1)
        key = uuid4()
        route = (self.admin, catalogue, report, detail["revision"], key, "Centro", "Reviewed")
        child = reports.route_service(*route)
        self.assertEqual(child, reports.route_service(*route))
        self.assertEqual(reports.detail(self.admin, catalogue, report)["visitor_child"], str(child))
        linked = reports.detail(self.admin, catalogue, child)
        self.assertEqual(linked["visitor_parent"], str(report))
        self.assertEqual(reports.status(request.code), "reviewing")
        for revision, action, state in ((0, "dismiss", "archived"), (1, "reopen", "reviewing")):
            with self.target.editor(self.admin, "report_action") as (db, _):
                db.execute("SELECT api.report_action(%s,%s,%s,%s,%s,'Review')",
                           (catalogue, child, linked["entries"][0]["entry_id"], revision, action))
            self.assertEqual(reports.status(request.code), state)
        with self.target.transaction("map_reader", "catalogues", snapshot=True) as db:
            self.assertEqual(db.execute("SELECT * FROM api.catalogues()").fetchall(), [])

    def test_visitor_limits(self):
        """Check status without publication, shared quotas, receipt replay and intake closure."""
        reports = Reports(self.target)
        catalogue = self.visitor_catalogue("limited")
        reports.configure(self.admin, catalogue, 0, {"general": True, "reports_hour": 2}, "Limits")
        reports.set_enabled(self.admin, catalogue, True, "Open")
        first, second = VisitorRequest(), VisitorRequest()
        report = reports.submit(catalogue, first, "general", text="Centro")
        entry = reports.detail(self.admin, catalogue, report)["entries"][0]["entry_id"]
        with self.target.editor(self.admin, "report_action") as (db, _):
            db.execute("SELECT api.report_action(%s,%s,%s,0,'resolve','Useful')", (catalogue, report, entry))
        self.assertEqual(reports.status(first.code), "accepted")
        new = reports.submit(catalogue, second, "new_service", name="Centro")
        self.assertEqual(reports.status(second.code), "received")
        with refused(self, "54000"):
            reports.new_service(catalogue, uuid4(), "Closed by quota")
        self.assertEqual(new, reports.submit(catalogue, second, "new_service", name="Centro"))
        reports.set_enabled(self.admin, catalogue, False, "Close")
        with refused(self):
            reports.submit(catalogue, VisitorRequest(), "new_service", name="New")
        self.assertEqual(new, reports.submit(catalogue, second, "new_service", name="Centro"))
        self.assertEqual(reports.status(first.code), "accepted")

    def source(self, text):
        """Acquire real SQL evidence via separately provisioned synthetic partner transactions."""
        with self.target.editor(self.admin, "source_register") as (db, _):
            source = db.execute("""SELECT api.source_register(%s,'{"name":"North","source_kind":"text"}')""",
                                (uuid4(),)).fetchone()[0]
        writer = UUID(self.fixture.actors["evidence_writer"])
        replace_grants(self.target, self.admin, [Grants("source", source, writer, ("edit", "evidence"))])
        common = dict(sha256=hashlib.sha256(text).hexdigest(), media_type="text/plain")
        operation = self.fixture.operator_call("original", source, uuid4(), json.dumps(dict(
            **common, operation="original", resource="guide", byte_length=len(text), acquired_at=None,
            provenance={"public": True, "ai_allowed": True})))
        receipt = self.fixture.operator_call("receipt", operation, json.dumps(dict(
            **common, size=len(text), region="local", bucket="fixture", key=str(source))))
        return source, receipt["acquisition_id"]

    def job_inputs(self):
        """Prepare three assertions on admitted public evidence, independently of visitor intake."""
        text = b"Pasti Test Altro Penne +39 06 1234 5678 test@example.invalid"
        source, acquisition = self.source(text)
        with self.target.editor(self.admin, "register_language", "source_admit", "preparation_create",
                                "preparation_link", "preparation_run", "preparation_ingest") as (db, person):
            db.execute("SELECT api.register_language('it','Italiano','Italian','ltr')")
            db.execute("SELECT api.source_admit(%s,'reviewed')", (source,))
            prep = db.execute("SELECT api.preparation_create(%s,'AI')", (uuid4(),)).fetchone()[0]
            db.execute("SELECT api.preparation_link(%s,%s,0,%s)", (prep, acquisition, uuid4()))
            run = db.execute("SELECT api.preparation_run(%s,%s,'extract','1','{}','{}')->>'run_id'",
                             (prep, uuid4())).fetchone()[0]
            records = Jsonb([dict(key="001", start=0, end=len(text), quote=text.decode(),
                                  facts=dict(name="Pasti", alt="Test", other="Altro"))])
            result = db.execute("SELECT api.preparation_ingest(%s,%s,%s,%s,NULL,%s,%s)",
                                (prep, uuid4(), run, acquisition, text, records)).fetchone()[0]
        return prep, UUID(person["actor_id"]), result["records"][0]["assertions"]

    def budget(self):
        """Inspect the committed reservation from a different checked connection."""
        with self.target.editor(self.admin, "ai_budget", purpose="read") as (db, _):
            budget = db.execute("SELECT api.ai_budget()").fetchone()[0]
            return budget["reserved"], budget["committed"]

    def configure(self, limits):
        """Install test rates via maintenance using the current public configuration ID."""
        with self.target.editor(self.admin, "ai_budget", purpose="read") as (db, _):
            current = db.execute("SELECT api.ai_budget()").fetchone()[0]
        self.assertEqual(current["reserved"], 0)
        previous = (current["active"] or {}).get("configuration_id")
        self.fixture.operator_call("configure", previous, str(uuid4()), json.dumps(limits))
        return current["committed"]

    def test_budget_race(self):
        """Only one of two simultaneous six-dollar reservations fits under the shared ceiling."""
        queue = CatalogueQueue(self.target)
        prep, _, facts = self.job_inputs()
        before = self.configure(dict(max_input=1000000, max_output=1000000, input_rate=3000000,
                                     output_rate=3000000, cached_rate=0))
        with self.target.editor(self.admin, "ai_request") as (db, _):
            for key in ("name", "alt"):
                db.execute("SELECT api.ai_request(%s,%s,%s)", (prep, facts[key], uuid4()))
        claims = [queue.claim(uuid4()), queue.claim(uuid4())]
        self.assertNotEqual(claims[0]["job_id"], claims[1]["job_id"])
        barrier = Barrier(2)

        def compete(claim):
            """Start two independent dispatch attempts and retain only the winning dispatch."""
            barrier.wait(timeout=5)
            try:
                return queue.dispatch(claim)
            except psycopg.errors.ProgramLimitExceeded as error:
                self.assertEqual(error.sqlstate, "54000")
                return None

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(compete, claims))
        self.assertEqual(outcomes.count(None), 1)
        self.assertEqual(self.budget(), (6000000, before))
        for claim, dispatch in zip(claims, outcomes):
            if dispatch is None:
                self.assertEqual(queue.fail(claim, None, "budget"), "failed")
            else:
                usage = dict(input_tokens=1, output_tokens=1, cached_input_tokens=0)
                self.assertEqual(queue.finish(claim, dispatch, usage=usage, results=[]), "failed")
        self.assertEqual(self.budget(), (0, before + 6))

    def test_worker(self):
        """Check redaction, single dispatch, ledger replay, uncertain usage and lost access."""
        queue = CatalogueQueue(self.target)
        prep, actor, facts = self.job_inputs()
        before = self.configure(dict(max_input=1000, max_output=1000, input_rate=1000000,
                                     output_rate=2000000, cached_rate=500000))

        def lease(key):
            """Request as the verified editor and claim as the separate registered worker."""
            with self.target.editor(self.admin, "ai_request") as (db, _):
                job = db.execute("SELECT api.ai_request(%s,%s,%s)", (prep, facts[key], uuid4())).fetchone()[0]
            claim = queue.claim(uuid4())
            self.assertEqual(claim["job_id"], str(job))
            self.assertIsNone(queue.claim(uuid4()))
            return claim

        def model(text):
            """Stand in only for the remote model and check the reservation at send time."""
            self.assertEqual(self.budget(), (3000, before))
            self.assertTrue(text.startswith("Pasti"))
            self.assertNotIn("1234", text)
            self.assertNotIn("example", text)
            return [dict(name="Pasti", quote="Pasti", start=0), dict(name="Test", quote="Test", start=6)]

        claim = lease("name")
        self.assertNotIn("acquisition_id", claim)
        with refused(self):
            queue.dispatch(dict(claim, lease=str(uuid4())))
        dispatch = queue.dispatch(claim)
        with refused(self):
            queue.dispatch(claim)
        self.assertTrue(queue.heartbeat(claim, dispatch))
        results = model(claim["text"])
        usage = dict(input_tokens=10, output_tokens=5, cached_input_tokens=3)
        for _ in range(2):
            self.assertEqual(queue.finish(claim, dispatch, usage=usage, results=results), "succeeded")
        with refused(self, "40001"):
            queue.finish(claim, dispatch, usage=usage, results=[])
        self.assertEqual(self.budget(), (0, before + 19))
        with self.target.editor(self.admin, "ai_read", "ai_select") as (db, _):
            job = db.execute("SELECT * FROM api.ai_read(%s,%s)", (prep, claim["job_id"])).fetchone()[0]
            proposals = {row["body"]["name"]: row["proposal_id"] for row in job["proposals"]}
            proposal = proposals["Pasti"]
            chosen = db.execute("SELECT api.ai_select(%s,%s,%s,'candidate',NULL,'it','explicit selection')",
                                (prep, uuid4(), proposal)).fetchone()[0]
            self.assertEqual(chosen["state"], "held")
            changed = db.execute("SELECT api.ai_select(%s,%s,%s,'candidate',%s,'it','inspect conflict')",
                                 (prep, uuid4(), proposals["Test"], chosen["item_version"])).fetchone()[0]
            self.assertEqual((changed["state"], changed["conflicts"]), ("held", ["name"]))

        claim = lease("alt")
        dispatch = queue.dispatch(claim)
        self.assertEqual(queue.fail(claim, dispatch, "timeout"), "uncertain")
        self.assertIsNone(queue.claim(uuid4()))
        self.assertEqual(self.budget(), (3000, before + 19))
        for _ in range(2):
            self.assertEqual(self.fixture.operator_call("reconcile", claim["job_id"], json.dumps(usage)), 19)
        self.assertEqual(self.budget(), (0, before + 38))

        claim = lease("other")
        loss = Grants("preparation", prep, actor, ("read", "manage", "evidence", "run"))
        replace_grants(self.target, self.admin, [loss], coordinator=Secondary(self.fixture))
        with refused(self):
            queue.dispatch(claim)
        self.assertEqual(self.budget(), (0, before + 38))

    def test_worker_expiry(self):
        """Wait for the real lease deadline without changing the server clock or private rows."""
        queue = CatalogueQueue(self.target)
        prep, _, facts = self.job_inputs()
        before = self.configure(dict(max_input=1000, max_output=1000, input_rate=1000000,
                                     output_rate=2000000, cached_rate=500000))
        with self.target.editor(self.admin, "ai_request") as (db, _):
            job = db.execute("SELECT api.ai_request(%s,%s,%s)", (prep, facts["name"], uuid4())).fetchone()[0]
        original = queue.claim(uuid4())
        self.assertEqual((original["job_id"], original["seconds"]), (str(job), 60))
        time.sleep(original["seconds"] + 0.1)
        renewed = queue.claim(uuid4())
        self.assertEqual(renewed["job_id"], str(job))
        self.assertNotEqual(renewed["lease"], original["lease"])
        with refused(self):
            queue.dispatch(original)
        self.assertEqual(queue.fail(renewed, None, "provider"), "failed")
        self.assertEqual(self.budget(), (0, before))

    def test_interrupted_publication(self):
        """Keep both pending heads after an actual file error and finish without replaying SQL."""
        source, _ = self.source(b"CD")
        grant = Grants("source", source, self.actor, ("read", "evidence"))
        replace_grants(self.target, self.admin, [grant])
        operator = Secondary(self.fixture)
        operator.receipts = self.fixture.path / "offline"
        with self.assertRaises(FileNotFoundError):
            replace_grants(self.target, self.admin, [replace(grant, rights=())], coordinator=operator)
        nonce = UUID(operator.marker.read_text())
        self.assertEqual(self.fixture.operator_call("export")["nonce"], str(nonce))
        with refused(self, "55000"):
            with self.target.editor(self.admin, "registry_begin") as (db, _):
                db.execute("SELECT api.registry_begin(%s)", (uuid4(),))
        operator.receipts.mkdir()
        operator.reconcile(nonce, commit_confirmed=True)
        self.assertIsNone(self.fixture.operator_call("export")["nonce"])
        self.assertFalse(operator.marker.exists())
        with self.target.editor(self.other, "source_list", purpose="read") as (db, _):
            self.assertNotIn(str(source), [r[0]["source_id"] for r in db.execute("SELECT * FROM api.source_list()")])

    def test_grants(self):
        """Check atomic replacement, independent pending, rollback, acknowledgment and revocation."""
        source, acquisition = self.source(b"AB")
        partner = UUID(self.fixture.actors["importer"])
        with self.target.editor(self.admin, "preparation_create") as (db, _):
            prep = db.execute("SELECT api.preparation_create(%s,'Private')", (uuid4(),)).fetchone()[0]
        read = Grants("preparation", prep, self.actor, ("read",))
        machine = Grants("source", source, partner, ("read", "evidence"))
        workspace = Grants("preparation", prep, partner, ("read", "edit", "run", "evidence"))
        evidence = Grants("source", source, self.actor, ("read", "evidence"))
        with refused(self):
            replace_grants(self.target, self.other, [read])
        with refused(self):
            with self.target.editor(self.other, "preparation_read", purpose="read") as (db, _):
                db.execute("SELECT api.preparation_read(%s)", (prep,))
        self.assertEqual(self.fixture.operator_call("sources", source), 0)
        replace_grants(self.target, self.admin, [machine, workspace, read, evidence])
        self.assertEqual(self.fixture.operator_call("items", prep), 0)
        self.assertEqual(self.fixture.operator_call("sources", source), 1)
        with self.target.editor(self.other, "preparation_read", "evidence_read", purpose="read") as (db, _):
            self.assertEqual(db.execute("SELECT api.preparation_read(%s)", (prep,)).fetchone()[0]["items"], [])
            self.assertIsNotNone(db.execute("SELECT api.evidence_read(%s,%s)", (source, acquisition)).fetchone()[0])
        changes = [replace(read, rights=()), replace(machine, rights=()), replace(workspace, rights=()),
                   replace(evidence, rights=("read",))]
        with refused(self, "55000"):
            replace_grants(self.target, self.admin, changes)
        secondary = Secondary(self.fixture)
        with refused(self, "22023"):
            replace_grants(self.target, self.admin, changes + [replace(read, resource=uuid4())],
                           coordinator=secondary)
        self.assertEqual((secondary.last[0], secondary.last[1]["nonce"]), (False, None))
        self.assertEqual(self.fixture.operator_call("sources", source), 1)
        pending = secondary.request_fence()
        with self.assertRaises(FileExistsError):
            replace_grants(self.target, self.admin, changes, coordinator=secondary)
        self.assertEqual(self.fixture.operator_call("sources", source), 1)
        secondary.reconcile(pending, commit_confirmed=False)
        replace_grants(self.target, self.admin, changes, coordinator=secondary)
        self.assertTrue(secondary.last[0])
        self.assertIsNotNone(secondary.last[1]["nonce"])
        self.assertIsNone(self.fixture.operator_call("export")["nonce"])
        self.assertEqual(self.fixture.operator_call("sources", source), 0)
        with refused(self):
            with self.target.editor(self.other, "preparation_read", purpose="read") as (db, _):
                db.execute("SELECT api.preparation_read(%s)", (prep,))
        with refused(self):
            with self.target.editor(self.other, "evidence_read", purpose="read") as (db, _):
                db.execute("SELECT api.evidence_read(%s,%s)", (source, acquisition))
        with self.target.editor(self.other, "source_list", purpose="read") as (db, _):
            self.assertIn(str(source), [r[0]["source_id"] for r in db.execute("SELECT * FROM api.source_list()")])
