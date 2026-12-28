"""Mount the real local preparation library only on an explicit verified composition.

The router owns scoped HTTP/page transport. Library owns database operations;
LocalSessions supplies identity and C owns the shared navigation presentation.
"""
from uuid import UUID
from urllib.parse import quote

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
import psycopg
from starlette.concurrency import run_in_threadpool

from .library import Library, LibraryFailure

BASE = '/api/community/preparazioni'


class LibraryRoute(APIRoute):
    """Keep malformed private payloads out of validation diagnostics."""

    def get_route_handler(self):
        """Translate only this router's validation failures to a fixed error."""
        original = super().get_route_handler()

        async def handler(request):
            """Run normal FastAPI validation without returning its input-bearing details."""
            try:
                values = request.query_params.getlist('preparation')
                path = request.path_params.get('preparation')
                if values and (path is None or any(UUID(value) != UUID(str(path)) for value in values)):
                    return JSONResponse({'error': 'invalid_context', 'actions': []}, status_code=422)
                return await original(request)
            except (RequestValidationError, ValueError):
                return JSONResponse({'error': 'invalid_request', 'actions': []}, status_code=422)
        return handler


def router(sessions):
    """Build library routes against the single already configured local-session owner."""
    routes = APIRouter(route_class=LibraryRoute)

    def provider(request, mutation=False, preparation=None, item=None):
        """Bind exactly this handler's scope, never an actor or role from JSON input."""
        return Library(sessions.transactions(request, mutation=mutation,
            preparation_id=preparation, item_id=item, purpose='library'))

    def body(data, required, optional=()):
        """Keep operation requests closed and refuse ambiguous/missing fields."""
        if not isinstance(data, dict) or not set(required) <= data.keys() or not data.keys() <= set(required) | set(optional):
            raise LibraryFailure(422, 'invalid_request')
        return data

    def render(request, **context):
        """Use production templates and supply truthful destinations to C's shared shell."""
        destinations = {'preparations': {'available': True},
                        'publication': {'available': False, 'reason': 'Pubblicazione non disponibile'}}
        map_destination = getattr(request.app.state, 'catalogue_map_destination', None)
        if callable(map_destination):
            descriptor = context.get('preparation')
            if descriptor and descriptor['binding_kind']=='recovered_archive':
                destinations['map'] = {'available':False,'reason':'library_only'}
            else:
                destinations['map'] = map_destination(request, descriptor['preparation_id'] if descriptor else None)
        reporting=getattr(request.app.state,'private_reports_destination',None)
        descriptor=context.get('preparation')
        reports=reporting(request,descriptor['preparation_id']) if callable(reporting) and descriptor and descriptor['binding_kind'] in ('cm_catalogue','derived') else {'available':False}
        # Work tools act on the working catalogue, so only its working preparation shows them.
        bench=getattr(request.app.state,'preparation_workbench',None)
        tools=bench() if callable(bench) and descriptor and descriptor['state']=='working' and descriptor['binding_kind']=='cm_catalogue' else None
        return request.app.state.resources.templates.TemplateResponse(request=request,
            name='community/preparations.html', context={**context, 'private_reports_destination':reports, 'community_destinations': destinations, 'workbench': tools})

    def actions(request, preparation, item, version):
        """Describe only actual mounted item destinations, including an optional verified Map context."""
        context_key = getattr(request.state, 'community_context_key', None)
        validate = getattr(request.app.state, 'catalogue_validate_context', None)
        if callable(validate):
            context_key = validate(request, preparation)['context_key']
        available = bool(version is None and getattr(request.app.state, 'community_geography_available', False)
                         and callable(getattr(request.app.state, 'community_geography_factory', None)))
        supplied = request.query_params.get('catalogue') if 'catalogue' in request.query_params else request.headers.get('x-egi-local-catalogue')
        if supplied is not None and supplied != context_key:
            raise LibraryFailure(503 if context_key is None else 422, 'context_unavailable' if context_key is None else 'invalid_context')
        destination = f'/community/geografia/{preparation}/{item}' + ('?catalogue=' + quote(context_key, safe='') if context_key else '')
        return [{'key': 'geography', 'available': available,
            **({'href': destination} if available else {'reason': 'geography_unavailable'})}]

    @routes.get('/community/preparazioni')
    def page(request: Request, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200)):
        """Open the real library without mutating a preparation or choosing the newest run."""
        return render(request, library=provider(request).preparations(offset, limit), limit=limit)

    @routes.get('/community/preparazioni/{preparation}')
    def preparation_page(request: Request, preparation: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200),
                         item: UUID | None = None, version: UUID | None = None):
        """Read one working preparation or its exact retained read-only archive."""
        selected = provider(request, preparation=preparation)
        descriptor = selected.descriptor(preparation)
        if version is not None and item is None:
            raise LibraryFailure(422, 'invalid_request')
        if item is not None:
            chosen = selected.item(preparation, item, version)
            chosen['actions'] = actions(request, preparation, item, version)
            site_reader = getattr(request.app.state, 'preparation_sites_reader', None)
            site_context = site_reader(request, preparation, item, version) if callable(site_reader) else None
            if site_context and site_context['item_version_id'] != chosen['item_version_id']:
                raise LibraryFailure(409, 'preparation_changed')
            editable = bool(version is None and (chosen.get('source_key') is None or descriptor['active_run_ref'] is None)
                and chosen.get('item_state', 'active') == 'active' and descriptor['capabilities']['edit']['available'])
            bootstrap = None
            if editable:
                from .decisions import baseline
                def vocabulary(db):
                    """Read only the existing vocabulary required by the shared CM component widgets."""
                    row = db.execute("SELECT payload->'concepts' FROM editorial.catalogue_archives WHERE archive='metadata'").fetchone()
                    if not row or not isinstance(row[0], list):
                        raise LibraryFailure(503, 'context_unavailable')
                    return row[0]
                concepts = selected.run(vocabulary)
                bootstrap = {'item': chosen, 'baseline': baseline(chosen['original']),
                    'concepts': [{'concept_key': row['key'], 'category': row['category'], 'label': row['label']} for row in concepts]}
            history=getattr(request.app.state,'preparation_history_bootstrap',None)
            history_context=history(request,preparation,item,version) if callable(history) else None
            return render(request, preparation=descriptor, chosen=chosen, historic=version is not None,
                editable=editable, item_bootstrap=bootstrap, site_context=site_context, history_context=history_context)
        if descriptor['binding_kind'] == 'recovered_archive':
            retained = selected.archive(preparation)
            document = retained['archive'].get('document', {})
            rows = document.get('rows', [])
            return render(request, preparation=descriptor, archive=retained, archive_rows=rows[offset:offset+limit],
                archive_total=len(rows), offset=offset, limit=limit)
        return render(request, preparation=descriptor, items=selected.items(preparation, offset, limit), limit=limit)

    @routes.get(BASE)
    def preparations(request: Request, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200)):
        """Return bounded descriptors and actual grants/provider availability."""
        return provider(request).preparations(offset, limit)

    @routes.post(BASE + '/unioni/anteprima')
    def preview_union(request: Request, data: dict):
        """Freeze chosen compatible working parents; archives cannot be reopened here."""
        body(data, ('parents', 'title', 'request_key'))
        return provider(request, True).preview_union(data['parents'], data['title'], data['request_key'])

    @routes.get(BASE + '/unioni/{attempt}')
    def union(request: Request, attempt: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200)):
        """Read the same frozen union attempt after response loss or a page reload."""
        return provider(request).union(attempt, offset, limit)

    @routes.post(BASE + '/unioni/{attempt}/conferma')
    def confirm_union(request: Request, attempt: UUID, data: dict):
        """Atomically create the new C and retain an idempotent confirmation receipt."""
        body(data, ('digest', 'request_key'))
        return provider(request, True).confirm_union(attempt, data['digest'], data['request_key'])

    @routes.get(BASE + '/{preparation}')
    def descriptor(request: Request, preparation: UUID):
        """Read only an authorized preparation descriptor."""
        return provider(request, preparation=preparation).descriptor(preparation)

    @routes.get(BASE + '/{preparation}/archivio')
    def archive(request: Request, preparation: UUID):
        """Return the checked structured archive; do not claim upstream byte identity."""
        return provider(request, preparation=preparation).archive(preparation)

    @routes.get(BASE + '/{preparation}/schede')
    def items(request: Request, preparation: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200)):
        """List compact item summaries within the requested preparation only."""
        return provider(request, preparation=preparation).items(preparation, offset, limit)

    @routes.get(BASE + '/{preparation}/schede/{item}')
    def item(request: Request, preparation: UUID, item: UUID, version: UUID | None = None):
        """Read one current/historical item and its authorized, actually mounted actions."""
        value = provider(request, preparation=preparation, item=item).item(preparation, item, version)
        value['actions'] = actions(request, preparation, item, version)
        return value

    @routes.post(BASE + '/{preparation}/schede/{item}')
    def save(request: Request, preparation: UUID, item: UUID, data: dict):
        """Use the shared CM writer or the private derived writer after exact CAS checks."""
        body(data, ('expected_item_version', 'changes', 'review', 'reason', 'request_key'), ('decisions',))
        return provider(request, True, preparation, item).save(preparation, item, data['expected_item_version'],
            data['changes'], data['review'], data['reason'], data['request_key'], data.get('decisions'))

    @routes.post(BASE + '/{preparation}/identita')
    def identity(request: Request, preparation: UUID, data: dict):
        """Record an explicit local kept/retired decision without a canonical merge."""
        body(data, ('kept', 'retired', 'kept_version', 'retired_version', 'reason', 'request_key'))
        return provider(request, True, preparation).resolve_identity(preparation, data['kept'], data['retired'],
            data['kept_version'], data['retired_version'], data['reason'], data['request_key'])

    return routes


def mount(application, sessions):
    """Install the real library on an explicit local application, not the public app."""
    if getattr(application.state, 'preparation_library_mounted', False):
        raise ValueError('preparation library already mounted')
    application.state.preparation_library_mounted = True
    application.state.local_sessions = sessions

    @application.exception_handler(LibraryFailure)
    async def refusal(request, error):
        """Expose fixed structured errors without database or source payloads."""
        return JSONResponse({'error': error.code, 'actions': []}, status_code=error.status)

    @application.middleware('http')
    async def private_library(request, call_next):
        """Bootstrap safe library pages and contain every library response."""
        protected = request.url.path.startswith(('/community/preparazioni', BASE))
        if not protected:
            return await call_next(request)
        try:
            if request.method in ('GET', 'HEAD') and request.url.path.startswith('/community/preparazioni'):
                await run_in_threadpool(sessions.bootstrap, request)
            else:
                sessions.transactions(request, mutation=request.method not in ('GET', 'HEAD'))
            response = await call_next(request)
        except LibraryFailure as error:
            response = JSONResponse({'error': error.code, 'actions': []}, status_code=error.status)
        except psycopg.Error:
            response = JSONResponse({'error': 'context_unavailable', 'actions': []}, status_code=503)
        sessions.cookie(request, response)
        return response
    application.include_router(router(sessions))
    application.state.community_intake_available = True
    from .intake import router as intake_router
    application.include_router(intake_router(sessions))
