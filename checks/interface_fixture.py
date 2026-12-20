"""Serve the real local UI on a task-owned synthetic origin, without database access.

The capabilities below describe fixture pages only. Product destinations are supplied
by lane B; mounting this module never implements or authorizes data publication.
"""
from fastapi import Request
from checks.fixture_app import app

app.state.community = True


@app.get('/community')
@app.get('/community/preparazioni')
@app.get('/community/pubblicazione')
def community_fixture(request: Request):
    """Render the real shell with explicit synthetic destination capabilities."""
    return request.app.state.resources.templates.TemplateResponse(
        request=request, name='community/home.html', context={
            'stats': [2, 1, 0, 1, 0], 'incoming': 0, 'recent': [],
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
        request=request, name='community/consulta.html', context={})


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
