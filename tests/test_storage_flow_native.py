"""Exercise real preparation routes against an explicitly owned synthetic DB.

Run through the workspace SGF harness. No provider endpoint or secret is read.
"""
import hashlib
import io
import os
from types import SimpleNamespace
import unittest
from uuid import uuid4

import psycopg
from botocore.exceptions import ClientError
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.backend.api.moderation.auth import form_token
from app.backend.api.moderation.desk import Desk
from app.backend.api.preparations.router import router
from app.backend.api.preparations.editions import router as editions
from egi_archive.objects import S3Objects
from egi_archive.resources import StorageResources


class SyntheticSDK:
    """Enforce conditional writes in an in-memory object store."""

    def __init__(self):
        """Create an empty synthetic namespace."""
        self.objects, self.puts = {}, []

    def put_object(self, **args):
        """Reject unconditional writes and preserve existing bytes."""
        assert args["IfNoneMatch"] == "*"
        key = args["Bucket"], args["Key"]
        if key in self.objects:
            raise ClientError({"Error": {"Code": "PreconditionFailed"}}, "PutObject")
        self.objects[key] = args["Body"].read()
        self.puts.append(key)

    def get_object(self, **args):
        """Return a fresh stream of the selected synthetic bytes."""
        data = self.objects[args["Bucket"], args["Key"]]
        return {"ContentLength": len(data), "Body": io.BytesIO(data)}


@unittest.skipUnless(os.environ.get("SGF_OWNED_SOCKET"), "requires owned SGF harness")
class StorageFlowTests(unittest.TestCase):
    """Check acquisition, extraction and replay through HTTP and PostgreSQL."""

    @classmethod
    def setUpClass(cls):
        """Select only the harness-created socket and synthetic login."""
        coordinates = dict(host=os.environ["SGF_OWNED_SOCKET"], port=55439, dbname="sgf_synthetic")
        admin = psycopg.conninfo.make_conninfo(**coordinates, user=os.environ["SGF_ADMIN"])
        with psycopg.connect(admin) as db:
            cls.workspace = db.execute("SELECT id FROM preparation.workspaces WHERE title='Synthetic workspace'").fetchone()[0]
        login = psycopg.conninfo.make_conninfo(**coordinates, user="egi_sgf_probe")
        cls.digest = hashlib.sha256(b"sgf-owner").hexdigest()
        cls.sdk = SyntheticSDK()
        app = FastAPI()
        moderation = SimpleNamespace(desk=Desk(login), secret="synthetic-form-secret",
            session_hash=lambda request: cls.digest, same_origin=lambda request: True)
        app.state.resources = SimpleNamespace(moderation=moderation)
        app.state.preparation_storage = StorageResources("ingest",
            S3Objects(cls.sdk, "synthetic-originals", "local-test"),
            S3Objects(cls.sdk, "synthetic-extractions", "local-test"))
        app.include_router(router)
        app.include_router(editions)
        cls.app = app
        cls.http = TestClient(app)
        cls.headers = {"X-EGI-Form-Token": form_token(moderation.secret, cls.digest)}
        cls.base = f"/moderazione/contribuisci/api/preparazioni/{cls.workspace}"

    def test_concurrent_intent_replay(self):
        """Serialize concurrent identical SQL intents without duplicating them."""
        from concurrent.futures import ThreadPoolExecutor
        from threading import Barrier
        from psycopg.types.json import Jsonb
        params = dict(host=os.environ["SGF_OWNED_SOCKET"], port=55439, dbname="sgf_synthetic",
                      user="egi_sgf_probe")
        key, barrier = uuid4(), Barrier(2)
        second = hashlib.sha256(b"sgf-owner-second").hexdigest()
        admin = dict(params, user=os.environ["SGF_ADMIN"])
        with psycopg.connect(**admin) as db:
            db.execute("""INSERT INTO access.sessions(account_id,token_hash,method,second_factor,expires_at)
                SELECT account_id,%s,'oidc',true,clock_timestamp()+interval '1 day'
                FROM access.accounts WHERE login_name='sgf-owner'""", (second,))
        def begin(digest):
            """Start a separate authenticated transaction at the same time."""
            with psycopg.connect(**params) as db:
                db.execute("SELECT access.verify_session(%s)", (digest,))
                ws = db.execute("SELECT preparation.read_workspace(%s)", (self.workspace,)).fetchone()[0]
                meta = {"kind": "text", "domain": f"workspace:{self.workspace}", "resource": "synthetic-race",
                        "sha256": hashlib.sha256(b"Synthetic race").hexdigest(), "byte_length": 14,
                        "media_type": "text/plain", "acquired_at": None, "source_id": ws["source_id"],
                        "provenance": {"public_attestation": False}}
                barrier.wait(timeout=10)
                return db.execute("SELECT preparation.begin_acquisition(%s,%s,%s,%s)",
                    (self.workspace, ws["metadata_revision"], key, Jsonb(meta))).fetchone()[0]
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(begin, digest) for digest in (self.digest, second)]
            self.assertEqual(futures[0].result(timeout=15), futures[1].result(timeout=15))

    def test_loopback_http(self):
        """Exercise actual HTTP on a harness-owned ephemeral loopback socket."""
        import http.client
        import json
        import socket
        import threading
        import time
        import uvicorn
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        sock.listen(16)
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(self.app, log_level="critical", access_log=False, lifespan="off"))
        thread = threading.Thread(target=lambda: server.run(sockets=[sock]), daemon=True)
        thread.start()
        def request(method, url, body=None, headers=None):
            """Send a request directly to the owned loopback listener."""
            connection = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
            try:
                connection.request(method, url, body=body, headers=headers or {})
                response = connection.getresponse()
                return response.status, response.read()
            finally:
                connection.close()
        try:
            deadline = time.monotonic() + 10
            while not server.started and thread.is_alive() and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertTrue(server.started)
            code, data = request("GET", self.base)
            self.assertEqual(code, 200)
            revision = json.loads(data)["metadata_revision"]
            headers = {**self.headers, "Content-Type": "text/plain; charset=utf-8",
                       "X-EGI-Expected-Revision": str(revision), "X-EGI-Public-Material": "false",
                       "X-EGI-Request-Key": str(uuid4())}
            raw = b"Synthetic loopback original"
            code, data = request("POST", self.base + "/input", raw, headers)
            self.assertEqual(code, 201, data)
            inp = json.loads(data)["input_id"]
            code, data = request("GET", self.base + "/input/" + inp)
            self.assertEqual((code, data), (200, raw))
        finally:
            server.should_exit = True
            thread.join(timeout=10)
            sock.close()
            self.assertFalse(thread.is_alive(), "owned HTTP server did not stop")

    def test_storage_and_parser_retry(self):
        """Keep the original after a failed upload or parser and retry explicitly."""
        from contextlib import contextmanager
        from egi_archive.objects import ArchiveError
        from sync.archive_flows import ArchiveFlows, ArchiveScope
        params = dict(host=os.environ["SGF_OWNED_SOCKET"], port=55439, dbname="sgf_synthetic",
                      user="egi_sgf_probe")
        @contextmanager
        def connections():
            """Verify the synthetic session in each committed transaction."""
            with psycopg.connect(**params) as db:
                db.execute("SELECT access.verify_session(%s)", (self.digest,))
                yield db
        with connections() as db:
            ws = db.execute("SELECT preparation.read_workspace(%s)", (self.workspace,)).fetchone()[0]
        sdk = SyntheticSDK()
        class FailingOnce(SyntheticSDK):
            """Fail the first upload before accepting any bytes."""
            def put_object(self, **args):
                if not getattr(self, "failed", False):
                    self.failed = True
                    raise OSError("synthetic failure")
                return super().put_object(**args)
        sdk = FailingOnce()
        flows = ArchiveFlows(connections, S3Objects(sdk, "synthetic-originals", "local-test"),
                             S3Objects(sdk, "synthetic-extractions", "local-test"))
        raw, key = b"Synthetic retry", uuid4()
        scope = ArchiveScope("workspace", self.workspace, ws["metadata_revision"])
        meta = {"kind": "text", "domain": f"workspace:{self.workspace}", "resource": "synthetic-retry",
                "sha256": hashlib.sha256(raw).hexdigest(), "byte_length": len(raw), "media_type": "text/plain",
                "acquired_at": None, "source_id": ws["source_id"], "provenance": {"public_attestation": False}}
        with self.assertRaisesRegex(ArchiveError, "archive_upload_failed"):
            flows.acquire(scope, key, meta, io.BytesIO(raw))
        receipt = flows.acquire(scope, key, meta, io.BytesIO(raw))
        next_scope = ArchiveScope("workspace", self.workspace, ws["metadata_revision"] + 1)
        recipe = {"method": "synthetic", "version": "1", "configuration": {}}
        def broken(source, target):
            """Simulate a parser crash after reading the verified original."""
            self.assertEqual(source.read(), raw)
            raise ValueError("synthetic failure")
        with self.assertRaisesRegex(ArchiveError, "archive_parse_failed"):
            flows.extract(next_scope, receipt["acquisition_id"], uuid4(), recipe, broken, io.BytesIO())
        def copy(source, target):
            """Produce a deterministic synthetic derivative."""
            target.write(source.read())
            return "text/plain"
        retry_key = uuid4()
        result = flows.extract(next_scope, receipt["acquisition_id"], retry_key, recipe, copy, io.BytesIO())
        count = len(sdk.puts)
        self.assertEqual(result, flows.extract(next_scope, receipt["acquisition_id"], retry_key,
                                               recipe, copy, io.BytesIO()))
        self.assertEqual(len(sdk.puts), count)
        self.assertEqual(result["acquisition_id"], receipt["acquisition_id"])

    def test_job_uses_verified_redaction(self):
        """Queue a verified archived input without invoking an AI provider."""
        params = dict(host=os.environ["SGF_OWNED_SOCKET"], port=55439, dbname="sgf_synthetic",
                      user=os.environ["SGF_ADMIN"])
        with psycopg.connect(**params) as db:
            db.execute("""INSERT INTO preparation.ai_configurations(version,provider_config,max_input_tokens,
                max_output_tokens,input_rate_microusd_per_million,cached_rate_microusd_per_million,
                output_rate_microusd_per_million,verified_at,price_reference)
                VALUES('sgf-synthetic','{"fixture_only":true}',1000,100,1,1,1,clock_timestamp(),'synthetic')""")
            db.execute("INSERT INTO preparation.ai_settings(config_version,enabled) VALUES('sgf-synthetic',true)")
            db.execute("CREATE ROLE egi_sgf_worker LOGIN IN ROLE egi_preparation_worker")
        raw = b"Synthetic public text"
        headers = {**self.headers, "Content-Type": "text/plain; charset=utf-8",
                   "X-EGI-Expected-Revision": "2", "X-EGI-Public-Material": "true",
                   "X-EGI-Request-Key": str(uuid4())}
        uploaded = self.http.post(self.base + "/input", content=raw, headers=headers)
        self.assertEqual(uploaded.status_code, 201, uploaded.text)
        inp = uploaded.json()["input_id"]
        response = self.http.post(self.base + "/analisi", headers=self.headers,
            json={"input_id": inp, "task": "extract_text", "request_key": str(uuid4())})
        self.assertEqual(response.status_code, 202, response.text)
        worker_params = dict(params, user="egi_sgf_worker")
        with psycopg.connect(**worker_params) as db:
            claim = db.execute("SELECT preparation.claim_job(%s)", (uuid4(),)).fetchone()[0]
            self.assertEqual(claim["job_id"], response.json()["job_id"])
            self.assertEqual(claim["eligible_payload"]["text"], raw.decode())
            dispatch = db.execute("SELECT preparation.start_dispatch(%s,%s)",
                                  (claim["job_id"], claim["lease"])).fetchone()[0]
            self.assertTrue(dispatch["provider_config"]["fixture_only"])

    def test_valid_editions(self):
        """Preserve valid CSV and JSON originals and register their indexes."""
        for content_type, raw in (("text/csv", b"name,city\r\nA,Roma\r\n"),
                                  ("application/json", b'[{"name":"A"}]')):
            with self.subTest(content_type=content_type):
                key = str(uuid4())
                headers = {**self.headers, "Content-Type": content_type, "X-EGI-Request-Key": key}
                response = self.http.post(self.base + "/edizioni", content=raw, headers=headers)
                self.assertEqual(response.status_code, 201, response.text)
                value = response.json()
                self.assertEqual(value["storage"]["extraction_status"], "complete")
                original = self.http.get(self.base + "/acquisizioni/" + value["storage"]["acquisition_id"] + "/originale")
                self.assertEqual(original.content, raw)

    def test_text_replay_and_original(self):
        """Preserve BOM and CRLF and avoid a second original PUT."""
        raw = "\ufeffSynthetic è\r\ntext".encode()
        key = str(uuid4())
        headers = {**self.headers, "Content-Type": "text/plain; charset=utf-8",
                   "X-EGI-Expected-Revision": str(self.http.get(self.base).json()["metadata_revision"]), "X-EGI-Public-Material": "true",
                   "X-EGI-Request-Key": key}
        response = self.http.post(self.base + "/input", content=raw, headers=headers)
        self.assertEqual(response.status_code, 201, response.text)
        value = response.json()
        count = len(self.sdk.puts)
        replay = self.http.post(self.base + "/input", content=raw, headers=headers)
        self.assertEqual(replay.status_code, 201, replay.text)
        self.assertEqual(replay.json(), value)
        self.assertEqual(len(self.sdk.puts), count)
        original = self.http.get(self.base + "/input/" + value["input_id"])
        self.assertEqual(original.status_code, 200, original.text)
        self.assertEqual(original.content, raw)

    def test_invalid_edition_retained(self):
        """A semantic failure retains the original without a ready edition."""
        import urllib.parse
        key = str(uuid4())
        headers = {**self.headers, "Content-Type": "application/json", "X-EGI-Request-Key": key,
                   "X-EGI-Edition-Options": urllib.parse.quote("{}")}
        raw = b'{"broken":'
        response = self.http.post(self.base + "/edizioni", content=raw, headers=headers)
        self.assertEqual(response.status_code, 422, response.text)
        storage = response.json()["storage"]
        self.assertEqual(storage["extraction_status"], "failed")
        count = len(self.sdk.puts)
        original = self.http.get(self.base + "/acquisizioni/" + storage["acquisition_id"] + "/originale")
        self.assertEqual(original.content, raw)
        receipt = self.http.get(self.base + "/edizioni/ricevute/" + key)
        self.assertEqual(receipt.status_code, 200, receipt.text)
        self.assertEqual(receipt.json()["extraction_status"], "failed")
        self.assertEqual(len(self.sdk.puts), count)


if __name__ == "__main__":
    unittest.main()
