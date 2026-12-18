"""Mount only reviewed local catalogue read routes with existing B101 identity."""
import json
from uuid import UUID
from urllib.parse import urlencode

from psycopg.types.json import Jsonb
from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .catalogue_reads import CatalogueReads
from .library import LibraryFailure
from .catalogue_transition import CatalogueTransitions, normalize_transition, transition_requires_vocabulary
from .preparations import LibraryRoute

SNAPSHOT = 'x-egi-catalogue-snapshot'
FILTERS = 'x-egi-catalogue-filters'


class CatalogueRoute(LibraryRoute):
    """Keep every read failure structured, including conflicts on secondary reads."""

    def get_route_handler(self):
        """Reuse safe request validation and expose fixed context recovery actions."""
        original = super().get_route_handler()

        async def handler(request):
            """A refused/stale request never returns a successful empty catalogue."""
            try:
                response = await original(request)
                if response.status_code>=400:
                    response.headers['X-EGI-Data-Status'] = 'local-catalogue-unavailable'
                return response
            except LibraryFailure as error:
                actions = [{'key': 'reload_context', 'available': True}] if error.status in (409, 503) else []
                return JSONResponse({'error': error.code, 'actions': actions}, status_code=error.status,
                                    headers={'Cache-Control': 'no-store', 'X-EGI-Data-Status':'local-catalogue-unavailable'})
        return handler


def create_catalogue_router(sessions, default_preparation, transitions=None, *, reports=False):
    """Keep the verified RR read provider separate from map rendering and mutations."""
    router = APIRouter(route_class=CatalogueRoute)
    transitions = transitions or CatalogueTransitions()

    def provider(request, intent=False):
        """Use catalogue's global B101 binding; each SQL reader enforces its own ACL."""
        return CatalogueReads(sessions.transactions(request, purpose='catalogue', repeatable_read=True, require_token=intent), default_preparation, reports=reports)

    def selection(request):
        """An explicit bad or contradictory context never falls back to the public view."""
        query, header = request.query_params.get('catalogue'), request.headers.get('x-egi-local-catalogue')
        if query is not None and header is not None and query != header:
            raise LibraryFailure(422, 'invalid_context')
        key = query if query is not None else header
        return key if key is not None else 'trial/' + str(default_preparation)

    def object_header(request, name, maximum, optional=False):
        """Keep private query/filter metadata in bounded headers rather than page URLs."""
        value = request.headers.get(name)
        if value is None and optional:
            return {}
        if value is None or len(value.encode()) > maximum:
            raise LibraryFailure(422, 'invalid_request')
        try:
            result = json.loads(value)
        except (ValueError, TypeError):
            raise LibraryFailure(422, 'invalid_request') from None
        if not isinstance(result, dict):
            raise LibraryFailure(422, 'invalid_request')
        return result

    def response(value):
        """Keep local catalogue envelopes out of shared caches."""
        return JSONResponse(value, headers={'Cache-Control': 'no-store', 'Vary': 'Cookie, X-EGI-Local-Catalogue',
            'X-EGI-Data-Status':'local-catalogue-'+value['mode'] if value.get('mode') in ('trial','published') else 'local-catalogue-metadata'})

    @router.get('/api/community/contesti')
    def contexts(request: Request):
        """Return the live authorized allowlist and explicit library-only entries."""
        return response(provider(request).contexts())

    @router.post('/api/community/contesti/transizione')
    async def transition(request: Request):
        """Normalize an intentional read transition; save no editorial/public data."""
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw)+len(chunk)>65536:
                raise LibraryFailure(413, 'request_too_large')
            raw.extend(chunk)
        try:
            data = json.loads(raw)
        except (ValueError, TypeError):
            raise LibraryFailure(422, 'invalid_request') from None
        if not isinstance(data, dict) or set(data) != {'target_context_key','state'}:
            raise LibraryFailure(422, 'invalid_request')
        target = data['target_context_key']
        source_key=request.headers.get('x-egi-local-catalogue')
        source_expected=object_header(request,SNAPSHOT,16384,True)
        if (source_key is None)!=(SNAPSHOT not in request.headers) or SNAPSHOT in request.headers and not source_expected:
            raise LibraryFailure(422,'invalid_request')
        reader = provider(request, True)
        def prepare(db):
            """Use the same RR for target ACL, vocabulary and normalized filters."""
            current = reader.snapshot(db, target)
            mode,pid = reader.resolve(target)
            # Only the explicit B121 mount has its authorized cheap comparator.
            # Older mounts retain their existing reader/schema requirements.
            light = getattr(request.app.state, 'map_projections', None) is not None and not transition_requires_vocabulary(data['state'])
            # The public taxonomy reader validates a same-context source snapshot
            # under its existing SECURITY DEFINER boundary, including read-only actors.
            vocabulary_expected = source_expected if source_key==target else current
            vocabulary = {} if light else reader.vocabulary(mode,db.execute('SELECT editorial.catalogue_taxonomy(%s,%s,%s)', (mode,pid,Jsonb(vocabulary_expected))).fetchone()[0]['vocabulary'])
            source_vocabulary=None
            if source_key==target:
                if light:
                    db.execute('SELECT editorial.catalogue_map_check(%s,%s,%s)',(mode,pid,Jsonb(source_expected)))
                source_vocabulary=vocabulary
            elif source_key is not None:
                reader.snapshot(db,source_key)
                source_mode,source_pid=reader.resolve(source_key)
                if light:
                    db.execute('SELECT editorial.catalogue_map_check(%s,%s,%s)',(source_mode,source_pid,Jsonb(source_expected)))
                else:
                    source_vocabulary=reader.vocabulary(source_mode,db.execute('SELECT editorial.catalogue_taxonomy(%s,%s,%s)',(source_mode,source_pid,Jsonb(source_expected))).fetchone()[0]['vocabulary'])
            return {**normalize_transition(data['state'], vocabulary, mode, source_vocabulary, same_context=source_key==target), 'vocabulary_revision':current['vocabulary_revision']}
        payload = await run_in_threadpool(reader.run, prepare)
        scope = await run_in_threadpool(sessions.quota_scope, request)
        receipt = transitions.put(scope, target, payload)
        query = {'catalogue':target,'transition':receipt}
        if payload['state'].get('language'): query['lang']=payload['state']['language']
        if payload['state'].get('view'): query['vista']=payload['state']['view']
        return response({'schema_version':1,'target_context_key':target,'transition_receipt':receipt,
                         'href':'/map?'+urlencode(query),**payload})

    @router.get('/api/community/catalogo')
    def page(request: Request, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200), language: str = 'it'):
        """Return a bounded page and coverage from the exact selected context."""
        return response(provider(request).read('page', selection(request), object_header(request, SNAPSHOT, 16384),
            filters=object_header(request, FILTERS, 4096, True), offset=offset, limit=limit, language=language))

    @router.get('/api/community/catalogo/tassonomia')
    def taxonomy(request: Request, language: str = 'it'):
        """Propagate vocabulary conflicts/errors rather than substituting an empty list."""
        return response(provider(request).read('taxonomy', selection(request), object_header(request, SNAPSHOT, 16384), language=language))

    @router.get('/api/community/catalogo/facet')
    def facets(request: Request, language: str = 'it'):
        """Read filter facets with the same revision and failure semantics as rows."""
        return response(provider(request).read('facets', selection(request), object_header(request, SNAPSHOT, 16384),
            filters=object_header(request, FILTERS, 4096, True), language=language))

    @router.get('/api/community/catalogo/{entry}/fonti')
    def evidence(request: Request, entry: UUID, version: UUID, binding: UUID | None = None,
                 reference: str | None = Query(None, pattern='^[0-9a-f]{64}$'), language: str = 'it'):
        """Read exact field references without exposing full retained inputs or changing the card."""
        return response(provider(request).evidence(selection(request), object_header(request, SNAPSHOT, 16384),
            entry, version, binding, reference, language))

    @router.get('/api/community/catalogo/{entry}')
    def detail(request: Request, entry: str, language: str = 'it'):
        """Read only the exact authorized item/service, never a private ID as public."""
        return response(provider(request).read('detail', selection(request), object_header(request, SNAPSHOT, 16384), entry=entry, language=language))

    return router
