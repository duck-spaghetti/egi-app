"""Identify effective check inputs from working-tree bytes, never staged blobs."""
import hashlib
from importlib import metadata
import os
from pathlib import Path
import subprocess
import json
import shutil
import sys

ROOTS = ('app/', 'tests/', 'translations/', 'scripts/', 'checks/', '.checks/', '.github/workflows/')
FILES = {'package.json', 'package-lock.json', 'pyproject.toml', 'poetry.lock', '.env.example',
         'requirements.lock.txt',
         'requirements-dev.lock.txt', 'playwright.config.js', 'eslint.config.mjs'}
SUFFIXES = {'.py', '.js', '.cjs', '.mjs', '.json', '.html', '.css', '.yaml', '.yml', '.txt', '.po', '.mo', '.sql', '.svg', '.sh', '.bash', '.png', '.jpg', '.webp', '.woff', '.woff2', '.ttf', '.geojson', '.csv', '.sqlite'}
EXCLUDED = {'.local', '__pycache__', 'node_modules', '.venv', '.git', '.pytest_cache'}


class InputIdentityError(Exception):
    """Effective input identity could not be established safely."""


def capture(root, profile=None):
    """Hash relevant tracked and untracked paths, including missing tracked files."""
    root = Path(root)
    env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    def git(*args):
        return subprocess.check_output(['git', '-C', str(root), *args], env=env, stderr=subprocess.PIPE)
    try:
        # A non-repository fixture must never inherit the enclosing repository.
        top = Path(os.fsdecode(git('rev-parse', '--show-toplevel')).strip()).resolve()
        if top != root.resolve():
            return None
        head = git('rev-parse', '--verify', 'HEAD').decode().strip()
        names = git('ls-files', '-z', '--cached', '--others', '--exclude-standard')
        dirty = bool(git('status', '--porcelain', '-z'))
    except (OSError, subprocess.CalledProcessError):
        return None
    digest = hashlib.sha256()
    for raw in sorted(set(names.split(b'\0')) - {b''}):
        name = os.fsdecode(raw)
        path = Path(name)
        if name != '.env.example' and any(part in EXCLUDED or part.startswith('.env') for part in path.parts):
            continue
        executable = not path.suffix and name.startswith(('scripts/', 'checks/')) and os.access(root / path, os.X_OK)
        if name not in FILES and not (name.startswith(ROOTS) and (path.suffix in SUFFIXES or executable)):
            continue
        target = root / path
        if target.is_symlink():
            value = b'link:' + os.fsencode(os.readlink(target))
        elif target.is_file():
            value = b'file:' + hashlib.sha256(target.read_bytes()).digest()
        elif not target.exists():
            value = b'missing'
        else:
            continue
        digest.update(len(raw).to_bytes(8, 'big') + raw + len(value).to_bytes(8, 'big') + value)
    dependencies = {}
    for name in sorted(FILES):
        path = root / name
        if path.is_file():
            dependencies[name] = hashlib.sha256(path.read_bytes()).hexdigest()
    runtime = {'python': sys.version.split()[0]}
    node = shutil.which('node')
    if node:
        try:
            runtime['node'] = subprocess.check_output([node, '--version'], text=True, timeout=5, stderr=subprocess.PIPE).strip()
        except (OSError, subprocess.SubprocessError):
            runtime['node'] = 'unavailable'
    for package in ('fastapi', 'uvicorn', 'psycopg', 'starlette'):
        try:
            runtime[package] = metadata.version(package)
        except metadata.PackageNotFoundError:
            runtime[package] = 'unavailable'
    providers = {}
    manifest = root / '.checks/integration.json'
    if profile == 'integration':
        try:
            policy = json.loads(manifest.read_text())
            if not isinstance(policy, dict) or policy.get('schema_version') != 1:
                raise ValueError('invalid policy')
            entries = [policy['native_schema'], policy['catalogue_schema'],
                       policy['importer_fixture'], *policy['providers']]
            storage_manifest = root / '.checks/storage-integration.json'
            storage = json.loads(storage_manifest.read_text()) if storage_manifest.is_file() else None
            if storage:
                if storage.get('schema_version') != 1:
                    raise ValueError('invalid Storage policy')
                entries.append(storage['importer'])
            for entry in list(entries):
                if entry.get('devtools'):
                    entries.append(entry['devtools'])
            if any(not all(isinstance(entry.get(key), str) and entry[key]
                           for key in ('name', 'environment', 'path', 'revision'))
                   for entry in entries):
                raise ValueError('invalid provider identity')
            wheel = policy['consumer_wheel']
            if not all(isinstance(wheel.get(key), str) and wheel[key] for key in ('path', 'sha256')):
                raise ValueError('invalid wheel identity')
        except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
            raise InputIdentityError('Integration identity manifest missing or invalid') from error
        for entry in entries:
            name = entry['name']
            path = Path(os.environ.get(entry['environment'], str(root / entry['path']))).resolve()
            try:
                revision = subprocess.check_output(['git', '-C', str(path), 'rev-parse', 'HEAD'],
                    env=env, stderr=subprocess.PIPE, text=True, timeout=5).strip()
                changed = bool(subprocess.check_output(['git', '-C', str(path), 'status', '--porcelain'],
                    env=env, stderr=subprocess.PIPE, timeout=5))
                providers[name] = {'revision': revision, 'dirty': changed}
            except (OSError, subprocess.SubprocessError):
                providers[name] = {'status': 'unavailable'}
        wheel = policy.get('consumer_wheel')
        if wheel:
            path = (root / wheel['path']).resolve()
            providers['consumer_wheel'] = {'sha256': hashlib.sha256(path.read_bytes()).hexdigest()} if path.is_file() else {'status': 'unavailable'}
        if storage:
            entry = storage['wheel']
            path = Path(os.environ.get(entry['environment'], str(root / entry['path']))).resolve()
            providers['storage_importer_wheel'] = ({'sha256': hashlib.sha256(path.read_bytes()).hexdigest()}
                                                   if path.is_file() else {'status': 'unavailable'})
    return {'head': head, 'dirty': dirty, 'fingerprint': digest.hexdigest(),
            'configuration': dependencies, 'runtime': runtime, 'providers': providers}
