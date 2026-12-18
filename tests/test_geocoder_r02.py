"""Verify address-only comparison and safe reuse of scoped autocomplete results."""
import unittest
from app.backend.geocoding import Candidate, Geocoder, ResolutionRequest
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.policy import AutocompleteRequest
from tests.test_geocoder import Registry, Provider
from tests.test_geocoder_autocomplete import SuggestionsProvider


class ExtendedResolutionTests(unittest.IsolatedAsyncioTestCase):
    """Observe the complete class interface with deterministic dependency outcomes."""

    async def test_comparison_keeps_each_provider_even_after_a_precise_hit(self):
        """Controlled comparison retains separate results instead of voting on scores."""
        exact = Candidate('exact', 41.9, 12.5, 'Roma', 'Via Roma 12A', precision='building')
        first = Provider('one', ProviderReply((exact,)))
        second = Provider('two', ProviderReply(code='rate_limited', retry_after=2))
        module = Geocoder(Registry(accepted=('exact',)), [first, second], comparison=True)
        result = await module.resolve(ResolutionRequest({'street': 'via roma', 'civic': '12A', 'city': 'Roma', 'country': 'IT'}))
        self.assertEqual((first.calls, second.calls), (1, 1))
        self.assertEqual([r['result']['outcome'] for r in result.results], ['found', 'deferred'])
        self.assertEqual(result.results[0]['result']['reconciled_address']['original']['street'], 'via roma')

    async def test_comparison_registry_hit_still_has_no_external_calls(self):
        """An experiment cannot bypass verified canonical reuse through a browser flag."""
        provider = Provider('one')
        result = await Geocoder(Registry('verified', [{'latitude': 41, 'longitude': 12}]),
            [provider], comparison=True).resolve(ResolutionRequest({'street': 'Via Roma', 'civic': '12', 'city': 'Roma', 'country': 'IT'}))
        self.assertEqual((result.baseline.assessment, provider.calls), ('verified_registry', 0))
        self.assertEqual(result.results, ({'provider': 'one', 'code': 'baseline_found', 'attempted': False},))

    async def test_explicit_reexamination_retains_verified_baseline_and_queries_selected_provider(self):
        """A trusted reexamination plan preserves the old point without substituting a fake registry."""
        point = Candidate('new', 41.92, 12.52, 'Roma', 'Via Roma 12', precision='building')
        provider = Provider('chosen', ProviderReply((point,)))
        registry = Registry('verified', [{'latitude': 41, 'longitude': 12}], accepted=('new',))
        module = Geocoder(registry, [provider], comparison=True, reexamine=True)
        result = await module.resolve(ResolutionRequest({'street': 'Via Roma', 'civic': '12', 'city': 'Roma', 'country': 'IT'}))
        self.assertEqual((provider.calls, result.baseline.assessment), (1, 'verified_registry'))
        self.assertEqual(result.baseline.candidates[0].latitude, 41)
        self.assertEqual(result.results[0]['result']['assessment'], 'reliable_candidate')
        self.assertEqual(result.results[0]['result']['selected'], 'new')

    async def test_reexamination_preserves_source_point_when_provider_fails(self):
        """Failed research never clears the retained source baseline or silently selects it."""
        provider = Provider('chosen', ProviderReply(code='timeout'))
        result = await Geocoder(Registry(), [provider], comparison=True, reexamine=True).resolve(
            ResolutionRequest({'street': 'Via Roma', 'civic': '12', 'city': 'Roma', 'country': 'IT'},
                              coordinates={'latitude': 41.9, 'longitude': 12.5}))
        self.assertEqual(provider.calls, 1)
        self.assertEqual(result.baseline.outcome, 'found')
        self.assertEqual(result.results[0]['result']['outcome'], 'failed')
        self.assertIsNone(result.results[0]['result']['selected'])

    def test_reexamination_requires_an_explicit_comparison_plan(self):
        """Default and ordinary callers retain their existing prudent reuse policy."""
        with self.assertRaises(ValueError):
            Geocoder(Registry(), reexamine=True)
        self.assertNotEqual(Geocoder(Registry(), comparison=True).configuration_id,
                            Geocoder(Registry(), comparison=True, reexamine=True).configuration_id)

    async def test_selected_suggestion_reuses_geometry_but_cannot_survive_an_edit(self):
        """Only an actual scoped class suggestion matching all address components is reused."""
        point = Candidate('point', 41.9, 12.5, 'Roma', 'Via Roma 12A', precision='building', origin='fixture')
        module = Geocoder(Registry(accepted=('point',)), [SuggestionsProvider((point,))])
        suggestions = await module.autocomplete(AutocompleteRequest('via', city='Roma'))
        chosen = suggestions.suggestions[0]
        address = {k: getattr(chosen.address, k) for k in ('street', 'civic', 'city', 'country')}
        result = await module.resolve(ResolutionRequest(address, suggestion_id=chosen.id))
        self.assertEqual((result.assessment, result.attempts), ('reliable_candidate', ()))
        changed = await module.resolve(ResolutionRequest({**address, 'civic': '12'}, suggestion_id=chosen.id))
        self.assertIn('invalid_or_expired_selection', changed.reasons)
        for field, value in (('zip', '00100'), ('province', 'Roma')):
            changed = await module.resolve(ResolutionRequest({**address, field: value}, suggestion_id=chosen.id))
            self.assertIn('invalid_or_expired_selection', changed.reasons)
        await module.autocomplete(AutocompleteRequest('another', city='Roma'))
        stale = await module.resolve(ResolutionRequest(address, suggestion_id=chosen.id))
        self.assertIn('invalid_or_expired_selection', stale.reasons)

    async def test_missing_country_does_not_make_an_external_query(self):
        """Unqualified common input is diagnosed rather than sent with guessed country."""
        provider = Provider('one')
        result = await Geocoder(Registry(), [provider]).resolve(ResolutionRequest('Via Roma 12, Roma'))
        self.assertEqual((provider.calls, result.reasons), (0, ('missing_or_invalid_country',)))

    async def test_normalized_input_and_complete_deadline_denominator(self):
        """An already normalized address is accepted and every selected provider is reported."""
        import asyncio
        class Slow(Provider):
            """Exhaust one experiment's total deadline in a controlled provider."""

            async def search(self, address, deadline, scope):
                """Remain pending until timeout cancellation."""
                await asyncio.sleep(1)
        address = Geocoder(None).normalize({'street': 'Via Roma', 'civic': '12', 'city': 'Roma', 'country': 'IT'})
        module = Geocoder(Registry(), [Slow('one'), Provider('two'), Provider('three')], deadline=.01, comparison=True)
        result = await module.resolve(ResolutionRequest(address))
        self.assertEqual(len(result.results), 3)
        self.assertEqual([v.get('code') for v in result.results[1:]], ['deadline_exceeded', 'deadline_exceeded'])

    async def test_returned_postal_conflict_is_not_a_reliable_candidate(self):
        """A matching full civic cannot silently override a contradictory supplied ZIP."""
        from app.backend.geocoding.suggestions import StructuredCandidate
        point = StructuredCandidate('point', 41.9, 12.5, 'Roma', 'Via Roma 12', precision='building',
                                    address_fields={'zip': '00100', 'province': 'Roma'})
        module = Geocoder(Registry(accepted=('point',)), [Provider('fixture', ProviderReply((point,)))])
        result = await module.resolve(ResolutionRequest({'street': 'Via Roma', 'civic': '12',
            'city': 'Roma', 'country': 'IT', 'zip': '20100'}))
        self.assertEqual(result.assessment, 'approximate')
        self.assertIn('provider_zip_conflict', result.reasons)
        self.assertEqual(result.attempts[0]['component_conflicts'], {'point': ['zip']})
