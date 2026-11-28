"""Bind existing verified moderation identity to one Geocoder invocation."""
from fastapi import Request
from ..moderation.router import moderation
from ..preparations.http import session
from ...geocoding import Geocoder
from ...geocoding.registry import EditorialRegistry


def owner(request: Request) -> Geocoder:
    """Authenticate every POST before exposing even the local Geocoder operations."""
    digest = session(request, True)
    module = moderation(request)
    with module.desk.acting(digest):
        pass
    return Geocoder(EditorialRegistry(module.desk, digest), request.app.state.resources.civic_providers,
                    scope=digest)
