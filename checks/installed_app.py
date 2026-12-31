"""Check an installed EGI wheel with the checkout excluded from module discovery."""
from importlib.metadata import distribution
from importlib.util import find_spec
from pathlib import Path
import sys
import sysconfig


def verify(version):
    """Match version, package roots and representative application data to this build."""
    package = distribution('egi-app')
    installed = Path(sysconfig.get_path('purelib')).resolve()
    if package.version != version or Path(package.locate_file('')).resolve() != installed:
        raise RuntimeError('Unexpected EGI package identity')
    for name in ('app', 'community', 'translations'):
        spec = find_spec(name)
        locations = spec.submodule_search_locations if spec else None
        if not locations or [Path(path).resolve() for path in locations] != [installed / name]:
            raise RuntimeError(f'Shadowed package: {name}')
    source = Path(__file__).resolve().parents[1]
    for name in ('app/backend/app_profile.yaml', 'app/frontend/templates/pages/map.html',
                 'app/frontend/static/js/pages/map.js', 'translations/it.json',
                 'community/templates/community.html', 'community/static/community.mjs',
                 'community/static/visitors.mjs', 'community/static/unified.mjs',
                 'community/static/reviewed-grid.mjs', 'community/static/document-form.mjs',
                 'community/static/queue.mjs', 'community/static/reconciliation.mjs',
                 'app/backend/api/community/editorial.py', 'app/backend/api/directory/catalogue.py',
                 'community/sheets/extraction/sheet/common-hours.mjs'):
        if (installed / name).read_bytes() != (source / name).read_bytes():
            raise RuntimeError(f'Different installed file: {name}')


if __name__ == '__main__':
    verify(sys.argv[1])
