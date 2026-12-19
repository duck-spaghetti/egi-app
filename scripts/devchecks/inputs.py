"""Identify effective check inputs from working-tree bytes, never staged blobs."""
import hashlib
import os
from pathlib import Path
import subprocess

ROOTS = ('app/', 'tests/', 'translations/', 'scripts/', 'checks/', '.github/workflows/')
FILES = {'package.json', 'package-lock.json', 'pyproject.toml', 'requirements.lock.txt',
         'requirements-dev.lock.txt', 'playwright.config.js', 'eslint.config.mjs'}
SUFFIXES = {'.py', '.js', '.cjs', '.mjs', '.json', '.html', '.css', '.yaml', '.yml', '.txt', '.po', '.mo', '.sql', '.svg'}
EXCLUDED = {'.local', '__pycache__', 'node_modules', '.venv', '.git', '.pytest_cache'}


def capture(root):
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
        if any(part in EXCLUDED or part.startswith('.env') for part in path.parts) or not (name in FILES or (name.startswith(ROOTS) and path.suffix in SUFFIXES)):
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
    import sys
    return {'head': head, 'dirty': dirty, 'fingerprint': digest.hexdigest(),
            'configuration': dependencies, 'python': sys.version.split()[0]}
