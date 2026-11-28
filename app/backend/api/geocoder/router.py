"""Dedicated versioned HTTP router; all geographic behavior belongs to Geocoder."""
from dataclasses import asdict
from fastapi import APIRouter, Depends, Request
from ..preparations.http import PreparationRoute, Failure, bounded_bytes, error_response, reply
from ...geocoding import AddressInput, Geocoder
from .dependencies import owner
from .schemas import Address, CoordinateInput


class GeocoderRoute(PreparationRoute):
    """Bound streamed request bodies before FastAPI parses their schemas."""

    def get_route_handler(self):
        """Reuse private error handling while enforcing the 16 KiB wire bound."""
        original = super().get_route_handler()

        async def handle(request: Request):
            """Cache only a successfully bounded body for normal schema parsing."""
            try:
                request._body = await bounded_bytes(request, 16 * 1024)
            except Failure as error:
                response = error_response(error.status, error.code)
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
