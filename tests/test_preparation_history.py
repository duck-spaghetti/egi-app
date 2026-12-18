"""Validate private history display boundaries and guarded writer dispatch."""
from contextlib import contextmanager
from copy import deepcopy
import unittest
from uuid import UUID

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from app.backend.api.community.library import LibraryFailure
from app.backend.api.community.preparation_history import (History, display_value,
    fields_view, changes_view, mount_history, preview_view)

PID=UUID('99000000-0000-0000-0000-000000000001')
ITEM=UUID('99100000-0000-0000-0000-000000000001')
VERSION='22200000-0000-0000-0000-000000000001'
PREVIEW='33300000-0000-0000-0000-000000000001'
KEY='44400000-0000-0000-0000-000000000001'


class Database:
    """Record named gateway calls; this double does not establish DB authorization."""
    def __init__(self):
        """  init  ."""
        self.calls=[];self.root=False;self.detachment=False
        self.preview={'schema_version':1,'preview_id':PREVIEW,'digest':'a'*64,
            'current_version_id':VERSION,'valid':True,'expires_at':'2099-01-01T00:00:00Z',
            'message':'','changes':[],'origins':[],'dependencies':[]}

    def execute(self, query, parameters=()):
        """Execute."""
        self.calls.append((query,parameters))
        if 'recovery_detachment_current' in query:self.result=self.detachment
        elif 'to_regprocedure' in query:self.result=True
        elif 'prepare_preparation_recovery' in query or 'read_preparation_recovery_preview' in query:self.result=deepcopy(self.preview)
        elif 'read_preparation_item' in query:self.result={'source_key':'root' if self.root else None}
        elif 'confirm_preparation_recovery' in query:self.result={'item_version_id':'new','receipt':KEY,'version':2}
        else:raise AssertionError(query)
        return self

    def fetchone(self):
        """Fetchone."""
        return (self.result,)


class PreparationHistoryTests(unittest.TestCase):
    """Keep renderer payloads free of raw evidence and dispatch only allowed operations."""
    def setUp(self):
        """Setup."""
        self.db=Database();self.scopes=[]
        @contextmanager
        def transaction():
            """Transaction."""
            yield self.db
        self.history=History(transaction)
        owner=self
        class Sessions:
            """Sessions."""
            def transactions(self, request, **scope):
                """Transactions."""
                owner.scopes.append(scope)
                return transaction
        self.app=FastAPI()
        @self.app.exception_handler(LibraryFailure)
        async def failure(request:Request,error:LibraryFailure):
            return JSONResponse({'error':error.code,'actions':[]},status_code=error.status)
        mount_history(self.app,Sessions())
        self.client=TestClient(self.app)
        self.base=f'/api/community/preparazioni/{PID}/schede/{ITEM}/versioni'

    def test_site_context_appears_once_in_field_and_comparison_labels(self):
        """Keep exact binding addresses separate from field captions, including two sites."""
        fields={'site/b/address':{'binding_id':'b','label':'Indirizzo sede','present':True,'value':'Via uno'},
            'site/b/conditions':{'binding_id':'b','label':'Accesso · Via uno','present':True,'value':[]},
            'site/b/included':{'binding_id':'b','label':'Sede inclusa: Via uno','present':True,'value':True}}
        view=fields_view({'fields':fields})
        self.assertEqual(view['site/b/conditions']['label'],'Accesso')
        self.assertEqual(view['site/b/conditions']['site_label'],'Via uno')
        self.assertEqual(view['site/b/included']['label'],'Sede inclusa')
        rows=[{'key':'site/'+binding+'/geography','label':'Posizione e precisione',
            'before':{'present':False},'after':{'present':False}} for binding in ('b','c')]
        changes=changes_view(rows,{'b':'Via uno','c':'Piazza due'})
        self.assertEqual([row['site_label'] for row in changes],['Via uno','Piazza due'])
        self.assertTrue(all(row['label']=='Posizione e precisione' for row in changes))

    def test_presence_empty_and_raw_evidence_are_distinct(self):
        """Presence empty and raw evidence are distinct."""
        self.assertEqual(display_value('common/contacts',False,None),'Assente')
        self.assertEqual(display_value('common/contacts',True,[]),'Elenco vuoto')
        self.assertEqual(display_value('common/name',True,None),'Valore nullo')
        text=display_value('common/contacts',True,[{'channel':'phone','value':'123','display':'Segreteria','_evidence':['PRIVATE DOSSIER'],'raw':'SECRET'}])
        self.assertIn('Segreteria',text);self.assertNotIn('PRIVATE',text);self.assertNotIn('SECRET',text)
        geo=display_value('site/id/geography',True,{'availability':'available','latitude':41.9,'longitude':12.5,'verification_id':'historical-ref','raw':'SECRET'})
        self.assertIn('solo riferimento',geo);self.assertIn('nessuna verifica viene copiata',geo);self.assertNotIn('SECRET',geo)

    def test_fields_offer_only_server_keys_text_and_eligibility(self):
        """Fields offer only server keys text and eligibility."""
        value={'fields':{'site/b/address':{'binding_id':'b','label':'Indirizzo','present':True,'value':'Via uno'},
            'site/b/geography':{'binding_id':'b','label':'Posizione','present':True,'value':{'availability':'available','latitude':41.9},'recoverable':False}}}
        result=fields_view(value)
        self.assertEqual(result['site/b/geography']['site_label'],'Via uno')
        self.assertFalse(result['site/b/geography']['recoverable'])
        self.assertNotIn('value',result['site/b/geography'])

    def test_prepare_is_closed_and_binds_the_existing_library_scope(self):
        """Prepare is closed and binds the existing library scope."""
        body={'current_version_id':VERSION,'selection':{'mode':'fields','fields':[{'key':'common/name','version_id':VERSION}]},'request_key':KEY}
        response=self.client.post(self.base+'/anteprima',json=body)
        self.assertEqual(response.status_code,200,response.text)
        self.assertTrue(self.scopes[-1]['mutation']);self.assertEqual(self.scopes[-1]['purpose'],'library')
        self.assertEqual(self.scopes[-1]['preparation_id'],PID);self.assertEqual(self.scopes[-1]['item_id'],ITEM)
        self.assertFalse(any('confirm_preparation_recovery' in call[0] for call in self.db.calls))
        for extra in ('actor_id','provider','source_key'):
            self.assertEqual(self.client.post(self.base+'/anteprima',json={**body,extra:'forged'}).status_code,422)

    def test_confirmation_validation_and_receipt_arguments(self):
        """Confirmation validation and receipt arguments."""
        body={'current_version_id':VERSION,'preview_id':PREVIEW,'digest':'a'*64,'reason':'Recovery reason','request_key':KEY}
        response=self.client.post(self.base+'/conferma',json=body)
        self.assertEqual(response.status_code,200,response.text)
        call=next(call for call in self.db.calls if 'confirm_preparation_recovery' in call[0])
        self.assertEqual(call[1],(PID,ITEM,UUID(VERSION),UUID(PREVIEW),'a'*64,'Recovery reason',UUID(KEY)))
        for value in ('','  ','\t\n'):
            self.assertEqual(self.client.post(self.base+'/conferma',json={**body,'reason':value}).status_code,422)
        self.assertEqual(self.client.post(self.base+'/conferma',json={**body,'digest':'not-a-digest'}).status_code,422)

    def test_root_geography_gap_is_visible_and_cannot_dispatch_a_writer(self):
        """Root geography gap is visible and cannot dispatch a writer."""
        self.db.root=True
        self.db.preview['origins']=[{'key':'site/b/geography','version_id':VERSION,'present':True,'value_digest':'d'}]
        preview=self.history.preview(PID,ITEM,UUID(PREVIEW))
        self.assertFalse(preview['valid']);self.assertEqual(preview['dependencies'][-1]['code'],'geographic_detachment_preview_unavailable')
        with self.assertRaises(LibraryFailure) as error:
            self.history.confirm(PID,ITEM,UUID(VERSION),UUID(PREVIEW),'a'*64,'Reason',UUID(KEY))
        self.assertEqual(error.exception.status,503)
        self.assertFalse(any('confirm_preparation_recovery' in call[0] for call in self.db.calls))

    def test_b118_delegates_old_receipt_replay_to_kernel(self):
        """Do not block committed older receipts because their preview lacks new context."""
        self.db.root=True;self.db.detachment=True
        self.db.preview['origins']=[{'key':'site/b/geography','version_id':VERSION,'present':True,'value_digest':'d'}]
        receipt=self.history.confirm(PID,ITEM,UUID(VERSION),UUID(PREVIEW),'a'*64,'Reason',UUID(KEY))
        self.assertEqual(receipt['receipt'],KEY)
        self.assertFalse(any('read_preparation_recovery_preview' in query for query,_ in self.db.calls))

    def test_preview_get_is_read_only_and_does_not_renew_expiry(self):
        """Preview get is read only and does not renew expiry."""
        response=self.client.get(self.base+'/anteprima/'+PREVIEW)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['expires_at'],self.db.preview['expires_at'])
        self.assertFalse(self.scopes[-1]['mutation']);self.assertTrue(self.scopes[-1]['repeatable_read'])
        self.assertFalse(any('prepare_preparation_recovery' in call[0] for call in self.db.calls))

    def test_preview_omits_raw_dependency_facts_and_keeps_origin_refs(self):
        """Preview omits raw dependency facts and keeps origin refs."""
        self.db.preview['dependencies']=[{'code':'geographic_origin','message':'Historical only','facts':{'raw':'SECRET'}}]
        value=preview_view(self.db.preview)
        self.assertEqual(value['dependencies'],[{'code':'geographic_origin','message':'Historical only'}])
        self.assertNotIn('SECRET',str(value))
