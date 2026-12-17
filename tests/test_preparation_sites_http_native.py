"""Exercise scoped site transport with actual B101 and B115 on an owned target."""
import os
import json
from pathlib import Path
from types import SimpleNamespace
import re
import unittest
from uuid import uuid4

import psycopg
from fastapi import FastAPI
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient

from app.backend.api.community.catalogue_routes import create_catalogue_router
from app.backend.api.community.preparations import mount
from app.backend.api.community.preparation_sites import mount_sites
from app.backend.api.community.session import LocalSessions

DSN=os.getenv('EGI_SITES_HTTP_TEST_DSN')
PID='99000000-0000-0000-0000-000000000001'
ITEM='99100000-0000-0000-0000-000000000001'
ROOT=Path(__file__).resolve().parents[1]


@unittest.skipUnless(DSN,'requires the explicitly owned synthetic site fixture')
class SiteHTTPTests(unittest.TestCase):
    """Use real session cookies, local Origin/token, site writer and CAS."""

    def setUp(self):
        """Reject non-owned targets and mount only the reviewed private routes."""
        with psycopg.connect(DSN) as db:
            name,tcp,port=db.execute("SELECT current_database(),inet_server_addr(),current_setting('port')").fetchone()
            self.assertTrue(name.startswith('egi_lane_b'));self.assertIsNone(tcp)
            self.assertIn(int(port),range(55120,55130))
        self.app=FastAPI()
        self.app.state.resources=SimpleNamespace(templates=Jinja2Templates(directory=ROOT/'app/frontend/templates'))
        sessions=LocalSessions(lambda:psycopg.connect(DSN),'10000000-0000-0000-0000-000000000001',testing=True)
        mount(self.app,sessions);mount_sites(self.app,sessions)
        self.app.include_router(create_catalogue_router(sessions,PID))
        self.client=TestClient(self.app);self.addCleanup(self.client.close)
        page=self.client.get('/community/preparazioni')
        self.assertEqual(page.status_code,200,page.text)
        token=re.search(r'name="egi-local-token" content="([a-f0-9]+)"',page.text).group(1)
        self.headers={'origin':'http://testserver','x-egi-local-token':token}
        self.endpoint=f'/api/community/preparazioni/{PID}/schede/{ITEM}/sedi'

    def test_explicit_site_add_retry_cas_and_public_invariants(self):
        """New address has no inherited point; replay returns one committed version."""
        before=self.client.get(self.endpoint);self.assertEqual(before.status_code,200,before.text)
        old=before.json();self.assertTrue(old['selection_required'])
        self.assertFalse(old['geography_available'])
        with psycopg.connect(DSN) as db:
            public=db.execute("SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY entity_id),'[]') FROM governance.published_heads h").fetchone()[0]
        binding=str(uuid4())
        payload={'expected_item_version':old['item_version_id'],'operations':[{'op':'add','binding_id':binding,
            'address':'Scuola 241/g','specific':{'schedules':[]}}], 'reason':'Explicit site fixture','request_key':str(uuid4())}
        response=self.client.post(self.endpoint,json=payload,headers=self.headers)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(self.client.post(self.endpoint,json=payload,headers=self.headers).json(),response.json())
        current=self.client.get(self.endpoint).json()
        self.assertEqual(len(current['sites']),len(old['sites'])+1)
        site=next(site for site in current['sites'] if site['binding_id']==binding)
        self.assertIsNone(site['geography']['latitude']);self.assertEqual(site['specific']['schedules'],[])
        self.assertNotIn('schedules',site['inherited_keys']);self.assertEqual(site['actions'],[])
        self.assertEqual([{k:v for k,v in site.items() if k!='binding_version_id'} for site in current['sites'] if site['binding_id']!=binding], [{k:v for k,v in site.items() if k!='binding_version_id'} for site in old['sites']])
        refused=self.client.post(self.endpoint,json={**payload,'request_key':str(uuid4())},headers=self.headers)
        self.assertEqual(refused.status_code,409,refused.text)
        historic=self.client.get(self.endpoint,params={'version':old['item_version_id']})
        self.assertEqual(historic.status_code,200,historic.text)
        self.assertEqual(len(historic.json()['sites']),len(old['sites']))
        self.assertEqual(before.headers['cache-control'],'no-store')
        self.assertNotIn('source_key',before.text);self.assertNotIn('verification_id',before.text)
        with psycopg.connect(DSN) as db:
            self.assertEqual(db.execute("SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY entity_id),'[]') FROM governance.published_heads h").fetchone()[0],public)

    def test_missing_origin_token_closed_payload_and_foreign_item(self):
        """Deny malformed/unauthorized writes before the writer can record a version."""
        old=self.client.get(self.endpoint).json()
        payload={'expected_item_version':old['item_version_id'],'operations':[], 'reason':'x','request_key':str(uuid4())}
        for headers,data,status in [({},payload,403),(self.headers,{**payload,'actor':'client'},422),
            (self.headers,{**payload,'reason':'\t\n'},422),(self.headers,payload,422)]:
            response=self.client.post(self.endpoint,json=data,headers=headers)
            self.assertEqual(response.status_code,status,response.text)
        self.assertEqual(self.client.get(self.endpoint.replace(ITEM,str(uuid4()))).status_code,404)
        self.assertEqual(self.client.get(self.endpoint,params={'version':str(uuid4())}).status_code,404)

    def test_published_multisite_detail_reuses_safe_canonical_projection(self):
        """Use populated synthetic publication and real HTTP detail, without a public write route."""
        with psycopg.connect(DSN) as db:
            context=db.execute('SELECT editorial.read_preparation_sites(%s,%s)',(PID,ITEM)).fetchone()[0]
            for version in [site['site_version_id'] for site in context['sites']]+[context['item_version_id']]:
                decision=db.execute("SELECT governance.review_revision(%s,NULL,'approved','Synthetic site HTTP publication')",(version,)).fetchone()[0]
                db.execute('SELECT governance.publish_revision(%s,%s,NULL)',(version,decision))
        contexts=self.client.get('/api/community/contesti')
        self.assertEqual(contexts.status_code,200,contexts.text)
        public=next(row for row in contexts.json()['items'] if row['context_key']=='published')
        headers={'x-egi-local-catalogue':'published','x-egi-catalogue-snapshot':json.dumps(public)}
        page=self.client.get('/api/community/catalogo',headers=headers)
        self.assertEqual(page.status_code,200,page.text)
        self.assertEqual(page.json()['result_counts']['services_total'],1)
        item=page.json()['items'][0]
        detail=self.client.get('/api/community/catalogo/'+item['id'],headers=headers)
        self.assertEqual(detail.status_code,200,detail.text)
        self.assertEqual(len(detail.json()['details']['places']),len(context['sites']))
        self.assertEqual(detail.json()['canonical_display']['data_status'],'approved_canonical_local')
        self.assertNotIn('source_key',json.dumps(detail.json()['canonical_display']))
        vocabulary=self.client.get('/api/community/catalogo/tassonomia',headers=headers)
        self.assertEqual(vocabulary.status_code,200,vocabulary.text)
