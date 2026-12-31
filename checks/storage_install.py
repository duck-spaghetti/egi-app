"""Verify the full importer wheel as an installed library without executing its pipelines."""
import hashlib
from importlib import metadata, util
import json
import os
from pathlib import Path
import sysconfig
import zipfile


def verify_install(app, source=None):
    """Match the selected artifact, installation metadata, package origins and module bytes."""
    policy = json.loads((app / '.checks/storage-integration.json').read_text())
    if source is not None:
        from subprocess import check_output
        command = ['git', '--no-replace-objects', '-C', source, 'rev-parse', 'HEAD']
        if check_output(command, text=True).strip() != policy['importer']['revision']:
            raise ValueError('Unqualified importer source')
    entry = policy['wheel']
    wheel = Path(os.environ.get(entry['environment'], app / entry['path'])).resolve()
    if hashlib.sha256(wheel.read_bytes()).hexdigest() != entry['sha256']:
        raise ValueError('Storage importer wheel digest mismatch')
    dist = metadata.distribution('egi-importer')
    provenance = json.loads(dist.read_text('direct_url.json') or '{}')
    hashes = provenance.get('archive_info', {}).get('hashes', {})
    root = Path(sysconfig.get_path('purelib')).resolve()
    if (hashes.get('sha256') != entry['sha256'] or Path(dist.locate_file('')).resolve() != root
            or wheel.name != f'egi_importer-{dist.version}-py3-none-any.whl'):
        raise ValueError('Unexpected importer installation')
    with zipfile.ZipFile(wheel) as archive:
        modules = {name for name in archive.namelist() if name.endswith('.py')}
        for package in ('importers', 'sync', 'egi_archive'):
            spec = util.find_spec(package)
            if not spec or not spec.origin or Path(spec.origin).resolve() != root / package / '__init__.py':
                raise ValueError('Shadowed importer package')
            actual = {p.relative_to(root).as_posix() for p in (root / package).rglob('*.py')}
            if actual != {name for name in modules if name.startswith(package + '/')}:
                raise ValueError('Unexpected importer module inventory')
        for name in modules:
            path = root / name
            expected = archive.read(name)
            if path.resolve() != path or path.read_bytes() != expected:
                raise ValueError('Installed importer module mismatch: ' + name)
            if source and (source / name).read_bytes() != expected:
                raise ValueError('Storage wheel/source mismatch: ' + name)


if __name__ == '__main__':
    verify_install(Path(__file__).resolve().parents[1])
