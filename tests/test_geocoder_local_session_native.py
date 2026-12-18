"""Compose A's actual registry/journal with B's pinned local session factory.

The fixture mounts only in-process ASGI handlers, never a service. Provider replies
are controlled; all identity, scope, epoch and geographic SQL are real.
"""
import asyncio
from contextlib import contextmanager
import getpass
import os
from pathlib import Path
import subprocess
import sys
import time
from types import ModuleType, SimpleNamespace
import unittest
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from fastapi.templating import Jinja2Templates
import psycopg
from psycopg.types.json import Jsonb
from starlette.requests import Request as ScopeRequest

from app.backend.geocoding import Candidate
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.registry import TransactionRegistry
from app.backend.geocoding.reviews import CatalogueGeocoder
from app.backend.geocoding.catalogue_suggestions import CatalogueSuggestions
from app.backend.api.community.geography import install_geography
from tests.test_catalogue_geocoder_native import CatalogueGeocoderNativeTests
from tests.test_geocoder import Provider


class AutocompleteProvider(Provider):
    """Keep intentional typing calls separate from full controlled research calls."""

    capabilities = ('search','autocomplete')

    def __init__(self,*args):
        """Retain the base controlled reply and an independent typeahead counter."""
        super().__init__(*args)
        self.typing_calls = 0

    async def autocomplete(self,request,deadline,scope):
        """Return a real common autocomplete reply without a live endpoint."""
        self.typing_calls += 1
        return self.reply


class GeocoderLocalSessionNativeTests(CatalogueGeocoderNativeTests):
    """Read and mutate with the exact B101 factory and a non-editorial DB role."""

    library_revision = '72e1800ed9262c342016ba0a536fc7492f2cdc9f'
    library_changes = ('100_preparation_library','101_preparation_bindings','102_preparation_derivation')
    local_actor = '10000000-0000-0000-0000-000000000094'

    @classmethod
    def setUpClass(cls):
        """Compose pinned B sources in their actual order and grant fixture-owned scope."""
        super().setUpClass()
        app = Path(os.environ['EGI_GEOGRAPHIC_LIBRARY_APP_REPO']).resolve()
        revision = '9cbe12c0a807b83ba7585e3b56bd71b9675c883d'
        package = ModuleType('_egi_verified_b101')
        package.__path__ = [str(app/'app/backend/api/community')]
        sys.modules[package.__name__] = package
        for name in ('library','session'):
            path = 'app/backend/api/community/'+name+'.py'
            source = subprocess.check_output(['git','-C',str(app),'show',revision+':'+path])
            module = ModuleType(package.__name__+'.'+name)
            module.__package__ = package.__name__
            module.__file__ = str(app/path)+'@'+revision
            sys.modules[module.__name__] = module
            exec(compile(source,module.__file__,'exec'),module.__dict__)
        cls.session_module = sys.modules[package.__name__+'.session']
        with psycopg.connect(cls.cluster.dsn(getpass.getuser())) as owner:
            owner.execute('CREATE ROLE egi_lane_a_local LOGIN IN ROLE egi_library_operator')
            owner.execute('INSERT INTO governance.actors(actor_id,database_role,display_name) VALUES(%s,%s,%s)',
                          (cls.local_actor,'egi_lane_a_local','Synthetic local geographic operator'))
            owner.execute('INSERT INTO governance.actor_grants(actor_id,capability) SELECT %s,unnest(ARRAY[\'propose\',\'verify\'])',
                          (cls.local_actor,))
            pid = '90000000-0000-0000-0000-000000000090'
            revision = owner.execute('SELECT metadata_revision FROM editorial.preparation_library WHERE preparation_id=%s',(pid,)).fetchone()[0]
            owner.execute('SELECT editorial.set_preparation_grants(%s,%s,%s,%s,%s)',
                          (pid,cls.local_actor,['read','edit'],revision,uuid4()))
        with psycopg.connect(cls.desk.dsn) as editor:
            editor.execute('SELECT access.verify_session(%s)',('d'*64,))
            revision = editor.execute('SELECT editorial.preparation_descriptor(%s)',(cls.private_pid,)).fetchone()[0]['metadata_revision']
            editor.execute('SELECT editorial.set_preparation_grants(%s,%s,%s,%s,%s)',
                           (cls.private_pid,cls.local_actor,['read','edit'],revision,uuid4()))

    @contextmanager
    def connections(self):
        """Open only the isolated non-editorial operator connection."""
        with psycopg.connect(self.cluster.dsn('egi_lane_a_local')) as db:
            yield db

    def setUp(self):
        """Create one real session instance and mount fixture handlers in-process."""
        self.sessions = self.session_module.LocalSessions(self.connections,self.local_actor,testing=getattr(self,'testing',True))
        self.provider = AutocompleteProvider('controlled',ProviderReply((Candidate('local-point',41.93,12.53,'Roma','Via Esempio 12',precision='civic'),)))
        self.suggestions = CatalogueSuggestions()
        self.app = FastAPI()
        self.app.state.resources = SimpleNamespace(templates=Jinja2Templates(
            directory=str(Path(__file__).resolve().parents[1]/'app/frontend/templates')))
        failure = self.session_module.LibraryFailure

        @self.app.exception_handler(failure)
        async def refused(request,error):
            """Keep the provider's fixed session errors content-free."""
            return JSONResponse({'error':error.code},status_code=error.status)

        @self.app.get('/session')
        def bootstrap(request: Request):
            """Bootstrap the unchanged B HttpOnly cookie and separate form token."""
            self.sessions.bootstrap(request)
            response = JSONResponse({'token':request.state.local_csrf})
            self.sessions.cookie(request,response)
            return response

        @self.app.get('/item')
        def item(request: Request):
            """Read through the same actual factory used by searches and registry SQL."""
            return self.service(request,False).item(self.ids())

        @self.app.post('/search')
        async def search(request: Request):
            """Run intentional comparison without an editorial login or live provider."""
            service = self.service(request,True)
            context,heads,_ = self.context(service)
            return await service.search({**context,'purpose':'comparison'},heads,
                dict(line1='Via Esempio 12',municipality='Roma',country='IT'),['controlled'],uuid4())

        self.client = TestClient(self.app)
        self.addCleanup(self.client.close)
        self.geography_factory = install_geography(self.app,self.sessions,providers=[self.provider],suggestions=self.suggestions)

        @self.app.middleware('http')
        async def private_response(request,call_next):
            """Apply B's cookie/private response policy at the composition boundary."""
            response = await call_next(request)
            self.sessions.cookie(request,response)
            return response

    def ids(self):
        """Return the fixture's single root scope independently of browser inputs."""
        return dict(preparation_id='90000000-0000-0000-0000-000000000090',item_id='92000000-0000-0000-0000-000000000090')

    def service(self,request,mutation):
        """Bind exactly one B transaction callback and its opaque actor/epoch quota."""
        return CatalogueGeocoder(self.sessions.transactions(request,mutation=mutation,**self.ids(),purpose='geography'),
            providers=[self.provider],scope=self.sessions.quota_scope(request),suggestions=self.suggestions)

    def headers(self):
        """Fetch an intentional bootstrap and send the real same-origin token."""
        response = self.client.get('/session')
        self.assertEqual(response.status_code,200,response.text)
        return {'origin':'http://testserver','x-egi-local-token':response.json()['token']}

    def test_local_autocomplete_selection_and_durable_retry_after_expiry(self):
        """Expiry blocks new selection work while recorded search receipts remain readable."""
        headers = self.headers()
        base = '/api/community/geography/v1/'+self.ids()['preparation_id']+'/'+self.ids()['item_id']
        initial = self.client.get(base).json()['context']
        body = dict(item_version_id=initial['item_version_id'],text='Via Esempio',city='Roma',country='IT',
            providers=['controlled'],input_id=str(uuid4()),revision=1,external=False)
        self.assertEqual(self.client.post(base+'/autocomplete',json=body,headers=headers).status_code,200)
        self.assertEqual(self.provider.typing_calls,0)
        body.update(revision=2,external=True)
        response = self.client.post(base+'/autocomplete',json=body,headers=headers)
        self.assertEqual(response.status_code,200,response.text)
        selected = response.json()['suggestions'][0]
        reference = dict(input_id=body['input_id'],revision=2,id=selected['id'])
        heads = dict(service_work=initial['canonical_work_revision_id'],service_public=initial['canonical_public_revision_id'],
                     location_work=initial['location_work_revision_id'],location_public=initial['location_public_revision_id'])
        search = dict(item_version_id=initial['item_version_id'],mode='reexamine',purpose='comparison',
                      address=selected['address'],selection=reference,providers=['controlled'],expected_heads=heads,request_key=str(uuid4()))
        forged = {**search,'address':{**selected['address'],'civic':'99'}}
        self.assertEqual(self.client.post(base+'/search',json=forged,headers=headers).status_code,422)
        self.assertEqual(self.provider.calls,0)
        researched = self.client.post(base+'/search',json=search,headers=headers)
        self.assertEqual(researched.status_code,200,researched.text)
        self.assertEqual(self.provider.calls,1)
        self.assertEqual(researched.json()['review']['question']['normalized']['metadata']['autocomplete_selection'],reference)
        future = time.monotonic()+301
        self.suggestions.clock = lambda:future
        replay = self.client.post(base+'/search',json=search,headers=headers)
        self.assertEqual(replay.status_code,200,replay.text)
        self.assertEqual(replay.json()['review']['review_id'],researched.json()['review']['review_id'])
        self.assertEqual(self.provider.calls,1)
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            count = owner.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0]
        refused = self.client.post(base+'/search',json={**search,'request_key':str(uuid4())},headers=headers)
        self.assertEqual(refused.status_code,422,refused.text)
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            self.assertEqual(owner.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0],count)
        self.assertEqual((self.provider.calls,self.provider.typing_calls),(1,1))

    def test_local_read_only_item_remains_consultable_without_provider_work(self):
        """Use B's actual read-only grant for UI readiness and server-side mutation denial."""
        pid=self.ids()['preparation_id']
        def grant(caps):
            """Change only this fixture's local grant through its real preparation owner."""
            with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
                revision=owner.execute('SELECT metadata_revision FROM editorial.preparation_library WHERE preparation_id=%s',(pid,)).fetchone()[0]
                owner.execute('SELECT editorial.set_preparation_grants(%s,%s,%s,%s,%s)',
                    (pid,self.local_actor,caps,revision,uuid4()))
        grant(['read'])
        try:
            headers=self.headers()
            base='/api/community/geography/v1/'+pid+'/'+self.ids()['item_id']
            response=self.client.get(base)
            self.assertEqual(response.status_code,200,response.text)
            current=response.json()
            self.assertFalse(current['editing']['available'])
            context=current['context']
            refused=self.client.post(base+'/search',json=dict(item_version_id=context['item_version_id'],mode='ordinary',purpose='comparison',
                expected_heads={},address='Via Esempio 12, Roma',providers=['controlled'],request_key=str(uuid4())),headers=headers)
            self.assertEqual(refused.status_code,403,refused.text)
            self.assertEqual(self.provider.calls,0)
        finally:
            grant(['read','edit'])

    def test_local_read_search_and_revocation(self):
        """Use actual civic proof; refuse missing intent and a revoked session."""
        headers = self.headers()
        self.assertTrue(self.client.cookies.get(self.session_module.COOKIE))
        self.assertEqual(self.client.get('/item').status_code,200)
        self.assertEqual(self.client.post('/search').status_code,403)
        self.assertEqual(self.client.post('/search',headers={**headers,'origin':'https://example.invalid'}).status_code,403)
        response = self.client.post('/search',headers=headers)
        self.assertEqual(response.status_code,200,response.text)
        evidence = next(row for row in response.json()['observations'] if row['provider']=='civic_registry' and row['stage']=='complete')
        self.assertEqual(evidence['outcome'],'succeeded')
        self.assertTrue(evidence['payload']['candidates'][0]['source_ref']['verifications'][0]['verification_id'])
        self.assertEqual(self.provider.calls,1)

        with self.connections() as db:
            db.execute('SELECT editorial.revoke_local_sessions()')
        self.assertEqual(self.client.get('/item').status_code,401)
        self.assertEqual(self.client.post('/search',headers=headers).status_code,401)
        self.assertEqual(self.provider.calls,1)

    def test_local_page_bootstrap_has_no_lookup_or_mutation(self):
        """Render the real template through B's safe GET bootstrap with zero provider calls."""
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            before = owner.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0]
        response = self.client.get('/community/geografia/'+self.ids()['preparation_id']+'/'+self.ids()['item_id'])
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.headers['cache-control'],'no-store')
        self.assertIn('geo-bootstrap',response.text)
        self.assertIn('name="egi-local-token"',response.text)
        self.assertIn('geo-save',response.text)
        self.assertTrue(self.client.cookies.get(self.session_module.COOKIE))
        self.assertEqual(self.provider.calls,0)
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            self.assertEqual(owner.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0],before)


    def test_local_z_http_root_private_decision_and_scoped_reads(self):
        """Exercise the actual A router, private writer and scoped detail on B101."""
        headers = self.headers()
        for ids in (self.ids(),dict(preparation_id=str(self.private_pid),item_id=str(self.private_item))):
            base = '/api/community/geography/v1/'+ids['preparation_id']+'/'+ids['item_id']
            response = self.client.get(base)
            self.assertEqual(response.status_code,200,response.text)
            initial = response.json()
            context = initial['context']
            private = context['target_kind']=='derived'
            heads = dict(item_version_id=context['item_version_id']) if private else dict(
                service_work=context['canonical_work_revision_id'],service_public=context['canonical_public_revision_id'],
                location_work=context['location_work_revision_id'],location_public=context['location_public_revision_id'])
            body = dict(item_version_id=context['item_version_id'],mode='reexamine',purpose='comparison',
                        expected_heads=heads,address=dict(line1='Via Esempio 12',municipality='Roma',country='IT'),
                        providers=['controlled'],request_key=str(uuid4()))
            response = self.client.post(base+'/search',json=body,headers=headers)
            self.assertEqual(response.status_code,200,response.text)
            researched = response.json()
            review = researched['review']['review_id']
            candidate = next(row for row in researched['observations'] if row['provider']=='controlled' and row['stage']=='complete')
            impact = self.client.get(base+'/reviews/'+review+'/impact').json()
            decision = dict(expected_heads=heads,impact_digest=impact['digest'],request_key=str(uuid4()),
                decision=dict(action='adopt',scope='single',note='Explicit HTTP local fixture choice',verify=False,
                              observation_id=candidate['observation_id'],candidate_id='local-point'))
            bad = self.client.post(base+'/reviews/'+review+'/decision',json={**decision,'impact_digest':'0'*64},headers=headers)
            self.assertEqual(bad.status_code,409,bad.text)
            response = self.client.post(base+'/reviews/'+review+'/decision',json=decision,headers=headers)
            self.assertEqual(response.status_code,200,response.text)
            self.assertIsNone(response.json()['verification_id'])
            self.assertEqual(self.client.post(base+'/reviews/'+review+'/decision',json=decision,headers=headers).json(),response.json())
            current = self.client.get(base).json()
            self.assertEqual(current['geography']['state'],'accepted_exact')
            if private:
                self.assertIsNone(current['context']['source_key'])
                self.assertEqual(current['details']['places'],[])
                self.assertEqual(current['details']['public_points'],[])
                self.assertNotEqual(current['context']['item_version_id'],context['item_version_id'])
            else:
                self.assertTrue(current['details']['addresses'][0]['address_id'])
        foreign = '/api/community/geography/v1/'+str(uuid4())+'/'+str(uuid4())
        self.assertEqual(self.client.get(foreign).status_code,404)

    def test_local_registry_cancel_closes_real_transaction(self):
        """Cancellation reaches the active PostgreSQL query and releases its transaction."""
        self.headers()
        cookie = '; '.join(key+'='+value for key,value in self.client.cookies.items())
        request = ScopeRequest(dict(type='http',method='GET',path='/',query_string=b'',scheme='http',
            server=('testserver',80),client=('testclient',50000),headers=[(b'host',b'testserver'),(b'cookie',cookie.encode())]))
        factory = self.sessions.transactions(request,**self.ids(),purpose='geography')
        registry = TransactionRegistry(factory,**self.ids())

        async def cancel_query():
            """Wait for real query execution, then abandon only this registry task."""
            task = asyncio.create_task(registry._query('SELECT pg_sleep(30)',()))
            started = False
            for _ in range(100):
                await asyncio.sleep(.01)
                with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
                    started = owner.execute("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE usename='egi_lane_a_local' AND state='active' AND query='SELECT pg_sleep(30)')").fetchone()[0]
                if started:
                    break
            self.assertTrue(started)
            then = time.monotonic()
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertLess(time.monotonic()-then,2)
        asyncio.run(cancel_query())
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            self.assertEqual(owner.execute("SELECT count(*) FROM pg_stat_activity WHERE usename='egi_lane_a_local'").fetchone()[0],0)

    def test_local_details_scope_and_frozen_versions(self):
        """Deny foreign item/version reads while preserving a private historical version."""
        self.headers()
        cookie = '; '.join(key+'='+value for key,value in self.client.cookies.items())
        request = ScopeRequest(dict(type='http',method='GET',path='/',query_string=b'',scheme='http',
            server=('testserver',80),client=('testclient',50000),headers=[(b'host',b'testserver'),(b'cookie',cookie.encode())]))
        for ids in (self.ids(),dict(preparation_id=str(self.private_pid),item_id=str(self.private_item))):
            factory = self.sessions.transactions(request,**ids,purpose='geography')
            with factory() as db:
                result = db.execute('SELECT editorial.read_geographic_item_details(%s,%s)',tuple(ids.values())).fetchone()[0]
            with factory() as db:
                repeated = db.execute('SELECT editorial.read_geographic_item_details(%s,%s,%s)',
                    (*ids.values(),result['item_version_id'])).fetchone()[0]
            self.assertEqual(repeated,result)
            for arguments in ((ids['preparation_id'],str(uuid4()),None),
                              (ids['preparation_id'],ids['item_id'],str(uuid4())),
                              (str(uuid4()),ids['item_id'],None)):
                with self.assertRaises(psycopg.Error) as refusal:
                    with factory() as db:
                        db.execute('SELECT editorial.read_geographic_item_details(%s,%s,%s)',arguments)
                self.assertIn(refusal.exception.sqlstate,('42501','P0002'))
            if result['target_kind']=='derived':
                self.assertIsNone(result['service_id'])
                self.assertIsNone(result['location_id'])
                self.assertEqual(result['places'],[])
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            for table in ('data.addresses','data.service_places','data.location_revisions','governance.published_heads'):
                self.assertFalse(owner.execute('SELECT has_table_privilege(%s,%s,%s)',
                    ('egi_lane_a_local',table,'SELECT')).fetchone()[0])

    def test_local_zz_multisource_never_chooses_bootstrap_location(self):
        """Keep multiple retained source sites distinct from one canonical bootstrap place."""
        claims = [dict(key='source-a',name='First source site',latitude=41.9,longitude=12.5,address='Via Uno 1'),
                  dict(key='source-b',name='Second source site',latitude=41.8,longitude=12.6,address='Via Due 2')]
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            owner.execute("UPDATE editorial.catalogue_cards SET original=jsonb_set(original,'{preview_places}',%s) WHERE source_key='geo-card'",(Jsonb(claims),))
        with psycopg.connect(self.desk.dsn) as editor:
            editor.execute('SELECT access.verify_session(%s)',('d'*64,))
            parents = []
            for pid in (self.ids()['preparation_id'],'90000000-0000-0000-0000-000000000091'):
                revision = editor.execute('SELECT editorial.preparation_descriptor(%s)',(pid,)).fetchone()[0]['metadata_revision']
                parents.append(dict(preparation_id=pid,expected_metadata_revision=revision))
            prepared = editor.execute('SELECT editorial.prepare_preparation_union(%s,%s,%s)',
                (Jsonb(parents),'Synthetic multisite C',uuid4())).fetchone()[0]
            confirmed = editor.execute('SELECT editorial.confirm_preparation_union(%s,%s,%s)',
                (prepared['attempt_id'],prepared['digest'],uuid4())).fetchone()[0]
            pid = confirmed['preparation_id']
            editor.execute('SELECT editorial.set_preparation_grants(%s,%s,%s,%s,%s)',
                (pid,self.local_actor,['read','edit'],1,uuid4()))
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            item = owner.execute("SELECT m.item_id FROM editorial.preparation_members m JOIN editorial.preparation_item_origins o USING(item_id) WHERE m.preparation_id=%s AND o.base_source_key='geo-card'",(pid,)).fetchone()[0]
            journals = owner.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0]
        headers = self.headers()
        for ids in (self.ids(),dict(preparation_id=pid,item_id=str(item))):
            base = '/api/community/geography/v1/'+ids['preparation_id']+'/'+ids['item_id']
            response = self.client.get(base)
            self.assertEqual(response.status_code,200,response.text)
            snapshot = response.json()
            self.assertTrue(snapshot['details']['selection_required'])
            self.assertEqual(len(snapshot['details']['source_places']),2)
            self.assertTrue(all(place['source_only'] for place in snapshot['details']['source_places']))
            self.assertIsNone(snapshot['geography']['latitude'])
            self.assertIsNone(snapshot['context']['location_id'])
            body = dict(item_version_id=snapshot['context']['item_version_id'],mode='reexamine',purpose='comparison',
                        expected_heads={},address='Via Uno 1, Roma',providers=['controlled'],request_key=str(uuid4()))
            self.assertEqual(self.client.post(base+'/search',json=body,headers=headers).status_code,422)
        self.assertEqual(self.provider.calls,0)
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            self.assertEqual(owner.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0],journals)


def load_tests(loader,tests,pattern):
    """Run only this provider composition's cases rather than inherited legacy cases."""
    return unittest.TestSuite(GeocoderLocalSessionNativeTests(name)
        for name in loader.getTestCaseNames(GeocoderLocalSessionNativeTests) if name.startswith('test_local_'))
