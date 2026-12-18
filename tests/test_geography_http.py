"""Check the opt-in geography router's intent, bounds and content-free refusals."""
from uuid import uuid4
import unittest
from fastapi import FastAPI
from fastapi.testclient import TestClient
import psycopg

from app.backend.api.community.geography import create_geography_router


class GeographyHttpTests(unittest.TestCase):
    """Use a controlled seam to prove HTTP never manufactures an operator/provider."""

    def setUp(self):
        """Mount only the standalone router and record explicit factory modes."""
        self.calls = []
        self.error = None
        self.pid,self.item_id = str(uuid4()),str(uuid4())
        self.context = dict(preparation_id=self.pid,item_id=self.item_id)
        self.root = '/api/community/geography/v1/'+self.pid+'/'+self.item_id
        self.app = FastAPI()
        self.app.include_router(create_geography_router(self.factory))
        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)

    def factory(self,request,*,mutation):
        """Record trusted intent at the mount boundary and return the controlled service."""
        self.calls.append((mutation,dict(request.path_params)))
        if self.error:
            raise self.error
        return self

    def item(self,context):
        """Return only a minimal scoped fixture without initiating lookup."""
        self.assertEqual(context,self.context)
        return {'context':context,'geography':{'state':'missing'}}

    async def search(self,context,heads,address,providers,key):
        """Return the caller's explicit plan without adding a provider or canonical choice."""
        return dict(context=context,providers=providers,search_only=True)

    async def reconfirm(self,context,heads,review,key):
        """Represent retained-evidence review separately from network search."""
        return {'retained_review':review,'providers_called':0}

    def decide_preview(self,context,review,heads,digest,decision,key):
        """Accept only the complete-preview digest supplied to the actual service seam."""
        self.assertEqual(digest,'a'*64)
        return {'decision':decision,'review_id':review}

    def body(self):
        """Provide valid small intent without an actor, URL, DSN or session in its body."""
        return dict(item_version_id=str(uuid4()),mode='reexamine',purpose='comparison',expected_heads={},
                    address='Via Esempio 12, Roma',providers=[],request_key=str(uuid4()))

    def test_reads_have_no_mutation_or_implicit_plan(self):
        """Opening an item requests only the read factory."""
        response = self.client.get(self.root)
        self.assertEqual(response.status_code,200)
        self.assertEqual(self.calls,[(False,{'preparation_id':self.pid,'item_id':self.item_id})])

    def test_search_intent_and_reconfirmation_are_distinct(self):
        """Only a valid explicit POST reaches a mutation-capable factory."""
        response = self.client.post(self.root+'/search',json=self.body())
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['providers'],[])
        self.assertTrue(self.calls[-1][0])
        body = self.body()
        del body['address'],body['providers']
        body['source_review_id'] = str(uuid4())
        response = self.client.post(self.root+'/reconfirm',json=body)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['providers_called'],0)

    def test_unknown_identity_or_provider_inputs_fail_before_factory(self):
        """Reject attempts to smuggle actor, target, URL or unbounded provider shape."""
        for extra in ('actor_id','preparation_id','database_url','provider_url'):
            response = self.client.post(self.root+'/search',json={**self.body(),extra:'forged'})
            self.assertEqual(response.status_code,422,response.text)
        for providers in ('nominatim',[None],[{}]):
            response = self.client.post(self.root+'/search',json={**self.body(),'providers':providers})
            self.assertEqual(response.status_code,422,response.text)
        self.assertEqual(self.calls,[])

    def test_body_bounds_duplicates_and_nonfinite_values(self):
        """Bound chunked content and refuse ambiguous JSON before any DB access."""
        for source,status in ((b' '*16385,413),(b'{"a":1,"a":2}',422),(b'{"x":NaN}',422),(b'\xff',422),
                              (b'['*2000+b'0'+b']'*2000,422)):
            response = self.client.post(self.root+'/search',content=source,headers={'content-type':'application/json'})
            self.assertEqual(response.status_code,status,response.text)
        self.assertEqual(self.client.post(self.root+'/search',content='plain').status_code,415)
        self.assertEqual(self.calls,[])

    def test_autocomplete_cannot_coerce_external_intent_or_revision(self):
        """Reject non-boolean enablement and non-integer revisions before a factory call."""
        body = dict(item_version_id=str(uuid4()),text='Via Roma',city='Roma',country='IT',providers=[],
                    input_id=str(uuid4()),revision=1,external=False)
        for patch in (dict(external='true'),dict(external=1),dict(revision=True),dict(revision=0),dict(revision='1')):
            response = self.client.post(self.root+'/autocomplete',json={**body,**patch})
            self.assertEqual(response.status_code,422,response.text)
        self.assertEqual(self.calls,[])

    def test_errors_are_safe_and_preserve_conflict_classification(self):
        """Never return an exception's SQL/provider/address detail to the browser."""
        for error,status in ((psycopg.errors.SerializationFailure('secret query'),409),
                             (psycopg.errors.InsufficientPrivilege('secret query'),403),
                             (psycopg.OperationalError('private DSN'),503),
                             (ValueError('private address'),422)):
            self.error = error
            response = self.client.get(self.root)
            self.assertEqual(response.status_code,status,response.text)
            self.assertNotIn('secret',response.text)
            self.assertNotIn('private',response.text)

    def test_decision_is_an_explicit_separate_operation(self):
        """Keep verification false unless a separately documented choice includes it."""
        decision = dict(action='keep',scope='single',note='Explicit reviewed choice',verify=False)
        response = self.client.post(self.root+'/reviews/'+str(uuid4())+'/decision',json=dict(
            expected_heads={},impact_digest='a'*64,decision=decision,request_key=str(uuid4())))
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['decision'],decision)
        self.assertTrue(self.calls[-1][0])
