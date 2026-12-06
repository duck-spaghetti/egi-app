"""Replay retained provider evidence and decode civic candidate positions."""
import json
import math
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.parse import urlencode
import hashlib
from dataclasses import asdict

from .models import Candidate, ProviderReply
from .transport import TransportFailure
from .territory import provider_context

PROVIDERS = ('nominatim.openstreetmap.org', 'photon.komoot.io')


def candidate_point(lat, lon):
    """Validate external numbers without treating booleans or NaN as coordinates."""
    if isinstance(lat, bool) or isinstance(lon, bool):
        return None
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError, OverflowError):
        return None
    return (lat, lon) if math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180 else None


class Nominatim:
    """Adapt bounded Nominatim search; EGI independently assesses returned precision."""

    name = PROVIDERS[0]
    capabilities = frozenset(('resolve',))
    @property
    def public(self):
        """Only actual public HTTP endpoints are excluded from scheduled work."""
        return not isinstance(self.transport, RetainedTransport)

    def __init__(self, transport):
        """Accept the live or retained response transport without creating resources."""
        self.transport = transport

    async def search(self, address, deadline, scope):
        """Ask one country-restricted full-address question with explicit details."""
        params = urlencode({'q': f'{address.line1}, {address.municipality}', 'format': 'jsonv2',
                            'addressdetails': 1, 'limit': 5, 'countrycodes': address.country.lower(),
                            'accept-language': 'it'})
        try:
            observation = await self.transport.fetch(self.name, 'https://' + self.name + '/search?' + params, scope, deadline)
            return self.decode(observation)
        except TransportFailure as error:
            return ProviderReply(code=error.code, retry_after=error.retry_after)
        except OSError:
            return ProviderReply(code='cache_unavailable')

    def decode(self, observation):
        """Preserve useful low-precision positions as well as full civic candidates."""
        raw = observation['payload']
        if not isinstance(raw, list):
            return ProviderReply(code='malformed_response')
        candidates = []
        for i, row in enumerate(raw[:5]):
            if not isinstance(row, dict):
                continue
            point = candidate_point(row.get('lat'), row.get('lon'))
            address = row.get('address')
            if not point or not isinstance(address, dict):
                continue
            town = address.get('city') or address.get('town') or address.get('village') or address.get('municipality') or ''
            street = address.get('road') or address.get('pedestrian') or address.get('square') or ''
            civic = address.get('house_number') or ''
            country = address.get('country_code', '')
            if not all(isinstance(v, str) and len(v) <= 400 for v in (town, street, civic, country)):
                continue
            kind, category = row.get('addresstype'), row.get('class', row.get('category'))
            building = kind in ('house', 'building') or category == 'building' or row.get('type') == 'house' and category == 'place'
            precision = 'building' if building else 'street' if kind in ('road', 'street') or category == 'highway' else 'area'
            object_id = f"{row.get('osm_type', '')}:{row.get('osm_id', '')}"[:200]
            candidates.append(Candidate(f'{self.name}:{i}', *point, town, f'{street} {civic}'.strip(),
                country.upper(), precision, self.name, '© OpenStreetMap contributors, ODbL', object_id,
                observation.get('retrieved_at'), observation.get('digest'), native_score(row.get('importance'))))
        return ProviderReply(tuple(candidates))


class RetainedTransport:
    """Import historical JSONL responses for explicit offline use, never HTTP fallback."""

    def __init__(self, path=None):
        """Index retained request questions with their original observation metadata."""
        self.observations = {}
        if path:
            with Path(path).open(encoding='utf-8') as stream:
                for line in stream:
                    row = json.loads(line)
                    params = parse_qs(urlsplit(row['request_url']).query)
                    q = params.get('q') or params.get('text')
                    if q and row.get('provider') in (*PROVIDERS, 'geoapify', 'locationiq', 'opencage'):
                        payload = row.get('results')
                        self.observations[row['provider'], q[0]] = {
                            'payload': payload, 'error': row.get('error'), 'retrieved_at': row.get('retrieved_at'),
                            'digest': hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()}

    async def fetch(self, provider, url, scope, deadline):
        """Return the retained question or an explicit offline miss."""
        params = parse_qs(urlsplit(url).query)
        query = (params.get('q') or params.get('text') or [''])[0]
        found = self.observations.get((provider, query))
        if found is None:
            raise TransportFailure('offline_miss')
        if found.get('error'):
            raise TransportFailure('upstream_unavailable')
        return found


class Photon:
    """Adapt Photon GeoJSON while preserving full address and precision evidence."""

    name = PROVIDERS[1]
    capabilities = frozenset(('resolve', 'autocomplete'))
    @property
    def public(self):
        """Retained evidence remains usable without invoking a public endpoint."""
        return not isinstance(self.transport, RetainedTransport)

    def __init__(self, transport):
        """Use the same bounded transport seam as Nominatim."""
        self.transport = transport

    async def search(self, address, deadline, scope):
        """Ask one full-address question without broadening to another municipality."""
        params = urlencode({'q': f'{address.line1}, {address.municipality}', 'limit': 5,
                            'countrycode': address.country.upper(), 'lang': 'it'})
        try:
            observed = await self.transport.fetch(self.name, 'https://photon.komoot.io/api/?' + params, scope, deadline)
            return self.decode(observed)
        except TransportFailure as error:
            return ProviderReply(code=error.code, retry_after=error.retry_after)
        except OSError:
            return ProviderReply(code='cache_unavailable')

    async def autocomplete(self, request, deadline, scope):
        """Use Photon's actual search-as-you-type capability with country restriction."""
        params = urlencode({'q': ', '.join(p for p in (request.text, request.city) if p),
                            'limit': 5, 'countrycode': request.country.upper(), 'lang': request.language,
                            **provider_context(self.name, request)})
        try:
            observed = await self.transport.fetch(self.name, 'https://photon.komoot.io/api/?' + params,
                                                  scope, deadline)
            from .suggestions import StructuredCandidate
            reply = self.decode(observed)
            values = []
            for candidate in reply.candidates:
                index = int(candidate.id.rsplit(':', 1)[1])
                props = observed['payload']['features'][index]['properties']
                def component(key):
                    """Retain bounded administrative/postal fields without inference."""
                    value = props.get(key)
                    return value if isinstance(value, str) and len(value) <= 400 else None
                values.append(StructuredCandidate(**asdict(candidate),
                    address_fields={'zip': component('postcode'), 'province': component('county')},
                    region=component('state')))
            return ProviderReply(tuple(values), reply.code, reply.retry_after)
        except TransportFailure as error:
            return ProviderReply(code=error.code, retry_after=error.retry_after)
        except OSError:
            return ProviderReply(code='cache_unavailable')

    def decode(self, observation):
        """Keep street/area suggestions but never call POI geometry an entrance."""
        raw = observation['payload']
        if not isinstance(raw, dict) or not isinstance(raw.get('features'), list):
            return ProviderReply(code='malformed_response')
        candidates = []
        for i, feature in enumerate(raw['features'][:5]):
            if not isinstance(feature, dict):
                continue
            geometry, props = feature.get('geometry'), feature.get('properties')
            if not isinstance(geometry, dict) or not isinstance(props, dict) or geometry.get('type') != 'Point':
                continue
            pair = geometry.get('coordinates')
            point = candidate_point(pair[1], pair[0]) if isinstance(pair, list) and len(pair) >= 2 else None
            if not point:
                continue
            town = props.get('city') or props.get('town') or props.get('village') or ''
            street = props.get('street') or (props.get('name', '') if props.get('type') == 'street' or props.get('osm_key') == 'highway' else '')
            civic, country = props.get('housenumber', ''), props.get('countrycode', '')
            if not all(isinstance(v, str) and len(v) <= 400 for v in (town, street, civic, country)):
                continue
            building = props.get('type') == 'house' and props.get('osm_key') in ('building', 'place', 'addr:housenumber', None)
            precision = 'building' if building else 'street' if props.get('type') == 'street' else 'area'
            object_id = f"{props.get('osm_type', '')}:{props.get('osm_id', '')}"[:200]
            candidates.append(Candidate(f'{self.name}:{i}', *point, town, f'{street} {civic}'.strip(),
                country.upper(), precision, self.name, '© OpenStreetMap contributors, ODbL', object_id,
                observation.get('retrieved_at'), observation.get('digest')))
        return ProviderReply(tuple(candidates))


def native_score(value):
    """Keep only finite numeric score metadata, without interpreting confidence."""
    return value if type(value) in (int, float) and -1e100 <= value <= 1e100 and math.isfinite(value) else None


class RetainedGeocoders:
    """Index successful free-text responses once, accepting only the selected providers."""

    def __init__(self, cache: Path | None = None, enabled=PROVIDERS):
        """Load an operator-selected cache in fallback order without issuing HTTP requests."""
        if set(enabled) - set(PROVIDERS):
            raise ValueError('Unknown Community geocoder')
        self.enabled = tuple(name for name in PROVIDERS if name in enabled)
        self.responses = {}
        if cache is not None:
            with cache.open(encoding='utf-8') as entries:
                for line in entries:
                    entry = json.loads(line)
                    provider = entry['provider']
                    query = parse_qs(urlsplit(entry['request_url']).query).get('q')
                    if query and provider in self.enabled and not entry['error']:
                        self.responses[provider, query[0]] = entry['results']

    def candidates(self, provider, municipality, line1):
        """Translate one retained response into typed candidate address parts and positions."""
        raw = self.responses.get((provider, f'{line1}, {municipality}'))
        if raw is None:
            return []
        adapter = Nominatim(None) if provider == PROVIDERS[0] else Photon(None)
        decoded = adapter.decode({'payload': raw})
        return [{'municipality': c.municipality, 'line1': c.line1,
                 'latitude': c.latitude, 'longitude': c.longitude}
                for c in decoded.candidates if c.precision in ('building', 'entrance') and c.country == 'IT']


class RetainedProvider:
    """Translate the legacy replay adapter without introducing any HTTP fallback."""

    public = False

    def __init__(self, name, retained):
        """Select one enabled retained provider."""
        self.name, self.retained = name, retained

    async def search(self, address, deadline, scope):
        """Return common candidates from the same precision-qualified M2 decoder."""
        from .models import Candidate, ProviderReply
        rows = self.retained.candidates(self.name, address.municipality, address.line1)
        return ProviderReply(tuple(Candidate(
            f'{self.name}:{i}', row['latitude'], row['longitude'], row['municipality'],
            row['line1'], precision='building', origin=self.name,
            attribution='© OpenStreetMap contributors, ODbL') for i, row in enumerate(rows)))
