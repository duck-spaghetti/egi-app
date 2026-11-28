"""Resolve Community civic addresses using verified positions and replayable providers."""
import json
import math
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

from fastapi import APIRouter, Request
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from ..moderation.router import moderation
from .http import Failure, PreparationRoute, execute, identifier, read_json, reply, session

router = APIRouter(prefix='/moderazione/contribuisci/api/geografia', route_class=PreparationRoute)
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


def resolve_position(connection, geocoders, country, municipality, line1):
    """Resolve once for manual and migrated intake, stopping at a unique civic or ambiguity."""
    found = connection.execute('SELECT editorial.lookup_civic(%s,%s,%s) AS result',
                               (country, municipality, line1)).fetchone()['result']
    if found['status'] != 'missing':
        return {**found, 'origin': 'database'}
    if country.upper() == 'IT':
        for provider in geocoders.enabled:
            candidates = geocoders.candidates(provider, municipality, line1)
            if not candidates:
                continue
            points = connection.execute(
                """SELECT DISTINCT latitude,longitude FROM jsonb_to_recordset(%s) AS
                c(municipality text,line1 text,latitude double precision,longitude double precision)
                WHERE editorial.civic_key(c.municipality,c.line1)=editorial.civic_key(%s,%s)
                ORDER BY latitude,longitude""", (Jsonb(candidates), municipality, line1)).fetchall()
            if points:
                return {'status': 'candidate' if len(points) == 1 else 'ambiguous',
                        'points': points, 'origin': provider, 'attribution': '© OpenStreetMap contributors, ODbL'}
    return {'status': 'manual', 'points': [], 'origin': None}


@router.post('/risolvi')
async def resolve(request: Request):
    """Suggest positions to a verified moderator without altering the saved worksheet."""
    body = await read_json(request, ('country', 'municipality', 'line1'))
    fields = (body['country'], body['municipality'], body['line1'])
    if any(not isinstance(v, str) or not 1 <= len(v.strip()) <= 200 for v in fields):
        raise Failure(422, 'invalid_request')
    digest = session(request, True)

    def operation():
        """Run lookup and fallback under the same verified identity."""
        with moderation(request).desk.acting(digest) as (connection, _):
            return resolve_position(connection, request.app.state.resources.community_geocoders, *fields)

    return reply(await run_in_threadpool(operation))


@router.get('/sedi/{site}/impatto')
async def impact(request: Request, site: UUID):
    """Preview the offers whose public or working revisions reference the shared site."""
    return reply(await execute(request, 'SELECT editorial.site_impact(%s) AS result', (site,)))


@router.post('/sedi/{site}/correzione')
async def correct(request: Request, site: UUID):
    """Stage the explicit shared correction using the impact and heads previously reviewed."""
    body = await read_json(request, ('working_revision', 'public_revision', 'impact', 'changes', 'reason'))
    working = identifier(body['working_revision'])
    published = identifier(body['public_revision']) if body['public_revision'] is not None else None
    revision = await execute(request, 'SELECT editorial.correct_shared_site(%s,%s,%s,%s,%s,%s) AS result',
                             (site, working, published, Jsonb(body['impact']), Jsonb(body['changes']), body['reason']), True)
    return reply({'revision_id': revision}, 201)
