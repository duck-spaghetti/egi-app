"""Test genuine class autocomplete orchestration at injected provider seams."""
import asyncio
import unittest
from app.backend.geocoding import Candidate, Geocoder
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.policy import AutocompleteRequest, PolicyProvider
from app.backend.geocoding.providers import Nominatim


class SuggestionsProvider:
    """Return controlled suggestions while recording the actual requested operation."""

    name, public = 'fixture', True
    capabilities = frozenset(('autocomplete',))

    def __init__(self, candidates=(), delay=0):
        """Bind candidate observations and optional asynchronous delay."""
        self.candidates, self.delay, self.calls = candidates, delay, 0
        self.active, self.peak, self.cancelled = 0, 0, 0

    async def autocomplete(self, request, deadline, scope):
        """Count calls and permit stale/cancellation behavior to be observed."""
        self.calls += 1
        self.active += 1
        self.peak = max(self.peak, self.active)
        try:
            await asyncio.sleep(self.delay)
            return ProviderReply(self.candidates)
        except asyncio.CancelledError:
            self.cancelled += 1
            raise
        finally:
            self.active -= 1


class AutocompleteTests(unittest.IsolatedAsyncioTestCase):
    """Bound typing requests and distinguish precise from street suggestions."""

    async def test_capabilities_short_query_and_territory(self):
        """Nominatim cannot be a typeahead fallback and wrong-country/city points drop."""
        candidates = (Candidate('good', 41.9, 12.5, 'Roma', 'Via Roma 12', precision='building'),
                      Candidate('wrong', 45, 9, 'Milano', 'Via Roma 12', precision='building'))
        provider = SuggestionsProvider(candidates)
        module = Geocoder(None, [PolicyProvider(Nominatim(None), ('resolve',)), provider])
        short = await module.autocomplete(AutocompleteRequest('vi'))
        self.assertEqual((short.reasons, provider.calls), (('query_too_short',), 0))
        result = await module.autocomplete(AutocompleteRequest('via', city='Roma', input_revision='r1'))
        self.assertEqual((result.outcome, result.input_revision, len(result.suggestions)), ('found', 'r1', 1))
        self.assertEqual(result.attempts[0]['code'], 'unsupported_operation')
        self.assertEqual(result.suggestions[0].address.civic, '12')

    async def test_superseded_query_cannot_publish_selection(self):
        """A late response from an older query is explicitly canceled."""
        provider = SuggestionsProvider((Candidate('x', 41, 12, 'Roma', 'Via Roma'),), .03)
        module = Geocoder(None, [provider])
        first = asyncio.create_task(module.autocomplete(AutocompleteRequest('via', input_revision='old')))
        await asyncio.sleep(.005)
        second = await module.autocomplete(AutocompleteRequest('via roma', input_revision='new'))
        self.assertEqual((await first).outcome, 'cancelled')
        self.assertEqual(second.input_revision, 'new')
        self.assertIsNone(second.suggestions[0].address.civic)

    async def test_task_cancellation_stops_fallback(self):
        """Cancelled interactive work cannot launch another provider."""
        first, next_provider = SuggestionsProvider(delay=1), SuggestionsProvider()
        task = asyncio.create_task(Geocoder(None, [first, next_provider]).autocomplete(AutocompleteRequest('via')))
        await asyncio.sleep(.005)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertEqual(next_provider.calls, 0)

    async def test_a_new_query_cancels_the_previous_provider(self):
        """Only one provider operation remains active after a newer class request."""
        provider = SuggestionsProvider(delay=.03)
        module = Geocoder(None, [provider])
        first = asyncio.create_task(module.autocomplete(AutocompleteRequest('first')))
        await asyncio.sleep(.005)
        await module.autocomplete(AutocompleteRequest('second'))
        self.assertEqual((provider.cancelled, provider.peak), (1, 1))
        self.assertEqual((await first).outcome, 'cancelled')

    async def test_three_queries_during_cancellation_keep_one_active_operation(self):
        """An obsolete waiter cannot acquire provider ownership after slow cleanup."""
        cleanup, release = asyncio.Event(), asyncio.Event()
        class SlowCleanup(SuggestionsProvider):
            """Hold cancellation cleanup open while two replacements arrive."""

            async def autocomplete(self, request, deadline, scope):
                """Count observable provider concurrency through cancellation cleanup."""
                self.calls += 1
                self.active += 1
                self.peak = max(self.peak, self.active)
                try:
                    await asyncio.sleep(1 if self.calls == 1 else .001)
                    return ProviderReply()
                except asyncio.CancelledError:
                    cleanup.set()
                    await release.wait()
                    raise
                finally:
                    self.active -= 1
        provider = SlowCleanup()
        module = Geocoder(None, [provider])
        first = asyncio.create_task(module.autocomplete(AutocompleteRequest('first')))
        await asyncio.sleep(.005)
        second = asyncio.create_task(module.autocomplete(AutocompleteRequest('second')))
        await cleanup.wait()
        third = asyncio.create_task(module.autocomplete(AutocompleteRequest('third')))
        await asyncio.sleep(.005)
        release.set()
        results = await asyncio.gather(first, second, third)
        self.assertEqual([r.outcome for r in results], ['cancelled', 'cancelled', 'missing'])
        self.assertEqual((provider.calls, provider.peak), (2, 1))
