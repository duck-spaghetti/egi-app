"""Bound provider HTTP with private cache, cancellation and same-host coordination."""
import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
import fcntl
import hashlib
import json
import os
from pathlib import Path
import tempfile
import time
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx


class TransportFailure(Exception):
    """Carry safe technical state without leaking provider URLs or source text."""

    def __init__(self, code, retry_after=None):
        """Keep only bounded application-controlled failure metadata."""
        self.code, self.retry_after = code, retry_after


@asynccontextmanager
async def file_lock(path: Path, deadline: float):
    """Acquire a same-host advisory lock without blocking the event loop."""
    fd = os.open(path, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
    try:
        while True:
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise TransportFailure('deadline_exceeded') from None
                await asyncio.sleep(min(.02, max(0, deadline - time.monotonic())))
        yield fd
    finally:
        fcntl.flock(fd, fcntl.LOCK_UN)
        os.close(fd)


class HttpTransport:
    """Own private operational responses, never canonical position verification."""

    def __init__(self, cache: Path, rate_file: Path, *, sender=None, interval=1.0,
                 timeout=8.0, positive_ttl=30 * 86400, negative_ttl=86400, limit=10000):
        """Bind operator settings and an optional HTTP adapter for controlled tests."""
        if min(interval, timeout, positive_ttl, negative_ttl, limit) <= 0:
            raise ValueError('Positive Geocoder transport limits required')
        self.cache, self.rate_file = Path(cache), Path(rate_file)
        self.sender, self.interval, self.timeout = sender, interval, timeout
        self.positive_ttl, self.negative_ttl, self.limit = positive_ttl, negative_ttl, limit
        self.cache.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.rate_file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)

    async def fetch(self, provider, url, scope, deadline):
        """Coalesce same-scope questions and cache only validated successful replies."""
        parsed = urlsplit(url)
        public_query = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True)
                        if k.casefold() not in ('key', 'apikey', 'token', 'access_token')]
        identity_url = urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urlencode(public_query), ''))
        key = hashlib.sha256(json.dumps([provider, identity_url, scope, 1]).encode()).hexdigest()
        path = self.cache / (key + '.json')
        # One short-lived lock per scope serializes cache writes and coalesces callers.
        # A global cache lock keeps lock-file cardinality bounded by configuration.
        async with file_lock(self.cache / 'requests.lock', deadline):
            cached = self._read(path)
            if cached and cached.get('expires_at', 0) > time.time():
                return {**cached, 'cache_state': 'hit'}
            await self._throttle(provider, deadline)
            remaining = min(self.timeout, deadline - time.monotonic())
            if remaining <= 0:
                raise TransportFailure('deadline_exceeded')
            try:
                raw = await asyncio.wait_for(self._request(url, remaining), remaining)
            except (TimeoutError, httpx.TimeoutException):
                raise TransportFailure('timeout') from None
            except httpx.HTTPStatusError as error:
                status = error.response.status_code
                if status == 404 and provider == 'locationiq':
                    # LocationIQ documents HTTP 404 as a successful no-location
                    # search result. This fixed adapter never requests map tiles.
                    raw = b'[]'
                elif status in (401, 403):
                    raise TransportFailure('provider_access_denied') from None
                elif status == 429:
                    retry = retry_seconds(error.response.headers.get('Retry-After'))
                    self._write(self._cooldown_path(provider), {'until': time.time() + retry})
                    raise TransportFailure('rate_limited', retry) from None
                else:
                    raise TransportFailure('upstream_unavailable') from None
            except httpx.HTTPError:
                raise TransportFailure('upstream_unavailable') from None
            try:
                payload = json.loads(raw, parse_constant=reject_constant)
                valid = isinstance(payload, list) if provider.startswith(('nominatim', 'locationiq')) else (
                    isinstance(payload, dict) and isinstance(payload.get(
                        'results' if provider == 'opencage' else 'features'), list))
                if not valid:
                    raise ValueError('Invalid provider envelope')
                # Bound structural nesting as well as bytes before caching or
                # allowing deeply nested provider metadata into a response.
                pending = [(payload, 0)]
                while pending:
                    value, depth = pending.pop()
                    if depth > 32:
                        raise ValueError('Provider nesting limit')
                    if isinstance(value, dict):
                        pending.extend((child, depth + 1) for child in value.values())
                    elif isinstance(value, list):
                        pending.extend((child, depth + 1) for child in value)
            except (ValueError, UnicodeError, RecursionError):
                raise TransportFailure('malformed_response') from None
            empty = not (payload if isinstance(payload, list) else payload.get('features', payload.get('results')))
            observed = time.time()
            result = {'payload': payload, 'digest': hashlib.sha256(raw).hexdigest(),
                      'retrieved_at': datetime.fromtimestamp(observed, timezone.utc).isoformat(),
                      'expires_at': observed + (self.negative_ttl if empty else self.positive_ttl)}
            self._write(path, result)
            self._prune()
            return {**result, 'cache_state': 'miss'}

    async def _request(self, url, timeout):
        """Stream decompressed bytes under a total operation timeout and size bound."""
        async with httpx.AsyncClient(transport=self.sender, follow_redirects=False, timeout=timeout,
                                     trust_env=False) as client:
            async with client.stream('GET', url, headers={
                    'User-Agent': 'EGI/0.3 (moderator civic lookup; operator-configured)',
                    'Accept': 'application/json'}) as response:
                response.raise_for_status()
                raw = bytearray()
                async for chunk in response.aiter_bytes():
                    raw.extend(chunk)
                    if len(raw) > 512 * 1024:
                        raise TransportFailure('response_too_large')
                return bytes(raw)

    async def _throttle(self, provider, deadline):
        """Coordinate starts with the existing directory search's rate-file format."""
        while True:
            async with file_lock(self.rate_file, deadline) as fd:
                cooldown = self._read(self._cooldown_path(provider))
                retry = (cooldown or {}).get('until', 0) - time.time()
                if retry > 0:
                    raise TransportFailure('rate_limited', max(1, int(retry + 1)))
                os.lseek(fd, 0, os.SEEK_SET)
                previous = os.read(fd, 128).decode()
                try:
                    wait = max(0, min(self.interval, self.interval - (time.time() - float(previous or 0))))
                except ValueError:
                    raise TransportFailure('rate_state_invalid') from None
                if wait <= 0:
                    os.lseek(fd, 0, os.SEEK_SET)
                    os.ftruncate(fd, 0)
                    os.write(fd, str(time.time()).encode())
                    return
            if time.monotonic() + wait >= deadline:
                raise TransportFailure('deadline_exceeded')
            await asyncio.sleep(wait)

    def _cooldown_path(self, provider):
        """Use a non-sensitive bounded provider identifier for shared cooldowns."""
        return self.rate_file.parent / (hashlib.sha256(provider.encode()).hexdigest() + '.cooldown')

    @staticmethod
    def _read(path):
        """Treat absent or damaged technical cache as a miss, never verification."""
        try:
            if path.stat().st_size > 1024 * 1024:
                return None
            with path.open(encoding='utf-8') as stream:
                value = json.load(stream)
            return value if isinstance(value, dict) else None
        except (OSError, ValueError, RecursionError):
            return None

    @staticmethod
    def _write(path, value):
        """Atomically publish an owner-only operational file."""
        fd, name = tempfile.mkstemp(dir=path.parent, prefix='.geocoder-')
        try:
            with os.fdopen(fd, 'w', encoding='utf-8') as stream:
                json.dump(value, stream, ensure_ascii=False)
            os.replace(name, path)
        finally:
            if os.path.exists(name):
                os.unlink(name)

    def _prune(self):
        """Evict oldest cached responses within the bounded private cache."""
        files = sorted(self.cache.glob('*.json'), key=lambda p: p.stat().st_mtime)
        for path in files[:-self.limit]:
            path.unlink(missing_ok=True)


def retry_seconds(value):
    """Honor numeric or HTTP-date Retry-After, defaulting to a 60-second cooldown."""
    try:
        seconds = int(value)
    except (TypeError, ValueError):
        try:
            seconds = int(parsedate_to_datetime(value).timestamp() - time.time())
        except (TypeError, ValueError, OverflowError):
            seconds = 60
    return max(1, min(seconds, 31 * 86400))


def reject_constant(value):
    """Refuse non-JSON NaN/Infinity before they enter attributable observations."""
    raise ValueError('Non-finite JSON constant')
