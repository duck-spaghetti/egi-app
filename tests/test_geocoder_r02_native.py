"""Prove the common-address extension against the actual authorized civic registry."""
import asyncio
import unittest
from app.backend.geocoding import Candidate, Geocoder, ResolutionRequest
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.registry import EditorialRegistry
from app.backend.api.moderation.auth import token_hash
from tests.test_geocoder import Provider
from tests.test_geocoder_http_native import GeocoderHttpTests


class ExtendedNativeTests(GeocoderHttpTests):
    """Reuse established native authentication without introducing a new SQL contract."""

    def test_r02_common_fields_reuse_native_identity(self):
        """Full normalized suffix matches while another civic or Comune cannot match."""
        self.geo_browser()
        registry = EditorialRegistry(self.app.state.resources.moderation.desk, token_hash('mod1'))
        point = Candidate('point', 41.9, 12.5, 'Roma', 'Via Roma 12/A', precision='building')
        module = Geocoder(registry, [Provider('controlled', ProviderReply((point,)))])
        address = {'street': 'via roma', 'civic': '12A', 'city': 'Roma', 'country': 'IT'}
        result = asyncio.run(module.resolve(ResolutionRequest(address)))
        self.assertEqual(result.assessment, 'reliable_candidate')
        self.assertEqual(result.to_dict()['reconciled_address']['city'], 'Roma')
        for changed in ({**address, 'civic': '12'}, {**address, 'city': 'Latina'}):
            self.assertEqual(asyncio.run(registry.match(module.normalize(changed), [point])), [])


def load_tests(loader, tests, pattern):
    """Discover only this extension, leaving inherited scenarios in their owning suite."""
    return unittest.TestSuite(ExtendedNativeTests(n) for n in loader.getTestCaseNames(ExtendedNativeTests)
                              if n.startswith('test_r02_'))
