"""Resolve the directory Module owned by the requesting application."""
from fastapi import Request

def directory(request: Request):
    """Inject this app's directory behavior, never a module-global instance."""
    resources = request.app.state.resources
    if resources.community:
        return resources.community.public
    return resources.directory
