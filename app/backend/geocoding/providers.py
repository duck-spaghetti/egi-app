"""Replay retained provider evidence and decode civic candidate positions."""
import json
import math
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.parse import urlencode
import hashlib

from .models import Candidate, ProviderReply
from .transport import TransportFailure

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
    public = True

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
            object_id = f"{row.get('osm_type', '')}:{row.get('osm_id', '')}"
            candidates.append(Candidate(f'{self.name}:{i}', *point, town, f'{street} {civic}'.strip(),
                country.upper(), precision, self.name, '© OpenStreetMap contributors, ODbL', object_id,
                observation.get('retrieved_at'), observation.get('digest'), row.get('importance')))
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
                    q = parse_qs(urlsplit(row['request_url']).query).get('q')
                    if q and row.get('provider') in PROVIDERS:
                        payload = row.get('results')
                        self.observations[row['provider'], q[0]] = {
                            'payload': payload, 'error': row.get('error'), 'retrieved_at': row.get('retrieved_at'),
                            'digest': hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()}

    async def fetch(self, provider, url, scope, deadline):
        """Return the retained question or an explicit offline miss."""
        query = parse_qs(urlsplit(url).query).get('q', [''])[0]
        found = self.observations.get((provider, query))
        if found is None:
            raise TransportFailure('offline_miss')
        if found.get('error'):
            raise TransportFailure('upstream_unavailable')
        return found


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
        if provider == PROVIDERS[0]:
            rows = [(r.get('address', {}), r.get('lon'), r.get('lat')) for r in raw[:5]
                    if (r.get('addresstype') in ('house','building') or r.get('class',r.get('category')) == 'building'
                        or r.get('type') == 'house' and r.get('class',r.get('category')) == 'place')]
        else:
            rows = [(f['properties'], *f['geometry']['coordinates'][:2]) for f in raw['features'][:5]
                    if f.get('geometry', {}).get('type') == 'Point' and f['properties'].get('type') == 'house'
                    and f['properties'].get('osm_key') in ('building','place','addr:housenumber',None)]
        candidates = []
        for address, longitude, latitude in rows:
            try:
                lat, lon = float(latitude), float(longitude)
            except (TypeError, ValueError):
                continue
            if not (math.isfinite(lat) and math.isfinite(lon) and -90 <= lat <= 90 and -180 <= lon <= 180):
                continue
            country = address.get('country_code') or address.get('countrycode')
            town = address.get('city') or address.get('town') or address.get('village')
            street = address.get('road') or address.get('street')
            civic = address.get('house_number') or address.get('housenumber')
            if isinstance(country, str) and country.upper() == 'IT' and street and town and civic:
                candidates.append({'municipality': town, 'line1': f'{street} {civic}', 'latitude': lat, 'longitude': lon})
        return candidates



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
