"""Render exact B preparation templates/assets with C's shell on synthetic reads.

This composition does not mount B's database/session/writer routes. B's native
browser evidence covers those; this fixture targets remaining C navigation paths.
"""
from functools import lru_cache
import mimetypes
from pathlib import Path
import subprocess

from fastapi import FastAPI, Request
from fastapi.responses import Response
from fastapi.templating import Jinja2Templates
from jinja2 import ChoiceLoader, DictLoader

ROOT = Path(__file__).resolve().parents[1]
B_REVISION = 'eb9132f38ad6f8d033b599c1fe9371f66cee3cbd'
ROOT_ID = '96000000-0000-0000-0000-000000000001'
ARCHIVE_ID = '96000000-0000-0000-0000-000000000003'
app = FastAPI()


@lru_cache(maxsize=256)
def producer(path: str) -> bytes:
    """Read exact producer bytes without checking out or importing lane B code."""
    return subprocess.check_output(['git', 'show', B_REVISION + ':' + path], cwd=ROOT)


templates = Jinja2Templates(directory=ROOT / 'app/frontend/templates')
templates.env.loader = ChoiceLoader([DictLoader({'community/preparations.html':
    producer('app/frontend/templates/community/preparations.html').decode()}), templates.env.loader])


def descriptor(preparation_id: str, title: str, state: str = 'working') -> dict:
    """Provide bounded display facts only; this fixture grants no editorial access."""
    return dict(preparation_id=preparation_id, title=title, state=state, metadata_revision='synthetic-revision',
                counts={'items': 1, 'active_items': 1}, binding_kind='recovered_archive' if state == 'archived' else 'root',
                capabilities={'merge': {'available': state == 'working'}, 'edit': {'available': False}})


@app.get('/community/preparazioni')
@app.get('/community/preparazioni/{preparation_id}')
def page(request: Request, preparation_id: str | None = None):
    """Render actual B library/detail/archive branches with deterministic read-only facts."""
    context = {'community_destinations': {'preparations': {'available': True},
               'publication': {'available': False, 'reason': 'Pubblicazione non disponibile'}}, 'limit': 50}
    if preparation_id is None:
        context['library'] = {'items': [descriptor(ROOT_ID, 'Preparazione sintetica'),
            descriptor(ARCHIVE_ID, 'Archivio sintetico', 'archived')], 'offset': 0, 'total': 2}
    elif preparation_id == ARCHIVE_ID:
        context.update(preparation=descriptor(ARCHIVE_ID, 'Archivio sintetico', 'archived'), archive={},
                       archive_rows=[{'values': {'name': 'Scheda conservata', 'description': 'Sola lettura'}}], archive_total=1, offset=0)
    else:
        context.update(preparation=descriptor(ROOT_ID, 'Preparazione sintetica'),
                       items={'items': [{'item_id': 'synthetic-item', 'name': 'Scheda sintetica', 'item_state': 'active'}],
                              'offset': 0, 'total': 1})
    return templates.TemplateResponse(request=request, name='community/preparations.html', context=context)


@app.get('/community')
def home(request: Request):
    """Provide the existing C home as a navigation target, without a private API."""
    return templates.TemplateResponse(request=request, name='community/home.html', context={
        'stats': [1, 0, 0, 0, 0], 'incoming': 0, 'recent': [],
        'community_destinations': {'preparations': {'available': True}, 'publication': {'available': False}}})


@app.get('/static/{path:path}')
def static(path: str):
    """Serve pinned B assets except C's three current shared navigation artifacts."""
    if path.startswith('/') or '..' in Path(path).parts:
        return Response(status_code=404)
    shared = {'community/navigation.css', 'js/features/community/navigation.js'}
    try:
        data = (ROOT / 'app/frontend/static' / path).read_bytes() if path in shared else producer('app/frontend/static/' + path)
    except (OSError, subprocess.CalledProcessError):
        return Response(status_code=404)
    kind = 'text/javascript' if path.endswith('.js') else mimetypes.guess_type(path)[0] or 'application/octet-stream'
    return Response(data, media_type=kind)


@app.get('/__fixture_health')
def health():
    """Report readiness only for the owned C test server."""
    return {'ready': True, 'producer': B_REVISION, 'data': 'synthetic-read-only'}


@app.get('/community/catalogo')
def catalogue(request: Request):
    """Render the production moderation layout without editorial API/database access."""
    return templates.TemplateResponse(request=request, name='community/catalogue.html', context={})
