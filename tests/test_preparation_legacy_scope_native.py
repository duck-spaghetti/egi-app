"""Verify the actual local composition and legacy boundary on a dedicated B fixture."""
import os
import re
import tempfile
from pathlib import Path
import unittest
from uuid import uuid4

from fastapi.testclient import TestClient
import psycopg
from psycopg.types.json import Jsonb

from app.backend.api.community.decisions import baseline
from app.backend.api.community.local import build
from app.backend.config import Configuration, profile

DSN = os.getenv('EGI_LIBRARY_CONTEXT_TEST_DSN')
PID = '96000000-0000-0000-0000-000000000001'
ARCHIVE = '96000000-0000-0000-0000-000000000003'


@unittest.skipUnless(DSN, 'requires the owned single-aggregate lane-B context fixture')
class LegacyScopeNativeTests(unittest.TestCase):
    """Use production build, actual middleware and real legacy/native writers."""

    def setUp(self):
        """Refuse ordinary targets before constructing the explicitly configured local app."""
        with psycopg.connect(DSN) as db:
            name, socket, port = db.execute("SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
            self.assertEqual(name, 'egi_lane_b_context')
            self.assertTrue(socket.startswith('/private/tmp/egi-resource-'))
            self.assertEqual(port, '55124')
        temporary = tempfile.TemporaryDirectory(prefix='egi_lane_b_app_')
        self.addCleanup(temporary.cleanup)
        base = Path(temporary.name)
        configuration = Configuration(profile(), canonical=True, error_dir=base/'errors', rate_file=base/'rate.lock',
            cycle_root=base/'cycleways', map3d_root=base/'map3d')
        self.diagnostics = base/'errors'
        self.app = build(testing=True, configuration=configuration)
        self.client = TestClient(self.app)
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def headers(self):
        """Read the actual local page's automatic token, without a test-only bootstrap."""
        response = self.client.get('/community')
        self.assertEqual(response.status_code, 200, response.text)
        token = re.search(r'name="egi-local-token" content="([a-f0-9]+)"', response.text).group(1)
        return {'origin': 'http://testserver', 'X-EGI-Local-Token': token}

    def test_scoped_legacy_reads_and_byte_exact_source(self):
        """Legacy readers see only the selected complete aggregate and its retained bytes."""
        self.headers()
        catalogue = self.client.get('/api/catalogue')
        self.assertEqual(catalogue.status_code, 200, catalogue.text)
        self.assertEqual([row['id'] for row in catalogue.json()['rows']], ['context-root'])
        response = self.client.get('/api/queue')
        self.assertEqual(response.status_code, 200, [p.read_text() for p in self.diagnostics.glob('*.json')])
        source = self.client.get('/api/source-original', params={'id': 'capture'})
        self.assertEqual(source.status_code, 200)
        self.assertEqual(source.content, b'retained bytes')
        self.assertEqual(self.client.get('/api/source-original', params={'id': 'capture', 'archive': 'context-archive'}).status_code, 404)
        self.assertEqual(self.client.get('/api/queue/dependencies', params={'revision': str(uuid4())}).status_code, 404)
        invalid = self.client.get('/api/catalogue', params={'preparation': 'invalid'})
        self.assertEqual(invalid.status_code, 422)
        self.assertNotIn('context-root', invalid.text)

    def test_legacy_write_uses_verified_session_and_blocks_old_publish(self):
        """Old direct mutation routes cannot bypass token, scope or publication authority."""
        headers = self.headers()
        with psycopg.connect(DSN) as db:
            original, version = db.execute('SELECT c.original,h.version FROM editorial.catalogue_cards c JOIN editorial.catalogue_heads h USING(source_key)').fetchone()
            published = db.execute('SELECT count(*) FROM governance.published_heads').fetchone()[0]
        edits = baseline(original)
        edits['name'] = 'Legacy scoped edit'
        data = {'service_id': 'context-root', 'expected_version': version, 'edits': edits,
                'review': 'Da verificare', 'decisions': {}, 'request_key': str(uuid4())}
        self.assertEqual(self.client.post('/api/queue/draft', json=data).status_code, 403)
        saved = self.client.post('/api/queue/draft', json=data, headers=headers)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(self.client.post('/api/queue/draft', json=data, headers=headers).json(), saved.json())
        self.assertEqual(self.client.post('/api/queue/draft', json={**data, 'request_key': str(uuid4())}, headers=headers).status_code, 409)
        refused = self.client.post('/api/queue/publish', json={}, headers=headers)
        self.assertEqual(refused.status_code, 503)
        self.assertEqual(refused.json()['error'], 'publication_unavailable')
        with psycopg.connect(DSN) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM governance.published_heads').fetchone()[0], published)

    def test_foreign_explicit_context_archive_and_derived_do_not_fall_back(self):
        """Unsupported adapters do not return Rome or let a derived item edit its parent."""
        headers = self.headers()
        missing = self.client.get('/api/catalogue', params={'preparation': str(uuid4())})
        self.assertEqual(missing.status_code, 404)
        self.assertNotIn('context-root', missing.text)
        with psycopg.connect(DSN) as db:
            derived = db.execute("SELECT preparation_id FROM editorial.preparation_library WHERE title='Context derived'").fetchone()[0]
            before = db.execute("SELECT revision_id FROM editorial.catalogue_heads WHERE source_key='context-root'").fetchone()[0]
        refused = self.client.post('/api/queue/draft', params={'preparation': str(derived)}, json={}, headers=headers)
        self.assertEqual(refused.status_code, 409)
        with psycopg.connect(DSN) as db:
            self.assertEqual(db.execute("SELECT revision_id FROM editorial.catalogue_heads WHERE source_key='context-root'").fetchone()[0], before)
        readonly = self.client.post('/api/queue/draft', params={'preparation': ARCHIVE}, json={}, headers=headers)
        self.assertEqual(readonly.status_code, 409)
        page = self.client.get('/community/catalogo', params={'preparation': ARCHIVE}, follow_redirects=False)
        self.assertEqual(page.status_code, 303)
        self.assertEqual(page.headers['location'], '/community/preparazioni/' + ARCHIVE)

    def test_selected_new_run_never_reuses_old_operational_queue(self):
        """Changing the active namespace makes the limited legacy adapter unavailable."""
        self.headers()
        with psycopg.connect(DSN) as db:
            db.execute("INSERT INTO editorial.catalogue_archives VALUES('other-review','fixture','{}',DEFAULT) ON CONFLICT DO NOTHING")
            db.execute("INSERT INTO editorial.catalogue_findings VALUES('other-review','other','fixture','context-root',%s) ON CONFLICT DO NOTHING",
                (Jsonb({'title': 'Other reviewer fixture', 'options': [], 'decision': {'action': 'pending'}}),))
            metadata = db.execute('SELECT editorial.preparation_descriptor(%s)', (PID,)).fetchone()[0]['metadata_revision']
            db.execute('SELECT editorial.activate_preparation_run(%s,%s,%s,%s,%s)', (PID, 'other-review', 'other', metadata, uuid4()))
        try:
            response = self.client.get('/api/queue')
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()['error'], 'context_unavailable')
        finally:
            with psycopg.connect(DSN) as db:
                metadata = db.execute('SELECT editorial.preparation_descriptor(%s)', (PID,)).fetchone()[0]['metadata_revision']
                db.execute('SELECT editorial.activate_preparation_run(%s,%s,%s,%s,%s)',
                    (PID, 'reviewer-tools-pilot/runtime', 'reviewer-tools-pilot', metadata, uuid4()))

    def test_geography_namespace_uses_the_same_session_boundary(self):
        """The reserved real-A namespace stays protected even before its provider mounts."""
        path = '/api/community/geography/v1/' + PID + '/97000000-0000-0000-0000-000000000001'
        response = self.client.get(path)
        self.assertEqual(response.status_code, 401)
        self.assertNotIn('set-cookie', response.headers)
        self.headers()
        mismatch = self.client.get(path, params={'preparation': str(uuid4())})
        self.assertEqual(mismatch.status_code, 422)
        self.assertEqual(mismatch.json()['error'], 'invalid_context')
        self.assertEqual(self.client.post(path, json={}).status_code, 403)

    def test_geography_index_is_scoped_and_never_uses_the_old_registry(self):
        """Working root/derived indexes read their own bounded members without a lookup."""
        from unittest.mock import patch
        self.headers()
        with psycopg.connect(DSN) as db:
            derived = db.execute("SELECT preparation_id FROM editorial.preparation_library WHERE title='Context derived'").fetchone()[0]
        with patch('app.backend.api.community.publication.registry_position', side_effect=AssertionError('unexpected registry lookup')):
            for selected in (PID, str(derived)):
                response = self.client.get('/community/geocoding', params={'preparation':selected})
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIn('Geografia della preparazione', response.text)
                self.assertIn('/community/preparazioni/'+selected+'?item=', response.text)
                self.assertNotIn('Esamina la posizione', response.text)
            self.assertEqual(self.client.get('/community/geocoding', params={'cerca':str(uuid4())}).status_code, 422)
            self.assertEqual(self.client.get('/community/geocoding', params={'limit':201}).status_code, 422)

    def test_organization_index_cannot_fall_back_from_an_empty_preparation(self):
        """Scoped organization summaries retain exact item destinations and honest empty pages."""
        self.headers()
        selected = self.client.get('/community/organizzazioni', params={'preparation':PID})
        self.assertEqual(selected.status_code, 200, selected.text)
        self.assertIn('Fixture organization', selected.text)
        self.assertIn('/community/preparazioni/'+PID+'?item=', selected.text)
        empty = self.client.get('/community/organizzazioni', params={'preparation':'96000000-0000-0000-0000-000000000002'})
        self.assertEqual(empty.status_code, 200, empty.text)
        self.assertNotIn('Fixture organization', empty.text)
        self.assertNotIn('context-root', empty.text)

    def test_namespace_rechecked_inside_the_consuming_transaction(self):
        """A reviewer activation serializes with the consuming scope, then closes the old adapter."""
        from concurrent.futures import ThreadPoolExecutor
        from time import monotonic, sleep
        from unittest.mock import patch
        from app.backend.api.community.catalogue import archive as original
        self.headers()
        switched = False
        blocked = False
        future = None
        with psycopg.connect(DSN) as db:
            db.execute("INSERT INTO editorial.catalogue_archives VALUES('racing-review','fixture','{}',DEFAULT) ON CONFLICT DO NOTHING")
            db.execute("INSERT INTO editorial.catalogue_findings VALUES('racing-review','racing','fixture','context-root',%s) ON CONFLICT DO NOTHING",
                (Jsonb({'title': 'Other reviewer fixture', 'options': [], 'decision': {'action': 'pending'}}),))

        def activate():
            """Attempt the real writer in another connection with a bounded wait."""
            with psycopg.connect(DSN, application_name='egi_lane_b_run_race') as separate:
                separate.execute("SET lock_timeout='5s'")
                metadata = separate.execute('SELECT editorial.preparation_descriptor(%s)', (PID,)).fetchone()[0]['metadata_revision']
                separate.execute('SELECT editorial.activate_preparation_run(%s,%s,%s,%s,%s)',
                    (PID, 'racing-review', 'racing', metadata, uuid4()))

        with ThreadPoolExecutor(max_workers=1) as pool:
            def changed(db, key):
                """Observe the writer waiting instead of deadlocking the test on its commit."""
                nonlocal switched, blocked, future
                value = original(db, key)
                if not switched:
                    switched = True
                    future = pool.submit(activate)
                    deadline = monotonic() + 2
                    while monotonic() < deadline:
                        with psycopg.connect(DSN) as observer:
                            blocked = observer.execute("SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='egi_lane_b_run_race' AND wait_event_type='Lock')").fetchone()[0]
                        if blocked:
                            break
                        sleep(0.01)
                return value

            try:
                with patch('app.backend.api.community.catalogue.archive', changed):
                    response = self.client.get('/api/queue')
                self.assertTrue(switched)
                self.assertTrue(blocked)
                self.assertEqual(response.status_code, 200, [p.read_text() for p in self.diagnostics.glob('*.json')])
                future.result(timeout=7)
                following = self.client.get('/api/queue')
                self.assertEqual(following.status_code, 503)
                self.assertNotIn('context-finding', following.text)
            finally:
                if future is not None:
                    future.result(timeout=7)
                with psycopg.connect(DSN) as db:
                    metadata = db.execute('SELECT editorial.preparation_descriptor(%s)', (PID,)).fetchone()[0]['metadata_revision']
                    db.execute('SELECT editorial.activate_preparation_run(%s,%s,%s,%s,%s)',
                        (PID, 'reviewer-tools-pilot/runtime', 'reviewer-tools-pilot', metadata, uuid4()))
