"""Exercise B104 routes through actual B101 sessions and the exact recovery kernel."""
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

DSN=os.getenv('EGI_HISTORY_HTTP_TEST_DSN')
ROOT=Path(__file__).resolve().parents[1]
PID='99000000-0000-0000-0000-000000000001'
ITEM='99100000-0000-0000-0000-000000000001'


@unittest.skipUnless(DSN,'requires the explicitly owned B104 native fixture')
class HistoryHTTPTests(unittest.TestCase):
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
        mount(self.app,self.sessions);mount_history(self.app,self.sessions)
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

    def test_local_build_history_is_an_explicit_opt_in(self):
        """The actual composition constructor never mounts advanced history by accident."""
        from unittest.mock import patch
        from psycopg.conninfo import conninfo_to_dict
        from app.backend.api.community.local import build
        from app.backend.config import Configuration, profile
        with psycopg.connect(DSN) as db:
            db.execute("INSERT INTO editorial.catalogue_archives(archive,digest,payload) VALUES('reviewer-tools-pilot/runtime','synthetic-history-runtime','{\"evidence_sources\":{}}') ON CONFLICT DO NOTHING")
        target=conninfo_to_dict(DSN)
        environment={'PGHOST':target['host'],'PGPORT':target['port'],'PGDATABASE':target['dbname'],
            'EGI_LOCAL_OPERATOR_ACTOR':'10000000-0000-0000-0000-000000000001','EGI_LOCAL_DEFAULT_PREPARATION':PID}
        configuration=Configuration(policy=profile(),canonical=True,local_layers=False)
        with patch.dict(os.environ,environment):
            ordinary=build(testing=True,configuration=configuration,history=False)
            self.assertFalse(callable(getattr(ordinary.state,'preparation_history_bootstrap',None)))
            advanced=build(testing=True,configuration=configuration,history=True)
            self.assertTrue(callable(advanced.state.preparation_history_bootstrap))

    def test_reads_exact_versions_and_page_opening_never_recover(self):
        """History fields/lineage/diff are bounded reads and opening creates no preview."""
        before=self.counts();value=self.get(self.history);version=value['current_version_id']
        self.assertTrue(value['recovery_available'],value)
        exact=self.get(self.history+'/'+version);self.assertEqual(exact['version_id'],version)
        self.assertNotIn('value',next(iter(exact['fields'].values())))
        self.assertIn('lineage',exact);self.assertIn('origins',exact)
        self.assertEqual(self.get(self.history+'/confronto?left='+version+'&right='+version)['changes'],[])
        self.assertEqual(self.counts(),before)
        response=self.client.get(self.history);self.assertIn('no-store',response.headers['cache-control'])
        self.assertEqual(self.client.get(self.history+'?limit=201').status_code,422)
        self.assertEqual(self.client.get(self.history+'/'+str(uuid4())).status_code,404)

    def test_selective_two_sources_one_version_and_same_receipt_retry(self):
        """Preview is explicit; origins are exact, and retry never creates another version."""
        initial=self.get(self.history)['current_version_id'];public=self.public()
        first=self.save(initial,{'name':'First retained name','description':'First retained description'})
        second=self.save(first,{'name':'Current name','description':'Current description'})
        body={'current_version_id':second,'selection':{'mode':'fields','fields':[{'key':'common/name','version_id':initial},{'key':'common/description','version_id':first}]},'request_key':str(uuid4())}
        before=self.counts();preview=self.post(self.history+'/anteprima',body);self.assertTrue(preview['valid'],preview)
        again=self.post(self.history+'/anteprima',body);self.assertEqual(again['preview_id'],preview['preview_id'])
        self.assertEqual(self.counts(),(before[0],before[1]+1,before[2]))
        retained=self.get(self.history+'/anteprima/'+preview['preview_id']);self.assertEqual(retained['expires_at'],preview['expires_at'])
        confirm={'current_version_id':second,'preview_id':preview['preview_id'],'digest':preview['digest'],'reason':'Recover explicit mixed origins','request_key':str(uuid4())}
        receipt=self.post(self.history+'/conferma',confirm);self.assertEqual(receipt,self.post(self.history+'/conferma',confirm))
        self.assertEqual(self.counts(),(before[0]+1,before[1]+1,before[2]+2))
        current=self.get(self.base);self.assertEqual(current['draft']['edits']['description'],'First retained description')
        self.assertEqual(self.public(),public)
        origins=self.get(self.history+'/'+receipt['item_version_id'])['origins']['origins'];self.assertEqual(len(origins),2)
        self.assertEqual({row['version_id'] for row in origins},{initial,first})
        self.post(self.history+'/conferma',{**confirm,'request_key':str(uuid4())},409)

    def test_origin_token_foreign_scope_payload_and_revocation(self):
        """Actual session verification rejects mutation intent and unrelated identities."""
        current=self.get(self.history)['current_version_id'];body={'current_version_id':current,'selection':{'mode':'complete','version_id':current},'request_key':str(uuid4())}
        before=self.counts()
        self.assertEqual(self.client.post(self.history+'/anteprima',json=body).status_code,403)
        self.assertEqual(self.client.post(self.history+'/anteprima',json=body,headers={**self.headers,'origin':'https://foreign.invalid'}).status_code,403)
        self.post(self.history+'/anteprima',{**body,'actor_id':str(uuid4())},422)
        self.assertEqual(self.client.get(self.history.replace(self.item,str(uuid4()))).status_code,404)
        self.post(self.history+'/anteprima',{**body,'selection':{'mode':'complete','version_id':str(uuid4())}},404)
        self.assertEqual(self.counts(),before)
        with psycopg.connect(DSN) as db:db.execute('SELECT editorial.revoke_local_sessions()')
        self.assertEqual(self.client.get(self.history).status_code,401)

    def test_private_geography_new_fence_and_root_gap_fail_closed(self):
        """Private geography remains a new work fence; root G06 cannot call the writer."""
        source=self.get(self.history);version=source['current_version_id']
        key=next(key for key in source['fields'] if key.endswith('/geography'))
        body={'current_version_id':version,'selection':{'mode':'fields','fields':[{'key':key,'version_id':version}]},'request_key':str(uuid4())}
        preview=self.post(self.history+'/anteprima',body);self.assertTrue(preview['valid'],preview)
        before=self.counts();receipt=self.post(self.history+'/conferma',{'current_version_id':version,'preview_id':preview['preview_id'],'digest':preview['digest'],'reason':'Private historical point reassessment','request_key':str(uuid4())})
        self.assertNotEqual(receipt['item_version_id'],version);self.assertEqual(self.counts()[0],before[0]+1)
        root=f'/api/community/preparazioni/{PID}/schede/{ITEM}/versioni';source=self.get(root);version=source['current_version_id'];key=next(k for k in source['fields'] if k.endswith('/address'))
        preview=self.post(root+'/anteprima',{'current_version_id':version,'selection':{'mode':'fields','fields':[{'key':key,'version_id':version}]},'request_key':str(uuid4())})
        with psycopg.connect(DSN) as db:
            available=db.execute("SELECT to_regprocedure('editorial.recovery_detachment_current(uuid,uuid,uuid,jsonb,jsonb,jsonb)') IS NOT NULL").fetchone()[0]
        if not available:
            self.assertFalse(preview['valid']);self.assertTrue(any(row['code']=='geographic_detachment_preview_unavailable' for row in preview['dependencies']))
            self.post(root+'/conferma',{'current_version_id':version,'preview_id':preview['preview_id'],'digest':preview['digest'],'reason':'Unavailable root detachment','request_key':str(uuid4())},503)
        else:
            self.assertTrue(preview['valid'],preview)
            self.assertTrue(any(row['code']=='root_geographic_detachment' for row in preview['dependencies']))

    def test_b118_pertinent_conflict_and_explicit_new_fence(self):
        """The real protected HTTP confirmation rejects changed impact and preserves replay."""
        with psycopg.connect(DSN) as db:
            if not db.execute("SELECT to_regprocedure('editorial.recovery_detachment_current(uuid,uuid,uuid,jsonb,jsonb,jsonb)') IS NOT NULL").fetchone()[0]:
                self.skipTest('the separately tested legacy104 composition has no118')
            current=db.execute('SELECT editorial.read_preparation_sites(%s,%s)',(PID,ITEM)).fetchone()[0]
        root=f'/api/community/preparazioni/{PID}/schede/{ITEM}/versioni'
        site=current['sites'][0];version=current['item_version_id'];key='site/'+site['binding_id']+'/address'
        selection={'mode':'fields','fields':[{'key':key,'version_id':version}]}
        preview=self.post(root+'/anteprima',{'current_version_id':version,'selection':selection,'request_key':str(uuid4())})
        self.assertTrue(preview['valid'],preview)
        with psycopg.connect(DSN) as db:
            body=db.execute('SELECT editorial.revision_body(%s)',(site['site_version_id'],)).fetchone()[0]
            db.execute("SELECT governance.save_revision('location',%s,%s,(SELECT revision_id FROM governance.published_heads WHERE entity_id=%s),%s,'Synthetic HTTP relevant head change')",(site['site_id'],site['site_version_id'],site['site_id'],Jsonb(body|{'latitude':41.91})))
        payload={'current_version_id':version,'preview_id':preview['preview_id'],'digest':preview['digest'],'reason':'Explicit isolated detachment','request_key':str(uuid4())}
        self.post(root+'/conferma',payload,409)
        fresh=self.post(root+'/anteprima',{'current_version_id':version,'selection':selection,'request_key':str(uuid4())})
        self.assertTrue(fresh['valid'],fresh)
        payload={**payload,'preview_id':fresh['preview_id'],'digest':fresh['digest'],'request_key':str(uuid4())}
        before=self.public();receipt=self.post(root+'/conferma',payload)
        self.assertEqual(self.post(root+'/conferma',payload),receipt)
        self.assertNotEqual(receipt['item_version_id'],version);self.assertEqual(self.public(),before)
        diff=self.get(root+'/confronto?left='+version+'&right='+receipt['item_version_id'])
        site_changes=[row for row in diff['changes'] if row['key'].startswith('site/')]
        self.assertTrue(site_changes,diff)
        self.assertTrue(all(row['site_label'] for row in site_changes),site_changes)

