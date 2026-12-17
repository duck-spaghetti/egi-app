"""Run the actual local composition against the owned B fixture and pinned C shell."""
from contextlib import asynccontextmanager
import os
from pathlib import Path
import subprocess
import tempfile

from fastapi.staticfiles import StaticFiles
from fastapi.responses import Response
from jinja2 import ChoiceLoader, DictLoader
import psycopg

from app.backend.api.community.local import build
from app.backend.config import Configuration, profile

ROOT = Path(__file__).resolve().parents[1]
with psycopg.connect(os.environ['EGI_LIBRARY_CONTEXT_TEST_DSN']) as db:
    name, socket, port = db.execute("SELECT current_database(),current_setting('unix_socket_directories'),current_setting('port')").fetchone()
    if name != 'egi_lane_b_context' or not socket.startswith('/private/tmp/egi-resource-') or port != '55124':
        raise RuntimeError('owned B context fixture required')

interface = Path(os.environ['EGI_INTERFACE_SOURCE']).resolve()
revision = os.environ['EGI_INTERFACE_REVISION']


def selected(path):
    """Consume exact producer artifacts without changing Git or their ownership."""
    return subprocess.check_output(['git', 'show', revision + ':' + path], cwd=interface)


nav = selected('app/frontend/templates/community/nav.html').decode()
css = selected('app/frontend/static/community/navigation.css')
script = selected('app/frontend/static/js/features/community/navigation.js')
temporary = tempfile.TemporaryDirectory(prefix='egi_lane_b_browser_')
base = Path(temporary.name)
app = build(configuration=Configuration(profile(), canonical=True, error_dir=base/'errors',
    rate_file=base/'rate.lock', cycle_root=base/'cycleways', map3d_root=base/'map3d'))
original = app.router.lifespan_context


@asynccontextmanager
async def lifespan(application):
    """Keep the real resource lifecycle and substitute only the pinned producer shell."""
    try:
        async with original(application):
            templates = application.state.resources.templates
            templates.env.loader = ChoiceLoader([DictLoader({'community/nav.html': nav}), templates.env.loader])
            yield
    finally:
        temporary.cleanup()


class PinnedStatic(StaticFiles):
    """Read only C's three agreed artifacts while serving all other assets from B."""

    async def get_response(self, path, scope):
        """Keep presentation code pinned without replacing runtime editorial consumers."""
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
    """Expose readiness only in this explicit owned test composition."""
    return {'ready': True}
