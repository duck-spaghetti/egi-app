"""Resolve Community civic addresses using verified positions and replayable providers."""
from uuid import UUID

from fastapi import APIRouter, Request
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from ..moderation.router import moderation
from .http import Failure, PreparationRoute, execute, identifier, read_json, reply, session

router = APIRouter(prefix='/moderazione/contribuisci/api/geografia', route_class=PreparationRoute)
from ...geocoding.providers import PROVIDERS, RetainedGeocoders


def resolve_position(connection, geocoders, country, municipality, line1):
    """Keep the M2 contract while delegating resolution to the independent class."""
    import asyncio
    from ...geocoding import AddressInput, Geocoder, ResolutionRequest
    from ...geocoding.registry import ConnectedRegistry
    from ...geocoding.providers import RetainedProvider
    module = Geocoder(ConnectedRegistry(connection),
        (RetainedProvider(name, geocoders) for name in geocoders.enabled))
    result = asyncio.run(module.resolve(ResolutionRequest(AddressInput(line1, municipality, country))))
    return legacy_result(result)


def legacy_result(result):
    """Preserve existing M2 clients without presenting approximate points as precise."""
    if result.outcome in ('failed', 'deferred'):
        raise Failure(429 if result.outcome == 'deferred' else 503, 'geocoder_unavailable')
    status = {'verified_registry': 'verified', 'reliable_candidate': 'candidate'}.get(result.assessment, 'manual')
    if result.outcome == 'ambiguous':
        status = 'ambiguous'
    selected = [c for c in result.candidates if c.id == result.selected]
    precise = [c for c in result.candidates if c.precision in ('entrance', 'building')]
    candidates = selected if selected else precise if status == 'ambiguous' else []
    origin = candidates[0].origin if candidates else None
    return {'status': status, 'origin': origin,
            'points': [{'latitude': c.latitude, 'longitude': c.longitude} for c in candidates],
            **({'attribution': candidates[0].attribution} if candidates and origin != 'database' else {})}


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
