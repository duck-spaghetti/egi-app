"""Exercise the B114 queue through actual B101 HTTP requests on an owned fixture."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
from types import SimpleNamespace
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from fastapi import FastAPI
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient
from starlette.requests import Request

from app.backend.api.community.catalogue_routes import create_catalogue_router
from app.backend.api.community.preparations import mount
from app.backend.api.community.private_reports import mount_private_reports
from app.backend.api.community.session import LocalSessions

DSN=os.getenv('EGI_PRIVATE_REPORT_TEST_DSN')
PID='99000000-0000-0000-0000-000000000001'
ITEM='99100000-0000-0000-0000-000000000001'
ROOT=Path(__file__).resolve().parents[1]


@unittest.skipUnless(DSN,'requires the explicitly owned B114 native fixture')
class PrivateReportNativeTests(unittest.TestCase):
    """Private queue writes leave work versions, canonical state and publication intact."""

    def setUp(self):
        """Mount real routes/session middleware; refuse ordinary databases and TCP."""
        with psycopg.connect(DSN) as db:
            name,tcp,port=db.execute("SELECT current_database(),inet_server_addr(),current_setting('port')").fetchone()
            self.assertTrue(name.startswith('egi_lane_b'));self.assertIsNone(tcp);self.assertIn(int(port),range(55120,55130))
            self.version=str(db.execute("SELECT h.revision_id FROM editorial.preparation_members m JOIN editorial.catalogue_heads h USING(source_key) WHERE m.item_id=%s",(ITEM,)).fetchone()[0])
        self.app=FastAPI()
        self.app.state.resources=SimpleNamespace(templates=Jinja2Templates(directory=ROOT/'app/frontend/templates'))
        self.sessions=LocalSessions(lambda:psycopg.connect(DSN),'10000000-0000-0000-0000-000000000001',testing=True)
        mount(self.app,self.sessions);mount_private_reports(self.app,self.sessions)
        self.app.include_router(create_catalogue_router(self.sessions,PID,reports=True))
        self.client=TestClient(self.app);self.addCleanup(self.client.close)
        self.headers=self.bootstrap(self.client)
        self.endpoint=f'/api/community/preparazioni/{PID}/segnalazioni'

    def bootstrap(self,client):
        """Acquire the actual library page cookie/form token, without a test login."""
        import re
        page=client.get('/community/preparazioni');self.assertEqual(page.status_code,200,page.text)
        token=re.search(r'name="egi-local-token" content="([a-f0-9]+)"',page.text).group(1)
        return {'origin':'http://testserver','x-egi-local-token':token}

    def payload(self,**changes):
        """Name the exact viewed item/version and one explicit bounded message."""
        return {'item_id':ITEM,'viewed_version_id':self.version,'message':'Synthetic private error <script>unsafe()</script>', 'request_key':str(uuid4()),**changes}

    def protected(self):
        """Capture counts and exact work heads independently of the queue/session tables."""
        with psycopg.connect(DSN) as db:
            return db.execute('''SELECT (SELECT count(*) FROM governance.entity_revisions),
              (SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.catalogue_versions),
              (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.source_key),'[]') FROM editorial.catalogue_heads h),
              (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.item_id),'[]') FROM editorial.preparation_work_heads h),
              (SELECT count(*) FROM editorial.preparation_work_versions),
              (SELECT row_to_json(r) FROM editorial.catalogue_read_revisions r)''').fetchone()

    def test_explicit_report_receipt_retry_escaped_queue_and_no_work_change(self):
        """Opening/reading sends nothing; submitting and replaying create one immutable report."""
        before=self.protected();count=self.client.get(self.endpoint).json()['total']
        page=self.client.get(f'/community/preparazioni/{PID}/segnalazioni/nuova',params={'item':ITEM,'version':self.version})
        self.assertEqual(page.status_code,200,page.text);self.assertIn('Invia segnalazione privata',page.text)
        self.assertIn('method="post"',page.text);self.assertIn('type="submit" disabled',page.text)
        self.assertNotIn('</div>',page.text.split('</head>',1)[0])
        self.assertIn(f'/community/preparazioni/{PID}/segnalazioni',self.client.get('/community/preparazioni/'+PID).text)
        self.assertEqual(self.client.get(self.endpoint).json()['total'],count)
        data=self.payload();reply=self.client.post(self.endpoint,json=data,headers=self.headers)
        self.assertEqual(reply.status_code,200,reply.text)
        replay=self.client.post(self.endpoint,json=data,headers=self.headers)
        self.assertEqual(reply.json(),replay.json())
        self.assertEqual(self.client.get(self.endpoint).json()['total'],count+1)
        refused=self.client.post(self.endpoint,json={**data,'message':'Changed same key'},headers=self.headers)
        self.assertEqual(refused.status_code,422)
        queue=self.client.get(f'/community/preparazioni/{PID}/segnalazioni')
        self.assertEqual(queue.status_code,200,queue.text)
        self.assertNotIn('<script>unsafe()</script>',queue.text);self.assertIn('&lt;script&gt;',queue.text)
        self.assertEqual(self.protected(),before)
        self.assertEqual(reply.headers['cache-control'],'no-store')
        with psycopg.connect(DSN) as db:
            with self.assertRaises(psycopg.Error):
                db.execute('DELETE FROM editorial.private_item_reports WHERE report_id=%s',(reply.json()['report_id'],))

    def test_foreign_version_missing_token_bad_body_and_read_scope_denied(self):
        """A writable session cannot turn a foreign item/version or free actor into authority."""
        before=self.protected()
        for data,headers,status in [(self.payload(),{},403),(self.payload(actor='client'),self.headers,422),
          (self.payload(message=''),self.headers,422),(self.payload(message='x'*2001),self.headers,422),
          (self.payload(viewed_version_id=str(uuid4())),self.headers,404),
          (self.payload(item_id='99100000-0000-0000-0000-000000000005'),self.headers,404)]:
            reply=self.client.post(self.endpoint,json=data,headers=headers)
            self.assertEqual(reply.status_code,status,reply.text)
        self.assertEqual(self.client.post(self.endpoint,content='x'*16385,headers=self.headers).status_code,413)
        self.assertEqual(self.protected(),before)
        with psycopg.connect(DSN) as db:
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                db.execute('SELECT editorial.submit_private_item_report(%s,%s,%s,%s,%s)',(PID,ITEM,self.version,'Direct unbound write',uuid4()))

    def test_whitespace_is_rejected_by_API_and_verified_SQL(self):
        """Tabs/newlines alone cannot enter the queue even by bypassing JSON validation."""
        cookie='; '.join(key+'='+value for key,value in self.client.cookies.items())
        request=Request({'type':'http','method':'POST','scheme':'http','path':self.endpoint,
            'query_string':b'','server':('testserver',80),'client':('127.0.0.1',1234),
            'headers':[(key.encode(),value.encode()) for key,value in {**self.headers,'host':'testserver','cookie':cookie}.items()]})
        for blank in ('\t','\n',' \t\n\r '):
            self.assertEqual(self.client.post(self.endpoint,json=self.payload(message=blank),headers=self.headers).status_code,422)
            with self.assertRaises(psycopg.errors.InvalidParameterValue):
                with self.sessions.transactions(request,mutation=True,preparation_id=PID,item_id=ITEM,purpose='library')() as db:
                    db.execute('SELECT editorial.submit_private_item_report(%s,%s,%s,%s,%s)',(PID,ITEM,self.version,blank,uuid4()))

    def test_historical_view_and_read_only_permission(self):
        """A later head does not relabel the viewed version; read authority cannot submit."""
        endpoint=f'/api/community/preparazioni/{PID}/schede/{ITEM}'
        changed=self.client.post(endpoint,json={'expected_item_version':self.version,'changes':{'name':'Synthetic later head'},
            'review':'Da verificare','reason':'Synthetic test head advance','request_key':str(uuid4())},headers=self.headers)
        self.assertEqual(changed.status_code,200,changed.text)
        before=self.protected()
        report=self.client.post(self.endpoint,json=self.payload(),headers=self.headers)
        self.assertEqual(report.status_code,200,report.text)
        self.assertEqual(report.json()['viewed_version_id'],self.version)
        self.assertEqual(self.protected(),before)
        readonly_preparation,readonly_item=str(uuid4()),str(uuid4())
        with psycopg.connect(DSN) as db:
            source_key='synthetic-read-only/'+str(uuid4())
            revision=db.execute("SELECT governance.save_revision('service',NULL,NULL,NULL,%s,'Synthetic private-report ACL fixture')",(Jsonb({'name':'Synthetic read-only service','delivery_mode':'telephone','evidence':{'record':[{'assertion_id':'57000000-0000-0000-0000-000000000001','role':'supporting'}]}}),)).fetchone()[0]
            service=db.execute('SELECT entity_id FROM data.service_revisions WHERE revision_id=%s',(revision,)).fetchone()[0]
            db.execute("INSERT INTO editorial.catalogue_cards VALUES(%s,%s,'57000000-0000-0000-0000-000000000001','working',%s,%s)",(source_key,service,Jsonb({'id':source_key,'name':'Synthetic read-only service'}),Jsonb({'name':'Synthetic read-only service'})))
            db.execute("INSERT INTO editorial.catalogue_versions VALUES(%s,0,%s,'{}',%s,'synthetic-read-only',DEFAULT)",(source_key,revision,uuid4()))
            # A distinct synthetic owner creates its own preparation: never alter immutable ownership.
            db.execute('GRANT egi_library_operator TO egi_lane_b_preview_reader')
            db.execute('SET LOCAL SESSION AUTHORIZATION egi_lane_b_preview_reader')
            db.execute("SELECT editorial.register_preparation(%s,'Synthetic read-only target','cm_catalogue',%s,NULL,NULL,'{}',%s)",(readonly_preparation,readonly_preparation,uuid4()))
            db.execute('SELECT editorial.register_preparation_member(%s,%s,%s,1,%s)',(readonly_preparation,readonly_item,source_key,uuid4()))
            db.execute("SELECT editorial.set_preparation_grants(%s,'10000000-0000-0000-0000-000000000001',ARRAY['read'],2,%s)",(readonly_preparation,uuid4()))
        target=f'/api/community/preparazioni/{readonly_preparation}/segnalazioni'
        self.assertEqual(self.client.get(target).status_code,401,'new ACL epoch revokes the old cookie')
        self.headers=self.bootstrap(self.client)
        self.assertEqual(self.client.get(target).status_code,200)
        self.assertEqual(self.client.post(target,json=self.payload(item_id=readonly_item,viewed_version_id=str(revision)),headers=self.headers).status_code,403)

    def test_read_only_queue_remains_consultable(self):
        """The ordinary authorized consumer still reads the queue after refused revert."""
        response=self.client.get(self.endpoint)
        self.assertEqual(response.status_code,200,response.text)
        self.assertGreater(response.json()['total'],0)
        self.assertEqual(response.headers['cache-control'],'no-store')

    def test_two_sessions_retry_one_receipt_and_private_derived_version(self):
        """Concurrent identical requests converge; a derived report touches neither child nor parent."""
        data=self.payload()
        with TestClient(self.app) as other:
            other_headers=self.bootstrap(other)
            with ThreadPoolExecutor(max_workers=2) as workers:
                replies=list(workers.map(lambda pair:pair[0].post(self.endpoint,json=data,headers=pair[1]),[(self.client,self.headers),(other,other_headers)]))
        self.assertTrue(all(reply.status_code==200 for reply in replies),[reply.text for reply in replies])
        self.assertEqual(replies[0].json(),replies[1].json())
        with psycopg.connect(DSN) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.private_item_reports WHERE request_key=%s',(data['request_key'],)).fetchone()[0],1)
        parents=[]
        for pid in (PID,'99000000-0000-0000-0000-000000000002'):
            descriptor=self.client.get('/api/community/preparazioni/'+pid).json()
            parents.append({'preparation_id':pid,'expected_metadata_revision':descriptor['metadata_revision']})
        prepared=self.client.post('/api/community/preparazioni/unioni/anteprima',json={'parents':parents,'title':'Private report synthetic derived','request_key':str(uuid4())},headers=self.headers)
        self.assertEqual(prepared.status_code,200,prepared.text);attempt=prepared.json()
        reply=self.client.post('/api/community/preparazioni/unioni/'+attempt['attempt_id']+'/conferma',json={'digest':attempt['digest'],'request_key':str(uuid4())},headers=self.headers)
        self.assertEqual(reply.status_code,200,reply.text);child=reply.json()['preparation_id']
        selected=self.client.get('/api/community/preparazioni/'+child+'/schede?limit=1').json()['items'][0]
        before=self.protected()
        receipt=self.client.post('/api/community/preparazioni/'+child+'/segnalazioni',json=self.payload(item_id=selected['item_id'],viewed_version_id=selected['item_version_id']),headers=self.headers)
        self.assertEqual(receipt.status_code,200,receipt.text);self.assertEqual(self.protected(),before)

    def test_zzz_revocation_denies_previously_committed_retry(self):
        """An immutable receipt never bypasses current epoch/actor verification."""
        data=self.payload();self.assertEqual(self.client.post(self.endpoint,json=data,headers=self.headers).status_code,200)
        with psycopg.connect(DSN) as db:db.execute('SELECT editorial.revoke_local_sessions()')
        self.assertEqual(self.client.post(self.endpoint,json=data,headers=self.headers).status_code,401)
