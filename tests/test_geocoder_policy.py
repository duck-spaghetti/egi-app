"""Prove capability and shared outbound budgets without spending real quota."""
import tempfile
import time
import unittest
from pathlib import Path
import httpx
from app.backend.geocoding.policy import FreeTestTransport, PolicyProvider
from app.backend.geocoding.providers import Nominatim
from app.backend.geocoding.transport import TransportFailure


class PolicyTests(unittest.IsolatedAsyncioTestCase):
    """Check the externally observable no-call and bounded-call outcomes."""

    async def test_unsupported_and_no_key_never_call(self):
        """Missing credentials and forbidden autocomplete stop before transport."""
        provider = PolicyProvider(Nominatim(None), ('resolve',), configured=False)
        self.assertEqual((await provider.autocomplete(None, 0, '')).code, 'unsupported_operation')
        self.assertEqual((await provider.search(None, 0, '')).code, 'not_configured')

    async def test_actual_starts_share_budget_but_cache_does_not_spend(self):
        """Separate transport instances share the same session/account reservation."""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            calls = []
            def send(request):
                """Return a successful synthetic upstream envelope at the HTTP seam."""
                calls.append(request)
                return httpx.Response(200, json=[])
            def transport():
                """Construct independent transports sharing operational files."""
                return FreeTestTransport(root/'cache', root/'rate', root/'budget.json',
                    sender=httpx.MockTransport(send), interval=.001, daily_limit=5, session_limit=1)
            first, second = transport(), transport()
            await first.fetch('nominatim.test', 'https://example.test/?q=one', 'scope', time.monotonic()+2)
            await second.fetch('nominatim.test', 'https://example.test/?q=one', 'scope', time.monotonic()+2)
            with self.assertRaises(TransportFailure) as caught:
                await second.fetch('nominatim.test', 'https://example.test/?q=two', 'scope', time.monotonic()+2)
            self.assertEqual(caught.exception.code, 'quota_exhausted')
            self.assertEqual(len(calls), 1)
