"""Compose exact B code with pinned C navigation on an owned synthetic C database.

The native runner exports B into an isolated source directory and copies only this
fixture there. No ordinary database or checkout is used as an application server.
"""
from contextlib import asynccontextmanager
import os
from pathlib import Path
import subprocess
import tempfile

from fastapi.responses import Response
from fastapi.staticfiles import StaticFiles
from jinja2 import ChoiceLoader, DictLoader
import psycopg

from app.backend.api.community.local import build
from app.backend.config import Configuration, profile

ROOT = Path(__file__).resolve().parents[1]
INTERFACE = Path(os.environ['EGI_INTERFACE_SOURCE']).resolve()
REVISION = os.environ['EGI_INTERFACE_REVISION']
# Refuse defaults before opening any database connection.
if (os.environ.get('PGDATABASE') != 'egi_lane_c_navigation' or os.environ.get('PGPORT') != '55135'
        or not os.environ.get('PGHOST', '').startswith('/private/tmp/egi-resource-')
        or os.environ.get('PGHOSTADDR') or not ROOT.is_relative_to(
            INTERFACE / '.local/egi_lane_c/preparation-navigation-native')):
    raise RuntimeError('explicit owned C navigation resource required')
with psycopg.connect('') as db:
    name, socket, port = db.execute("SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
    if name != 'egi_lane_c_navigation' or not socket.startswith('/private/tmp/egi-resource-') or port != '55135':
        raise RuntimeError('owned C navigation fixture required')


def selected(path):
    """Consume C's exact committed shell bytes without integrating Git."""
    return subprocess.check_output(['git', 'show', REVISION + ':' + path], cwd=INTERFACE)


nav = selected('app/frontend/templates/community/nav.html').decode()
css = selected('app/frontend/static/community/navigation.css')
script = selected('app/frontend/static/js/features/community/navigation.js')
temporary = tempfile.TemporaryDirectory(prefix='egi_lane_c_navigation_http_')
base = Path(temporary.name)
app = build(configuration=Configuration(profile(), canonical=True, error_dir=base/'errors',
    rate_file=base/'rate.lock', cycle_root=base/'cycleways', map3d_root=base/'map3d'))
original = app.router.lifespan_context


@asynccontextmanager
async def lifespan(application):
    """Keep B's production lifecycle while overriding only C-owned shell files."""
    try:
        async with original(application):
            templates = application.state.resources.templates
            templates.env.loader = ChoiceLoader([DictLoader({'community/nav.html': nav}), templates.env.loader])
            yield
    finally:
        temporary.cleanup()


class PinnedStatic(StaticFiles):
    """Serve the committed C navigation and otherwise exact exported B assets."""

    async def get_response(self, path, scope):
        """Substitute only the two shared assets corresponding to the pinned C template."""
        if path == 'community/navigation.css':
            return Response(css, media_type='text/css')
        if path == 'js/features/community/navigation.js':
            return Response(script, media_type='text/javascript')
        return await super().get_response(path, scope)


app.router.lifespan_context = lifespan
for route in app.routes:
    if getattr(route, 'path', '') == '/static':
        route.app = PinnedStatic(directory=ROOT/'app/frontend/static')


@app.get('/__fixture_health')
def health():
    """Expose readiness only in the explicitly owned native composition."""
    return {'ready': True, 'interface': REVISION}
