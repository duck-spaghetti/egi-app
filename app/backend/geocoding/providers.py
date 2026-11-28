"""Replay retained provider evidence and decode civic candidate positions."""
import json
import math
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

PROVIDERS = ('nominatim.openstreetmap.org', 'photon.komoot.io')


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
