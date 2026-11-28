"""Observe Geocoder outcomes through its public interface with controlled dependencies."""
import unittest
from app.backend.geocoding import AddressInput, Candidate, Geocoder, ResolutionRequest
from app.backend.geocoding.models import ProviderReply


class Registry:
    """Supply explicit fixture lookup and match observations."""

    def __init__(self, status='missing', points=(), accepted=()):
        """Select returned points and candidate identifiers, not an equality algorithm."""
        self.found = {'status': status, 'points': list(points)}
        self.accepted = accepted

    async def lookup(self, address):
        """Return the fixture's authorized lookup result."""
        return self.found

    async def match(self, address, candidates):
        """Return only explicitly accepted fixture candidate identifiers."""
        return [c for c in candidates if c.id in self.accepted]


class Provider:
    """Record attempted lookups and return explicit common candidates."""

    public = True

    def __init__(self, name, reply=ProviderReply()):
        """Bind a named fixture response."""
        self.name, self.reply, self.calls = name, reply, 0

    async def search(self, address, deadline, scope):
        """Count observable external attempts."""
        self.calls += 1
        return self.reply


class GeocoderTests(unittest.IsolatedAsyncioTestCase):
    """Public class regression evidence for reuse and fallback."""

    def test_local_diagnoses_and_coordinate_formats(self):
        """Local methods retain missing facts, suffixes and explicit axis order."""
        module = Geocoder(None)
        for value, complete, civic in [('Via Prova 12', True, '12'), ('Via Prova 12/A', True, '12A'),
                                      ('Via Prova 12A', True, '12A'), ('Via Prova 12-A', False, ''),
                                      ('Via Prova SNC', False, ''), ('Via 20 Settembre', False, '')]:
            with self.subTest(value=value):
                result = module.normalize(AddressInput(value, 'Roma'))
                self.assertEqual((result.complete, result.civic, result.original), (complete, civic, value))
        self.assertFalse(module.normalize(AddressInput('Via Prova 12', 'Roma', municipality_inferred=True)).complete)
        for pair in [{'latitude': True, 'longitude': 12}, {'latitude': float('nan'), 'longitude': 12},
                     {'latitude': 41}, {'latitude': 100, 'longitude': 12}]:
            self.assertEqual(module.read_coordinates(pair).status, 'invalid')
        self.assertEqual(module.read_coordinates({'type': 'Point', 'coordinates': [12, 41]}).latitude, 41)
        self.assertEqual(module.read_coordinates({'latitude': 41, 'longitude': 12, 'crs': 'EPSG:3857'}).status, 'unsupported')

    async def test_registry_stops_before_providers(self):
        """A verified point works with an empty response cache and zero calls."""
        provider = Provider('must-not-call')
        module = Geocoder(Registry('verified', [{'latitude': 41.9, 'longitude': 12.5}]), [provider])
        result = await module.resolve(ResolutionRequest(AddressInput('Via Prova 12/A', 'Roma')))
        self.assertEqual((result.assessment, provider.calls), ('verified_registry', 0))

    async def test_fallback_stops_on_unique_match_and_ambiguity(self):
        """Only a full matched candidate can stop fallback; ambiguity ends search."""
        candidate = Candidate('exact', 41.9, 12.5, 'Roma', 'Via Prova 12A', precision='building')
        first, second, third = Provider('first'), Provider('second', ProviderReply((candidate,))), Provider('third')
        result = await Geocoder(Registry(accepted=('exact',)), [first, second, third]).resolve(
            ResolutionRequest(AddressInput('Via Prova 12/A', 'Roma')))
        self.assertEqual(result.assessment, 'reliable_candidate')
        self.assertEqual((first.calls, second.calls, third.calls), (1, 1, 0))

    async def test_batch_cannot_call_public_provider(self):
        """Worker input cannot bypass public-endpoint policy."""
        provider = Provider('public')
        result = await Geocoder(Registry(), [provider], mode='sync').resolve(
            ResolutionRequest(AddressInput('Via Prova 12', 'Roma')))
        self.assertEqual(provider.calls, 0)
        self.assertEqual(result.outcome, 'missing')

    async def test_source_coordinates_remain_unverified(self):
        """Existing source coordinates do not trigger redundant provider requests."""
        provider = Provider('public')
        result = await Geocoder(Registry(), [provider]).resolve(ResolutionRequest(
            AddressInput('Via Prova', 'Roma'), {'latitude': 41.9, 'longitude': 12.5}))
        self.assertEqual((result.assessment, result.precision, provider.calls), ('approximate', 'unknown', 0))
