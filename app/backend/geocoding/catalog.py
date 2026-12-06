"""Construct the explicitly bounded free-test catalog without altering app settings."""
import os
from pathlib import Path
from .managed import Geoapify, LocationIQ, OpenCage
from .policy import FreeTestTransport, PolicyProvider
from .providers import Nominatim, Photon


def free_test_catalog(root, *, environment=None, sender=None, rate_file=None):
    """Read server-owned keys and return five real adapters with plan-specific cache."""
    root = Path(root)
    env = os.environ if environment is None else environment
    values = []
    for name, adapter, variable, ttl in (
            ('photon', Photon, None, 30*86400), ('nominatim', Nominatim, None, 30*86400),
            ('geoapify', Geoapify, 'GEOAPIFY_API_KEY', 30*86400),
            ('locationiq', LocationIQ, 'LOCATIONIQ_API_KEY', 48*3600),
            ('opencage', OpenCage, 'OPENCAGE_API_KEY', 30*86400)):
        key = env.get(variable, '') if variable else None
        transport = FreeTestTransport(root/name, Path(rate_file) if rate_file else root/'rate', root/'budget.json', interval=1.1,
                                      positive_ttl=ttl, negative_ttl=min(86400, ttl), sender=sender)
        instance = adapter(transport, key) if variable else adapter(transport)
        values.append(PolicyProvider(instance, instance.capabilities, configured=bool(key) if variable else True))
    return tuple(values)
