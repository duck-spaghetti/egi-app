"""Validate bounded, same-origin Community commands before any operation."""

import json

from fastapi import HTTPException
from pydantic import ValidationError

from ...http import Failure, bounded_bytes, reject_constant, unique_object
from ..moderation.service import BrowserSession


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
