"""Apply owner-configured capabilities and shared free-test request budgets."""
from contextvars import ContextVar
from dataclasses import dataclass, replace
import hashlib
import json
from pathlib import Path
import re
import time
from urllib.parse import urlsplit

from .models import ProviderReply
from .transport import HttpTransport, TransportFailure, file_lock


class FreeTestTransport(HttpTransport):
    """Bound actual outbound starts across processes, providers and lab sessions."""

    def __init__(self, cache, rate_file, budget_file, *, daily_limit=100, session_limit=50, **kwargs):
        """Set conservative local caps; these do not replace account-side quotas."""
        super().__init__(cache, rate_file, **kwargs)
        self.budget_file = Path(budget_file)
        self.daily_limit, self.session_limit = daily_limit, session_limit
        self.context = ContextVar('geocoder_free_test_context')
        self.observation = ContextVar('geocoder_free_test_cache', default=None)

    async def fetch(self, provider, url, scope, deadline):
        """Bind per-request context without storing secrets in operational state."""
        token = self.context.set((provider, scope, deadline))
        self.observation.set(None)
        try:
            result = await super().fetch(provider, url, scope, deadline)
            self.observation.set(result.get('cache_state'))
            return result
        finally:
            self.context.reset(token)

    async def _request(self, url, timeout):
        """Reserve only cache-miss starts, then perform the real bounded HTTP call."""
        provider, scope, deadline = self.context.get()
        async with file_lock(self.budget_file.with_suffix('.lock'), deadline):
            day = int(time.time() // 86400)
            state = self._read(self.budget_file) or {}
            if state.get('day') != day:
                state = {'day': day, 'providers': {}, 'sessions': {}}
            identity = hashlib.sha256(scope.encode()).hexdigest()
            count = state['providers'].get(provider, 0)
            session = state['sessions'].get(identity, 0)
            if count >= self.daily_limit or session >= self.session_limit:
                raise TransportFailure('quota_exhausted')
            if identity not in state['sessions'] and len(state['sessions']) >= 256:
                raise TransportFailure('quota_exhausted')
            state['providers'][provider] = count + 1
            state['sessions'][identity] = session + 1
            self._write(self.budget_file, state)
        return await super()._request(url, timeout)


@dataclass(frozen=True)
class AutocompleteRequest:
    """A partial query with explicit territory and caller-owned input revision."""

    text: str
    city: str = ''
    country: str = 'IT'
    language: str = 'it'
    input_revision: str | None = None
    region: str = ''
    prefer_city: str = ''

    def __post_init__(self):
        """Reject malformed or oversized typed requests before provider work."""
        if any(not isinstance(v, str) or len(v) > limit for v, limit in (
                (self.text, 2000), (self.city, 200), (self.country, 2), (self.language, 12),
                (self.region, 200), (self.prefer_city, 200))):
            raise ValueError('Invalid autocomplete fields')
        if not re.fullmatch('[A-Za-z]{2}', self.country) or not re.fullmatch('[a-z]{2}(?:-[A-Z]{2})?', self.language):
            raise ValueError('Explicit country and language required')
        if self.input_revision is not None and (not isinstance(self.input_revision, str) or len(self.input_revision) > 200):
            raise ValueError('Invalid input revision')


class PolicyProvider:
    """Expose only operations explicitly supported and enabled by the operator."""

    def __init__(self, adapter, capabilities, *, configured=True):
        """Bind trusted capability and credential availability without exposing keys."""
        self.adapter, self.capabilities = adapter, frozenset(capabilities)
        self.configured, self.name = configured, adapter.name
        self.transport = getattr(adapter, 'transport', None)

    @property
    def public(self):
        """Retain the underlying endpoint's batch/sync eligibility."""
        return self.adapter.public

    def status(self):
        """Describe safe operational readiness, never credentials or request URLs."""
        return {'provider': self.name, 'operations': sorted(self.capabilities),
                'configured': self.configured, 'public': self.public}

    async def search(self, address, deadline, scope):
        """Reject missing credentials and unsupported resolution before transport."""
        return await self._call('resolve', address, deadline, scope)

    async def autocomplete(self, request, deadline, scope):
        """Reject unsupported autocomplete instead of emulating it with geocoding."""
        return await self._call('autocomplete', request, deadline, scope)

    async def _call(self, operation, question, deadline, scope):
        """Keep policy failures explicit and route only to declared capabilities."""
        if operation not in self.capabilities:
            return ProviderReply(code='unsupported_operation')
        if not self.configured:
            return ProviderReply(code='not_configured')
        method = self.adapter.search if operation == 'resolve' else self.adapter.autocomplete
        result = await method(question, deadline, scope)
        if hasattr(self.transport, 'observation'):
            result = replace(result, cache_state=self.transport.observation.get())
        return result
