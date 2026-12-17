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
