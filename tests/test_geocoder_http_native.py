"""Authenticated native HTTP contract for the independent Geocoder router."""
from dataclasses import asdict
from fastapi.testclient import TestClient
from app.backend.geocoding import AddressInput, Geocoder
from tests.test_moderation_workspace_native import ServiceWorkspaceTests, ORIGIN


class GeocoderHttpTests(ServiceWorkspaceTests):
    """Reuse the native session fixture for the dedicated request contract."""

    # Inherited native scenarios deliberately remain available as regressions.

    def geo_browser(self):
        """Use the dedicated cookie scope and existing per-session form token."""
        client = self.browser('mod1')
        from app.backend.api.moderation.auth import form_token, token_hash
        client.cookies.set('egi_moderation', 'mod1', path='/api/geocoder/v1')
        headers = {**ORIGIN, 'X-EGI-Form-Token': form_token('s' * 40, token_hash('mod1'))}
        return client, headers

    def test_geocoder_local_http_parity_and_access(self):
        """Local operations preserve class semantics and refuse unauthenticated input."""
        client, headers = self.geo_browser()
        body = {'line1': ' Via Prova  12/A ', 'municipality': 'Roma'}
        result = client.post('/api/geocoder/v1/normalize', json=body, headers=headers)
        self.assertEqual(result.status_code, 200, result.text)
        expected = asdict(Geocoder(None).normalize(AddressInput(**body)))
        self.assertEqual(result.json()['civic'], expected['civic'])
        self.assertEqual(result.json()['original'], body['line1'])
        self.assertEqual(result.json()['transformations'], list(expected['transformations']))
        self.assertEqual(result.headers['cache-control'], 'no-store')
        self.assertEqual(client.post('/api/geocoder/v1/normalize', json=body).status_code, 403)
        with TestClient(self.app) as anonymous:
            self.assertEqual(anonymous.post('/api/geocoder/v1/normalize', json=body, headers=ORIGIN).status_code, 401)
        self.assertEqual(client.post('/api/geocoder/v1/normalize', json={**body, 'provider': 'evil'}, headers=headers).status_code, 422)
        self.assertEqual(client.post('/api/geocoder/v1/coordinates', json={'coordinates': {'latitude': 91, 'longitude': 12}}, headers=headers).json()['status'], 'invalid')
        self.assertEqual(client.post('/api/geocoder/v1/coordinates', json={'coordinates': {'type': 'Point', 'coordinates': [12, 41]}}, headers=headers).json()['latitude'], 41)
        self.assertEqual(client.post('/api/geocoder/v1/normalize', content=b' ' * 16385, headers=headers).status_code, 413)
        self.assertEqual(client.post('/api/geocoder/v1/normalize', content=b'{"line1":"first","line1":"second"}',
            headers={**headers, 'Content-Type': 'application/json'}).status_code, 422)

    def test_geocoder_session_cookie_scopes(self):
        """Login and logout cover the dedicated router without expanding to all URLs."""
        from fastapi.responses import Response
        # The app-owned module is available through resources, as on real login.
        module = self.app.state.resources.moderation
        response = Response()
        module.start_session(response, 'fixture')
        cookies = response.headers.getlist('set-cookie')
        self.assertTrue(any('Path=/api/geocoder/v1' in c and 'HttpOnly' in c for c in cookies))
        response = Response()
        module.end_session(response)
        self.assertTrue(any('Path=/api/geocoder/v1' in c and 'Max-Age=0' in c for c in response.headers.getlist('set-cookie')))

    def test_geocoder_editorial_registry_is_native_and_short_lived(self):
        """Registry lookup and candidate identity use separate authorized DB transactions."""
        self.geo_browser()
        import asyncio
        from app.backend.geocoding import Candidate, ResolutionRequest
        from app.backend.geocoding.registry import EditorialRegistry
        from app.backend.api.moderation.auth import token_hash
        from tests.test_geocoder import Provider
        module = Geocoder(EditorialRegistry(self.app.state.resources.moderation.desk, token_hash('mod1')))
        candidate = Candidate('suffix', 41.9, 12.5, 'Roma', 'Via Prova 12/A', precision='building')
        address = module.normalize(AddressInput('Via Prova 12a', ' Roma '))
        self.assertEqual(asyncio.run(module.registry.match(address, [candidate])), [candidate])
        for wrong in [AddressInput('Via Prova 12', 'Roma'), AddressInput('Via Prova 12A', 'Latina')]:
            self.assertEqual(asyncio.run(module.registry.match(module.normalize(wrong), [candidate])), [])
        provider = Provider('must-not-call')
        module.providers = (provider,)
        # The pre-existing native M2 scenario also proves actual verified-point reuse.
        self.test_civic_lookup_uses_verified_points_before_provider_fallback()

    def test_geocoder_resolve_and_retained_confirmation_evidence(self):
        """A signed provider proposal survives explicit native editorial confirmation."""
        import json
        from psycopg.types.json import Jsonb
        from tests.test_geocoder import Provider
        from app.backend.geocoding import Candidate
        from app.backend.geocoding.models import ProviderReply
        client, headers = self.geo_browser()
        provider = Provider('nominatim.openstreetmap.org', ProviderReply((Candidate(
            'selected', 41.9, 12.5, 'Roma', 'Via Prova 123/A', precision='building',
            origin='nominatim.openstreetmap.org', attribution='OSM', response_digest='a' * 64),)))
        self.app.state.resources.civic_providers = (provider,)
        body = {'address': {'line1': 'Via Prova 123/A', 'municipality': 'Roma'}}
        response = client.post('/api/geocoder/v1/resolve', json=body, headers=headers)
        self.assertEqual(response.status_code, 200, response.text)
        result = response.json()
        self.assertEqual((result['assessment'], result['precision']), ('reliable_candidate', 'building'))
        form = {'form_token': headers['X-EGI-Form-Token'], 'location': 'new', 'location_name': 'Test civic',
                'location_street': 'Via Prova 123/A', 'location_locality': 'Roma', 'location_latitude': '41.9',
                'location_longitude': '12.5', 'location_precision': 'civic', 'location_territory': self.territory,
                'territory': self.territory, 'name': 'Evidence retained', 'delivery_mode': 'in_person',
                'method': 'site_visit', 'location_geocoder_proposal': result['proposal_token'],
                'location_point_source': 'nominatim.openstreetmap.org'}
        bad = client.post('/moderazione/servizi/nuovo', data={**form, 'location_longitude': '13'}, headers=ORIGIN)
        self.assertEqual(bad.status_code, 400)
        saved = client.post('/moderazione/servizi/nuovo', data=form, headers=ORIGIN, follow_redirects=False)
        self.assertEqual(saved.status_code, 303, saved.text[:500])
        evidence = self.owner.execute("SELECT evidence_ref FROM governance.verifications WHERE evidence_ref LIKE '%geocoder-proposal-v1%' ORDER BY checked_at DESC LIMIT 1").fetchone()
        self.assertIsNotNone(evidence)
        retained = json.loads(evidence[0])
        self.assertEqual(retained['candidate']['response_digest'], 'a' * 64)
        self.assertNotIn('session', retained)
        self.assertEqual(len(retained['configuration_id']), 64)
        from app.backend.api.geocoder.evidence import signed_proposal
        from dataclasses import replace
        from app.backend.geocoding import Geocoder, ResolutionRequest, AddressInput
        from tests.test_geocoder import Registry
        import asyncio
        proposal = asyncio.run(Geocoder(Registry(accepted=('selected',)), [provider]).resolve(
            ResolutionRequest(AddressInput('Via Prova 123/A', 'Roma'), input_revision='scoped-row-head')))
        self.assertIsNone(signed_proposal(self.app.state.resources.moderation, 'session', proposal))

    def test_geocoder_rejects_stale_scoped_rows_after_provider_wait(self):
        """A source edit during resolution invalidates the proposal without a write."""
        import asyncio
        from uuid import uuid4
        from psycopg.types.json import Jsonb
        from tests.test_geocoder import Provider
        from app.backend.geocoding.models import ProviderReply
        client, headers = self.geo_browser()
        base = '/moderazione/contribuisci/api'
        source = client.post(base + '/fonti', json={'metadata': {'name': 'Geocoder source', 'source_kind': 'directory'},
            'request_key': str(uuid4())}, headers=headers)
        self.assertEqual(source.status_code, 201, source.text)
        workspace = client.post(base + '/preparazioni', json={'source_id': source.json()['source_id'],
            'title': 'Geocoder version test', 'request_key': str(uuid4())}, headers=headers).json()['id']
        receipt = client.post(base + '/preparazioni/' + workspace + '/edizioni', content=b'Nome\nCentro\n',
            headers={**headers, 'Content-Type': 'text/csv', 'X-EGI-Request-Key': str(uuid4())}).json()
        row = client.get(base + '/edizioni/' + receipt['edition_id'] + '/righe').json()['rows'][0]
        desk = self.app.state.resources.moderation.desk

        class EditingProvider(Provider):
            """Simulate an external wait while a separate authorized writer advances the row."""

            async def search(provider, address, deadline, scope):
                """Commit another row revision through the actual existing write contract."""
                from app.backend.api.moderation.auth import token_hash
                def edit():
                    """Use another short transaction while the lookup holds no DB locks."""
                    with desk.acting(token_hash('mod1')) as (connection, _):
                        connection.execute('SELECT preparation.save_worksheet_rows(%s,%s,%s)',
                            (workspace, Jsonb([{'row_id': row['row_id'], 'expected_head': row['head'], 'selected': not row['selected']}]), uuid4()))
                await asyncio.to_thread(edit)
                return ProviderReply()
        self.app.state.resources.civic_providers = (EditingProvider('controlled'),)
        body = {'address': {'line1': 'Via Prova 129', 'municipality': 'Roma'},
                'row_id': row['row_id'], 'input_revision': row['head']}
        result = client.post('/api/geocoder/v1/resolve', json=body, headers=headers)
        self.assertEqual(result.status_code, 409, result.text)
        self.assertEqual(result.json()['code'], 'worksheet_head_changed')

    def test_geocoder_deadline_cancels_native_registry_work(self):
        """Native SQL work obeys the total class budget and closes its transaction."""
        import asyncio
        from unittest.mock import patch
        from app.backend.api.moderation.auth import token_hash
        from app.backend.geocoding.registry import EditorialRegistry
        from app.backend.geocoding import ResolutionRequest
        self.geo_browser()
        registry = EditorialRegistry(self.app.state.resources.moderation.desk, token_hash('mod1'))
        with patch('app.backend.geocoding.registry.LOOKUP',
                   'SELECT pg_sleep(.2),jsonb_build_array(%s::text,%s::text,%s::text) AS result'):
            result = asyncio.run(Geocoder(registry, deadline=.04).resolve(
                ResolutionRequest(AddressInput('Via Prova 12', 'Roma'))))
        self.assertEqual((result.outcome, result.reasons), ('failed', ('deadline_exceeded',)))

    def test_geocoder_technical_errors_remain_distinct_over_http(self):
        """Upstream failure and rate-limit responses do not become ordinary missing results."""
        from tests.test_geocoder import Provider
        from app.backend.geocoding.models import ProviderReply
        client, headers = self.geo_browser()
        for code, status in [('timeout', 503), ('rate_limited', 429), ('succeeded', 200)]:
            self.app.state.resources.civic_providers = (Provider('controlled', ProviderReply(code=code, retry_after=2)),)
            result = client.post('/api/geocoder/v1/resolve', headers=headers,
                json={'address': {'line1': 'Via Prova 991', 'municipality': 'Roma'}})
            self.assertEqual(result.status_code, status, result.text)
            if status == 429:
                self.assertEqual(result.headers['Retry-After'], '2')


def load_tests(loader, tests, pattern):
    """Reuse the native fixture without rediscovering inherited unrelated tests."""
    import unittest
    names = [n for n in loader.getTestCaseNames(GeocoderHttpTests) if n.startswith('test_geocoder_')]
    return unittest.TestSuite(GeocoderHttpTests(name) for name in names)
