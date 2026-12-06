"""Real HTTP/session/private preparation contracts on disposable PostgreSQL; no AI calls."""
import json
import re
import tempfile
import unittest
from pathlib import Path
from uuid import uuid4
from fastapi.testclient import TestClient
from app.backend.api.moderation import auth
from app.backend.api.preview.subjects import StaticSubjectSource
from app.backend.config import Configuration, DirectorySettings, EditorialSettings, profile
from app.backend.main import create_app
from tests.native import REPOSITORY, Cluster, people

BASE = '/moderazione/contribuisci/api'
SECRET = 'c' * 40
ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(REPOSITORY, 'needs explicit EGI_DATABASE_REPO native schema fixture')
class PreparationHttpTests(unittest.TestCase):
    """Exercise real access, retained bytes, versions and bounded malformed requests."""

    @classmethod
    def setUpClass(cls):
        """Deploy schema and real people in an isolated socket-only cluster."""
        cls.cluster = Cluster.__new__(Cluster)
        cls.addClassCleanup(cls.cluster.close)
        cls.cluster.__init__(65457, 'egi_preparation_http')
        cls.cluster.file(Path(REPOSITORY)/'tests/contract/fixtures.sql', Path(REPOSITORY)/'tests/contract/helpers.sql', ROOT/'tests/canonical-fixture.sql')
        cls.cluster.sql('CREATE ROLE egi_preparation_http LOGIN IN ROLE egi_editorial')
        cls.cluster.sql('CREATE ROLE egi_worksheet_worker LOGIN IN ROLE egi_preparation_worker')
        cls.people = people(cls.cluster, 'egi_preparation_http')
        cls.errors = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.errors.cleanup)
        cls.app = create_app(Configuration(profile(), canonical=True, error_dir=Path(cls.errors.name),
            directory=DirectorySettings(database_url=cls.cluster.dsn('egi_app_test_reader')),
            editorial=EditorialSettings(database_url=cls.cluster.dsn('egi_preparation_http'), cookie_secret=SECRET, secure_cookie=False)), {'source': StaticSubjectSource([])})

    def browser(self, login=None):
        """Open a real application browser with an existing database-backed session."""
        client = TestClient(self.app)
        client.__enter__()
        self.addCleanup(client.__exit__, None, None, None)
        if login:
            client.cookies.set('egi_moderation', login, path='/moderazione')
        return client

    def headers(self, login='mod1', **extra):
        """Use the existing Origin and per-session form-token algorithm."""
        return {'origin': 'http://testserver', 'X-EGI-Form-Token': auth.form_token(SECRET, auth.token_hash(login)), **extra}

    def prepare(self, client):
        """Register source metadata and create a private preparation through HTTP."""
        source = client.post(BASE+'/fonti', json={'metadata': {'name': 'Public test source', 'source_kind': 'directory'}, 'request_key': str(uuid4())}, headers=self.headers())
        self.assertEqual(source.status_code, 201, source.text)
        created = client.post(BASE+'/preparazioni', json={'source_id': source.json()['source_id'], 'title': 'Private HTTP preparation', 'request_key': str(uuid4())}, headers=self.headers())
        self.assertEqual(created.status_code, 201, created.text)
        return created.json()['id']

    def upload(self, client, workspace, raw=b'Sportello', expected=1, key=None, **extra):
        """Send raw text with explicit upload preconditions and attestation."""
        headers = self.headers(**{'Content-Type': 'text/plain; charset=utf-8', 'X-EGI-Expected-Revision': str(expected), 'X-EGI-Public-Material': 'false', 'X-EGI-Request-Key': key or str(uuid4()), **extra})
        return client.post(f'{BASE}/preparazioni/{workspace}/input', content=raw, headers=headers)

    def test_edition_upload_replays_with_exact_csv_and_json_locators(self):
        """Register both original formats via HTTP and reject conflicting or unauthorized reuse."""
        owner = self.browser('mod1')
        outsider = self.browser('mod2')
        workspace = self.prepare(owner)
        base = f'{BASE}/preparazioni/{workspace}/edizioni'
        self.assertEqual(owner.get(f'/moderazione/contribuisci/{workspace}/foglio').status_code,200)
        for content_type, raw, options in (
                ('text/csv', b'\xef\xbb\xbfNome;Note\r\nCentro;"Uno\r\ndue"\r\n', {'delimiter':';'}),
                ('application/json', '{"scuole":[{"nome":"Centro","orari":[null,"lunedì"]}]}'.encode(),
                 {'record_path':['scuole']})):
            key = str(uuid4())
            headers = self.headers(**{'Content-Type':content_type,'X-EGI-Request-Key':key,
                                      'X-EGI-Edition-Options':json.dumps(options)})
            first = owner.post(base,content=raw,headers=headers)
            self.assertEqual(first.status_code,201,first.text)
            self.assertEqual(first.json(),owner.post(base,content=raw,headers=headers).json())
            self.assertEqual(first.json(),owner.get(base+'/ricevute/'+key).json())
            self.assertEqual(outsider.get(base+'/ricevute/'+key).status_code,404)
            edited = raw.replace(b'Centro',b'Altro')
            self.assertEqual(owner.post(base,content=edited,headers=headers).status_code,409)
        bad = owner.post(base,content=b'a,b\n1,2,3\n',headers=self.headers(**{
            'Content-Type':'text/csv','X-EGI-Request-Key':str(uuid4())}))
        self.assertEqual((bad.status_code,bad.json()['record_no']),(422,1))

    def test_worksheet_correction_remap_reopen_and_replay_in_both_formats(self):
        """An alternative mapping retains the correction, original citation, selection and untouched columns."""
        owner = self.browser('mod1')
        workspace = self.prepare(owner)
        base = f'{BASE}/preparazioni/{workspace}'
        def post(path, body):
            """Exercise the registered app route and fail with the content-free error envelope."""
            result = owner.post(path,json=body,headers=self.headers())
            self.assertLess(result.status_code,300,result.text)
            return result.json()
        template = owner.get(BASE+'/foglio/modello.csv')
        self.assertIn('servizi-v1.csv',template.headers['content-disposition'])
        csv_receipt = owner.post(base+'/edizioni',content=template.content,headers=self.headers(**{
            'Content-Type':'text/csv','X-EGI-Request-Key':str(uuid4())}))
        self.assertEqual(csv_receipt.status_code,201,csv_receipt.text)
        for fmt, raw, options, initial, alternate in (
            ('text/csv', 'Nome;Altro;Privato\r\nCentro;Altro nome;"Più\r\nrighe"\r\n'.encode(),
             {'delimiter':';'}, {'column':0}, {'column':1}),
            ('application/json','{"scuole":[{"fonte":{"nome":"Centro"},"altro":"Altro nome","privato":"Più righe"}]}'.encode(),
             {'record_path':['scuole']}, {'relative_path':['fonte','nome']}, {'relative_path':['altro']})):
            response = owner.post(base+'/edizioni',content=raw,headers=self.headers(**{'Content-Type':fmt,
                'X-EGI-Edition-Options':json.dumps(options),'X-EGI-Request-Key':str(uuid4())}))
            self.assertEqual(response.status_code,201,response.text)
            receipt = response.json()
            eid = receipt['edition_id']
            member = receipt['members'][0]
            edition = f'{BASE}/edizioni/{eid}'
            def read():
                """Read the page again through the authenticated route."""
                return owner.get(edition+'/righe').json()
            row = read()['rows'][0]
            mapping = {'edition_id':eid,'index_id':member['index_id'],'fields':{'name':initial}}
            def remap(row, version, mapping):
                """Preview and replay a conditional mapping against one row."""
                body = {'mapping':mapping,'selected_heads':{row['row_id']:row['head']}}
                self.assertIn('rows',post(base+'/mappatura/anteprima',body))
                body.update(mapping_version=version,request_key=str(uuid4()))
                first = post(base+'/mappatura',body)
                self.assertEqual(post(base+'/mappatura',body), first)
                return read()
            data = remap(row,None,mapping)
            row = data['rows'][0]
            original = row['cells']['name']['original_locator_id']
            self.assertEqual(owner.get(BASE+'/fatti/'+original).json()['original_value'],'Centro')
            edit = {'changes':[{'row_id':row['row_id'],'expected_head':row['head'],'selected':True,
                'cells':{'name':{'value':'Correzione operatore','reason':'Verifica locale'}}}], 'request_key':str(uuid4())}
            saved = post(base+'/righe',edit)
            self.assertEqual(post(base+'/righe',edit),saved)
            stale = owner.post(base+'/righe',json={**edit,'request_key':str(uuid4())},headers=self.headers())
            self.assertEqual(stale.status_code,409,stale.text)
            row = read()['rows'][0]
            remap(row,data['mapping_version'],{**mapping,'fields':{'name':alternate}})
            reopened = self.browser('mod1')
            self.assertIn(eid,[e['edition_id'] for e in reopened.get(base+'/edizioni').json()['editions']])
            after = reopened.get(edition+'/righe').json()
            self.assertEqual(after['total'],1)
            row = after['rows'][0]
            self.assertTrue(row['selected'])
            cell = row['cells']['name']
            self.assertEqual((cell['value'],cell['original_locator_id']),('Correzione operatore',original))
            self.assertIn('conflict', json.dumps(cell['evidence']))
            raw_view = reopened.get(edition+'/membri/'+member['member_id']).json()
            self.assertIn('Più',json.dumps(raw_view,ensure_ascii=False))
            self.assertEqual(reopened.get(edition+'/membri/'+member['member_id']+'/originale').content,raw)
            # Retire generated fields while preserving a manual cell and its earlier citation.
            mapping['fields'] = {'description': initial, 'name': alternate}
            with_description = remap(row, after['mapping_version'], mapping)
            current = with_description['rows'][0]
            self.assertEqual(current['cells']['description']['value'], 'Centro')
            fields = {'description': {'relative_path': ['assente']}} if fmt == 'application/json' else {}
            removed = remap(current, with_description['mapping_version'], {**mapping, 'fields': fields})
            self.assertNotIn('description', removed['rows'][0]['cells'])
            kept = removed['rows'][0]['cells']['name']
            self.assertEqual((kept['value'], kept['original_locator_id']), ('Correzione operatore', original))
            alternate_offer = {'index_id':member['index_id'],'record_no':row['record_no'],'request_key':str(uuid4())}
            extra = post(edition+'/righe',alternate_offer)
            self.assertEqual(post(edition+'/righe',alternate_offer),extra)
            self.assertEqual(read()['total'],2)

    def test_targeted_draft_context_and_independent_manual_changes(self):
        """A late schedule survives an unrelated edit and becomes stale after a course correction."""
        from dataclasses import replace
        ordinary = self.browser('mod1')
        configuration = ordinary.app.state.resources.configuration
        self.app = create_app(replace(configuration,development_drafts=True),{'source':StaticSubjectSource([])})
        editor = self.browser('mod1')
        wid = self.prepare(editor)
        base = f'{BASE}/preparazioni/{wid}'
        def post(url, body):
            """Submit an authenticated workspace mutation."""
            response = editor.post(url,json=body,headers=self.headers())
            self.assertLess(response.status_code,300,response.text)
            return response.json()
        source = [{'course':'Pre-A1','schedules':'Mar e gio 18:00–20:00','contacts':'Telefono in verifica'},
                  {'course':'Base','schedules':'Mar e gio 18:00–20:00','contacts':'Solo su richiesta'}]
        upload = editor.post(base+'/edizioni',content=json.dumps(source).encode(),headers=self.headers(**{
            'Content-Type':'application/json','X-EGI-Request-Key':str(uuid4())}))
        self.assertEqual(upload.status_code,201,upload.text)
        receipt = upload.json()
        eid = receipt['edition_id']
        grid = f'{BASE}/edizioni/{eid}/righe'
        def rows():
            """Read the latest persisted worksheet rows."""
            return editor.get(grid).json()['rows']
        initial = rows()
        selected = [{'row_id':r['row_id'],'expected_head':r['head'],'selected':True} for r in initial]
        post(base+'/righe',{'changes':selected,'request_key':str(uuid4())})
        heads = {r['row_id']:r['head'] for r in rows()}
        mapping = {'edition_id':eid,'index_id':receipt['members'][0]['index_id'],
                   'fields':{field:{'relative_path':[field]} for field in source[0]}}
        post(base+'/mappatura',{'mapping':mapping,'mapping_version':None,'selected_heads':heads,'request_key':str(uuid4())})
        first, second = rows()
        body = {'targets':[{'row_id':r['row_id'],'head':r['head'],'field':'schedules'} for r in (first,second)],
                'public_attestation':True,'request_key':str(uuid4())}
        denied = ordinary.post(base+'/bozze',json=body,headers=self.headers())
        self.assertEqual(denied.status_code,404)
        queued = post(base+'/bozze',body)
        self.assertEqual(queued['status'],'queued')
        self.assertEqual(post(base+'/bozze',body),queued)
        # Discard the web app that accepted the request; recover with a new app and worker process.
        editor.close()
        self.app = create_app(replace(configuration,development_drafts=True),{'source':StaticSubjectSource([])})
        editor = self.browser('mod1')
        pending = editor.get(base+'/bozze',params={'edition':eid}).json()['jobs']
        self.assertIn(body['request_key'],[job['request_key'] for job in pending])
        def work():
            """Start an independent keyless worker against the same durable queue."""
            import os
            import subprocess
            import sys
            env = {**os.environ,'EGI_COMMUNITY_DRAFT_MODE':'fixture',
                   'EGI_PREPARATION_WORKER_DATABASE_URL':self.cluster.dsn('egi_worksheet_worker')}
            env.pop('OPENAI_API_KEY',None)
            result = subprocess.run([sys.executable,'-m','app.backend.api.preparations.worker','--draft-fixture','--once'],
                                    cwd=ROOT,env=env,check=True,text=True,capture_output=True,timeout=20)
            self.assertIn('job_processed',result.stdout)
        # A disconnected worker committed its claim but never delivered a result.
        import getpass
        import psycopg
        with psycopg.connect(self.cluster.dsn('egi_worksheet_worker')) as lost:
            abandoned = lost.execute('SELECT preparation.claim_worksheet_analysis()').fetchone()[0]
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            owner.execute("UPDATE preparation.worksheet_analysis SET lease_until=clock_timestamp()-interval '1 second' WHERE id=%s",
                          (abandoned['job_id'],))
        work()
        with psycopg.connect(self.cluster.dsn('egi_worksheet_worker')) as old:
            outcome = old.execute('SELECT preparation.finish_worksheet_analysis_job(%s,%s,%s::jsonb)',
                                  (abandoned['job_id'],abandoned['lease'],json.dumps({'candidates':[],'diagnostics':[]}))).fetchone()[0]
            self.assertEqual(outcome['status'],'superseded')
        lookup = {'targets':body['targets'],'request_key':body['request_key']}
        proposals = post(base+'/bozze/risultato',lookup)
        self.assertEqual(proposals['status'],'completed')
        self.assertEqual(len(proposals['proposals']),2,proposals)
        self.assertEqual(post(base+'/bozze/risultato',lookup),proposals)
        edits=[{'row_id':first['row_id'],'expected_head':first['head'],'cells':{'contacts':{'value':'Recapito corretto','reason':'Verifica'}}},
               {'row_id':second['row_id'],'expected_head':second['head'],'cells':{'course':{'value':'A2','reason':'Verifica'}}}]
        post(base+'/righe',{'changes':edits,'request_key':str(uuid4())})
        self.assertEqual(post(base+'/bozze/risultato',lookup),proposals)
        for row in rows():
            proposal, = row['proposals']
            self.assertEqual(proposal['field'],'schedules')
            fact = editor.get(BASE+'/fatti/'+proposal['locator_id']).json()
            self.assertEqual(fact['original_value'],'Mar e gio 18:00–20:00')
            self.assertEqual(proposal['value']['course'],source[row['record_no']]['course'])
            citation = proposal['citation']
            self.assertEqual(citation['quote'],'Mar e gio 18:00–20:00')
            self.assertEqual(citation['quote'],fact['original_value'][citation['start']:citation['end']])
            post(base+'/bozze/'+proposal['proposal_id']+'/accetta',{'request_key':str(uuid4())})
        kept, stale = rows()
        self.assertEqual(kept['proposals'][0]['status'],'applied')
        self.assertEqual(kept['cells']['contacts']['value'],'Recapito corretto')
        self.assertEqual(stale['proposals'][0]['status'],'stale')
        self.assertEqual(stale['cells']['course']['value'],'A2')
        target = {'row_id':kept['row_id'],'head':kept['head'],'field':'schedules'}
        retry = {'targets':[target],'request_key':str(uuid4())}
        post(base+'/bozze',{**retry,'public_attestation':True})
        work()
        rerun = post(base+'/bozze/risultato',retry)
        self.assertEqual(len(rerun['proposals']),1)
        self.assertEqual(len(rows()[1]['proposals']),1)
        # An unmapped field abstains and retains its own request receipt.
        skip = {'targets':[{**target,'field':'cost_note'}],'request_key':str(uuid4())}
        queued = post(base+'/bozze',{**skip,'public_attestation':True})
        if queued['status']=='queued': work()
        abstention = post(base+'/bozze/risultato',skip)
        self.assertEqual((abstention['status'],abstention['proposals'],abstention['abstained']),('completed',[],1))
        self.assertEqual(post(base+'/bozze/risultato',skip),abstention)

    def test_access_replay_versions_history_and_trash(self):
        """Owner/edit/read/outsider rights apply to reads, mutations and replays."""
        owner, reader, admin = (self.browser(login) for login in ('mod1', 'mod2', 'admin'))
        self.assertEqual(self.browser().get(BASE+'/preparazioni').status_code, 401)
        workspace = self.prepare(owner)
        path = f'{BASE}/preparazioni/{workspace}'
        self.assertEqual(admin.get(path).status_code, 404)
        key = str(uuid4())
        uploaded = self.upload(owner, workspace, b'\xef\xbb\xbfSportello\r\n', key=key)
        self.assertEqual(uploaded.status_code, 201, uploaded.text)
        self.assertEqual(self.upload(owner, workspace, b'\xef\xbb\xbfSportello\r\n', key=key).json(), uploaded.json())
        self.assertEqual(self.upload(owner, workspace, b'Changed', key=key).status_code, 409)
        input_id = uploaded.json()['input_id']
        raw_path = path+'/input/'+input_id
        raw = owner.get(raw_path)
        self.assertEqual(raw.content, b'\xef\xbb\xbfSportello\r\n')
        self.assertEqual(raw.headers['x-egi-schema-version'], '1')
        self.assertEqual(admin.get(raw_path).status_code, 404)
        grant = {'actor_id': self.people['mod2']['actor'], 'permission': 'read', 'expected_revision': 2, 'request_key': str(uuid4())}
        shared = owner.post(path+'/accessi', json=grant, headers=self.headers())
        self.assertEqual(shared.status_code, 200, shared.text)
        self.assertEqual(reader.get(raw_path).content, raw.content)
        self.assertEqual(reader.get(path).json()['permission'], 'read')
        self.assertEqual(reader.post(path+'/cestina', json={'expected_revision': 3, 'request_key': str(uuid4())}, headers=self.headers('mod2')).status_code, 403)
        manual = {'input_id': input_id, 'job_id': None, 'selections': [{'creation_key': str(uuid4())}], 'request_key': str(uuid4())}
        self.assertEqual(reader.post(path+'/schede/crea', json=manual, headers=self.headers('mod2')).status_code, 403)
        grant.update(permission='edit', expected_revision=3, request_key=str(uuid4()))
        self.assertEqual(owner.post(path+'/accessi', json=grant, headers=self.headers()).status_code, 200)
        created = reader.post(path+'/schede/crea', json=manual, headers=self.headers('mod2'))
        self.assertEqual(created.status_code, 201, created.text)
        card = created.json()['items'][0]
        card_path = path+'/schede/'+card['item_id']
        payload = reader.get(card_path).json()['version']['payload']
        payload['service'] = {'name': 'Manual correction'}
        save = {'changes': [{'item_id': card['item_id'], 'expected_version': card['version_id'], 'payload': payload}], 'request_key': str(uuid4())}
        saved = reader.post(path+'/schede', json=save, headers=self.headers('mod2'))
        self.assertEqual(saved.status_code, 200, saved.text)
        save['request_key'] = str(uuid4())
        self.assertEqual(reader.post(path+'/schede', json=save, headers=self.headers('mod2')).status_code, 409)
        self.assertEqual(len(owner.get(card_path+'/cronologia').json()['versions']), 2)
        self.assertEqual(owner.get(card_path+'/cronologia?limit=101').status_code, 422)
        self.assertNotIn('payload', owner.get(path).json()['items'][0])
        self.assertEqual(owner.get(path).json()['items'][0]['display_name'], 'Manual correction')
        self.assertEqual(reader.post(path+'/accessi', json=grant, headers=self.headers('mod2')).status_code, 403)
        undo = owner.post(path+'/operazioni/'+saved.json()['operation_id']+'/annulla', json={'request_key': str(uuid4())}, headers=self.headers())
        self.assertEqual(undo.status_code, 200, undo.text)
        self.assertEqual(owner.get(card_path).json()['version']['payload']['service'], {})
        grant.update(permission=None, expected_revision=4, request_key=str(uuid4()))
        self.assertEqual(owner.post(path+'/accessi', json=grant, headers=self.headers()).status_code, 200)
        self.assertEqual(reader.get(raw_path).status_code, 404)
        self.assertEqual(reader.post(path+'/schede/crea', json=manual, headers=self.headers('mod2')).status_code, 404)
        self.assertEqual(owner.post(path+'/cestina', json={'expected_revision': 5, 'request_key': str(uuid4())}, headers=self.headers()).status_code, 200)
        restored = owner.post(path+'/ripristina', json={'expected_revision': 6, 'request_key': str(uuid4())}, headers=self.headers())
        self.assertEqual(restored.status_code, 200, restored.text)
        self.assertEqual(owner.get(raw_path).content, raw.content)

    def test_editor_shell_uses_csp_and_safe_source_metadata(self):
        """The real editor uses external scripts and safely encodes untrusted source names."""
        owner = self.browser('mod1')
        source = owner.post(BASE+'/fonti', json={'metadata': {'name': '</script><script>PRIVATE_TEST</script>', 'source_kind': 'directory'}, 'request_key': str(uuid4())}, headers=self.headers())
        self.assertEqual(source.status_code, 201)
        page = owner.get('/moderazione/contribuisci')
        self.assertEqual(page.status_code, 200, page.text)
        self.assertIn('/static/js/features/preparations/editor.js', page.text)
        self.assertIn('application/json', page.text)
        self.assertNotIn('<script>PRIVATE_TEST</script>', page.text)
        self.assertNotIn("unsafe-inline", page.headers['content-security-policy'])
        self.assertEqual(page.headers['cache-control'], 'no-store')
        self.assertEqual(self.browser().get('/moderazione/contribuisci').status_code, 401)

    def test_readable_category_selection_survives_private_save(self):
        """Use an adopted term advertised to the operator without inventing references."""
        owner = self.browser('mod1')
        page = owner.get('/moderazione/contribuisci')
        context = json.loads(re.search(r'<script id="preparation-context"[^>]*>(.*?)</script>', page.text, re.S).group(1))
        choice = context['references']['classifications'][0]
        self.assertTrue(choice['name'])
        workspace = self.prepare(owner)
        uploaded = self.upload(owner, workspace).json()
        path = f'{BASE}/preparazioni/{workspace}'
        created = owner.post(path+'/schede/crea', json={'input_id': uploaded['input_id'], 'job_id': None,
            'selections': [{'creation_key': str(uuid4())}], 'request_key': str(uuid4())}, headers=self.headers()).json()['items'][0]
        card_path = path+'/schede/'+created['item_id']
        payload = owner.get(card_path).json()['version']['payload']
        selected = {key: choice[key] for key in ('adoption_id', 'term_id')}
        payload['service'] = {'name': 'Selected category', 'classifications': [selected]}
        saved = owner.post(path+'/schede', json={'changes': [{'item_id': created['item_id'],
            'expected_version': created['version_id'], 'payload': payload}], 'request_key': str(uuid4())}, headers=self.headers())
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(owner.get(card_path).json()['version']['payload']['service']['classifications'], [selected])

    def test_people_sources_and_invalid_sessions(self):
        """Existing people listing and separate source admission keep their role boundary."""
        moderator, admin = self.browser('mod1'), self.browser('admin')
        people_response = moderator.get(BASE+'/persone')
        self.assertEqual(people_response.status_code, 200, people_response.text)
        self.assertTrue(all(set(person)=={'actor_id', 'display_name', 'role'} for person in people_response.json()['items']))
        source = moderator.post(BASE+'/fonti', json={'metadata': {'name': 'Admission test', 'source_kind': 'directory'}, 'request_key': str(uuid4())}, headers=self.headers()).json()['source_id']
        path = BASE+'/fonti/'+source+'/ammetti'
        self.assertEqual(moderator.post(path, json={'reason': 'Reviewed'}, headers=self.headers()).status_code, 403)
        self.assertEqual(admin.post(path, json={'reason': 'Reviewed'}, headers=self.headers('admin')).status_code, 200)
        invalid = self.browser('not-a-real-session').get(BASE+'/preparazioni')
        self.assertEqual(invalid.status_code, 401)
        self.assertEqual(invalid.json()['schema_version'], 1)
        malformed = moderator.post(BASE+'/preparazioni', content=b'{"title":"a","title":"b"}', headers=self.headers(**{'Content-Type': 'application/json'}))
        self.assertEqual(malformed.status_code, 422)

    def test_bounded_utf8_csrf_and_safe_errors(self):
        """Declared and chunked limits, exact UTF-8 and safe errors use the real app."""
        client = self.browser('mod1')
        workspace = self.prepare(client)
        path = f'{BASE}/preparazioni/{workspace}'
        body = {'expected_revision': 1, 'request_key': str(uuid4())}
        self.assertEqual(client.post(path+'/cestina', json=body).status_code, 403)
        self.assertEqual(client.post(path+'/cestina', json=body, headers=self.headers(origin='https://other.invalid')).status_code, 403)
        self.assertEqual(self.upload(client, workspace, b'\xffPRIVATE').status_code, 422)
        self.assertEqual(self.upload(client, workspace, b'x', **{'X-EGI-Public-Material': 'True'}).status_code, 422)
        self.assertEqual(self.upload(client, workspace, b'x', **{'X-EGI-Request-Key': 'bad'}).status_code, 422)
        self.assertEqual(self.upload(client, workspace, b'x', **{'Content-Type': 'text/csv; charset=utf-8'}).status_code, 422)
        accepted = self.upload(client, workspace, ('\ufeff'+'😀'*50000).encode())
        self.assertEqual(accepted.status_code, 201, accepted.text)
        self.assertEqual(self.upload(client, workspace, ('é'*50001).encode(), expected=2).status_code, 413)
        chunked = self.upload(client, workspace, (b'x'*10000 for _ in range(21)), expected=2)
        self.assertEqual(chunked.status_code, 413, chunked.text)
        malformed = client.post(path+'/cestina', content=b'{"PRIVATE":NaN}', headers=self.headers(**{'Content-Type': 'application/json'}))
        self.assertEqual(malformed.status_code, 422)
        self.assertNotIn('PRIVATE', malformed.text)
        too_large = client.post(path+'/schede', content=(b'x'*10000 for _ in range(106)), headers=self.headers(**{'Content-Type': 'application/json'}))
        self.assertEqual(too_large.status_code, 413)
        for response in (malformed, too_large, chunked):
            self.assertEqual(response.json()['schema_version'], 1)
            self.assertIn('request_id', response.json())
            self.assertEqual(response.headers['cache-control'], 'no-store')
        for file in Path(self.errors.name).glob('*.json'):
            self.assertNotIn('PRIVATE', file.read_text())

    def test_selected_literals_and_local_catalog_suggestions_have_no_write_effect(self):
        """Real HTTP maps retained Unicode bytes and keeps reads separate from save."""
        owner, outsider = self.browser('mod1'), self.browser('admin')
        workspace = self.prepare(owner)
        path = f'{BASE}/preparazioni/{workspace}'
        original = '\ufeff🧭\r\nAssociazione Alfa\r\nIstruzione'
        uploaded = self.upload(owner, workspace, original.encode())
        self.assertEqual(uploaded.status_code, 201, uploaded.text)
        input_id = uploaded.json()['input_id']
        created = owner.post(path+'/schede/crea', json={'input_id':input_id,'job_id':None,'selections':[{'creation_key':str(uuid4())}],'request_key':str(uuid4())}, headers=self.headers()).json()['items'][0]
        item_path = path+'/schede/'+created['item_id']
        normalized = original.removeprefix('\ufeff').replace('\r\n','\n')
        payload = owner.get(item_path).json()['version']['payload']
        payload.update(schema_version=2, source_facts=[], resolutions=[])
        for kind, value in (('organization_name','Associazione Alfa'), ('category_label','Istruzione')):
            start = normalized.index(value)
            body = {'input_id':input_id,'kind':kind,'subject':'service','selection':{'start':start,'end':start+len(value)}}
            self.assertEqual(outsider.post(item_path+'/fatto-preparato',json=body,headers=self.headers('admin')).status_code,404)
            fragment = owner.post(item_path+'/fatto-preparato',json=body,headers=self.headers())
            self.assertEqual(fragment.status_code,200,fragment.text)
            fragment = fragment.json()
            self.assertEqual(fragment['fact']['source_value'],value)
            index = len(payload['source_facts'])
            payload['source_facts'].append(fragment['fact'])
            payload['evidence'].append({**fragment['evidence'],'path':f'/source_facts/{index}/source_value'})
            payload['field_origins'].update({key.replace('/source_facts/0/',f'/source_facts/{index}/'):value for key,value in fragment['field_origins'].items()})
        self.assertEqual(owner.get(item_path).json()['version']['id'],created['version_id'],'prepared fragments do not persist')
        saved = owner.post(path+'/schede',json={'changes':[{'item_id':created['item_id'],'expected_version':created['version_id'],'payload':payload}],'request_key':str(uuid4())},headers=self.headers())
        self.assertEqual(saved.status_code,200,saved.text)
        version = saved.json()['items'][0]['after']
        contexts = owner.post(path+'/catalogo',json={'query':{'kind':'taxonomy_context'}},headers=self.headers())
        self.assertEqual(contexts.status_code,200,contexts.text)
        context = contexts.json()['entries'][0]
        query = {'kind':'classification','territory_id':context['territory_id'],'axis_id':context['axis_id']}
        suggestion = owner.post(item_path+'/suggerimenti',json={'expected_version':version,'fact_id':payload['source_facts'][1]['fact_id'],'query':query},headers=self.headers())
        self.assertEqual(suggestion.status_code,200,suggestion.text)
        self.assertEqual(suggestion.json()['resolution']['state'],'proposed')
        self.assertEqual(suggestion.json()['candidate_count'],1)
        from statistics import median
        from time import perf_counter
        read_times, suggestion_times = [], []
        for _ in range(5):
            started = perf_counter();response = owner.get(item_path);read_times.append((perf_counter()-started)*1000)
            self.assertEqual(response.status_code,200)
            started = perf_counter();response = owner.post(item_path+'/suggerimenti',json={'expected_version':version,'fact_id':payload['source_facts'][1]['fact_id'],'query':query},headers=self.headers());suggestion_times.append((perf_counter()-started)*1000)
            self.assertEqual(response.status_code,200)
        print(f'Native in-process HTTP median n=5, 1 catalog candidate: item read {median(read_times):.3f}ms; local suggestions {median(suggestion_times):.3f}ms')

        self.assertEqual(owner.get(item_path).json()['version']['id'],version,'local suggestions do not persist or dispatch IA')
        stale = owner.post(item_path+'/suggerimenti',json={'expected_version':created['version_id'],'fact_id':payload['source_facts'][1]['fact_id'],'query':query},headers=self.headers())
        self.assertEqual(stale.status_code,409,stale.text)
        self.assertEqual(outsider.post(path+'/catalogo',json={'query':{'kind':'organization'}},headers=self.headers('admin')).status_code,404)
        self.assertEqual(owner.post(path+'/catalogo',json={'query':{'kind':'organization','limit':51}},headers=self.headers()).status_code,422)
