"""Observe bounded HTTP and cache effects through the public Geocoder interface."""
import asyncio
from pathlib import Path
import tempfile
import time
import unittest
import httpx

from app.backend.geocoding import AddressInput, Geocoder, ResolutionRequest
from app.backend.geocoding.providers import Nominatim, Photon, RetainedTransport
from app.backend.geocoding.transport import HttpTransport
from tests.test_geocoder import Registry


class TransportTests(unittest.IsolatedAsyncioTestCase):
    """Use injected HTTP responses, never external geocoding requests."""

    def module(self, handler, **settings):
        """Build an independently owned transport and one-question fixture."""
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        transport = HttpTransport(root / 'cache', root / 'rate', sender=httpx.MockTransport(handler),
                                  interval=.001, **settings)
        return Geocoder(Registry(accepted=('nominatim.openstreetmap.org:0',)), [Nominatim(transport)])

    @staticmethod
    def question():
        """Return the same attributed address for cache and coalescing observations."""
        return ResolutionRequest(AddressInput('Via Prova 12/A', 'Roma'))

    async def test_cache_and_concurrent_duplicates_have_one_http_call(self):
        """Live decoding, provenance and reuse all cross the same class interface."""
        calls = []

        async def handler(request):
            """Record the explicit bounded query and answer a full building match."""
            calls.append(request)
            await asyncio.sleep(.01)
            return httpx.Response(200, json=[{'lat': '41.9', 'lon': '12.5', 'class': 'building',
                'address': {'country_code': 'it', 'city': 'Roma', 'road': 'Via Prova', 'house_number': '12/A'}}])
        module = self.module(handler)
        results = await asyncio.gather(*(module.resolve(self.question()) for _ in range(3)))
        self.assertEqual(len(calls), 1)
        self.assertTrue(all(r.assessment == 'reliable_candidate' for r in results))
        self.assertTrue(results[0].candidates[0].response_digest)
        self.assertEqual(calls[0].url.params['addressdetails'], '1')
        self.assertEqual(calls[0].url.params['countrycodes'], 'it')
        module.scope = 'another-private-scope'
        await module.resolve(self.question())
        self.assertEqual(len(calls), 2)

    async def test_errors_never_become_successful_empty_cache(self):
        """Rate limiting remains deferred with cooldown rather than a false no-match."""
        calls = []

        def handler(request):
            """Return a bounded retry instruction."""
            calls.append(request)
            return httpx.Response(429, headers={'Retry-After': '2'})
        module = self.module(handler)
        first = await module.resolve(self.question())
        second = await module.resolve(self.question())
        self.assertEqual((first.outcome, second.outcome, len(calls)), ('deferred', 'deferred', 1))
        self.assertEqual(first.attempts[0]['retry_after'], 2)

    async def test_timeout_and_malformed_and_offline_miss_are_distinct(self):
        """No live transport is ever created in response to an offline miss."""
        async def slow(request):
            """Exceed a controlled short operation deadline."""
            await asyncio.sleep(.1)
            return httpx.Response(200, json=[])
        timed = await self.module(slow, timeout=.01).resolve(self.question())
        bad = await self.module(lambda request: httpx.Response(200, json={'bad': True})).resolve(self.question())
        offline = await Geocoder(Registry(), [Nominatim(RetainedTransport())]).resolve(self.question())
        self.assertEqual(timed.reasons, ('timeout',))
        self.assertEqual(bad.reasons, ('malformed_response',))
        self.assertEqual(offline.attempts[0]['code'], 'offline_miss')

    async def test_cancellation_releases_coalescing_lock(self):
        """Cancelling a request does not strand the next question behind its lock."""
        entered = asyncio.Event()

        async def slow(request):
            """Pause until the caller cancels the in-flight response."""
            entered.set()
            await asyncio.sleep(.2)
            return httpx.Response(200, json=[])
        module = self.module(slow)
        task = asyncio.create_task(module.resolve(self.question()))
        await entered.wait()
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        result = await asyncio.wait_for(module.resolve(self.question()), 1)
        self.assertEqual(result.outcome, 'missing')

    async def test_photon_fallback_precision_and_ambiguity(self):
        """A wrong street cannot stop the chain; competing exact points do stop it."""
        replay = RetainedTransport()
        query = 'Via Prova 12/A, Roma'
        replay.observations[Nominatim.name, query] = {'payload': []}
        feature = {'geometry': {'type': 'Point', 'coordinates': [12.5, 41.9]},
                   'properties': {'type': 'house', 'osm_key': 'building', 'countrycode': 'IT',
                                  'city': 'Roma', 'street': 'Via Prova', 'housenumber': '12/A'}}
        replay.observations[Photon.name, query] = {'payload': {'features': [feature]}}
        module = Geocoder(Registry(accepted=(Photon.name + ':0', Photon.name + ':1')),
                          [Nominatim(replay), Photon(replay)])
        result = await module.resolve(self.question())
        self.assertEqual(result.assessment, 'reliable_candidate')
        self.assertEqual([a['provider'] for a in result.attempts], [Nominatim.name, Photon.name])
        replay.observations[Photon.name, query]['payload']['features'].append(
            {**feature, 'geometry': {'type': 'Point', 'coordinates': [12.51, 41.9]}})
        self.assertEqual((await module.resolve(self.question())).outcome, 'ambiguous')

    async def test_missing_civic_cannot_become_reliable(self):
        """Even a returned house number is only an approximation for incomplete input."""
        def handler(request):
            """Return a plausible building even though the question has no civic."""
            return httpx.Response(200, json=[{'lat': '41.9', 'lon': '12.5', 'class': 'building',
                'address': {'country_code': 'it', 'city': 'Roma', 'road': 'Via Prova', 'house_number': '12/A'}}])
        result = await self.module(handler).resolve(ResolutionRequest(AddressInput('Via Prova', 'Roma')))
        self.assertEqual(result.assessment, 'approximate')
        self.assertIn('missing_civic', result.reasons)

    async def test_independent_processes_coalesce_same_question(self):
        """Same-host coordination actually works across interpreter processes."""
        import sys
        with tempfile.TemporaryDirectory() as temp:
            children = [await asyncio.create_subprocess_exec(sys.executable, '-m',
                'tests.geocoder_process_probe', temp) for _ in range(2)]
            self.assertEqual(await asyncio.gather(*(child.wait() for child in children)), [0, 0])
            self.assertEqual((Path(temp) / 'calls').read_text().splitlines(), ['call'])

    async def test_sync_can_replay_but_does_not_use_public_http(self):
        """Policy excludes live endpoints without excluding retained evidence."""
        replay = RetainedTransport()
        replay.observations[Nominatim.name, 'Via Prova 12/A, Roma'] = {'payload': []}
        result = await Geocoder(Registry(), [Nominatim(replay)], mode='sync').resolve(self.question())
        self.assertEqual(result.attempts[0]['code'], 'succeeded')

    async def test_non_json_constants_and_nested_provider_data_are_contained(self):
        """Bad provider numeric/shape metadata cannot escape as a serialization fault."""
        for raw in (b'[{"importance":NaN}]', b'[' * 2000 + b']' * 2000):
            module = self.module(lambda request: httpx.Response(200, content=raw))
            result = await module.resolve(self.question())
            self.assertEqual(result.reasons, ('malformed_response',))
