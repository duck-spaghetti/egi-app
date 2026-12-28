"""Bind existing local Community consumers to one verified preparation per request.

The legacy adapter is deliberately limited to its complete CM aggregate/selected
reviewer namespace. It fails visibly on unsupported contexts instead of reading
another preparation. New library/geographic providers keep their exact factories.
"""
from contextvars import ContextVar
from contextlib import contextmanager
from dataclasses import dataclass
import re
from uuid import UUID

from fastapi.responses import JSONResponse, RedirectResponse
import psycopg
from starlette.concurrency import run_in_threadpool

from . import RUN
from .library import LibraryFailure, database_failure

CURRENT = ContextVar('egi_local_preparation_operation', default=None)
LEGACY_RUN = {'archive': RUN, 'run': 'reviewer-tools-pilot'}
BLOCKED = {'/api/queue/publish', '/community/anteprima', '/community/contributi',
           '/community/inserimento', '/community/foglio', '/api/queue/community'}


@dataclass(frozen=True)
class Operation:
    """Keep the verified request/target immutable while worker threads run its queries."""
    request: object
    sessions: object
    preparation: UUID
    mutation: bool

    def verified(self):
        """Open the configured verified transaction without changing identity or target."""
        return self.sessions.transactions(self.request, mutation=self.mutation,
            preparation_id=self.preparation, purpose='catalogue')()


    @contextmanager
    def connection(self):
        """Validate the legacy namespace/membership within the actual consuming transaction."""
        with self.verified() as db:
            before, response = validate_legacy(db, self)
            if response is not None:
                raise LibraryFailure(503, 'context_unavailable')
            yield db
            after, response = validate_legacy(db, self)
            if response is not None or before['metadata_revision'] != after['metadata_revision']:
                raise LibraryFailure(409, 'preparation_changed')


def template_context(request):
    """Supply only real local destinations and the current server-verified preparation."""
    if not getattr(request.app.state, 'preparation_library_mounted', False):
        return {}
    map_destination = getattr(request.app.state, 'catalogue_map_destination', None)
    destinations = {'preparations': {'available': True}, 'publication': {'available': False, 'reason': 'Pubblicazione non disponibile'}}
    if callable(map_destination):
        destinations['map'] = map_destination(request, getattr(request.state, 'preparation_id', None))
    context = {'current_preparation_id': getattr(request.state, 'preparation_id', None),
        'community_destinations': destinations,
        'community_intake_available': getattr(request.app.state, 'community_intake_available', False)}
    # A page that rendered its own verified preparation keeps it when the request has none.
    descriptor = getattr(request.state, 'preparation', None)
    if descriptor:
        context['current_preparation'] = context_summary(descriptor)
    return context


def context_summary(descriptor):
    """What the navigation shows of a verified preparation; it carries no capability or grant."""
    return {key: descriptor.get(key) for key in ('preparation_id', 'title', 'state', 'binding_kind')}


def selection(request, default):
    """Honor an explicit preparation, reject ambiguity, and never fall back from invalid input."""
    values = request.query_params.getlist('preparation')
    if len(set(values)) > 1:
        raise LibraryFailure(422, 'invalid_context')
    if request.query_params.get('catalogue') is not None or request.headers.get('x-egi-local-catalogue') is not None:
        validate = getattr(request.app.state, 'catalogue_validate_context', None)
        if not callable(validate):
            raise LibraryFailure(503, 'context_unavailable')
        selected = validate(request)
        if selected['preparation_id'] is None:
            raise LibraryFailure(422, 'preparation_required')
        try:
            if values and any(UUID(value)!=UUID(selected['preparation_id']) for value in values):
                raise LibraryFailure(422, 'invalid_context')
            return UUID(selected['preparation_id'])
        except (ValueError, TypeError, AttributeError):
            raise LibraryFailure(422, 'invalid_context') from None
    try:
        return UUID(values[0]) if values else default
    except (ValueError, TypeError):
        raise LibraryFailure(422, 'invalid_context') from None


def validate_legacy(db, operation):
    """Check actual membership before allowing an older bulk reader/writer to run."""
    request, pid = operation.request, operation.preparation
    path = request.url.path
    descriptor = db.execute('SELECT editorial.preparation_descriptor(%s)', (pid,)).fetchone()[0]
    if path in ('/community/geocoding', '/community/organizzazioni') and not operation.mutation and descriptor['state'] == 'working':
        return descriptor, None
    if descriptor['binding_kind'] != 'cm_catalogue' or descriptor['state'] != 'working':
        if not operation.mutation and (path == '/community' or path.startswith('/community/')):
            return descriptor, RedirectResponse(f'/community/preparazioni/{pid}', status_code=303)
        raise LibraryFailure(409 if operation.mutation else 503,
            'preparation_read_only' if descriptor['state'] == 'archived' else 'context_unavailable')
    if descriptor['active_run_ref'] != LEGACY_RUN:
        raise LibraryFailure(503, 'context_unavailable')
    complete = db.execute('''SELECT NOT EXISTS(SELECT FROM editorial.catalogue_cards c
        WHERE NOT EXISTS(SELECT FROM editorial.preparation_members m
         WHERE m.preparation_id=%s AND m.source_key=c.source_key))''', (pid,)).fetchone()[0]
    if not complete:
        raise LibraryFailure(503, 'context_unavailable')
    if path in BLOCKED or path.startswith(('/community/fogli/', '/community/recuperati/', '/api/queue/community/')):
        raise LibraryFailure(503, 'publication_unavailable' if path == '/api/queue/publish' else 'context_unavailable')
    if operation.mutation and path in ('/community/geocoding', '/api/queue/table'):
        raise LibraryFailure(503, 'geography_unavailable' if path == '/community/geocoding' else 'context_unavailable')
    if path == '/api/queue/dependencies':
        try:
            version = UUID(request.query_params.get('revision', ''))
        except ValueError:
            raise LibraryFailure(422, 'invalid_request') from None
        if not db.execute('''SELECT 1 FROM editorial.preparation_members m JOIN editorial.catalogue_versions v USING(source_key)
            WHERE m.preparation_id=%s AND v.revision_id=%s''', (pid, version)).fetchone():
            raise LibraryFailure(404, 'preparation_item_not_found')
    if path in ('/api/source', '/api/source-original') and request.query_params.get('archive', RUN) not in ('runtime', RUN):
        raise LibraryFailure(404, 'source_not_found')
    return descriptor, None


def legacy_check(operation):
    """Preflight the destination; the same checks repeat in the consuming transaction."""
    with operation.verified() as db:
        return validate_legacy(db, operation)


def install(application, sessions, default_preparation):
    """Protect every old local route while preserving the explicit public projection."""
    default = UUID(str(default_preparation))

    @application.middleware('http')
    async def scoped_legacy(request, call_next):
        """Recheck session/target and bind workers; unsupported operations fail closed."""
        path = request.url.path
        modern = path.startswith(('/community/preparazioni', '/api/community/preparazioni', '/api/community/contesti', '/api/community/catalogo'))
        modern = modern or path == '/api/community/map-projections' or path.startswith('/api/community/map-projections/')
        geography = path.startswith(('/community/geografia/', '/api/community/geography/v1'))
        private = path.startswith(('/community', '/api/community/', '/api/queue', '/api/catalogue', '/api/service', '/api/source'))
        if private and not getattr(application.state, 'community_template_context_installed', False):
            application.state.resources.templates.context_processors.append(template_context)
            application.state.community_template_context_installed = True
        if modern or not private:
            return await call_next(request)
        binding = None
        try:
            if request.method in ('GET', 'HEAD') and path.startswith('/community'):
                await run_in_threadpool(sessions.bootstrap, request)
            else:
                sessions.transactions(request, mutation=request.method not in ('GET', 'HEAD'))
            if geography:
                match = re.match(r'^/(?:community/geografia|api/community/geography/v1)/([^/]+)/([^/]+)', path)
                if match:
                    try:
                        request.state.preparation_id = str(UUID(match[1]))
                        explicit = request.query_params.getlist('preparation')
                        if any(UUID(value) != UUID(match[1]) for value in explicit):
                            raise LibraryFailure(422, 'invalid_context')
                    except ValueError:
                        raise LibraryFailure(422, 'invalid_context') from None
                if request.query_params.get('catalogue') is not None or request.headers.get('x-egi-local-catalogue') is not None:
                    validate = getattr(request.app.state, 'catalogue_validate_context', None)
                    if not callable(validate):
                        raise LibraryFailure(503, 'context_unavailable')
                    await run_in_threadpool(validate, request, request.state.preparation_id)
                response = await call_next(request)
                sessions.cookie(request, response)
                return response
            pid = selection(request, default)
            if path in ('/community/inserimento', '/community/foglio') and request.method in ('GET', 'HEAD'):
                from .library import Library
                await run_in_threadpool(Library(sessions.transactions(request, preparation_id=pid)).descriptor, pid)
                target = 'inserimento' if path.endswith('inserimento') else 'foglio'
                response = RedirectResponse(f'/community/preparazioni/{pid}/{target}', status_code=303)
                sessions.cookie(request, response)
                return response
            operation = Operation(request, sessions, pid, request.method not in ('GET', 'HEAD'))
            descriptor, response = await run_in_threadpool(legacy_check, operation)
            request.state.preparation_id = str(pid)
            request.state.preparation = descriptor
            if response is None:
                binding = CURRENT.set(operation)
                response = await call_next(request)
        except LibraryFailure as error:
            response = JSONResponse({'error': error.code, 'actions': []}, status_code=error.status)
        except psycopg.Error as error:
            failure = database_failure(error)
            response = JSONResponse({'error': failure.code, 'actions': []}, status_code=failure.status)
        finally:
            if binding is not None:
                CURRENT.reset(binding)
        sessions.cookie(request, response)
        return response
