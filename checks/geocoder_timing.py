"""Measure controlled class, native registry and HTTP costs against retained M2 code."""
import argparse
import asyncio
import json
from pathlib import Path
from statistics import median
import subprocess
import sys
import time
import types
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.append(str(ROOT))


def samples(operation, count=20):
    """Return median milliseconds after one warmup, without a performance assertion."""
    operation()
    values = []
    for _ in range(count):
        start = time.perf_counter()
        operation()
        values.append((time.perf_counter() - start) * 1000)
    return round(median(values), 3)


def main():
    """Use only a temporary native fixture, recording the imported implementation."""
    from app.backend.geocoding import AddressInput, Geocoder, ResolutionRequest
    from app.backend.geocoding.registry import ConnectedRegistry
    from app.backend.api.moderation.auth import token_hash
    from tests.test_geocoder_http_native import GeocoderHttpTests as Fixture
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    Fixture.setUpClass()
    case = Fixture('test_geocoder_editorial_registry_is_native_and_short_lived')
    try:
        client, headers = case.geo_browser()
        case.test_civic_lookup_uses_verified_points_before_provider_fallback()
        desk = Fixture.app.state.resources.moderation.desk
        old = types.ModuleType('app.backend.api.preparations._retained_m2_timing')
        old.__package__ = 'app.backend.api.preparations'
        source = subprocess.check_output(['git', '-C', str(ROOT), 'show',
            '7d941ec97657c5961667b6acced7f7696993ad88:app/backend/api/preparations/geography.py'])
        exec(compile(source, '<retained M2>', 'exec'), old.__dict__)
        question = ResolutionRequest(AddressInput('Via Prova 32A', 'Roma'))
        with desk.acting(token_hash('mod1')) as (connection, _):
            module = Geocoder(ConnectedRegistry(connection))
            baseline = samples(lambda: old.resolve_position(connection, old.RetainedGeocoders(),
                                                              'IT', 'Roma', 'Via Prova 32A'))
            current = samples(lambda: asyncio.run(module.resolve(question)))
        router = samples(lambda: client.post('/api/geocoder/v1/resolve', headers=headers,
            json={'address': {'country': 'IT', 'municipality': 'Roma', 'line1': 'Via Prova 32A'}}).raise_for_status())
        async def controlled_transport():
            """Measure one cold response and repeated cache hits without external HTTP."""
            import httpx
            from app.backend.geocoding.providers import Nominatim
            from app.backend.geocoding.transport import HttpTransport
            from tests.test_geocoder import Registry
            calls = []
            def handler(request):
                """Count the single fake HTTP call and return a valid empty response."""
                calls.append(request)
                return httpx.Response(200, json=[])
            with tempfile.TemporaryDirectory() as folder:
                root = Path(folder)
                transport = HttpTransport(root / 'cache', root / 'rate', sender=httpx.MockTransport(handler))
                module = Geocoder(Registry(), [Nominatim(transport)])
                start = time.perf_counter()
                await module.resolve(question)
                cold = (time.perf_counter() - start) * 1000
                values = []
                for _ in range(20):
                    start = time.perf_counter()
                    await module.resolve(question)
                    values.append((time.perf_counter() - start) * 1000)
                return {'cold_fake_http_ms': round(cold, 3), 'warm_cache_ms': round(median(values), 3),
                        'fake_http_calls': len(calls)}
        controlled = asyncio.run(controlled_transport())
        report = {'baseline_m2': '7d941ec97657c5961667b6acced7f7696993ad88',
                  'implementation': str(sys.modules[Geocoder.__module__].__file__), 'samples': 20,
                  'median_ms': {'m2_verified_inside_transaction': baseline,
                                'class_verified_inside_transaction_including_async_runner': current,
                                'router_verified_including_fresh_authorization': router},
                  'controlled_transport': controlled, 'provider_calls': 0,
                  'note': 'Native local registry hit and fake HTTP; no claim about live provider latency.'}
        args.output.write_text(json.dumps(report, indent=2) + '\n')
        print(json.dumps(report))
    finally:
        case.doCleanups()
        Fixture.doClassCleanups()


if __name__ == '__main__':
    main()
