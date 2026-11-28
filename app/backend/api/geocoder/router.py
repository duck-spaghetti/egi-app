"""Dedicated versioned HTTP router; all geographic behavior belongs to Geocoder."""
from dataclasses import asdict
import json
from fastapi import APIRouter, Depends, Request
from ..preparations.http import PreparationRoute, Failure, bounded_bytes, error_response, reply
from ..preparations.http import unique_object, reject_constant
from ...geocoding import AddressInput, Geocoder
from .dependencies import owner
from .schemas import Address, CoordinateInput
from .schemas import ResolveInput
from ...geocoding import ResolutionRequest
from ..moderation.router import moderation
from ..preparations.http import session
from .evidence import signed_proposal


class GeocoderRoute(PreparationRoute):
    """Bound streamed request bodies before FastAPI parses their schemas."""

    def get_route_handler(self):
        """Reuse private error handling while enforcing the 16 KiB wire bound."""
        original = super().get_route_handler()

        async def handle(request: Request):
            """Cache only a successfully bounded body for normal schema parsing."""
            try:
                request._body = await bounded_bytes(request, 16 * 1024)
                json.loads(request._body, object_pairs_hook=unique_object, parse_constant=reject_constant)
            except Failure as error:
                response = error_response(error.status, error.code)
                response.headers['Cache-Control'] = 'no-store'
                return response
            except (ValueError, UnicodeError, RecursionError):
                response = error_response(422, 'invalid_request')
                response.headers['Cache-Control'] = 'no-store'
                return response
            return await original(request)
        return handle


router = APIRouter(prefix='/api/geocoder/v1', tags=['geocoder'], route_class=GeocoderRoute)


@router.post('/normalize')
def normalize(body: Address, module: Geocoder = Depends(owner)):
    """Return preserved address components and local normalization diagnoses."""
    return reply(asdict(module.normalize(AddressInput(**body.model_dump()))))


@router.post('/coordinates')
def coordinates(body: CoordinateInput, module: Geocoder = Depends(owner)):
    """Return a typed source-coordinate reading without provider lookup."""
    return reply(asdict(module.read_coordinates(body.coordinates)))


@router.post('/resolve')
async def resolve(body: ResolveInput, request: Request, module: Geocoder = Depends(owner)):
    """Resolve outside editorial transactions and recheck scoped revisions afterwards."""
    if bool(body.row_id) != bool(body.input_revision):
        raise Failure(422, 'input_revision_required')
    if body.row_id:
        await check_row(request, body.row_id, body.input_revision)
    result = await module.resolve(ResolutionRequest(AddressInput(**body.address.model_dump()),
                                                    body.coordinates, body.input_revision))
    if body.row_id:
        await check_row(request, body.row_id, body.input_revision)
    else:
        # Revocation during an external wait must invalidate the returned proposal.
        from starlette.concurrency import run_in_threadpool
        await run_in_threadpool(owner, request)
    data = result.to_dict()
    data['proposal_token'] = signed_proposal(moderation(request), session(request), result)
    status = 429 if result.outcome == 'deferred' else 503 if result.outcome == 'failed' else 200
    response = reply(data, status)
    retries = [a['retry_after'] for a in result.attempts if a.get('retry_after')]
    if status == 429 and retries:
        response.headers['Retry-After'] = str(max(retries))
    return response


async def check_row(request, row_id, expected):
    """Use the existing permission-aware M2 reader before and after external work."""
    from uuid import UUID
    from ..preparations.http import execute
    try:
        row = UUID(row_id)
    except ValueError:
        raise Failure(422, 'invalid_request') from None
    rows = await execute(request, 'SELECT preparation.moderation_selection(%s::uuid[]) AS result', ([row],))
    if len(rows) != 1:
        raise Failure(404, 'worksheet_row_unavailable')
    if str(rows[0]['row_head']) != expected:
        raise Failure(409, 'worksheet_head_changed')
