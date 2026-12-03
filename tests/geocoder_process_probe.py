"""Child-process transport fixture for observing same-host coalescing."""
import asyncio
import os
from pathlib import Path
import sys
import httpx
from app.backend.geocoding import AddressInput, Geocoder, ResolutionRequest
from app.backend.geocoding.providers import Nominatim
from app.backend.geocoding.transport import HttpTransport
from tests.test_geocoder import Registry


async def run(root):
    """Resolve the same question in independent processes with a shared private cache."""
    async def handler(request):
        """Count each HTTP attempt through an atomic append, then return no match."""
        fd = os.open(root / 'calls', os.O_CREAT | os.O_APPEND | os.O_WRONLY, 0o600)
        try:
            os.write(fd, b'call\n')
        finally:
            os.close(fd)
        await asyncio.sleep(.05)
        return httpx.Response(200, json=[])
    transport = HttpTransport(root / 'cache', root / 'rate', sender=httpx.MockTransport(handler))
    result = await Geocoder(Registry(), [Nominatim(transport)]).resolve(
        ResolutionRequest(AddressInput('Via Prova 12', 'Roma')))
    if result.outcome != 'missing':
        raise RuntimeError('Unexpected process fixture result')


if __name__ == '__main__':
    asyncio.run(run(Path(sys.argv[1])))
