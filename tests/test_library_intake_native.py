"""Exercise scoped manual submissions and native worksheet versions on an owned synthetic DB."""
import getpass
import json
import os
import re
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from fastapi.testclient import TestClient

from app.backend.api.community.local import build
from app.backend.api.community.intake import FIELDS_MANUAL

DSN = os.getenv('EGI_LIBRARY_INTAKE_TEST_DSN')


@unittest.skipUnless(DSN, 'requires the owned synthetic library intake fixture')
class LibraryIntakeNativeTests(unittest.TestCase):
    """Use actual local sessions, SQL contracts and product pages, never a fake writer."""

    def setUp(self):
        """Create a uniquely owned preparation without changing another test's state."""
        self.pid = uuid4()
        with psycopg.connect(DSN) as db:
            name, socket, port = db.execute("SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
            self.assertEqual(name, 'egi_lane_b_intake')
            self.assertTrue(socket.startswith('/private/tmp/egi-resource-'))
            self.assertEqual(int(port), 55152)
            self.actor = db.execute('SELECT governance.current_actor()').fetchone()[0]
            if not db.execute("SELECT 1 FROM sources.registry WHERE code='community_r2'").fetchone():
                db.execute("INSERT INTO sources.registry(code,name,source_kind) VALUES('community_r2','Synthetic manual source','community')")
            db.execute("SELECT editorial.register_preparation(%s,'Synthetic intake','cm_catalogue',%s,NULL,NULL,'{}',%s)",
                       (self.pid, str(self.pid), uuid4()))
        self.old = {key: os.environ.get(key) for key in ('EGI_LOCAL_OPERATOR_ACTOR', 'EGI_LOCAL_DEFAULT_PREPARATION', 'PGHOST', 'PGPORT', 'PGDATABASE')}
        from psycopg.conninfo import conninfo_to_dict
        info = conninfo_to_dict(DSN)
        os.environ.update(EGI_LOCAL_OPERATOR_ACTOR=str(self.actor), EGI_LOCAL_DEFAULT_PREPARATION=str(self.pid),
                          PGHOST=info['host'], PGPORT=info['port'], PGDATABASE=info['dbname'])
        self.addCleanup(self.restore)
        self.client = self.enterContext(TestClient(build(testing=True)))
        response = self.client.get(self.page + '/inserimento')
        self.assertEqual(response.status_code, 200, response.text)
        token = re.search(r'name="egi-local-token" content="([a-f0-9]+)"', response.text).group(1)
        self.headers = {'origin': 'http://testserver', 'x-egi-local-token': token}

    def restore(self):
        """Restore only this test's environment selections."""
        for key, value in self.old.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value

    @property
    def api(self):
        """Address exactly this preparation's API."""
        return '/api/community/preparazioni/' + str(self.pid)

    @property
    def page(self):
        """Address exactly this preparation's HTML context."""
        return '/community/preparazioni/' + str(self.pid)

    def packet(self):
        """Retain literal whitespace and markup without treating it as executable content."""
        fields = dict.fromkeys(FIELDS_MANUAL, '')
        fields.update(name='Synthetic support desk', category='Declared category', address='Via Sintetica 1',
                      source='https://example.test/source', contacts='  06 123 / 06 456  ',
                      original_text='<script>source evidence</script>\nexact original')
        return {'fields': fields, 'request_key': str(uuid4())}

    def upload(self, raw=b'name,address\nSynthetic row,Via Test 1\n', content_type='text/csv'):
        """Upload selected synthetic original bytes through the real bounded parser."""
        response = self.client.post(self.api + '/foglio/edizioni', content=raw,
            headers={**self.headers, 'content-type': content_type, 'x-egi-request-key': str(uuid4())})
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def rows(self, receipt):
        """Read exact heads and values for the retained edition."""
        response = self.client.get(self.api + '/foglio/edizioni/' + receipt['edition_id'] + '/righe')
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_metadata_and_reads_do_not_create_workspace(self):
        """Creator/date projection is real and an empty Foglio read has no business writes."""
        before = self.client.get(self.api).json()
        self.assertEqual(before['author']['actor_id'], str(self.actor))
        self.assertTrue(before['created_at'])
        self.assertIsNone(before['pipeline']['state'])
        response = self.client.get(self.api + '/foglio/edizioni')
        self.assertEqual(response.json(), {'editions': []})
        with psycopg.connect(DSN) as db:
            self.assertFalse(db.execute('SELECT 1 FROM editorial.library_workspaces WHERE preparation_id=%s', (self.pid,)).fetchone())
        html = self.client.get('/community/preparazioni').text
        self.assertIn('Creazione nella libreria', html)
        self.assertLess(html.index('preparation-card-list'), html.index('id="preparation-union"'))

    def test_single_replay_conflict_original_and_selected_queue(self):
        """One receipt is retained for retries; all literal fields stay in the selected queue."""
        packet = self.packet()
        first = self.client.post(self.api + '/inserimenti', json=packet, headers=self.headers)
        self.assertEqual(first.status_code, 200, first.text)
        again = self.client.post(self.api + '/inserimenti', json=packet, headers=self.headers)
        self.assertEqual(again.json()['contribution_id'], first.json()['contribution_id'])
        packet['fields']['name'] = 'Changed request'
        self.assertEqual(self.client.post(self.api + '/inserimenti', json=packet, headers=self.headers).status_code, 409)
        queue = self.client.get(self.api + '/inserimenti').json()['items']
        self.assertEqual(len(queue), 1)
        self.assertEqual(queue[0]['fields']['contacts'], '  06 123 / 06 456  ')
        self.assertEqual(queue[0]['fields']['original_text'], '<script>source evidence</script>\nexact original')
        self.assertEqual(queue[0]['state'], 'new')
        html = self.client.get(self.page + '/inserimenti').text
        self.assertIn('&lt;script&gt;source evidence&lt;/script&gt;', html)
        self.assertNotIn('<script>source evidence</script>', html)
        descriptor = self.client.get(self.api).json()
        self.assertEqual(descriptor['pipeline']['pending'], 1)
        foreign_queue = self.client.get('/api/community/preparazioni/96000000-0000-0000-0000-000000000002/inserimenti')
        self.assertEqual(foreign_queue.json()['items'], [])

    def test_tokens_context_and_validation_fail_closed(self):
        """No unbound, cross-origin or malformed submission can mutate a preparation."""
        packet = self.packet()
        self.assertEqual(self.client.post(self.api + '/inserimenti', json=packet).status_code, 403)
        self.assertEqual(self.client.post(self.api + '/inserimenti', json=packet, headers={**self.headers, 'origin': 'https://example.test'}).status_code, 403)
        self.assertEqual(self.client.post(self.api + '/inserimenti?preparation=' + str(uuid4()), json=packet, headers=self.headers).status_code, 422)
        packet['request_key'] = {'bad': 'shape'}
        self.assertEqual(self.client.post(self.api + '/inserimenti', json=packet, headers=self.headers).status_code, 422)
        self.assertEqual(self.client.get(self.api + '/inserimenti').json()['items'], [])
        with psycopg.connect(DSN) as db:
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                db.execute("SELECT editorial.library_intake(%s,'single','{}',%s)", (self.pid, uuid4()))

    def test_archived_preparation_refuses_new_work(self):
        """Archiving remains authoritative even if a form was opened while editable."""
        with psycopg.connect(DSN) as db:
            db.execute("UPDATE editorial.preparation_library SET state='archived' WHERE preparation_id=%s", (self.pid,))
        self.assertEqual(self.client.post(self.api + '/inserimenti', json=self.packet(), headers=self.headers).status_code, 409)
        self.assertEqual(self.client.get(self.api + '/inserimenti').json()['items'], [])

    def test_original_bytes_scoping_and_no_generic_native_identity(self):
        """Foglio originals cannot cross preparation boundaries or confer editorial login."""
        raw = b'name,address\r\n"Synthetic, desk",Via Test 1\r\n'
        receipt = self.upload(raw)
        suffix = '/foglio/edizioni/' + receipt['edition_id'] + '/membri/' + receipt['members'][0]['member_id'] + '/originale'
        self.assertEqual(self.client.get(self.api + suffix).content, raw)
        other = '/api/community/preparazioni/96000000-0000-0000-0000-000000000002'
        self.assertIn(self.client.get(other + suffix).status_code, (403, 404))
        # Also enter an existing second native workspace: its bridge must still refuse A's edition.
        second = self.client.post(other + '/foglio/edizioni', content=b'name,address\nOther synthetic row,Via Other 1\n',
            headers={**self.headers, 'content-type': 'text/csv', 'x-egi-request-key': str(uuid4())})
        self.assertEqual(second.status_code, 201, second.text)
        self.assertEqual(self.client.get(other + suffix).status_code, 403)
        with psycopg.connect(DSN) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.library_intake_context').fetchone()[0], 0)
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                db.execute('SELECT preparation.actor()')

    def test_worksheet_mapping_edits_stale_heads_and_exact_original(self):
        """Mapping and manual cell CAS retain originals and refuse stale concurrent work."""
        receipt = self.upload()
        row = self.rows(receipt)['rows'][0]
        key = str(uuid4())
        change = {'row_id': row['row_id'], 'expected_head': row['head'], 'selected': True}
        response = self.client.post(self.api + '/foglio/righe', json={'changes': [change], 'request_key': key}, headers=self.headers)
        self.assertEqual(response.status_code, 200, response.text)
        selected = self.rows(receipt)
        row = selected['rows'][0]
        body = {'mapping': {'edition_id': receipt['edition_id'], 'index_id': receipt['members'][0]['index_id'], 'fields': {'name': {'column': 0}}},
                'selected_heads': {row['row_id']: row['head']}}
        preview = self.client.post(self.api + '/foglio/mappatura/anteprima', json=body, headers=self.headers)
        self.assertEqual(preview.status_code, 200, preview.text)
        apply = self.client.post(self.api + '/foglio/mappatura', json={**body, 'mapping_version': selected['mapping_version'], 'request_key': str(uuid4())}, headers=self.headers)
        self.assertEqual(apply.status_code, 200, apply.text)
        mapped = self.rows(receipt)['rows'][0]
        self.assertEqual(mapped['cells']['name']['value'], 'Synthetic row')
        response = self.client.post(self.api + '/foglio/righe', json={'changes': [change], 'request_key': str(uuid4())}, headers=self.headers)
        self.assertEqual(response.status_code, 409)

    def test_json_precision_and_upload_receipt_replay(self):
        """The native worksheet projection preserves source decimals beyond JavaScript precision."""
        receipt = self.upload(b'[{"name":"Exact","number":12345678901234567890.123456789}]', 'application/json')
        url = self.api + '/foglio/edizioni/' + receipt['edition_id'] + '/membri/' + receipt['members'][0]['member_id']
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn('12345678901234567890.123456789', response.text)

    def test_foreign_read_and_write_grants(self):
        """A visible foreign read-only preparation does not become an editable intake target."""
        foreign, actor = uuid4(), uuid4()
        with psycopg.connect(DSN) as db:
            db.execute("INSERT INTO governance.actors(actor_id,database_role,display_name) VALUES(%s,%s,'Synthetic foreign owner')", (actor, 'foreign_' + actor.hex))
            db.execute("INSERT INTO editorial.preparation_library(preparation_id,owner_actor_id,title,state,binding_kind,binding_ref) VALUES(%s,%s,'Foreign','working','cm_catalogue',%s)", (foreign, actor, str(foreign)))
        url = '/api/community/preparazioni/' + str(foreign)
        self.assertEqual(self.client.get(url + '/inserimenti').status_code, 404)
        with psycopg.connect(DSN) as db:
            db.execute("INSERT INTO editorial.preparation_library_grants(preparation_id,actor_id,capability,granted_by) VALUES(%s,%s,'read',%s)", (foreign, self.actor, actor))
        # Grant changes invalidate the old epoch; bootstrap a fresh browser session.
        html = self.client.get(self.page + '/inserimento').text
        token = re.search(r'name="egi-local-token" content="([a-f0-9]+)"', html).group(1)
        self.headers['x-egi-local-token'] = token
        self.assertEqual(self.client.get(url + '/inserimenti').status_code, 200)
        response = self.client.post(url + '/inserimenti', json=self.packet(), headers=self.headers)
        self.assertEqual(response.status_code, 403, response.text)

    def test_unprivileged_gateway_and_empty_migration_lifecycle(self):
        """A genuine non-editorial DB login gets only scoped intake, including after revert/redeploy."""
        import subprocess
        from pathlib import Path
        from types import SimpleNamespace
        from fastapi import FastAPI
        from starlette.templating import Jinja2Templates
        from tests.native import Cluster
        from app.backend.api.community.session import LocalSessions
        from app.backend.api.community.preparations import mount
        schema = Path(os.environ['EGI_DATABASE_REPO'])
        cluster = Cluster(55154, 'egi_lane_b_intake_role', repository=schema)
        try:
            sqitch = os.environ['EGI_SQITCH']
            target = 'db:pg:egi_lane_b_intake_role'
            client = str(Path(os.environ['EGI_PG_BIN']) / 'psql')
            for command in ([sqitch, 'revert', '-y', '--to', '139_archived_citations', '--db-client', client, target],
                            [sqitch, 'deploy', '--db-client', client, target],
                            [sqitch, 'verify', '--db-client', client, target]):
                subprocess.run(command, cwd=schema, env=cluster.environment, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=180)
            pid, actor = uuid4(), uuid4()
            owner_dsn = cluster.dsn(getpass.getuser())
            with psycopg.connect(owner_dsn) as db:
                db.execute('CREATE ROLE synthetic_intake LOGIN IN ROLE egi_library_operator')
                db.execute("INSERT INTO governance.actors(actor_id,database_role,display_name) VALUES(%s,'synthetic_intake','Synthetic local operator')", (actor,))
                db.execute("INSERT INTO sources.registry(code,name,source_kind) VALUES('community_r2','Synthetic manual source','community')")
                bootstrap = uuid4()
                db.execute("INSERT INTO editorial.preparation_library(preparation_id,owner_actor_id,title,state,binding_kind,binding_ref) VALUES(%s,%s,'Technical bootstrap','working','cm_catalogue',%s)", (bootstrap, actor, str(bootstrap)))
                self.assertIsNone(db.execute('SELECT created_by FROM editorial.preparation_library WHERE preparation_id=%s', (bootstrap,)).fetchone()[0])
                self.assertFalse(db.execute("SELECT has_function_privilege('synthetic_intake','preparation.read_workspace(uuid)','EXECUTE')").fetchone()[0])
                self.assertFalse(db.execute("SELECT has_table_privilege('synthetic_intake','editorial.library_intake_context','INSERT')").fetchone()[0])
            role_dsn = cluster.dsn('synthetic_intake')
            with psycopg.connect(role_dsn) as db:
                db.execute("SELECT editorial.register_preparation(%s,'Role-owned intake','cm_catalogue',%s,NULL,NULL,'{}',%s)", (pid, str(pid), uuid4()))
            application = FastAPI()
            application.state.resources = SimpleNamespace(templates=Jinja2Templates(directory=Path(__file__).resolve().parents[1] / 'app/frontend/templates'))
            sessions = LocalSessions(lambda: psycopg.connect(role_dsn), actor, testing=True)
            mount(application, sessions)
            with TestClient(application) as client_app:
                html = client_app.get('/community/preparazioni').text
                token = re.search(r'name="egi-local-token" content="([a-f0-9]+)"', html).group(1)
                headers = {'origin': 'http://testserver', 'x-egi-local-token': token}
                response = client_app.post('/api/community/preparazioni/' + str(pid) + '/inserimenti', json=self.packet(), headers=headers)
                self.assertEqual(response.status_code, 200, response.text)
            with psycopg.connect(role_dsn) as db:
                with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                    db.execute('SELECT preparation.actor()')
        finally:
            cluster.close()

    def test_existing_preparation_sheet_reads_members_without_upload(self):
        """Existing catalogue rows remain visible as a sheet even without a native file workspace."""
        root = '96000000-0000-0000-0000-000000000001'
        with psycopg.connect(DSN) as db:
            before = db.execute('SELECT count(*) FROM editorial.library_workspaces WHERE preparation_id=%s', (root,)).fetchone()[0]
        response = self.client.get('/community/preparazioni/' + root + '/foglio?limit=50')
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn('data-preparation-sheet data-total="1"', response.text)
        self.assertIn('Context root', response.text)
        self.assertIn('data-sheet-item="97000000-0000-0000-0000-000000000001"', response.text)
        self.assertIn('File originali, importazione e mappatura', response.text)
        self.assertEqual(self.client.get('/community/preparazioni/' + root + '/foglio?limit=201').status_code, 422)
        missing = self.client.get('/community/preparazioni/' + str(uuid4()) + '/foglio')
        self.assertEqual(missing.status_code, 404)
        with psycopg.connect(DSN) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.library_workspaces WHERE preparation_id=%s', (root,)).fetchone()[0], before)

    def test_complete_sheet_batches_full_authorized_values_without_writes(self):
        """The recovered sheet receives originals, saved work and exact version identities, not summaries."""
        root = '96000000-0000-0000-0000-000000000001'
        url = '/api/community/preparazioni/' + root + '/foglio/dati'
        response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.text)
        data = response.json()
        self.assertEqual(data['total'], 1)
        self.assertEqual(data['preparation_id'], root)
        self.assertEqual(len(data['rows']), 1)
        row = data['rows'][0]
        self.assertEqual(row['cells']['Lavoro · name'], 'Context root')
        self.assertIn('Originale · name', row['cells'])
        self.assertIn('Riferimento · item_version_id', row['cells'])
        self.assertTrue(all(isinstance(value, str) for value in row['cells'].values()))
        self.assertEqual(self.client.get(url + '?limit=101').status_code, 422)
        self.assertEqual(self.client.get('/api/community/preparazioni/' + str(uuid4()) + '/foglio/dati').status_code, 404)
        with psycopg.connect(DSN) as db:
            self.assertFalse(db.execute('SELECT 1 FROM editorial.library_workspaces WHERE preparation_id=%s', (root,)).fetchone())
