"""Verify actual managed adapter requests and decoders using bounded fake HTTP."""
import json
from pathlib import Path
import tempfile
import time
import unittest
from urllib.parse import parse_qs
import httpx
from app.backend.geocoding import Geocoder
from app.backend.geocoding.catalog import free_test_catalog
from app.backend.geocoding.managed import Geoapify, LocationIQ, OpenCage
from app.backend.geocoding.policy import AutocompleteRequest
from app.backend.geocoding.transport import HttpTransport


class ManagedTests(unittest.IsolatedAsyncioTestCase):
    """Test product-specific formats without treating synthetic data as live coverage."""

    async def test_real_request_shapes_and_components(self):
        """The three adapters use documented endpoints and retain precision/postal data."""
        records = []
        def send(request):
            """Provide representative documented envelopes at the HTTP seam."""
            records.append(request)
            if request.url.host == 'api.geoapify.com':
                value = {'features': [{'geometry': {'type': 'Point', 'coordinates': [12.5, 41.9]},
                    'properties': {'street': 'Via Roma', 'housenumber': '12A', 'city': 'Roma',
                        'county': 'Roma', 'postcode': '00100', 'country_code': 'it', 'result_type': 'building'}}]}
            elif request.url.host == 'eu1.locationiq.com':
                value = [{'lat': '41.9', 'lon': '12.5', 'class': 'building', 'type': 'yes',
                    'address': {'road': 'Via Roma', 'house_number': '12A', 'city': 'Roma',
                                'country_code': 'it', 'county': 'Roma', 'postcode': '00100'}}]
            else:
                value = {'results': [{'geometry': {'lat': 41.9, 'lng': 12.5}, 'confidence': 10,
                    'components': {'road': 'Via Roma', 'house_number': '12A', 'city': 'Roma',
                        'country_code': 'it', 'postcode': '00100', '_type': 'building'}}]}
            return httpx.Response(200, json=value)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            transport = HttpTransport(root/'cache', root/'rate', sender=httpx.MockTransport(send), interval=.001)
            address = Geocoder(None).normalize({'street': 'Via Roma', 'civic': '12A', 'city': 'Roma', 'country': 'IT'})
            for adapter in (Geoapify(transport, 'test-secret'), LocationIQ(transport, 'test-secret'), OpenCage(transport, 'test-secret')):
                result = await adapter.search(address, time.monotonic()+2, 'test')
                self.assertEqual(result.candidates[0].precision, 'building')
                self.assertEqual(result.candidates[0].address_fields['zip'], '00100')
                self.assertNotIn('test-secret', repr(result))
                if 'autocomplete' in adapter.capabilities:
                    result = await adapter.autocomplete(AutocompleteRequest('via', city='Roma'), time.monotonic()+2, 'test')
                    self.assertEqual(result.code, 'succeeded')
            self.assertEqual([r.url.path for r in records], ['/v1/geocode/search', '/v1/geocode/autocomplete',
                '/v1/search', '/v1/autocomplete', '/geocode/v1/json'])
            for path in root.rglob('*.json'):
                self.assertNotIn('test-secret', path.read_text())

    async def test_no_key_catalog_and_product_specific_retention(self):
        """Readiness stays honest and the free LocationIQ cache has its own TTL."""
        with tempfile.TemporaryDirectory() as directory:
            providers = free_test_catalog(directory, environment={})
            self.assertEqual(len(providers), 5)
            for provider in providers[2:]:
                self.assertEqual((await provider.search(None, 0, 's')).code, 'not_configured')
            self.assertNotIn('autocomplete', providers[-1].capabilities)
            self.assertEqual(providers[3].transport.positive_ttl, 48*3600)

    def test_high_confidence_does_not_upgrade_road_or_bad_coordinate(self):
        """Address type and valid coordinates remain independent from native scores."""
        raw = {'results': [{'geometry': {'lat': 41, 'lng': 12}, 'confidence': 10,
                           'components': {'road': 'Via Roma', '_type': 'road', 'country_code': 'it'}},
                          {'geometry': {'lat': True, 'lng': 12}, 'components': {}}]}
        result = OpenCage(None).decode({'payload': raw})
        self.assertEqual([c.precision for c in result.candidates], ['street'])

    async def test_rate_limit_failure_does_not_leak_credentials(self):
        """HTTP failures remain explicit and do not cache a false empty result."""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            transport = HttpTransport(root/'cache', root/'rate', interval=.001,
                sender=httpx.MockTransport(lambda request: httpx.Response(429, headers={'Retry-After': '2'})))
            result = await Geoapify(transport, 'test-secret').search(
                Geocoder(None).normalize({'street': 'Via Roma', 'city': 'Roma', 'country': 'IT'}), time.monotonic()+2, 's')
            self.assertEqual((result.code, result.retry_after), ('rate_limited', 2))
            self.assertNotIn('test-secret', repr(result))

    async def test_credential_rotation_does_not_enter_cache_identity(self):
        """Only public query semantics and disclosure scope identify a cached result."""
        with tempfile.TemporaryDirectory() as directory:
            root, calls = Path(directory), []
            def send(request):
                """Return one real-shaped successful empty observation."""
                calls.append(request)
                return httpx.Response(200, json={'features': []})
            transport = HttpTransport(root/'cache', root/'rate', interval=.001, sender=httpx.MockTransport(send))
            question = Geocoder(None).normalize({'street': 'Via Roma', 'city': 'Roma', 'country': 'IT'})
            await Geoapify(transport, 'first-key').search(question, time.monotonic()+2, 'same-scope')
            await Geoapify(transport, 'second-key').search(question, time.monotonic()+2, 'same-scope')
            self.assertEqual(len(calls), 1)

    async def test_locationiq_404_is_a_cached_no_match(self):
        """The documented no-location response is distinct from technical failure."""
        with tempfile.TemporaryDirectory() as directory:
            root, calls = Path(directory), []
            def send(request):
                """Simulate LocationIQ's documented no-location HTTP response."""
                calls.append(request)
                return httpx.Response(404, json={'error': 'Unable to geocode'})
            transport = HttpTransport(root/'cache', root/'rate', interval=.001, sender=httpx.MockTransport(send))
            adapter = LocationIQ(transport, 'fixture-key')
            question = Geocoder(None).normalize({'street': 'Via Roma', 'city': 'Roma', 'country': 'IT'})
            for _ in range(2):
                result = await adapter.search(question, time.monotonic()+2, 'scope')
                self.assertEqual((result.code, result.candidates), ('succeeded', ()))
            self.assertEqual(len(calls), 1)

    async def test_provider_access_denied_is_explicit(self):
        """An HTTP 403 stays a denial and cannot become an empty cached reply."""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            transport = HttpTransport(root/'cache', root/'rate', interval=.001,
                sender=httpx.MockTransport(lambda request: httpx.Response(403)))
            result = await Geoapify(transport, 'test-secret').autocomplete(
                AutocompleteRequest('piazza'), time.monotonic()+2, 's')
            self.assertEqual(result.code, 'provider_access_denied')
            self.assertEqual(list((root/'cache').glob('*.json')), [])
