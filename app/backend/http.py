"""Bound request streams and reject ambiguous JSON without retaining input.

Failure carries only safe protocol attributes. bounded_bytes limits chunked bodies;
unique_object and reject_constant enforce strict JSON for public and private APIs.
"""

class Failure(Exception):
    """Carry an application-controlled status and non-sensitive error code."""

    def __init__(self, status, code):
        """Keep only the safe response attributes."""
        self.status, self.code = status, code



async def bounded_bytes(request, maximum):
    """Stop reading at the bound even without Content-Length or with chunked input."""
    declared = request.headers.get('content-length')
    if declared is not None and (not declared.isascii() or not declared.isdecimal() or len(declared) > 20 or int(declared) > maximum):
        raise Failure(413 if declared.isdecimal() else 422, 'input_too_large' if declared.isdecimal() else 'invalid_request')
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > maximum:
            raise Failure(413, 'input_too_large')
        body.extend(chunk)
    return bytes(body)


def unique_object(pairs):
    """Reject duplicate JSON keys rather than accepting an ambiguous receipt body."""
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError('duplicate_key')
        result[key] = value
    return result



def reject_constant(_):
    """Reject NaN and Infinity accepted by the permissive Python JSON decoder."""
    raise ValueError('non_json_number')


