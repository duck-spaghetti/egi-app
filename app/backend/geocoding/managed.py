"""Translate Geoapify, LocationIQ and OpenCage through the existing transport seam."""
from dataclasses import asdict
from urllib.parse import urlencode

from .models import ProviderReply
from .providers import Nominatim, RetainedTransport, candidate_point, native_score
from .suggestions import StructuredCandidate
from .transport import TransportFailure
from .territory import provider_context


def text(value):
    """Keep bounded returned text and refuse non-string source components."""
    return value if isinstance(value, str) and len(value) <= 400 else ''


def structured(name, index, point, parts, precision, observation, object_id='', score=None, region=None):
    """Construct one common candidate without guessing missing geographic facts."""
    street, civic, city, province, postcode, country = (text(parts.get(k)) for k in
        ('street', 'civic', 'city', 'province', 'zip', 'country'))
    return StructuredCandidate(f'{name}:{index}', *point, city, f'{street} {civic}'.strip(),
        country.upper(), precision, name, f'{name}; © OpenStreetMap contributors and provider data sources',
        text(object_id) or None, observation.get('retrieved_at'), observation.get('digest'), native_score(score),
        {'street': street or None, 'civic': civic or None, 'city': city or None,
         'province': province or None, 'zip': postcode or None, 'country': country.upper() or None},
         text(region) or None)


class RemoteAdapter:
    """Bind a secret once and share safe fetch/error behavior across actual products."""

    capabilities = frozenset(('resolve',))

    def __init__(self, transport, key=''):
        """Keep credentials server-side and out of public readiness/results."""
        self.transport, self._key = transport, key

    @property
    def public(self):
        """Distinguish retained fixtures from actual external endpoint operations."""
        return not isinstance(self.transport, RetainedTransport)

    async def _fetch(self, url, deadline, scope):
        """Decode one observation without exposing URLs or credentials on failure."""
        if not self._key and self.public:
            return ProviderReply(code='not_configured')
        try:
            return self.decode(await self.transport.fetch(self.name, url, scope, deadline))
        except TransportFailure as error:
            return ProviderReply(code=error.code, retry_after=error.retry_after)
        except OSError:
            return ProviderReply(code='cache_unavailable')


class Geoapify(RemoteAdapter):
    """Use Geoapify's distinct address autocomplete and geocoding operations."""

    name = 'geoapify'
    capabilities = frozenset(('resolve', 'autocomplete'))

    async def search(self, address, deadline, scope):
        """Search a full address with a hard country filter."""
        return await self._query('search', f'{address.line1}, {address.municipality}',
                                 address.country, 'it', deadline, scope)

    async def autocomplete(self, request, deadline, scope):
        """Request actual typeahead results rather than repeating full geocoding."""
        return await self._query('autocomplete', ', '.join(p for p in (request.text, request.city) if p),
                                 request.country, request.language, deadline, scope, provider_context(self.name, request))

    async def _query(self, operation, query, country, language, deadline, scope, context=None):
        """Build only the documented fixed endpoint and bounded query parameters."""
        params = urlencode({'text': query, 'filter': 'countrycode:' + country.lower(),
                            'lang': language, 'limit': 5, 'apiKey': self._key, **(context or {})})
        return await self._fetch('https://api.geoapify.com/v1/geocode/' + operation + '?' + params, deadline, scope)

    def decode(self, observation):
        """Preserve address components and reported geometry rather than score precision."""
        raw = observation['payload']
        if not isinstance(raw, dict) or not isinstance(raw.get('features'), list):
            return ProviderReply(code='malformed_response')
        candidates = []
        for i, feature in enumerate(raw['features'][:5]):
            if not isinstance(feature, dict):
                continue
            p, g = feature.get('properties'), feature.get('geometry')
            if not isinstance(p, dict) or not isinstance(g, dict) or g.get('type') != 'Point':
                continue
            pair = g.get('coordinates')
            point = candidate_point(pair[1], pair[0]) if isinstance(pair, list) and len(pair) == 2 else None
            if not point:
                continue
            kind = p.get('result_type')
            precision = 'building' if kind == 'building' else 'street' if kind == 'street' else 'area'
            rank = p.get('rank') if isinstance(p.get('rank'), dict) else {}
            candidates.append(structured(self.name, i, point, {'street': p.get('street'),
                'civic': p.get('housenumber'), 'city': p.get('city'), 'province': p.get('county'),
                'zip': p.get('postcode'), 'country': p.get('country_code')}, precision,
                observation, p.get('place_id'), rank.get('confidence'), p.get('state')))
        return ProviderReply(tuple(candidates))


class LocationIQ(RemoteAdapter):
    """Use LocationIQ's search and autocomplete with its own plan-specific policy."""

    name = 'locationiq'
    capabilities = frozenset(('resolve', 'autocomplete'))

    async def search(self, address, deadline, scope):
        """Use documented free-form JSON search with explicit address details."""
        return await self._query('search', f'{address.line1}, {address.municipality}',
                                 address.country, 'it', deadline, scope)

    async def autocomplete(self, request, deadline, scope):
        """Use the separate LocationIQ autocomplete operation."""
        return await self._query('autocomplete', ', '.join(p for p in (request.text, request.city) if p),
                                 request.country, request.language, deadline, scope, provider_context(self.name, request))

    async def _query(self, operation, query, country, language, deadline, scope, context=None):
        """Keep country restriction explicit and disable city inference."""
        params = urlencode({'q': query, 'key': self._key, 'format': 'json', 'addressdetails': 1,
                            'limit': 5, 'countrycodes': country.lower(), 'accept-language': language, **(context or {})})
        return await self._fetch('https://eu1.locationiq.com/v1/' + operation + '?' + params, deadline, scope)

    def decode(self, observation):
        """Reuse Nominatim-shaped interpretation and retain returned postal components."""
        decoder = Nominatim(None)
        decoder.name = self.name
        reply = decoder.decode(observation)
        raw, values = observation['payload'], []
        for candidate in reply.candidates:
            i = int(candidate.id.rsplit(':', 1)[1])
            p = raw[i]['address']
            values.append(StructuredCandidate(**asdict(candidate), address_fields={
                'zip': text(p.get('postcode')) or None, 'province': text(p.get('county')) or None},
                region=text(p.get('state')) or None))
        return ProviderReply(tuple(values), reply.code, reply.retry_after)


class OpenCage(RemoteAdapter):
    """Geocode only; Geosearch is not treated as house-address autocomplete."""

    name = 'opencage'

    async def search(self, address, deadline, scope):
        """Use the documented geocoding operation without annotations or URL logging."""
        params = urlencode({'q': f'{address.line1}, {address.municipality}', 'key': self._key,
                            'countrycode': address.country.lower(), 'language': 'it',
                            'limit': 5, 'no_annotations': 1})
        return await self._fetch('https://api.opencagedata.com/geocode/v1/json?' + params, deadline, scope)

    def decode(self, observation):
        """Keep size confidence as metadata; civic precision follows returned result type."""
        raw = observation['payload']
        if not isinstance(raw, dict) or not isinstance(raw.get('results'), list):
            return ProviderReply(code='malformed_response')
        values = []
        for i, row in enumerate(raw['results'][:5]):
            if not isinstance(row, dict):
                continue
            p, g = row.get('components'), row.get('geometry')
            if not isinstance(p, dict) or not isinstance(g, dict):
                continue
            point = candidate_point(g.get('lat'), g.get('lng'))
            if not point:
                continue
            kind = p.get('_type')
            precision = 'building' if kind == 'building' else 'street' if kind == 'road' else 'area'
            values.append(structured(self.name, i, point, {'street': p.get('road'),
                'civic': p.get('house_number'), 'city': p.get('city') or p.get('town') or p.get('village'),
                'province': p.get('county'), 'zip': p.get('postcode'),
                'country': p.get('country_code') or p.get('ISO_3166-1_alpha-2')}, precision,
                observation, score=row.get('confidence')))
        return ProviderReply(tuple(values))
