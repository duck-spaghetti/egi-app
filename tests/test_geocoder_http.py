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


def load_tests(loader, tests, pattern):
    """Reuse the native fixture without rediscovering inherited unrelated tests."""
    import unittest
    names = [n for n in loader.getTestCaseNames(GeocoderHttpTests) if n.startswith('test_geocoder_')]
    return unittest.TestSuite(GeocoderHttpTests(name) for name in names)
