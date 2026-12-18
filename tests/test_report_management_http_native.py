"""Exercise private report routes with real B101 identity and append-only B119 acts."""
import os
import re
from pathlib import Path
from types import SimpleNamespace
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from fastapi import FastAPI
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient

from app.backend.api.community.preparations import mount
from app.backend.api.community.preparation_history import mount_history
from app.backend.api.community.session import LocalSessions
from app.backend.api.community.report_management import mount_report_management

DSN=os.getenv('EGI_REPORT_MANAGEMENT_TEST_DSN')
ROOT=Path(__file__).resolve().parents[1]
PID='99000000-0000-0000-0000-000000000001'
ITEM='99100000-0000-0000-0000-000000000001'


@unittest.skipUnless(DSN,'requires the explicitly owned B119 native fixture')
class ReportManagementHTTPTests(unittest.TestCase):
    """Use production handlers, private cookies, Origin/token, CAS and durable receipts."""
    def setUp(self):
        """Reject other targets and create one independent derived item per case."""
        with psycopg.connect(DSN) as db:
            name,tcp,port=db.execute("SELECT current_database(),inet_server_addr(),current_setting('port')").fetchone()
            self.assertTrue(name.startswith('egi_lane_b'));self.assertIsNone(tcp);self.assertEqual(int(port),55129)
            parents=db.execute("SELECT jsonb_agg(jsonb_build_object('preparation_id',preparation_id,'expected_metadata_revision',metadata_revision) ORDER BY preparation_id) FROM editorial.preparation_library WHERE preparation_id IN (%s,'99000000-0000-0000-0000-000000000002')",(PID,)).fetchone()[0]
            attempt=db.execute('SELECT editorial.prepare_preparation_union(%s,%s,%s)',(Jsonb(parents),'HTTP history synthetic '+str(uuid4()),uuid4())).fetchone()[0]
            union=db.execute('SELECT editorial.confirm_preparation_union(%s,%s,%s)',(attempt['attempt_id'],attempt['digest'],uuid4())).fetchone()[0]
            self.pid=union['preparation_id']
            canonical=db.execute('SELECT canonical_service_id FROM editorial.preparation_members WHERE preparation_id=%s AND item_id=%s',(PID,ITEM)).fetchone()[0]
            self.item=str(db.execute('SELECT item_id FROM editorial.preparation_members WHERE preparation_id=%s AND canonical_service_id=%s',(self.pid,canonical)).fetchone()[0])
            actor=db.execute('SELECT governance.current_actor()').fetchone()[0]
        self.app=FastAPI();self.app.state.resources=SimpleNamespace(templates=Jinja2Templates(directory=ROOT/'app/frontend/templates'))
        self.sessions=LocalSessions(lambda:psycopg.connect(DSN),actor,testing=True)
        mount(self.app,self.sessions);mount_history(self.app,self.sessions);mount_report_management(self.app,self.sessions)
        self.client=TestClient(self.app);self.addCleanup(self.client.close)
        page=self.client.get(f'/community/preparazioni/{self.pid}?item={self.item}')
        self.assertEqual(page.status_code,200,page.text)
        self.assertIn('preparation-history-bootstrap',page.text)
        token=re.search(r'name="egi-local-token" content="([a-f0-9]+)"',page.text).group(1)
        self.headers={'origin':'http://testserver','x-egi-local-token':token}
        self.base=f'/api/community/preparazioni/{self.pid}/schede/{self.item}'
        self.history=self.base+'/versioni'

    def get(self,path):
        """Fetch one real bounded private read and require success."""
        response=self.client.get(path);self.assertEqual(response.status_code,200,response.text);return response.json()

    def post(self,path,body,status=200):
        """Submit an explicit operation using the actual bootstrap token."""
        response=self.client.post(path,json=body,headers=self.headers);self.assertEqual(response.status_code,status,response.text);return response.json()

    def save(self,current,changes):
        """Create fixture work versions only through the existing private item writer."""
        return self.post(self.base,{'expected_item_version':current,'changes':changes,'review':'In lavorazione','reason':'Explicit synthetic history input','request_key':str(uuid4())})['item_version_id']

    def counts(self):
        """Observe editorial acts without counting automatic B101 session metadata."""
        with psycopg.connect(DSN) as db:
            return db.execute('SELECT (SELECT count(*) FROM editorial.preparation_work_versions WHERE item_id=%s),(SELECT count(*) FROM editorial.preparation_recovery_previews),(SELECT count(*) FROM editorial.preparation_recovery_origins)',(self.item,)).fetchone()

    def public(self):
        """Read exact publication heads for before/after isolation."""
        with psycopg.connect(DSN) as db:
            return db.execute('SELECT entity_id,revision_id,publication_id FROM governance.published_heads ORDER BY entity_id').fetchall()


    def submission(self, classification=None):
        """Use an explicit exact viewed version, never a current-head substitute."""
        version=self.get(self.history)['current_version_id']
        body={'item_id':self.item,'viewed_version_id':version,'message':'<script>synthetic</script> & original',
              'classification':classification or {'field_key':'item','binding_id':None,'kind':'data','priority':'normal'},'request_key':str(uuid4())}
        return body

    def test_report_and_events_preserve_viewed_version_item_and_public(self):
        """Opening is read-only and event retries return the same immutable receipt."""
        before=self.counts();public=self.public();body=self.submission();base=f'/api/community/preparazioni/{self.pid}/segnalazioni'
        page=self.client.get(f'/community/preparazioni/{self.pid}/segnalazioni/nuova?item={self.item}&version={body["viewed_version_id"]}')
        self.assertEqual(page.status_code,200,page.text);self.assertIn('name="field_key"',page.text)
        self.assertEqual(self.counts(),before)
        report=self.post(base+'/classificate',body);self.assertEqual(report,self.post(base+'/classificate',body))
        detail=self.get(base+'/'+report['report_id']);self.assertEqual(detail['viewed_version_id'],body['viewed_version_id'])
        shown=self.client.get(report['management_href']);self.assertEqual(shown.status_code,200,shown.text)
        self.assertIn('&lt;script&gt;synthetic&lt;/script&gt;',shown.text);self.assertNotIn('<script>synthetic</script>',shown.text)
        event={'expected_event_seq':0,'action':'take','classification':body['classification'],'resolution_version_id':None,'reason':'Synthetic explicit triage','request_key':str(uuid4())}
        path=base+'/'+report['report_id']+'/eventi';receipt=self.post(path,event);self.assertEqual(receipt,self.post(path,event))
        self.post(path,{**event,'request_key':str(uuid4())},409)
        resolved=self.post(path,{**event,'expected_event_seq':1,'action':'resolve','resolution_version_id':body['viewed_version_id'],'request_key':str(uuid4())})
        self.assertEqual(resolved['state'],'resolved');self.assertEqual(self.get(base+'/'+report['report_id'])['total_events'],2)
        self.assertEqual(self.counts(),before);self.assertEqual(self.public(),public)
        queue=self.client.get(f'/community/preparazioni/{self.pid}/segnalazioni');self.assertEqual(queue.status_code,200,queue.text);self.assertIn(report['report_id'],queue.text)

    def test_protected_mutations_closed_payload_and_revocation(self):
        """A session alone cannot authorize an absent Origin/token or foreign scope."""
        body=self.submission();base=f'/api/community/preparazioni/{self.pid}/segnalazioni'
        self.assertEqual(self.client.post(base+'/classificate',json=body).status_code,403)
        self.assertEqual(self.client.post(base+'/classificate',json=body,headers={**self.headers,'origin':'https://foreign.invalid'}).status_code,403)
        self.post(base+'/classificate',{**body,'actor_id':str(uuid4())},422)
        self.post(base+'/classificate',{**body,'message':'\t\n'},422)
        self.post(base+'/classificate',{**body,'classification':{'field_key':'common/name','binding_id':str(uuid4()),'kind':'data','priority':'normal'}},422)
        report=self.post(base+'/classificate',body)
        self.post(base+'/'+report['report_id']+'/eventi',{'expected_event_seq':0,'action':[],'classification':body['classification'],'resolution_version_id':None,'reason':'synthetic','request_key':str(uuid4())},422)
        with psycopg.connect(DSN) as db:db.execute('SELECT editorial.revoke_local_sessions()')
        self.assertEqual(self.client.get(base+'/'+report['report_id']).status_code,401)

    def test_field_site_mismatch_and_site_added_after_viewed_version(self):
        """Exact viewed-version choices reject a newer binding and mismatched field."""
        body=self.submission();version=body['viewed_version_id'];base=f'/api/community/preparazioni/{self.pid}/segnalazioni'
        with psycopg.connect(DSN) as db:
            sites=db.execute('SELECT editorial.read_preparation_sites(%s,%s,%s)',(self.pid,self.item,version)).fetchone()[0]
            fields=db.execute('SELECT editorial.preparation_version_fields(%s,%s,%s)',(self.pid,self.item,version)).fetchone()[0]['fields']
            key=next(key for key,row in fields.items() if row.get('binding_id'))
            wrong=next(site['binding_id'] for site in sites['sites'] if site['binding_id']!=fields[key]['binding_id']) if len(sites['sites'])>1 else str(uuid4())
            added=db.execute('SELECT editorial.save_preparation_sites(%s,%s,%s,%s,%s,%s)',(self.pid,self.item,version,Jsonb([{'op':'add','binding_id':str(uuid4()),'address':'Synthetic new site after viewed','specific':{}}]),'Synthetic new site',uuid4())).fetchone()[0]
            newer=db.execute('SELECT editorial.read_preparation_sites(%s,%s,NULL)',(self.pid,self.item)).fetchone()[0]
        old_ids={site['binding_id'] for site in sites['sites']};binding=next(site['binding_id'] for site in newer['sites'] if site['binding_id'] not in old_ids)
        self.post(base+'/classificate',{**body,'classification':{'field_key':key,'binding_id':wrong,'kind':'data','priority':'normal'}},422)
        self.post(base+'/classificate',{**body,'classification':{'field_key':'item','binding_id':binding,'kind':'location','priority':'high'}},422)
        self.assertNotEqual(added['item_version_id'],version)

    def test_reader_without_moderation_keeps_original_and_cannot_manage(self):
        """Use actual role93 B101 sessions; neither UI visibility nor writes infer authority."""
        body=self.submission();base=f'/api/community/preparazioni/{self.pid}/segnalazioni';created=self.post(base+'/classificate',body)
        actor='10000000-0000-0000-0000-000000000093'
        with psycopg.connect(DSN) as db:
            revision=db.execute('SELECT metadata_revision FROM editorial.preparation_library WHERE preparation_id=%s',(self.pid,)).fetchone()[0]
            db.execute('SELECT editorial.set_preparation_grants(%s,%s,%s,%s,%s)',(self.pid,actor,['read','edit'],revision,uuid4()))
            db.execute('GRANT egi_library_operator TO egi_lane_b_preview_reader')
            db.execute('DELETE FROM editorial.local_operator')
        def limited_connection():
            """Start each real SQL session under the registered role, never trusted owner."""
            db=psycopg.connect(DSN);db.execute('SET SESSION AUTHORIZATION egi_lane_b_preview_reader');db.commit();return db
        try:
            application=FastAPI();application.state.resources=self.app.state.resources
            sessions=LocalSessions(limited_connection,actor,testing=True);mount(application,sessions);mount_report_management(application,sessions)
            with TestClient(application) as client:
                page=client.get(created['management_href']);self.assertEqual(page.status_code,200,page.text)
                self.assertNotIn('id="report-management-form"',page.text)
                token=re.search(r'name="egi-local-token" content="([a-f0-9]+)"',page.text).group(1)
                headers={'origin':'http://testserver','x-egi-local-token':token}
                event={'expected_event_seq':0,'action':'take','classification':body['classification'],'resolution_version_id':None,'reason':'Synthetic forbidden triage','request_key':str(uuid4())}
                refusal=client.post(base+'/'+created['report_id']+'/eventi',json=event,headers=headers)
                self.assertEqual(refusal.status_code,403,refusal.text)
                self.assertEqual(client.get(base+'/'+created['report_id']).json()['total_events'],0)
        finally:
            with psycopg.connect(DSN) as db:db.execute('DELETE FROM editorial.local_operator')
