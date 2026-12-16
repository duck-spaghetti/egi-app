"""Serve anonymous, bounded POST requests to the local read-only address catalogue.

CatalogueRoute keeps errors content-free. read_input validates strict closed JSON;
suggest and address dispatch only to the local catalogue in a worker thread.
"""
import json
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import BaseModel, ConfigDict, Field, StrictBool, ValidationError
from starlette.concurrency import run_in_threadpool

from ..http import Failure, bounded_bytes, unique_object, reject_constant

Text = Annotated[str, Field(strict=True, max_length=200, pattern=r'^[^\x00]*$')]
Street = Annotated[str, Field(strict=True, pattern=r'^[0-9]{1,10}$')]


class SuggestInput(BaseModel):
    """Preserve original text and reject coercion, unknown keys and oversized fields."""
    model_config = ConfigDict(extra='forbid', hide_input_in_errors=True)
    query: Text
    street_id: Street | None = None
    snapshot_id: UUID | None = None
    input_revision: Text | None = None
    allow_approximate_coordinates: StrictBool = False


class AddressInput(BaseModel):
    """Require the selected street and snapshot before composing an optional civic."""
    model_config = ConfigDict(extra='forbid', hide_input_in_errors=True)
    street_id: Street
    snapshot_id: UUID
    civic: Text | None = None
    input_revision: Text | None = None
    allow_approximate_coordinates: StrictBool = False


class CatalogueRoute(APIRoute):
    """Contain public catalogue errors without exposing submitted text or DB details."""

    def get_route_handler(self):
        """Wrap each response with safe errors and privacy headers."""
        original = super().get_route_handler()

        async def handle(request):
            """Return only controlled codes and opaque correlation identifiers on failure."""
            try:
                response = await original(request)
            except Failure as error:
                response = JSONResponse({'schema_version': 1, 'code': error.code,
                                         'request_id': str(uuid4())}, status_code=error.status)
            except Exception as error:
                identifier = request.app.state.resources.diagnostics.record('internal_error', error)
                response = JSONResponse({'schema_version': 1, 'code': 'internal_error',
                                         'request_id': identifier}, status_code=500)
            response.headers.update({'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'})
            return response
        return handle


router = APIRouter(prefix='/api/address-catalog/v1', route_class=CatalogueRoute)


async def read_input(request, model):
    """Validate bounded strict JSON; never put search inputs in URL parameters."""
    if request.url.query or request.headers.get('content-type', '').split(';')[0].strip().lower() != 'application/json':
        raise Failure(422, 'invalid_request')
    body = await bounded_bytes(request, 16384)
    try:
        value = json.loads(body.decode('utf-8'), object_pairs_hook=unique_object, parse_constant=reject_constant)
        json.dumps(value, ensure_ascii=False, allow_nan=False).encode('utf-8')
        result = model.model_validate(value)
        # UUID validation must not coerce numeric/array/object JSON values.
        if 'snapshot_id' in value and value['snapshot_id'] is not None and not isinstance(value['snapshot_id'], str):
            raise ValueError('invalid_snapshot')
    except (ValueError, UnicodeError, RecursionError, ValidationError):
        raise Failure(422, 'invalid_request') from None
    return result.model_dump(mode='json')


def catalogue(request):
    """Select only the configured local catalogue; absence never invokes a geocoder."""
    selected = request.app.state.resources.address_catalog
    if selected is None:
        raise Failure(503, 'catalogue_unavailable')
    return selected


@router.post('/suggest')
async def suggest(request: Request):
    """Return at most ten progressive suggestions with optional local estimates."""
    values = await read_input(request, SuggestInput)
    return await run_in_threadpool(catalogue(request).suggest, **values)


@router.post('/address')
async def address(request: Request):
    """Compose a pinned street/civic and distinguish censused and free addresses."""
    values = await read_input(request, AddressInput)
    return await run_in_threadpool(catalogue(request).address, **values)


@router.post('/map-point')
async def map_point(request: Request):
    """Return source provenance and a separately attributed EPSG:4326 map point."""
    values = await read_input(request, AddressInput)
    return await run_in_threadpool(catalogue(request).map_point, **values)
