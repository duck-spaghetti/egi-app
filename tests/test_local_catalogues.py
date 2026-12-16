"""Exercise the explicit local display mount without database or upstream writes."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from app.backend.config import Configuration, profile
from app.backend.main import create_app
from app.backend.api.preview.local_catalogues import LocalCatalogues, LocalAddressCatalogue
from app.backend.http import Failure
from app.backend.api.preview.subjects import StaticSubjectSource
from app.backend.api.preview.exceptions import PreviewError


class LocalCatalogueTests(unittest.TestCase):
    """Prove default isolation, exact selection and retained unplaced rows."""
    def setUp(self):
        """Compose one private in-process fixture with no DB source."""
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'projection.json'
        self.document = {'status': 'unreviewed_operator_export', 'source_exports': {},
                         'counts': {'display_cards': 2}, 'categories': [{'id': 9}],
                         'taxonomy': {'needs': []}, 'rows': [
                             {'id': 'trial:a', 'place': {'geometry': None}, 'preview_places': [{'key': 'observed'}]},
                             {'id': 'trial:missing', 'place': {'geometry': None}, 'preview_places': []}]}
        self.path.write_text(json.dumps(self.document))
        self.mount = LocalCatalogues(self.path)
        self.cfg = Configuration(policy=profile(), error_dir=Path(self.temp.name) / 'errors')

    def client(self, mounted=True):
        """Use the production composition seam; never override request functions."""
        overrides = {'source': StaticSubjectSource([])}
        if mounted:
            overrides['preview'] = self.mount
        client = TestClient(create_app(self.cfg, overrides))
        return self.enterContext(client)

    def test_complete_display_and_explicit_selector(self):
        """Default local selection includes missing geometry without assigning it."""
        client = self.client()
        response = client.get('/api/preview/services?limit=5000')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), self.document['rows'])
        self.assertEqual(response.headers['Cache-Control'], 'no-store')
        self.assertEqual(client.get('/api/preview/services', headers={'X-EGI-Local-Catalogue': '/tmp/path'}).status_code, 422)
        self.assertIn('id="local-catalogue"', client.get('/map').text)

    def test_unmounted_header_cannot_enable_local_catalogues(self):
        """An ordinary app ignores the local header and never loads an export."""
        client = self.client(False)
        self.assertEqual(client.get('/api/preview/services', headers={'X-EGI-Local-Catalogue': 'provisional'}).json(), [])
        self.assertNotIn('id="local-catalogue"', client.get('/map').text)
        self.assertEqual(client.get('/api/public/services').status_code, 404)

    def test_selection_has_no_fallback_or_cross_selection(self):
        """Legacy failure does not substitute provisional data or mutate either input."""
        client = self.client()
        with patch('app.backend.api.preview.local_catalogues.SelectedCatalogue.read', return_value=[{'id': 'legacy'}]) as read:
            self.assertEqual(client.get('/api/preview/services?language=ar', headers={'X-EGI-Local-Catalogue': 'legacy'}).json(), [{'id': 'legacy'}])
            read.assert_called_once_with('services', area_id=1, language='ar', limit=2000)
        with patch('app.backend.api.preview.local_catalogues.SelectedCatalogue.read', side_effect=PreviewError(503)):
            self.assertEqual(client.get('/api/preview/services', headers={'X-EGI-Local-Catalogue': 'legacy'}).status_code, 503)
        self.assertEqual(client.get('/api/preview/services').json(), self.document['rows'])
        self.assertEqual(self.mount.document, self.document)

    def test_fixed_get_reader_rejects_redirects_and_unknown_paths(self):
        """The local reader cannot proxy arbitrary input URLs, redirects or writes."""
        selected = self.mount.select('legacy')
        with self.assertRaises(PreviewError):
            selected.read('http://external/path')
        with patch('app.backend.api.preview.local_catalogues.http.client.HTTPConnection') as factory:
            connection = factory.return_value
            connection.getresponse.return_value.status = 302
            with self.assertRaises(PreviewError):
                selected.read('services', language='it')
            factory.assert_called_once_with('127.0.0.1', 4348, timeout=15)
            self.assertEqual(connection.request.call_args.args[0], 'GET')
            connection.close.assert_called_once()

    def test_lazy_detail_is_exact_and_default_list_remains_light(self):
        """Complete typed occurrences use one configured row ID; legacy/unknown IDs never fall back."""
        self.document['rows'][0]['preview_members'] = [{'entry_key':'source-entry','source':'source','title':'Source name','source_url':'http://127.0.0.1:4396','facts':[{'occurrence_id':'claim','evidence':['original']}],'contexts':[]}]
        self.path.write_text(json.dumps(self.document))
        self.mount = LocalCatalogues(self.path)
        client = self.client()
        rows = client.get('/api/preview/services').json()
        self.assertTrue(rows[0]['preview_detail_available'])
        self.assertNotIn('facts', rows[0]['preview_members'][0])
        full = client.get('/api/preview/services?limit=1', headers={'X-EGI-Local-Catalogue':'provisional','X-EGI-Local-Entry':'trial:a'})
        self.assertEqual(full.status_code,200)
        self.assertEqual(full.json()[0]['preview_members'][0]['facts'][0]['occurrence_id'],'claim')
        self.assertEqual(full.json()[0]['preview_view_digest'],self.mount.view_digest)
        self.assertEqual(full.headers['Cache-Control'],'no-store')
        for key, entry in [('provisional','unknown'),('legacy','trial:a')]:
            self.assertEqual(client.get('/api/preview/services',headers={'X-EGI-Local-Catalogue':key,'X-EGI-Local-Entry':entry}).status_code,404)
        self.assertEqual(self.mount.document,self.document)

    def test_foreign_request_denied(self):
        """TrustedHost alone cannot grant remote clients access to this local mount."""
        with TestClient(create_app(self.cfg, {'source': StaticSubjectSource([]), 'preview': self.mount}), client=('192.0.2.3', 50123)) as client:
            self.assertEqual(client.get('/api/preview/services').status_code, 403)


class UnitCatalogueTests(unittest.TestCase):
    """Verify partitioned source-unit assessment, shared inputs and failure isolation."""
    def setUp(self):
        """Reuse the accepted isolated baseline setup without repeating its test suite."""
        LocalCatalogueTests.setUp(self)

    def client(self):
        """Compose the same in-process no-DB fixture with the selected private mount."""
        return LocalCatalogueTests.client(self)

    def mount_units(self, document=None):
        """Mount the same trusted fixture behind two exact local keys."""
        path = Path(self.temp.name) / 'units.json'
        self.units = document or {
            'status': 'unreviewed_operator_export', 'source_exports': {'report': {'sha256': 'report'}},
            'counts': {'display_cards': 2, 'native_units': 2}, 'categories': [], 'taxonomy': {},
            'assessment': {'completed': True, 'normative_validation_run': True, 'validation_errors': 0,
                           'native_units': 2, 'ready_units': 1, 'problem_units': 1},
            'rows': [{'id': key, 'preview_unit': {'native_key': key, 'element_ids': ['owner'], 'roles': ['organization']}, 'source_values': {'full_refs': ['original']},
                      'preview_members': [], 'preview_related_members': [{'facts': ['retained']}],
                      'preview_readiness': {'ready': ready, 'problem_count': 0 if ready else 1,
                                            'problems': [{'value_ids': ['claim']}],
                                            'field_coverage': ['retained'], 'export_objects': ['object']}}
                     for key, ready in [('ready-unit', True), ('problem-unit', False)]]}
        path.write_text(json.dumps(self.units))
        self.mount = LocalCatalogues(self.path, private_views={
            key: {'path': path, 'label': key, 'kind': 'source_units', 'partition': partition}
            for key, partition in [('ready', 'ready'), ('problems', 'problem')]})

    def test_partition_exact_detail_and_shared_document(self):
        """Each unit appears once; lazy detail cannot cross a view and inputs are shared."""
        self.mount_units()
        self.assertIs(self.mount.views['ready']['document'], self.mount.views['problems']['document'])
        client = self.client()
        for key, identity in [('ready', 'ready-unit'), ('problems', 'problem-unit')]:
            headers = {'X-EGI-Local-Catalogue': key}
            response = client.get('/api/preview/services', headers=headers)
            self.assertEqual(response.headers['Cache-Control'], 'no-store')
            rows = response.json()
            self.assertEqual([row['id'] for row in rows], [identity])
            self.assertNotIn('problems', rows[0]['preview_readiness'])
            self.assertNotIn('element_ids', rows[0]['preview_unit'])
            self.assertNotIn('source_values', rows[0])
            self.assertEqual(rows[0]['preview_related_members'], [])
            headers['X-EGI-Local-Entry'] = identity
            detail = client.get('/api/preview/services', headers=headers).json()[0]
            self.assertEqual(detail['preview_readiness']['problems'][0]['value_ids'], ['claim'])
            self.assertEqual(detail['preview_unit']['element_ids'], ['owner'])
            self.assertEqual(detail['source_values']['full_refs'], ['original'])
            self.assertEqual(detail['preview_related_members'][0]['facts'], ['retained'])
            headers['X-EGI-Local-Entry'] = 'problem-unit' if key == 'ready' else 'ready-unit'
            self.assertEqual(client.get('/api/preview/services', headers=headers).status_code, 404)
        self.assertEqual(self.mount.views['ready']['document'], self.units)

    def test_zero_ready_is_completed_not_unavailable(self):
        """A genuine zero partition retains assessment counts and never falls back to baseline."""
        self.mount_units()
        document = self.units
        document['rows'][0]['preview_readiness']['ready'] = False
        document['assessment'].update(ready_units=0, problem_units=2)
        self.mount_units(document)
        client = self.client()
        self.assertEqual(client.get('/api/preview/services', headers={'X-EGI-Local-Catalogue': 'ready'}).json(), [])
        self.assertTrue(self.mount.views['ready']['metadata']['available'])
        self.assertEqual(self.mount.views['ready']['metadata']['counts']['display_cards'], 0)
        self.assertEqual(len(client.get('/api/preview/services').json()), 2)

    def test_failed_or_mismatched_assessment_keeps_other_views_usable(self):
        """Invalid assessment never becomes empty ready, and cannot disable accepted baseline."""
        for mutation in [lambda d: d['assessment'].update(completed=False),
                         lambda d: d['assessment'].update(ready_units=0),
                         lambda d: d['rows'].append(d['rows'][0])]:
            self.mount_units()
            document = self.units
            mutation(document)
            self.mount_units(document)
            self.assertFalse(self.mount.views['ready']['metadata']['available'])
            client = self.client()
            self.assertEqual(client.get('/api/preview/services', headers={'X-EGI-Local-Catalogue': 'ready'}).status_code, 503)
            self.assertEqual(client.get('/api/preview/services').json(), self.document['rows'])



class LocalAddressCatalogueTests(unittest.TestCase):
    """Verify the fixed existing read-only POST interface and failure containment."""
    def test_fixed_post_operations_and_exact_payload(self):
        """The three read calls preserve the existing DTOs and reject other operations."""
        provider = LocalAddressCatalogue()
        for method, operation in [('suggest', 'suggest'), ('address', 'address'), ('map_point', 'map-point')]:
            with self.subTest(operation=operation), patch('app.backend.api.preview.local_catalogues.http.client.HTTPConnection') as factory:
                connection = factory.return_value
                connection.getresponse.return_value.status = 200
                connection.getresponse.return_value.read.return_value = b'{"input_revision":"3","items":[]}'
                values = ({'query': 'Via del Buon Consiglio', 'input_revision': '3'} if method == 'suggest' else
                          {'street_id':'910709', 'snapshot_id':'c95f1de1-e34e-4abb-80d0-f27da650c704', 'civic':'19', 'input_revision':'3', 'allow_approximate_coordinates':False})
                self.assertEqual(getattr(provider, method)(**values)['input_revision'], '3')
                factory.assert_called_once_with('127.0.0.1', 4348, timeout=15)
                args = connection.request.call_args
                self.assertEqual(args.args, ('POST', '/api/address-catalog/v1/' + operation))
                self.assertEqual(json.loads(args.kwargs['body']), values)
                connection.close.assert_called_once()
        with self.assertRaises(Failure):
            provider._read('http://external/path', {})
        with self.assertRaises(Failure):
            provider.suggest(query='x' * 17000)

    def test_redirect_unavailable_and_snapshot_errors(self):
        """No redirect, remote body leak or silent fallback occurs on failure."""
        for status, expected in [(302,503),(503,503),(409,409),(422,422)]:
            with self.subTest(status=status), patch('app.backend.api.preview.local_catalogues.http.client.HTTPConnection') as factory:
                factory.return_value.getresponse.return_value.status = status
                with self.assertRaises(Failure) as raised:
                    LocalAddressCatalogue().suggest(query='private text')
                self.assertEqual(raised.exception.status, expected)
        with patch('app.backend.api.preview.local_catalogues.http.client.HTTPConnection') as factory:
            factory.return_value.request.side_effect = OSError('private transport error')
            with self.assertRaises(Failure) as raised:
                LocalAddressCatalogue().suggest(query='private text')
            self.assertEqual(raised.exception.code, 'catalogue_unavailable')

    def test_existing_route_validates_payload_before_bridge(self):
        """Unknown keys/coercion are rejected by the existing API, without upstream access."""
        with tempfile.TemporaryDirectory() as directory:
            cfg = Configuration(policy=profile(), error_dir=Path(directory) / 'errors')
            provider = LocalAddressCatalogue()
            with TestClient(create_app(cfg, {'source': StaticSubjectSource([]), 'address_catalog': provider})) as client:
                with patch.object(provider, 'suggest', return_value={'items': []}) as reader:
                    self.assertEqual(client.post('/api/address-catalog/v1/suggest', json={'query':'Via Roma','unknown':'x'}).status_code,422)
                    reader.assert_not_called()
                    self.assertEqual(client.post('/api/address-catalog/v1/suggest', json={'query':'Via Roma','input_revision':'r1'}).status_code,200)
                    self.assertEqual(reader.call_args.kwargs['input_revision'], 'r1')
                self.assertEqual(client.get('/api/preview/services').json(), [])
