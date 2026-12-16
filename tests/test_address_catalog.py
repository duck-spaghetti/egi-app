"""Verify the anonymous catalogue boundary, strict input and safe failure envelopes."""
from dataclasses import replace
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from app.backend.config import Configuration, profile
from app.backend.http import Failure
from app.backend.main import create_app
from app.backend.address_catalog import AddressCatalog

SNAPSHOT = '12345678-1234-1234-1234-123456789012'


class Catalogue:
    """Record validated parameters without implementing search logic in the HTTP test."""

    def __init__(self):
        """Own per-test calls and optional controlled failures."""
        self.calls = []
        self.error = None

    def suggest(self, **values):
        """Echo original input for the request revision and privacy assertions."""
        self.calls.append(values)
        if self.error:
            raise self.error
        return {'schema_version': 1, 'original': values['query'], 'suggestions': [],
                'input_revision': values['input_revision']}

    def address(self, **values):
        """Record pinned civic composition using the same public seam."""
        self.calls.append(values)
        return {'schema_version': 1, 'membership': 'free', 'point_kind': 'absent'}

    def map_point(self, **values):
        """Record validated projection requests without a second implementation of SQL."""
        self.calls.append(values)
        if self.error:
            raise self.error
        return {'schema_version': 1, 'point': None, 'map_point': None, 'point_kind': 'absent'}


class CatalogueHttpTests(unittest.TestCase):
    """Exercise the installed app router without moderation credentials or network."""

    def setUp(self):
        """Create an isolated app lifecycle with private temporary diagnostics."""
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.catalogue = Catalogue()
        cfg = replace(Configuration(profile()), error_dir=Path(self.temporary.name))
        self.client = TestClient(create_app(cfg, overrides={'address_catalog': self.catalogue}))
        self.client.__enter__()
        self.addCleanup(self.client.__exit__, None, None, None)

    def test_anonymous_original_defaults_and_civic(self):
        """Preserve whitespace/case, default estimates off and allow a free civic."""
        response = self.client.post('/api/address-catalog/v1/suggest', json={'query': '  Ostiénse ', 'input_revision': 'r7'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['original'], '  Ostiénse ')
        self.assertFalse(self.catalogue.calls[-1]['allow_approximate_coordinates'])
        self.assertEqual(response.headers['cache-control'], 'no-store')
        response = self.client.post('/api/address-catalog/v1/address', json={
            'street_id': '123', 'snapshot_id': SNAPSHOT, 'civic': '99999 Z'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['point_kind'], 'absent')
        self.assertEqual(self.catalogue.calls[-1]['civic'], '99999 Z')

    def test_map_projection_boundary_and_stale_selection(self):
        """The new read shares strict validation, safe stale errors and default-disabled approximation."""
        payload = {'street_id': '1', 'snapshot_id': SNAPSHOT, 'civic': '12/A', 'input_revision': 'r3'}
        response = self.client.post('/api/address-catalog/v1/map-point', json=payload)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers['cache-control'], 'no-store')
        self.assertIsNone(response.json()['map_point'])
        self.assertFalse(self.catalogue.calls[-1]['allow_approximate_coordinates'])
        self.assertEqual(self.catalogue.calls[-1]['input_revision'], 'r3')
        self.assertEqual(self.client.post('/api/address-catalog/v1/map-point',
                                         json={**payload, 'crs': 4326}).status_code, 422)
        self.catalogue.error = Failure(409, 'snapshot_changed')
        response = self.client.post('/api/address-catalog/v1/map-point', json=payload)
        self.assertEqual(response.status_code, 409)
        self.assertNotIn('12/A', response.text)

    def test_strict_closed_bounded_json(self):
        """Reject coercion, duplicate keys, URL input, invalid UTF-8 and excess size."""
        invalid = [{'query': 12}, {'query': 'x', 'allow_approximate_coordinates': 1},
                   {'query': 'x', 'street_id': 123}, {'query': 'x', 'unexpected': 'sensitive'},
                   {'query': 'x'*201}, {'query': '\x00'}, {'query': 'x', 'snapshot_id': 12}]
        for body in invalid:
            with self.subTest(body=body):
                response = self.client.post('/api/address-catalog/v1/suggest', json=body)
                self.assertEqual(response.status_code, 422)
                self.assertEqual(set(response.json()), {'schema_version', 'code', 'request_id'})
        for raw in [b'{"query":"one","query":"two"}', b'{"query":NaN}', b'{"query":"\\ud800"}', b'\xff', b'[]', b'{']:
            self.assertEqual(self.client.post('/api/address-catalog/v1/suggest', content=raw,
                headers={'content-type': 'application/json'}).status_code, 422)
        self.assertEqual(self.client.post('/api/address-catalog/v1/suggest?query=private', json={'query':'via'}).status_code, 422)
        self.assertEqual(self.client.post('/api/address-catalog/v1/suggest', content=b' '*16385,
            headers={'content-type':'application/json'}).status_code, 413)
        self.assertEqual(self.client.post('/api/address-catalog/v1/suggest', content=iter([b' '*8192,b' '*8193]),
            headers={'content-type':'application/json'}).status_code, 413)
        self.assertEqual(self.catalogue.calls, [])

    def test_safe_errors_and_absence(self):
        """Keep failures free of query/SQL content, and keep auth on Geocoder routes."""
        import psycopg
        for error, status in [(psycopg.errors.SyntaxError('sensitive SQL/address'),500),(Failure(409, 'snapshot_changed'),409), (RuntimeError('sensitive SQL/address'),500)]:
            self.catalogue.error = error
            response = self.client.post('/api/address-catalog/v1/suggest', json={'query':'secret address'})
            self.assertEqual(response.status_code, status)
            self.assertNotIn('secret', response.text)
            self.assertNotIn('sensitive', response.text)
        self.client.app.state.resources.address_catalog = None
        self.assertEqual(self.client.post('/api/address-catalog/v1/suggest', json={'query':'via'}).status_code,503)
        retained = ''.join(path.read_text() for path in Path(self.temporary.name).glob('*.json'))
        self.assertNotIn('secret', retained)
        self.assertNotIn('sensitive', retained)

    def test_required_selection(self):
        """Require both selected identity fields for direct address composition."""
        for body in [{'street_id':'1'}, {'snapshot_id': SNAPSHOT}, {'street_id':'1','snapshot_id':None}]:
            self.assertEqual(self.client.post('/api/address-catalog/v1/address', json=body).status_code,422)


class CatalogueDatabaseErrors(unittest.TestCase):
    """Check failures at the actual connection boundary are never serialized verbatim."""

    def test_connection_error(self):
        """Translate unavailable DB configuration to a safe service response."""
        import psycopg
        with patch('app.backend.address_catalog.psycopg.connect', side_effect=psycopg.OperationalError('private dsn')):
            with self.assertRaises(Failure) as raised:
                AddressCatalog('private dsn').suggest('private query')
        self.assertEqual((raised.exception.status, raised.exception.code), (503,'catalogue_unavailable'))

    def test_domain_and_unexpected_database_faults(self):
        """Keep stale/domain failures separate from unexpected SQL programming errors."""
        import psycopg
        for exception, status in [(psycopg.errors.SerializationFailure,409),
                                  (psycopg.errors.ObjectNotInPrerequisiteState,503),
                                  (psycopg.errors.NoDataFound,404),
                                  (psycopg.errors.InvalidParameterValue,422)]:
            with patch('app.backend.address_catalog.psycopg.connect',side_effect=exception('private SQL')):
                with self.assertRaises(Failure) as raised:
                    AddressCatalog('private').suggest('private')
            self.assertEqual(raised.exception.status,status)
        with patch('app.backend.address_catalog.psycopg.connect',side_effect=psycopg.errors.SyntaxError('private SQL')):
            with self.assertRaises(psycopg.errors.SyntaxError):
                AddressCatalog('private').suggest('private')
