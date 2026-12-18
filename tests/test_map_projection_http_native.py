"""Exercise B121's production gateway with real B101 sessions on an owned DB."""
import json
import os
import time
import unittest
from types import SimpleNamespace
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from app.backend.api.community.catalogue_reads import CatalogueReads
from app.backend.api.community.catalogue_routes import create_catalogue_router
from app.backend.api.community.map_projection_routes import mount_map_projections
from app.backend.api.community.session import LocalSessions
from app.backend.api.community.operation import install

DSN = os.getenv('EGI_MAP_PROJECTION_TEST_DSN')
PID = '99000000-0000-0000-0000-000000000001'


@unittest.skipUnless(DSN, 'requires an explicitly owned B121 disposable fixture')
class MapProjectionHTTPTests(unittest.TestCase):
    """Use actual SQL, cookies, CSRF, read capabilities and revision invalidation."""

    def setUp(self):
        """Reject non-owned targets and compose only the real gateway plus test bootstrap."""
        with psycopg.connect(DSN) as db:
            name, tcp, port = db.execute("SELECT current_database(),inet_server_addr(),current_setting('port')").fetchone()
            self.assertTrue(name.startswith('egi_lane_b_map_projection'))
            self.assertIsNone(tcp)
            self.assertEqual(int(port), 55129)
        self.app, self.sessions, self.client = self.application('10000000-0000-0000-0000-000000000001', lambda: psycopg.connect(DSN))
        value = self.client.get('/bootstrap').json()
        self.headers = {'origin': 'http://testserver', 'x-egi-local-token': value['token'],
                        'x-egi-local-catalogue': 'trial/'+PID, 'x-egi-catalogue-snapshot': json.dumps(value['snapshot'])}
        self.base = '/api/community/map-projections'

    def application(self, actor, connections):
        """Use a test-only bootstrap to issue the production B101 cookie/token."""
        app = FastAPI()
        app.state.resources = SimpleNamespace(templates=SimpleNamespace(context_processors=[]))
        sessions = LocalSessions(connections, actor, testing=True)
        app.include_router(create_catalogue_router(sessions, PID))
        mount_map_projections(app, sessions, PID)
        install(app, sessions, PID)
        self.addCleanup(app.state.map_projections.close)
        @app.get('/bootstrap')
        def bootstrap(request: Request):
            """No production route or debug endpoint is added by this fixture."""
            sessions.bootstrap(request)
            reader = CatalogueReads(sessions.transactions(request, purpose='catalogue', repeatable_read=True), PID)
            value = reader.run(lambda db: reader.snapshot(db, 'trial/'+PID))
            response = JSONResponse({'snapshot': value, 'token': request.state.local_csrf})
            sessions.cookie(request, response)
            return response
        client = TestClient(app)
        self.addCleanup(client.close)
        return app, sessions, client

    def prepared(self, client=None, headers=None):
        """Start/reuse a real read job and require a valid opaque lease."""
        client, headers = client or self.client, headers or self.headers
        response = client.post(self.base, json={'language': 'it'}, headers=headers)
        self.assertIn(response.status_code, (200, 202), response.text)
        value = response.json()
        self.assertEqual(len(value['lease_id']), 43)
        return value

    def ready(self, job, client=None, headers=None):
        """Wait boundedly for the actual SQL builder; never infer completion from timing."""
        client, headers = client or self.client, headers or self.headers
        for _ in range(100):
            response = client.get(self.base+'/'+job['job_id'], headers=headers)
            self.assertEqual(response.status_code, 200, response.text)
            if response.json()['state'] == 'ready':
                return response.json()
            time.sleep(.01)
        self.fail('SQL projection did not finish')

    def counts(self):
        """Exclude only B101's expected session metadata from the editorial invariant."""
        with psycopg.connect(DSN) as db:
            return db.execute('SELECT (SELECT count(*) FROM governance.entity_revisions),(SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.preparation_work_versions),(SELECT count(*) FROM editorial.geographic_decisions)').fetchone()

    def test_build_reuse_blocks_two_tabs_and_no_editorial_writes(self):
        """Ordinary rows/counts survive a second tab leaving the same shared read job."""
        before = self.counts()
        first = self.prepared()
        self.ready(first)
        second = self.prepared()
        self.assertTrue(second['cache_reused'])
        self.assertEqual(first['job_id'], second['job_id'])
        self.assertNotEqual(first['lease_id'], second['lease_id'])
        response = self.client.delete(self.base+'/'+first['job_id'], headers={**self.headers, 'x-egi-map-lease': first['lease_id']})
        self.assertEqual(response.status_code, 200, response.text)
        response = self.client.get(self.base+'/'+second['job_id']+'/chunks?limit=200', headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        chunk = response.json()
        self.assertEqual(len(chunk['items']), chunk['total'])
        self.assertEqual(chunk['result_counts']['services_total'], chunk['total'])
        self.assertTrue(chunk['coverage']['complete'])
        self.assertEqual(len({row['id'] for row in chunk['items']}), chunk['total'])
        ordinary = self.client.get('/api/community/catalogo?limit=200', headers=self.headers)
        self.assertEqual(ordinary.status_code, 200, ordinary.text)
        self.assertEqual(chunk['result_counts'], ordinary.json()['result_counts'])
        self.assertEqual([row['id'] for row in chunk['items']], [row['id'] for row in ordinary.json()['items']])
        self.assertEqual(self.counts(), before)

    def test_origin_token_closed_body_and_revision_recheck(self):
        """Protected preparation is still a read and never accepts client actor/snapshot drift."""
        self.assertEqual(self.client.post(self.base, json={'language': 'it'}).status_code, 403)
        self.assertEqual(self.client.post(self.base, json={'language': 'it'}, headers={**self.headers, 'origin': 'https://foreign.invalid'}).status_code, 403)
        self.assertEqual(self.client.post(self.base, json={'language': 'it', 'actor': str(uuid4())}, headers=self.headers).status_code, 422)
        job = self.prepared()
        self.ready(job)
        self.assertEqual(self.client.get(self.base+'/'+job['job_id']+'/chunks?limit=201', headers=self.headers).status_code, 422)
        self.assertEqual(self.client.get(self.base+'/'+job['job_id']+'/chunks?offset=1', headers=self.headers).status_code, 422)
        with psycopg.connect(DSN) as db:
            db.execute('UPDATE editorial.catalogue_read_revisions SET data_revision=data_revision+1')
        response = self.client.get(self.base+'/'+job['job_id'], headers=self.headers)
        self.assertEqual(response.status_code, 409, response.text)
        self.assertEqual(response.json()['error'], 'catalogue_changed')
        self.assertNotIn(job['job_id'], self.app.state.map_projections.entries)

    def test_cookie_and_epoch_bound_cached_bytes(self):
        """Another valid browser cookie cannot fetch the first browser's cached projection."""
        job = self.prepared()
        self.ready(job)
        with TestClient(self.app) as other:
            value = other.get('/bootstrap').json()
            headers = {'x-egi-local-catalogue': 'trial/'+PID, 'x-egi-catalogue-snapshot': json.dumps(value['snapshot'])}
            refusal = other.get(self.base+'/'+job['job_id']+'/chunks', headers=headers)
            self.assertEqual(refusal.status_code, 403, refusal.text)
        with psycopg.connect(DSN) as db:
            db.execute('SELECT editorial.revoke_local_sessions()')
        self.assertEqual(self.client.get(self.base+'/'+job['job_id']+'/chunks', headers=self.headers).status_code, 401)

    def test_empty_transition_keeps_protection_snapshot_and_no_editorial_writes(self):
        """The optimized real route preserves source drift, CSRF and read-only state."""
        before=self.counts()
        endpoint='/api/community/contesti/transizione'
        payload={'target_context_key':'published','state':{'filters':{'q':'Synthetic search',
            'cats':[],'offersOff':[],'offersSelected':[],'access':''},'view':'3d','language':'it'}}
        response=self.client.post(endpoint,json=payload,headers=self.headers)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['state'],payload['state'])
        self.assertTrue(response.json()['transition_receipt'])
        same=self.client.post(endpoint,json={**payload,'target_context_key':'trial/'+PID},headers=self.headers)
        self.assertEqual(same.status_code,200,same.text)
        stale=json.loads(self.headers['x-egi-catalogue-snapshot'])
        stale['catalogue_revision']='obsolete'
        response=self.client.post(endpoint,json=payload,headers={**self.headers,'x-egi-catalogue-snapshot':json.dumps(stale)})
        self.assertEqual(response.status_code,409,response.text)
        self.assertEqual(self.client.post(endpoint,json=payload).status_code,403)
        self.assertEqual(self.client.post(endpoint,json=payload,headers={**self.headers,'origin':'https://foreign.invalid'}).status_code,403)
        self.assertEqual(self.counts(),before)

    def test_real_read_only_actor_can_prepare_without_edit(self):
        """The actual registered role93 read capability suffices for protected prepare."""
        actor = '10000000-0000-0000-0000-000000000093'
        with psycopg.connect(DSN) as db:
            db.execute('GRANT egi_library_operator TO egi_lane_b_preview_reader')
            db.execute('DELETE FROM editorial.local_operator')
        def limited():
            """Match current database identity to the registered read-only actor."""
            db = psycopg.connect(DSN)
            db.execute('SET SESSION AUTHORIZATION egi_lane_b_preview_reader')
            db.commit()
            return db
        try:
            app, sessions, client = self.application(actor, limited)
            value = client.get('/bootstrap').json()
            headers = {'origin': 'http://testserver', 'x-egi-local-token': value['token'],
                       'x-egi-local-catalogue': 'trial/'+PID, 'x-egi-catalogue-snapshot': json.dumps(value['snapshot'])}
            job = self.prepared(client, headers)
            self.ready(job, client, headers)
            response = client.get(self.base+'/'+job['job_id']+'/chunks', headers=headers)
            self.assertEqual(response.status_code, 200, response.text)
            payload={'target_context_key':'published','state':{'filters':{'cats':[],'offersSelected':[]},'view':'3d','language':'it'}}
            response=client.post('/api/community/contesti/transizione',json=payload,headers=headers)
            self.assertEqual(response.status_code,200,response.text)
            same=client.post('/api/community/contesti/transizione',json={**payload,'target_context_key':'trial/'+PID},headers=headers)
            self.assertEqual(same.status_code,200,same.text)
            stale={**value['snapshot'],'catalogue_revision':'obsolete'}
            refusal=client.post('/api/community/contesti/transizione',json=payload,
                headers={**headers,'x-egi-catalogue-snapshot':json.dumps(stale)})
            self.assertEqual(refusal.status_code,409,refusal.text)
            taxonomy=client.get('/api/community/catalogo/tassonomia',headers=headers)
            self.assertEqual(taxonomy.status_code,200)
            categories=taxonomy.json()['vocabulary']['categories']
            category=next(row.get('key') or row.get('code') for row in categories if row.get('key') or row.get('code'))
            active={'target_context_key':'trial/'+PID,'state':{'filters':{'cats':[category]},'view':'3d','language':'it'}}
            valid=client.post('/api/community/contesti/transizione',json=active,headers=headers)
            outdated=client.post('/api/community/contesti/transizione',json=active,
                headers={**headers,'x-egi-catalogue-snapshot':json.dumps(stale)})
            self.assertEqual((valid.status_code,outdated.status_code),(200,409),
                'Read-only same-context active filter must succeed; stale source must conflict')
            self.assertEqual(valid.json()['state']['filters']['cats'],[category])
        finally:
            with psycopg.connect(DSN) as db:
                db.execute('DELETE FROM editorial.local_operator')
