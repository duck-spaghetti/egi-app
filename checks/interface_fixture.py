"""Serve the real local UI on a task-owned synthetic origin, without database access.

The capabilities below describe fixture pages only. Product destinations are supplied
by lane B; mounting this module never implements or authorizes data publication.
"""
from fastapi import Request
from checks.fixture_app import app

app.state.community = True


PREPARATIONS = {
    'p-1': dict(preparation_id='p-1', title='Roma · prova', state='working', binding_kind='cm_catalogue'),
    'p-old': dict(preparation_id='p-old', title='Archivio vecchio', state='archived', binding_kind='recovered_archive'),
}


@app.get('/community')
@app.get('/community/preparazioni')
@app.get('/community/pubblicazione')
def community_fixture(request: Request):
    """Render the real shell with explicit synthetic destination capabilities."""
    return request.app.state.resources.templates.TemplateResponse(
        request=request, name='community/home.html', context={
            'stats': [2, 1, 0, 1, 0], 'incoming': 0, 'recent': [],
            'current_preparation': PREPARATIONS.get(request.query_params.get('preparation')),
            'community_destinations': {
                'preparations': {'available': True},
                'publication': {'available': request.query_params.get('publication') == '1',
                                'reason': 'Provider sintetico non montato'}},
        })


@app.get('/__fixtures/catalogue')
def catalogue_fixture(request: Request):
    """Render the real filter and summary surfaces with an isolated local display mount."""
    from app.backend.api.pages.schemas import PageSelection
    resources = request.app.state.resources
    context = resources.pages_for(resources.source).map(PageSelection())
    context['local_catalogues'] = {'enabled': True, 'counts': {'display_cards': 2}}
    context['local_layers'] = request.query_params.get('layers') != 'off'
    return resources.templates.TemplateResponse(request=request, name='pages/map.html', context=context)


@app.get('/community/catalogo')
@app.get('/community/foglio')
def local_page_fixture(request: Request):
    """Render independent production page shells without mounting editorial APIs."""
    template = 'catalogue' if request.url.path.endswith('catalogo') else 'sheet'
    return request.app.state.resources.templates.TemplateResponse(
        request=request, name=f'community/{template}.html', context={})


CONSULTA = [
    dict(id='s-1', name='Mensa serale', organization="Comunità di Sant'Egidio - Trastevere", offers=['Pasto caldo', 'Doccia'],
         category=dict(label='Cibo'), address='Via Uno 1', sources=['Fonte A'],
         places=[dict(key='p-1', name='Centro Uno', address='Via Uno 1', latitude=41.9, longitude=12.5)]),
    dict(id='s-2', name='Ascolto', organization="Comunità di Sant'Egidio - Monti", offers=['Ascolto'],
         category=dict(label='Ascolto'), address='Via Uno 1', sources=['Fonte A'],
         places=[dict(key='p-1', name='Centro Uno', address='Via Uno 1', latitude=41.9, longitude=12.5)]),
    dict(id='s-3', name='(Biblioteca) Zona', organization='', offers=[], category=dict(label='Cultura'),
         address='Via Due 2', sources=['Fonte B'], places=[dict(key='p-2', address='Via Due 2')]),
]


@app.get('/community/consulta')
def consulta_page_fixture(request: Request):
    """Render the real Consulta shell; its data comes from the synthetic read below."""
    return request.app.state.resources.templates.TemplateResponse(
        request=request, name='community/consulta.html',
        context={'current_preparation': PREPARATIONS.get(request.query_params.get('preparation'))})


@app.get('/api/community/consulta')
def consulta_fixture():
    """Synthetic Consulta payload through the production projection, with one stop."""
    from app.backend.api.community.consulta import assemble
    result = assemble(CONSULTA)
    result.pop('points')
    stop = dict(mode='metro', stop_name='CENTRO', distance_m=120,
                lines=[dict(route_id='A', mode='metro', code='A', display_code='A', color='#e5552b')])
    return {**result, 'categories': [dict(label='Cibo', color='#c0392b')],
            'transit': {'availability': 'available', 'places': {'p-1': [stop]}}}


@app.get('/api/service')
def consulta_service_fixture(id: str):
    """One synthetic card in the shape the map card renders."""
    card = next(c for c in CONSULTA if c['id'] == id)
    return dict(id=id, name=card['name'], address=card['address'], category=card['category'], r2_detail={})


@app.get('/api/community/contesti')
def contexts_fixture():
    """Synthetic context allowlist: an unpublished catalogue, two preparations, one archive."""
    def counts(n):
        return dict(services_total=n, active_proposals=2 if n else 0)
    return dict(schema_version=1, protocol='context.v1', default_context_key='trial/p-1', items=[
        dict(mode='published', context_key='published', label='Catalogo pubblicato', preparation_id=None,
             readiness=dict(available=False, reason='publication_policy_unavailable'), scope_counts=counts(0)),
        dict(mode='trial', context_key='trial/p-1', label='Prova · Roma · prova', preparation_id='p-1', scope_counts=counts(3)),
        dict(mode='trial', context_key='trial/p-2', label='Prova · Lazio · prova', preparation_id='p-2', scope_counts=counts(5)),
    ], library_only_entries=[dict(preparation_id='p-old', label='Archivio vecchio', href='/community/preparazioni/p-old')])


MODERATION = dict(
    services={'s-1': dict(name='Mensa serale', organization="Comunità di Sant'Egidio", address='Via Uno 1',
                          places=[dict(key='p-1', name='Centro Uno', address='Via Uno 1')]),
              's-2': dict(name='Ascolto', organization="Comunità di Sant'Egidio", address='Via Due 2',
                          places=[dict(key='p-2', name='Centro Due', address='Via Due 2')])},
    items=[dict(kind='agent', id='f-1', service='s-1', title='Precisare gli orari', text='', producer='Astra',
                at='2026-12-16T10:00:00+00:00', priority='high', state='pending'),
           dict(kind='report', id='r-1', service='s-2', title='Chiuso il lunedì', text='Chiuso il lunedì da novembre.',
                producer='Segnalazione privata', at='2026-12-18T10:00:00+00:00', priority=None, state='received',
                href='/community/preparazioni/p-1/segnalazioni/r-1')])


@app.get('/api/community/moderazione')
def moderation_fixture():
    """Synthetic queue: one agent proposal and one private report on two services of one entity."""
    return MODERATION


@app.get('/api/community/preparazioni/{preparation}/segnalazioni/riepilogo')
def report_summary_fixture(preparation: str):
    """Synthetic report counts: open reports only in the first preparation."""
    return {'p-1': dict(open=3, total=5)}.get(preparation, dict(open=0, total=0))
