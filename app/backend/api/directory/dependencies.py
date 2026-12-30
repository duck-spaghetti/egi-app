"""Resolve the directory Module owned by the requesting application."""
from uuid import UUID

from fastapi import HTTPException, Request

from .published import PublishedDirectory


def selector(request, name):
    """Refuse duplicate or malformed public identifiers even if one looks usable."""
    values = request.query_params.getlist(name)
    if not values:
        return None
    if len(values) != 1:
        raise HTTPException(422)
    try:
        return UUID(values[0])
    except ValueError:
        raise HTTPException(422) from None



def directory(request: Request):
    """Inject this app's directory behavior, never a module-global instance."""
    resources = request.app.state.resources
    if resources.community:
        return PublishedDirectory(resources.community.public, selector(request, "catalogue_id"),
                                  selector(request, "territory_id"), selector(request, "release_id"),
                                  selector(request, "version"))
    return resources.directory
