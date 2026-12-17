"""Native ASGI/DB checks for automatic local sessions, CSRF, epochs and scoped writes."""
import os
from concurrent.futures import ThreadPoolExecutor
from threading import Event
import unittest
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
import psycopg

from app.backend.api.community.library import Library, LibraryFailure
from app.backend.api.community.session import COOKIE, LocalSessions

DSN = os.getenv('EGI_LIBRARY_APP_TEST_DSN')


@unittest.skipUnless(DSN, 'requires the owned lane-B preparation fixture')
class LocalSessionNativeTests(unittest.TestCase):
    """Use the production session factory with real prepared and derived work."""

    def setUp(self):
        """Refuse ordinary targets and mount only an isolated session test composition."""
        with psycopg.connect(DSN) as db:
            name, socket, port = db.execute("SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
            self.assertTrue(name.startswith('egi_lane_b'))
            self.assertTrue(socket.startswith('/private/tmp/egi-resource-'))
            self.assertIn(int(port), range(55120, 55130))
            self.actor = db.execute('SELECT governance.current_actor()').fetchone()[0]
            self.preparation, self.item = db.execute('''SELECT m.preparation_id,m.item_id
                FROM editorial.preparation_library p JOIN editorial.preparation_members m USING(preparation_id)
                JOIN editorial.preparation_work_heads h USING(item_id)
                JOIN editorial.preparation_work_versions v USING(item_id,version_id)
                WHERE p.title='Concurrent C' AND v.item_state='active' ORDER BY m.item_id LIMIT 1''').fetchone()
        self.connections = lambda: psycopg.connect(DSN)
        self.app = FastAPI()
        self.app.state.sessions = LocalSessions(self.connections, self.actor, testing=True)

        @self.app.exception_handler(LibraryFailure)
        async def refused(request, error):
            """Return only fixed safe codes, matching the local composition boundary."""
            return JSONResponse({'error': error.code}, status_code=error.status)

        @self.app.middleware('http')
        async def contain(request, call_next):
            """Keep test errors safe and mark local responses private."""
            try:
                response = await call_next(request)
            except LibraryFailure as error:
                response = JSONResponse({'error': error.code}, status_code=error.status)
            self.app.state.sessions.cookie(request, response)
            return response

        @self.app.get('/session')
        def bootstrap(request: Request):
            """Run the actual automatic GET bootstrap and expose only the CSRF token."""
            self.app.state.sessions.bootstrap(request)
            return {'form_token': request.state.local_csrf}

        @self.app.get('/library')
        def library(request: Request):
            """Read scoped descriptors through the same verified callback as production."""
            return Library(self.app.state.sessions.transactions(request)).preparations()

        @self.app.post('/save')
        def save(request: Request, data: dict):
            """Use a genuine mutation factory; actor and target never come from the body."""
            if set(data) != {'version', 'request_key'}:
                raise LibraryFailure(422, 'invalid_request')
            provider = Library(self.app.state.sessions.transactions(request, mutation=True))
            return provider.save_private(self.preparation, self.item, data['version'], {'name': 'Native HTTP private change'},
                'Da verificare', 'Explicit HTTP fixture edit', data['request_key'])

        @self.app.get('/read-mutation')
        def wrong_scope(request: Request):
            """Prove that a read factory is insufficient even if the actor owns the item."""
            provider = Library(self.app.state.sessions.transactions(request))
            current = provider.item(self.preparation, self.item)
            return provider.save_private(self.preparation, self.item, current['item_version_id'], {'name': 'Must fail'},
                'Da verificare', 'Read request cannot write', uuid4())

        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def headers(self):
        """Obtain the automatic token and send it with the exact request origin."""
        response = self.client.get('/session')
        self.assertEqual(response.status_code, 200, response.text)
        return {'origin': 'http://testserver', 'X-EGI-Local-Token': response.json()['form_token']}

    def body(self):
        """Read the current private item version on the isolated owner connection."""
        with self.connections() as db:
            version = db.execute('SELECT editorial.read_preparation_item(%s,%s)', (self.preparation, self.item)).fetchone()[0]['item_version_id']
        return {'version': version, 'request_key': str(uuid4())}

    def test_cookie_and_scoped_mutation(self):
        """Bootstrap has no login; real writes require both Origin/token and DB scope."""
        headers = self.headers()
        cookie = self.client.cookies.get(COOKIE)
        self.assertTrue(cookie)
        response = self.client.get('/session')
        self.assertEqual(response.headers['cache-control'], 'no-store')
        self.assertEqual(response.headers['x-content-type-options'], 'nosniff')
        self.assertEqual(self.client.get('/library').status_code, 200)
        self.assertEqual(self.client.get('/read-mutation').status_code, 403)
        body = self.body()
        saved = self.client.post('/save', json=body, headers=headers)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(self.client.post('/save', json=body, headers=headers).json(), saved.json())
        self.assertEqual(self.client.post('/save', json=body).status_code, 403)
        self.assertEqual(self.client.post('/save', json=body, headers={**headers, 'X-EGI-Local-Token': 'bad'}).status_code, 403)
        self.assertEqual(self.client.post('/save', json=body, headers={**headers, 'origin': 'http://other.invalid'}).status_code, 403)
        self.assertEqual(self.client.post('/save', json={**body, 'actor_id': str(uuid4())}, headers=headers).status_code, 422)

    def test_restart_revocation_and_reenable(self):
        """Old cookies never resurrect after a restart or disable/reenable epoch change."""
        headers = self.headers()
        body = self.body()
        self.app.state.sessions = LocalSessions(self.connections, self.actor, testing=True)
        self.assertEqual(self.client.post('/save', json=body, headers=headers).status_code, 401)
        headers = self.headers()
        with self.connections() as db:
            db.execute('UPDATE governance.actors SET enabled=false WHERE actor_id=%s', (self.actor,))
            db.execute('UPDATE governance.actors SET enabled=true WHERE actor_id=%s', (self.actor,))
        self.assertEqual(self.client.post('/save', json=body, headers=headers).status_code, 401)
        headers = self.headers()
        self.assertEqual(self.client.post('/save', json=body, headers=headers).status_code, 200)

    def test_origin_host_proxy_and_no_cookie_denials(self):
        """Loopback requests cannot borrow another Host, proxy identity or CSRF context."""
        self.assertEqual(self.client.get('/library').status_code, 401)
        for headers in ({'host': 'evil.invalid'}, {'origin': 'http://evil.invalid'},
                        {'x-forwarded-for': '127.0.0.1'}, {'x-forwarded-proto': 'https'}, {'sec-fetch-site': 'cross-site'}):
            response = self.client.get('/session', headers=headers)
            self.assertEqual(response.status_code, 403, response.text)
            self.assertNotIn('psycopg', response.text)
        self.headers()
        self.client.cookies.set(COOKIE, 'forged.cookie')
        self.assertEqual(self.client.get('/library').status_code, 401)

    def request(self):
        """Represent the established fixture browser without inventing a DB identity."""
        from starlette.requests import Request as StarletteRequest
        cookie = self.client.cookies.get(COOKIE)
        return StarletteRequest({'type': 'http', 'method': 'GET', 'path': '/session', 'scheme': 'http',
            'headers': [(b'host', b'testserver'), (b'cookie', f'{COOKIE}={cookie}'.encode())],
            'client': ('testclient', 50000), 'server': ('testserver', 80), 'query_string': b''})

    def test_epoch_revocation_waits_for_verified_operation(self):
        """Revocation commits after the pinned operation; the old token then fails."""
        self.headers()
        request = self.request()
        scope = self.app.state.sessions.quota_scope(request)
        self.assertEqual(scope, self.app.state.sessions.quota_scope(request))
        started = Event()
        pause = Event()
        pids = []

        def revoke():
            """Change the actual actor epoch from an independent physical connection."""
            with self.connections() as db:
                db.execute("SET statement_timeout='5s'")
                pids.append(db.info.backend_pid)
                started.set()
                db.execute('UPDATE governance.actors SET enabled=false WHERE actor_id=%s', (self.actor,))
                db.execute('UPDATE governance.actors SET enabled=true WHERE actor_id=%s', (self.actor,))

        with ThreadPoolExecutor(1) as pool:
            with self.app.state.sessions.transactions(request)() as db:
                future = pool.submit(revoke)
                self.assertTrue(started.wait(2))
                blocked = False
                for _ in range(50):
                    if db.info.backend_pid in db.execute('SELECT pg_blocking_pids(%s)', (pids[0],)).fetchone()[0]:
                        blocked = True
                        break
                    pause.wait(.01)
                self.assertTrue(blocked, 'epoch revocation must wait for the verified operation')
                self.assertFalse(future.done())
                self.assertEqual(db.execute('SELECT governance.current_actor()').fetchone()[0], self.actor)
            future.result(timeout=5)
        self.assertEqual(self.client.get('/library').status_code, 401)

    def test_no_private_workspace_or_account_impersonation(self):
        """The local bridge leaves the existing private-editorial guard intact."""
        self.headers()
        request = self.request()
        with self.app.state.sessions.transactions(request)() as db:
            self.assertEqual(db.execute('SELECT governance.current_actor()').fetchone()[0], self.actor)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                db.execute('SELECT preparation.actor()')
            db.rollback()
