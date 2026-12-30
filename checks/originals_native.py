"""Check private operator transfer against real files, the SQL provider and fresh sessions."""

import hashlib
import unittest
from uuid import uuid4

from app.backend.api.community.desk import API
from checks.unified_fixture import installation
from checks.unified_native import login
from checks.worksheet_fixture import SAMPLES


class OriginalTests(unittest.TestCase):
    """Cover new, retried and revoked originals using the public HTTP boundary."""

    def setUp(self):
        """Keep the editor and an unrelated moderator on separate sessions."""
        self.site = self.enterContext(installation())
        self.raw = (SAMPLES / "Roma-demo.csv").read_bytes()
        self.intent = {"Content-Type": "application/octet-stream", "X-EGI-Filename": "Roma-demo.csv",
                       "X-EGI-Request": str(uuid4()), "X-EGI-SHA256": hashlib.sha256(self.raw).hexdigest()}

    def send(self, client, headers, expected=200, *, intent=None, raw=None):
        """Submit exact bytes without a filename, digest or secret in a URL."""
        response = client.post(API + "/upload", headers={**(intent or self.intent), **headers},
                               content=self.raw if raw is None else raw)
        self.assertEqual(response.status_code, expected)
        self.assertNotIn("bucket", response.text)
        self.assertNotIn("sha256", response.text)
        return response.json()

    def test_unavailable(self):
        """Reject writes without a configured operator, before any private preparation is created."""
        with self.site.client() as client:
            headers = login(client, self.site.password)
            self.send(client, headers, 503)
            self.assertEqual(client.get(API).json()["preps"], [])

    def test_interrupted_editor_preflight(self):
        """Reconcile a real external fence if the second editor preflight fails before SQL."""
        from dataclasses import replace
        import os
        from types import SimpleNamespace
        from unittest.mock import patch
        from app.backend.db.catalogue import Unavailable
        from app.operator.__main__ import installation as start_operator
        from egi_archive.objects import ArchiveError
        from app.operator.service import change
        from checks.originals_fixture import archive

        vault = archive(self.site)
        target = self.site.fixture.target
        args = SimpleNamespace(primary=vault.primary, secondary=vault.secondary, socket=vault.endpoint,
                               cluster=target.socket, port=target.port, database=target.database, source=vault.source)
        with patch.dict(os.environ, {"PGSERVICEFILE": str(vault.primary / "service.conf")}):
            operator = start_operator(args)
            registry = operator.registry
            before = registry.channel.authorized_snapshot(registry)

            def editor(digest, *required):
                """Inject the interruption only after the actual external reservation."""
                if "registry_begin" in required:
                    self.assertEqual(registry.channel.read_head()[0]["state"], "coordinated")
                    raise Unavailable("connection_failed")
                return operator.editor.editor(digest, *required)

            failed = replace(operator, editor=SimpleNamespace(editor=editor))
            with self.assertRaisesRegex(Unavailable, "connection_failed"):
                change(failed, self.site.admin, SimpleNamespace(action="grants"))
            self.assertEqual(registry.channel.read_head()[0]["state"], "ready")
            self.assertEqual(registry.channel.authorized_snapshot(registry), before)
            registry.authority = "0" * 64
            with self.assertRaisesRegex(ArchiveError, "registry_authority_mismatch"):
                with operator.writer():
                    self.fail("A replacement must fail before application SQL")

    def test_held_registry(self):
        """An independent recovery fence must disable both upload and retrieval, even on a live socket."""
        import json
        from checks.originals_fixture import archive

        vault = archive(self.site)
        with vault.running(), self.site.client() as client:
            headers = login(client, self.site.password)
            first = self.send(client, headers)
            original = API + "/" + first["id"] + "/originals/" + first["acquisition"] + "/download"
            head = vault.secondary / "current.json"
            saved = head.read_bytes() if head.exists() else None
            try:
                head.write_text(json.dumps({"state": "restoring", "nonce": str(uuid4())}))
                head.chmod(0o600)
                self.send(client, headers, 503)
                self.assertEqual(client.get(original).status_code, 503)
            finally:
                if saved is not None:
                    head.write_bytes(saved)
            self.assertEqual(client.get(original).content, self.raw)

    def test_upload_and_resume(self):
        """Resume after both processes exit and keep the original private, verified and unique."""
        from checks.originals_fixture import archive
        vault = archive(self.site)
        with vault.running(), self.site.client() as client:
            headers = login(client, self.site.password)
            self.send(client, {}, 403)
            self.send(client, headers, 422, raw=b"different")
            self.send(client, headers, 422, intent=self.intent | {"X-EGI-Filename": "a%2fb.csv"})
            self.send(client, headers, 422, intent=self.intent | {"X-EGI-Filename": "not.exe"})
            self.assertEqual(client.get(API).json()["preps"], [])
            first = self.send(client, headers)
            self.assertEqual(set(first), {"id", "acquisition", "rev"})
            self.assertEqual(first["rev"], 1)
            uid = first["id"]
            original = API + "/" + uid + "/originals/" + first["acquisition"]
            self.assertEqual(client.get(original + "/table").json()["count"], 4)
            self.assertEqual(self.send(client, headers), first)
            wrong = self.raw + b"\n"
            self.send(client, headers, 409, raw=wrong,
                      intent=self.intent | {"X-EGI-SHA256": hashlib.sha256(wrong).hexdigest()})
            title = dict(id=uid, request_id=str(uuid4()), rev=1, title="Roma Nord", reason="Verifica")
            self.assertEqual(client.post(API + "/rename", headers=headers, json=title).status_code, 200)
        with vault.running(), self.site.client() as client:
            headers = login(client, self.site.password)
            result = self.send(client, headers, intent=self.intent | {"X-EGI-Request": str(uuid4()),
                                                                       "X-EGI-Filename": "copia.csv"})
            self.assertEqual(result, first)
            self.assertEqual(client.get(original + "/download").content, self.raw)
            self.assertEqual([(p["displayName"], p["rev"]) for p in client.get(API).json()["preps"]],
                             [("Roma Nord", 2)])
            with self.site.client() as other:
                self.send(other, login(other, self.site.other, "other"), 403)
                self.assertEqual(other.get(original + "/download").status_code, 403)
                self.assertEqual(other.get(API).json()["preps"], [])
            self.assertEqual(len(list(vault.primary.glob("objects/*/*"))), 1)
            self.assertEqual(len(list(vault.secondary.glob("objects/*/*"))), 1)
            self.assertEqual(len(list(vault.primary.glob("versions/*"))), 1)
            vault.revoke()
            self.assertEqual(client.get(original + "/download").status_code, 403)
            self.send(client, headers, 403)

    def test_interrupted_copy_and_lost_receipt(self):
        """Refuse a partial copy, recover its SQL intent and retry a lost response after finish."""
        from unittest.mock import patch
        from app.editorial_transfer import Capture, Operator, TransferError
        from checks.originals_fixture import archive
        vault = archive(self.site)
        obstacle = vault.secondary / "objects"
        obstacle.write_bytes(b"synthetic write failure")
        with vault.running(), self.site.client() as client:
            headers = login(client, self.site.password)
            self.send(client, headers, 503)
            rows = client.get(API).json()["preps"]
            self.assertEqual(len(rows), 1)
            uid = rows[0]["id"]
            self.assertEqual(rows[0]["rev"], 0)
            self.assertEqual(client.get(f"{API}/{uid}/inputs").json()["observations"], [])
            self.assertEqual(len(list(vault.primary.glob("objects/*/*"))), 1)
        obstacle.rename(vault.secondary / "failure-marker")
        with vault.running(), self.site.client() as client:
            headers = login(client, self.site.password)
            actual = Operator.request

            def lost(operator, target, digest, operation, **kwargs):
                """Lose just the successful reply between writer commit and link."""
                result = actual(operator, target, digest, operation, **kwargs)
                if isinstance(operation, Capture):
                    raise TransferError()
                return result

            with patch.object(Operator, "request", lost):
                self.send(client, headers, 503)
            self.assertEqual(client.get(f"{API}/{uid}/inputs").json()["observations"], [])
            self.assertEqual(len(list(vault.secondary.glob("versions/*"))), 1)
        with vault.running(), self.site.client() as client:
            headers = login(client, self.site.password)
            complete = self.send(client, headers)
            self.assertEqual((complete["id"], complete["rev"]), (uid, 1))
            self.assertEqual(len(client.get(f"{API}/{uid}/inputs").json()["observations"]), 1)
            self.assertEqual(len(list(vault.primary.glob("versions/*"))), 1)
            download = f"{API}/{uid}/originals/{complete['acquisition']}/download"
            self.assertEqual(client.get(download).content, self.raw)
            primary, = vault.primary.glob("objects/*/*")
            primary.write_bytes(self.raw[::-1])
            self.assertEqual(client.get(download).status_code, 503)
            self.send(client, headers, 503)
            self.assertEqual(primary.read_bytes(), self.raw[::-1])
            replica, = vault.secondary.glob("objects/*/*")
            self.assertEqual(replica.read_bytes(), self.raw)

    def test_reject_foreign_endpoint_and_excess_bytes(self):
        """Refuse a switched database or an unsafe socket before reserving any new sheet."""
        from dataclasses import replace
        from app.editorial_transfer import Document, Reserve, TransferError
        from checks.originals_fixture import archive
        vault = archive(self.site)
        with vault.running() as operator, self.site.client() as client:
            headers = login(client, self.site.password)
            args = dict(name="test.csv", size=len(self.raw), sha256=self.intent["X-EGI-SHA256"],
                        request_id=self.intent["X-EGI-Request"])
            with self.assertRaises(TransferError) as failure:
                operator.request(replace(self.site.fixture.target, database="unrelated"),
                                 self.site.admin, Reserve(document=Document(**args)))
            self.assertEqual(failure.exception.status, 403)
            self.send(client, headers, 413, raw=b"x" * (8 * 1024 * 1024 + 1))
            vault.endpoint.chmod(0o660)
            self.send(client, headers, 503)
            self.assertEqual(client.get(API).json()["preps"], [])


class WebEnvironmentTests(unittest.TestCase):
    """The web process must receive no ambient writer authority or producer source paths."""

    def test_isolated_web_environment(self):
        """Forward only application settings and the six-profile connection file."""
        import os
        from unittest.mock import patch
        from checks.unified_demo import web_environment

        with patch.dict(os.environ, {"PGSERVICEFILE": "/tmp/trial/app.conf", "PGUSER": "other",
                                     "EGI_STORAGE": "file:///private", "AWS_ACCESS_KEY_ID": "invalid",
                                     "EGI_CATALOGUE_IMPORTER": "/producer", "PGPASSWORD": "invalid"}):
            result = web_environment({"EGI_CATALOGUE_SOCKET": "/tmp/trial"})
        self.assertEqual(set(result), {"EGI_CATALOGUE_SOCKET", "PGSERVICEFILE", "PATH"})
        self.assertEqual(result["PGSERVICEFILE"], "/tmp/trial/app.conf")
        with patch.dict(os.environ, {"PGSERVICEFILE": "/tmp/trial/service.conf"}):
            with self.assertRaises(RuntimeError):
                web_environment({"EGI_CATALOGUE_SOCKET": "/tmp/trial"})


class WriterAuthorityTests(unittest.TestCase):
    """Every producer connection must be bound before executing its operation."""

    def test_writer_refuses_replaced_postmaster(self):
        """Simulate a different connection after a successful independent backup check."""
        from unittest.mock import MagicMock, patch
        from app.operator.originals import Originals

        registry = MagicMock()
        vault = Originals(MagicMock(), registry, uuid4(), MagicMock(), MagicMock())
        registry._require_primary.side_effect = RuntimeError("replacement")
        with patch("app.operator.originals.session") as session:
            db = session.return_value.__enter__.return_value
            with self.assertRaisesRegex(RuntimeError, "replacement"):
                with vault.writer() as connection:
                    connection.execute("SELECT 1")
            registry._require_primary.assert_called_once_with(db)
            db.execute.assert_not_called()

    def test_second_preflight_reconciles(self):
        """A transient editor failure after fencing only reconciles the recorded transaction."""
        from unittest.mock import MagicMock
        from app.backend.db.catalogue import Unavailable
        from app.operator.service import change

        operator, operation = MagicMock(), MagicMock()
        operation.action = "grants"
        operator.editor.editor.return_value.__enter__.return_value = (MagicMock(), {})
        operator.registry.mutate.side_effect = Unavailable("connection_failed")
        with self.assertRaises(Unavailable):
            change(operator, "token", operation)
        operator.registry.reconcile.assert_called_once_with()
        operator.registry.mutate.assert_called_once()
