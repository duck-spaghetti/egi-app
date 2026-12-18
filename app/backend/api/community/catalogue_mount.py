"""Install the live Map/read composition only on the explicit local application."""
from urllib.parse import urlencode

from fastapi import APIRouter, Query, Request

from .catalogue_reads import CatalogueReads
from .catalogue_routes import CatalogueRoute, create_catalogue_router
from .catalogue_transition import CatalogueTransitions
from .library import LibraryFailure
from ..pages.schemas import PageSelection


def mount_catalogue(application, sessions, default_preparation):
    """Share existing B101 sessions with map bootstrap, reads and private returns."""
    from ...config import ROOT
    if not (ROOT/'app/frontend/static/js/features/community/catalogue-presentation.js').is_file():
        raise RuntimeError('catalogue presentation provider unavailable')
    if getattr(application.state, 'live_catalogue_mounted', False):
        raise ValueError('catalogue already mounted')
    application.state.live_catalogue_mounted = True
    transitions = CatalogueTransitions()
    application.state.catalogue_transitions = transitions

    def reader(request):
        """Verify the existing global catalogue scope before the first RR query."""
        return CatalogueReads(sessions.transactions(request, purpose='catalogue', repeatable_read=True), default_preparation)

    def supplied(request):
        """Refuse multiple/contradictory explicit context selectors."""
        values = request.query_params.getlist('catalogue')
        header = request.headers.get('x-egi-local-catalogue')
        if len(set(values))>1 or values and header is not None and values[0]!=header:
            raise LibraryFailure(422, 'invalid_context')
        return values[0] if values else header

    def validate(request, preparation=None):
        """Provide existing Community routes with an authorized context, never an alias."""
        key = supplied(request)
        if key is None:
            key = 'trial/'+str(preparation or default_preparation)
        current = reader(request).run(lambda db: CatalogueReads.snapshot(db,key))
        if preparation is not None and current['preparation_id'] is not None and str(preparation)!=current['preparation_id']:
            raise LibraryFailure(422, 'invalid_context')
        request.state.community_context_key = current['context_key']
        return current

    def map_destination(request, preparation=None):
        """Build the exact private map return consumed by C's navigation renderer."""
        current = validate(request, preparation)
        query = {'catalogue':current['context_key']}
        receipt = request.query_params.get('return')
        if receipt is not None:
            query['transition'] = receipt
            try:
                payload = transitions.get(receipt, sessions.quota_scope(request), current['context_key'])
            except LibraryFailure as error:
                if error.status!=409:
                    raise
                return {'available':True,'href':'/map?'+urlencode(query)}
            if payload['state'].get('language'): query['lang']=payload['state']['language']
            if payload['state'].get('view'): query['vista']=payload['state']['view']
        return {'available':True,'href':'/map?'+urlencode(query)}

    application.state.catalogue_validate_context = validate
    application.state.catalogue_map_destination = map_destination
    from .private_reports import mount_private_reports
    mount_private_reports(application,sessions)
    application.include_router(create_catalogue_router(sessions, default_preparation, transitions, reports=True))
    routes = APIRouter(route_class=CatalogueRoute)

    @routes.get('/map')
    def map_page(request: Request, city_id: int = Query(1), lang: str = 'it'):
        """Bootstrap the single local Map with actual contexts and bounded metadata."""
        sessions.bootstrap(request)
        local = reader(request)
        envelope = local.contexts()
        key = supplied(request)
        if key is None:
            key = envelope['default_context_key']
        selected = next((item for item in envelope['items'] if item['context_key']==key),None)
        if selected is None:
            # Preserve the hidden404/invalid422 distinction; never fall back.
            local.run(lambda db: local.snapshot(db,key))
            raise LibraryFailure(409, 'catalogue_changed')
        receipt = request.query_params.get('transition')
        status = 200
        if receipt is not None:
            try:
                payload = transitions.get(receipt, sessions.quota_scope(request), key)
                if payload['vocabulary_revision']!=selected['vocabulary_revision']:
                    raise LibraryFailure(409, 'catalogue_changed')
                envelope['transition'] = payload
            except LibraryFailure as error:
                if error.status!=409:
                    raise
                status = 409
                envelope['transition_error'] = {'code':error.code,'actions':[{'key':'reload_context','label':'Ricalcola il contesto','available':True}]}
        envelope.update(enabled=True,selected_context_key=key,local_token=request.state.local_csrf)
        if getattr(request.app.state, 'map_projections', None) is not None:
            envelope['map_projection'] = {'schema_version': 1, 'endpoint': '/api/community/map-projections'}
        resources = request.app.state.resources
        from ...config import resolved
        page = resources.pages_for(resources.source).map(PageSelection(city_id=city_id,lang=lang), territory=resolved(policy=resources.configuration.policy))
        page['local_catalogues'] = envelope
        response = resources.templates.TemplateResponse(request=request,name='pages/map.html',context=page,status_code=status)
        sessions.cookie(request,response)
        response.headers['X-EGI-Data-Status'] = 'local-catalogue-'+selected['mode'] if status==200 else 'local-catalogue-unavailable'
        return response

    application.include_router(routes)
    return reader
