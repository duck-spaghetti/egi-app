"""Check targeted ANNCSU adaptation, snapshot guards and source/projection evidence."""
import time
import unittest

from app.backend.geocoding import Geocoder, ResolutionRequest
from app.backend.geocoding.anncsu import Anncsu
from tests.test_geocoder import Registry


class Catalogue:
    """Supply the existing catalogue interface with explicit source and projected axes."""

    def __init__(self, kind='source_civic'):
        """Own deterministic catalogue observations and read calls."""
        self.calls = []
        self.kind = kind
        self.snapshot = 'snapshot-one'

    def suggest(self, **values):
        """Return a pinned civic suggestion alongside a non-point type refinement."""
        self.calls.append(('suggest', values))
        return {'snapshot_id': 'snapshot-one', 'suggestions': [{'kind': 'street_type'},
            {'kind': 'civic', 'street_id': '123', 'snapshot_id': 'snapshot-one',
             'address': {'civic': '12'}}]}

    def map_point(self, **values):
        """Return source-coordinate provenance without overwriting it with map axes."""
        self.calls.append(('map', values))
        return dict(snapshot_id=self.snapshot, street_id='123', id='source-address',
            access_id='access-12', address=dict(street='Via Roma', civic='12', city='Roma', country='IT'),
            point_kind=self.kind, point=dict(latitude=41.9, longitude=12.5, crs='EPSG:6706'),
            map_point=dict(latitude=41.90001, longitude=12.50001, crs='EPSG:4326'),
            catalogue=dict(build_key='build-one', release_date='2026-12-01'))


class AnncsuTests(unittest.IsolatedAsyncioTestCase):
    """Exercise the real Geocoder seam with a local deterministic catalogue reader."""

    async def test_source_civic_retains_original_coordinates_and_is_only_a_candidate(self):
        """Catalogue agreement never supplies verified_registry assessment."""
        catalogue = Catalogue()
        provider = Anncsu(catalogue)
        result = await Geocoder(Registry(), [provider]).resolve(ResolutionRequest(
            {'street': 'Via Roma', 'civic': '12', 'city': 'Roma', 'country': 'IT'}))
        candidate = result.candidates[0]
        self.assertNotEqual(result.assessment, 'verified_registry')
        self.assertEqual(candidate.latitude, 41.90001)
        self.assertEqual(candidate.catalogue_evidence['point']['latitude'], 41.9)
        self.assertEqual(candidate.catalogue_evidence['catalogue']['build_key'], 'build-one')
        self.assertFalse(catalogue.calls[-1][1]['allow_approximate_coordinates'])

    async def test_approximation_requires_trusted_opt_in_and_keeps_its_method(self):
        """A returned estimate cannot masquerade as an official civic coordinate."""
        address = Geocoder(None).normalize({'street': 'Via Roma', 'civic': '12', 'city': 'Roma', 'country': 'IT'})
        self.assertFalse((await Anncsu(Catalogue('interpolated_civic')).search(address, time.monotonic()+2, 'test')).candidates)
        result = await Anncsu(Catalogue('interpolated_civic'), allow_approximate_coordinates=True).search(address, time.monotonic()+2, 'test')
        self.assertEqual(result.candidates[0].catalogue_evidence['point_kind'], 'interpolated_civic')
        self.assertEqual(result.candidates[0].precision, 'civic_estimate')
        provider = Anncsu(Catalogue('interpolated_civic'), allow_approximate_coordinates=True)
        evaluated = await Geocoder(Registry(accepted=(result.candidates[0].id,)), [provider]).resolve(ResolutionRequest(address))
        self.assertEqual(evaluated.assessment, 'approximate')
        self.assertNotEqual(Geocoder(Registry(), [provider]).configuration_id,
                            Geocoder(Registry(), [Anncsu(Catalogue())]).configuration_id)

    async def test_wrong_territory_and_stale_catalogue_never_fall_back_to_another_provider(self):
        """No municipality guessing or implicit network fallback follows a catalogue miss."""
        catalogue = Catalogue()
        module = Geocoder(None)
        other = module.normalize({'street': 'Via Roma', 'civic': '12', 'city': 'Latina', 'country': 'IT'})
        self.assertEqual((await Anncsu(catalogue).search(other, time.monotonic()+2, 'test')).code, 'unsupported_territory')
        self.assertEqual(catalogue.calls, [])
        catalogue.snapshot = 'snapshot-two'
        address = module.normalize({'street': 'Via Roma', 'civic': '12', 'city': 'Roma', 'country': 'IT'})
        result = await Anncsu(catalogue).search(address, time.monotonic()+2, 'test')
        self.assertEqual((result.code, result.candidates), ('snapshot_changed', ()))
