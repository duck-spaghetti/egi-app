"""Exercise the mounted production library router/templates on an owned real DB."""
import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from uuid import uuid4

from fastapi import FastAPI
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient
import psycopg

from app.backend.api.community.preparations import BASE, mount
from app.backend.api.community.session import LocalSessions

DSN = os.getenv('EGI_LIBRARY_APP_TEST_DSN')
ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(DSN, 'requires the owned lane-B preparation fixture')
class LibraryHttpNativeTests(unittest.TestCase):
    """Read/write actual preparations through the product router, not fixture endpoints."""

    def setUp(self):
        """Use only the fixture's owner and actual registered preparation/item identities."""
        with psycopg.connect(DSN) as db:
            name, socket, port = db.execute("SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
            self.assertTrue(name.startswith('egi_lane_b'))
            self.assertTrue(socket.startswith('/private/tmp/egi-resource-'))
            self.assertIn(int(port), range(55120, 55130))
            actor = db.execute('SELECT governance.current_actor()').fetchone()[0]
            self.root, self.root_item = db.execute('SELECT preparation_id,item_id FROM editorial.preparation_members WHERE source_key=%s', ('derive-a',)).fetchone()
            self.derived, self.item = db.execute('''SELECT m.preparation_id,m.item_id
                FROM editorial.preparation_library p JOIN editorial.preparation_members m USING(preparation_id)
                JOIN editorial.preparation_work_heads h USING(item_id)
                JOIN editorial.preparation_work_versions v USING(item_id,version_id)
                WHERE p.title='Concurrent C' AND v.item_state='active' ORDER BY m.item_id LIMIT 1''').fetchone()
            db.execute("INSERT INTO editorial.catalogue_archives VALUES('metadata','fixture','{\"concepts\":[]}',DEFAULT) ON CONFLICT DO NOTHING")
            self.archive = uuid4()
            archive_key = 'http-archive/' + str(self.archive)
            db.execute("INSERT INTO editorial.catalogue_archives VALUES(%s,'fixture-digest',%s,DEFAULT)",
                (archive_key, psycopg.types.json.Jsonb({'document': {'rows': [{'values': {
                    'name': 'Retained <script>source</script>', 'description': 'Read-only prior preparation'}}]}})))
            db.execute('SELECT editorial.register_preparation(%s,%s,%s,%s,%s,%s,%s,%s)',
                (self.archive, 'Archived source', 'recovered_archive', archive_key, archive_key,
                 'fixture-digest', psycopg.types.json.Jsonb({}), uuid4()))
        self.app = FastAPI()
        self.app.state.resources = SimpleNamespace(templates=Jinja2Templates(directory=ROOT / 'app/frontend/templates'))
        self.sessions = LocalSessions(lambda: psycopg.connect(DSN), actor, testing=True)
        mount(self.app, self.sessions)
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def bootstrap(self):
        """Read the actual page's automatic form token, without a test-only login route."""
        import re
        response = self.client.get('/community/preparazioni')
        self.assertEqual(response.status_code, 200, response.text)
        token = re.search(r'name="egi-local-token" content="([a-f0-9]+)"', response.text).group(1)
        return {'origin': 'http://testserver', 'X-EGI-Local-Token': token}

    def endpoint(self, preparation, item):
        """Return the reviewed scoped item path for the selected fixture identity."""
        return f'{BASE}/{preparation}/schede/{item}'

    def test_real_library_page_and_bounded_reads(self):
        """The library is real and pageable, without fake geography/publication links."""
        self.bootstrap()
        response = self.client.get(BASE, params={'limit': 1})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()['items']), 1)
        self.assertEqual(self.client.get(BASE, params={'limit': 201}).json()['error'], 'invalid_request')
        page = self.client.get(f'/community/preparazioni/{self.derived}')
        self.assertEqual(page.status_code, 200, page.text)
        self.assertIn('Concurrent C', page.text)
        for pid, iid in ((self.root, self.root_item), (self.derived, self.item)):
            current = self.client.get(self.endpoint(pid, iid)).json()
            detail = self.client.get(f'/community/preparazioni/{pid}', params={'item': str(iid)})
            self.assertEqual(detail.status_code, 200, detail.text)
            self.assertIn('preparation-item-editor', detail.text)
            historical = self.client.get(f'/community/preparazioni/{pid}', params={'item': str(iid), 'version': current['item_version_id']})
            self.assertEqual(historical.status_code, 200, historical.text)
            self.assertNotIn('id="preparation-item-editor"', historical.text)
        invalid = self.client.get(f'/community/preparazioni/{self.derived}', params={'item': str(self.root_item)})
        self.assertEqual(invalid.status_code, 404)
        item = self.client.get(self.endpoint(self.derived, self.item)).json()
        self.assertFalse(item['actions'][0]['available'])
        self.assertNotIn('href', item['actions'][0])
        empty_catalogue = self.client.get(self.endpoint(self.derived, self.item), params={'catalogue':''})
        self.assertEqual(empty_catalogue.status_code, 503)
        contradictory = self.client.get(f'/community/preparazioni/{self.derived}', params={'preparation':str(self.root)})
        self.assertEqual(contradictory.status_code, 422)
        self.assertEqual(self.client.get(self.endpoint(uuid4(), self.item)).status_code, 404)

    def test_real_save_derived_root_and_replay(self):
        """Reuse the CM writer for roots; derived saves keep their canonical targets intact."""
        headers = self.bootstrap()
        for preparation, item in ((self.derived, self.item), (self.root, self.root_item)):
            endpoint = self.endpoint(preparation, item)
            before = self.client.get(endpoint).json()
            data = {'expected_item_version': before['item_version_id'], 'changes': {'name': 'HTTP router edited'},
                    'review': 'Da verificare', 'reason': 'Explicit product-route edit', 'request_key': str(uuid4())}
            response = self.client.post(endpoint, json=data, headers=headers)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertTrue(response.json()['committed'])
            self.assertEqual(self.client.post(endpoint, json=data, headers=headers).json(), response.json())
            self.assertEqual(self.client.post(endpoint, json={**data, 'request_key': str(uuid4())}, headers=headers).status_code, 409)
            historic = self.client.get(endpoint, params={'version': before['item_version_id']})
            self.assertEqual(historic.status_code, 200)
            self.assertEqual(historic.json()['item_version_id'], before['item_version_id'])

    def test_closed_errors_and_no_unauthenticated_write(self):
        """Malformed and foreign requests return content-free failures and no mutation."""
        headers = self.bootstrap()
        endpoint = self.endpoint(self.derived, self.item)
        self.assertEqual(self.client.post(endpoint, json={}, headers=headers).json()['error'], 'invalid_request')
        invalid = self.client.get(BASE + '/not-a-private-uuid')
        self.assertEqual(invalid.json(), {'error': 'invalid_request', 'actions': []})
        self.assertNotIn('not-a-private-uuid', invalid.text)
        self.assertEqual(self.client.post(endpoint, json={}).status_code, 403)

    def test_retained_archive_is_read_only_and_escaped(self):
        """Reading a retained worksheet does not reopen it or execute source markup."""
        headers = self.bootstrap()
        page = self.client.get(f'/community/preparazioni/{self.archive}')
        self.assertEqual(page.status_code, 200, page.text)
        self.assertIn('sola lettura', page.text)
        self.assertIn('&lt;script&gt;source&lt;/script&gt;', page.text)
        self.assertNotIn('<script>source</script>', page.text)
        original = self.client.get(f'{BASE}/{self.archive}/archivio').json()
        response = self.client.post(self.endpoint(self.archive, self.item), json={
            'expected_item_version': str(uuid4()), 'changes': {'name': 'Must not reopen'},
            'review': 'Da verificare', 'reason': 'Refused archive mutation', 'request_key': str(uuid4())}, headers=headers)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.client.get(f'{BASE}/{self.archive}/archivio').json(), original)

    def test_api_does_not_renew_a_revoked_session(self):
        """Only a real page reload bootstraps a session; old API calls fail closed."""
        response = self.client.get(BASE)
        self.assertEqual(response.status_code, 401)
        self.assertNotIn('set-cookie', response.headers)
        self.bootstrap()
        with psycopg.connect(DSN) as db:
            db.execute('SELECT editorial.revoke_local_sessions()')
        response = self.client.get(BASE)
        self.assertEqual(response.status_code, 401)
        self.assertNotIn('set-cookie', response.headers)
        self.bootstrap()
        self.assertEqual(self.client.get(BASE).status_code, 200)
