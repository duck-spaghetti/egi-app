"""Bound tool metadata and route only already authorized operations."""
from dataclasses import dataclass


@dataclass(frozen=True)
class Capability:
    """A session-qualified observation, without credentials."""
    service: str
    context: str
    operations: frozenset
    verified_at: str
    visibility: str


def select_route(capabilities, operation, visibility, *, authorized, invalidated=()):
    """Select a verified route within the same visibility and authorization."""
    if not authorized:
        return None
    return next((entry.service for entry in capabilities
                 if entry.service not in invalidated and entry.visibility == visibility
                 and operation in entry.operations), None)


def reconcile(marker, matches):
    """Require a unique readback before treating an uncertain write as completed."""
    if not marker:
        return 'unresolved'
    count = sum(item.get('marker') == marker for item in matches)
    return 'confirmed' if count == 1 else 'unresolved'


def discover(metadata, terms, limit=12):
    """Return relevant operation metadata with an explicit omission indicator."""
    if not 1 <= limit <= 100:
        raise ValueError('Invalid metadata limit')
    selected = [item for item in metadata if all(term.lower() in item['name'].lower() for term in terms)]
    return {'operations': [{'name': item['name'], 'description': item['description'][:400]}
                           for item in selected[:limit]],
            'truncated': len(selected) > limit or any(len(item['description']) > 400 for item in selected[:limit])}
