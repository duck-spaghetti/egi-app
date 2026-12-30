"""Render page shells from prepared contexts and expose selected-reader health."""
from fastapi import APIRouter, Depends, Request
from uuid import UUID
from fastapi.responses import HTMLResponse, FileResponse, RedirectResponse
from ...config import ROOT
from ..directory.dependencies import selector
from .dependencies import owner
from .service import Pages
from .schemas import PageSelection, Health
router = APIRouter()

@router.get('/', response_class=HTMLResponse)
def entry(request: Request, module: Pages = Depends(owner)):
    """Render the existing language/city entry page."""
    return request.app.state.resources.templates.TemplateResponse(request=request, name='pages/entry.html', context=module.entry())

@router.get('/map', response_class=HTMLResponse)
def map_page(request: Request, city_id: int = 1, lang: str = 'it', catalogue_id: UUID | None = None,
             module: Pages = Depends(owner)):
    """Render the selected map without leaking reader configuration."""
    territory_id = None
    if module.configuration.community:
        if not selector(request, "catalogue_id"):
            return RedirectResponse('/', status_code=303)
        territory_id = selector(request, "territory_id")
    selection = PageSelection(city_id=city_id, lang=lang)
    context = module.map(selection, catalogue_id=catalogue_id, territory_id=territory_id)
    return request.app.state.resources.templates.TemplateResponse(request=request, name='pages/map.html', context=context)

@router.get('/health', response_model=Health)
def health(module: Pages = Depends(owner)):
    """Report only the selected reader's health."""
    return module.health()

@router.get('/preferiti', response_class=HTMLResponse)
def favorites(request: Request, module: Pages = Depends(owner)):
    """Serve a public offline shell without reading service or visitor data."""
    return request.app.state.resources.templates.TemplateResponse(
        request=request, name='pages/favorites.html', context=module.entry())


@router.get('/preferiti/liste', response_class=HTMLResponse)
def lists(request: Request, module: Pages = Depends(owner)):
    """Local collection shell; list contents never leave the device."""
    return request.app.state.resources.templates.TemplateResponse(
        request=request, name='pages/lists.html', context=module.entry())


@router.get('/preferiti/sw.js')
def favorites_worker():
    """Serve the dedicated worker with scope restricted to the favorites path."""
    return FileResponse(ROOT / 'app/frontend/static/js/features/favorites/worker.js',
                        media_type='application/javascript',
                        headers={'Service-Worker-Allowed': '/preferiti'})
