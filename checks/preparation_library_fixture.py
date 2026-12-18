"""Serve the real library with an owned DB and pinned C navigation for integration.

This explicit fixture refuses ordinary sockets/databases. It adds no product
pages or fake editorial responses; the router/session/provider are lane B's actual
implementation. C's three navigation files are read at an exact local commit.
"""
import os
from pathlib import Path
import subprocess
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from jinja2 import ChoiceLoader, DictLoader
import psycopg

from app.backend.api.community.preparations import mount
from app.backend.api.community.session import LocalSessions

ROOT = Path(__file__).resolve().parents[1]
DSN = os.environ['EGI_LIBRARY_APP_TEST_DSN']
with psycopg.connect(DSN) as db:
    name, socket, port = db.execute("SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
    if not name.startswith('egi_lane_b') or not socket.startswith('/private/tmp/egi-resource-') or int(port) not in range(55120, 55130):
        raise RuntimeError('owned lane-B fixture required')
    actor = db.execute('SELECT governance.current_actor()').fetchone()[0]

app = FastAPI()
templates = Jinja2Templates(directory=ROOT / 'app/frontend/templates')
interface = Path(os.environ['EGI_INTERFACE_SOURCE']).resolve()
revision = os.environ['EGI_INTERFACE_REVISION']


def selected(path):
    """Read an exact producer artifact without merging or changing either checkout."""
    return subprocess.check_output(['git', 'show', revision + ':' + path], cwd=interface)


templates.env.loader = ChoiceLoader([DictLoader({'community/nav.html': selected(
    'app/frontend/templates/community/nav.html').decode()}), templates.env.loader])
app.state.resources = SimpleNamespace(templates=templates)
css = selected('app/frontend/static/community/navigation.css')
script = selected('app/frontend/static/js/features/community/navigation.js')


@app.get('/static/community/navigation.css')
def navigation_css():
    """Serve C's pinned production navigation stylesheet, not a local replacement."""
    return Response(css, media_type='text/css')


@app.get('/static/js/features/community/navigation.js')
def navigation_script():
    """Serve C's pinned production lifecycle code without taking ownership of it."""
    return Response(script, media_type='text/javascript')


@app.get('/__fixture_health')
def health():
    """Expose only readiness for this owned Playwright webServer."""
    return {'ready': True}


app.mount('/static', StaticFiles(directory=ROOT / 'app/frontend/static'), name='static')
sessions = LocalSessions(lambda: psycopg.connect(DSN), actor)
mount(app, sessions)
