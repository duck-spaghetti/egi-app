"""Validate bounded, same-origin Community commands before any operation."""

from collections import OrderedDict, deque
import json
from threading import Lock
from time import monotonic

from fastapi import HTTPException
from pydantic import ValidationError

from ...http import Failure, bounded_bytes, reject_constant, unique_object
from ..moderation.service import BrowserSession


class ArrivalLimits:
    """Bound anonymous attempts per peer and application without retaining request bodies."""

    def __init__(self):
        """Keep a finite number of short-lived buckets independent of catalogue or code."""
        self.peers = OrderedDict()
        self.lock = Lock()

    def check(self, request, purpose):
        """Apply a sliding minute before SQL. Ignore untrusted forwarding headers."""
        if not request.client:
            raise HTTPException(403)
        maximum = {"submit": 20, "status": 30, "login": 20}[purpose]
        key = (request.client.host, purpose)
        with self.lock:
            now = monotonic()
            while self.peers and next(iter(self.peers.values()))[-1] <= now - 60:
                self.peers.popitem(last=False)
            if key not in self.peers and len(self.peers) >= 4096:
                raise HTTPException(429)
            attempts = self.peers.setdefault(key, deque())
            while attempts and attempts[0] <= now - 60:
                attempts.popleft()
            if len(attempts) >= maximum:
                raise HTTPException(429)
            attempts.append(now)
            self.peers.move_to_end(key)


async def command(request, model, maximum=65536, *, query=frozenset()):
    """Keep ambiguous keys, non-finite numbers and private codes out of URLs and logs."""
    if not BrowserSession.same_origin(request):
        raise HTTPException(403)
    media = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if request.query_params.keys() - query or media != "application/json":
        raise HTTPException(422)
    try:
        data = await bounded_bytes(request, maximum)
        value = json.loads(data.decode(), object_pairs_hook=unique_object, parse_constant=reject_constant)
        json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
        return model.model_validate(value)
    except Failure as error:
        raise HTTPException(error.status) from None
    except (ValueError, RecursionError, ValidationError):
        raise HTTPException(422) from None
