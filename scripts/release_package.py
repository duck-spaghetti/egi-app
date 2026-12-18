"""Verify owned release fixtures and build immutable Python artifacts without publishing.

Only verify and prepare are supported. Git calculates identity; semantic-release
calculates increments. Builds use a tracked source export, never the live checkout.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.parse import unquote, urlparse


def git(root: Path, *arguments: str) -> str:
    """Read the selected fixture without inherited Git routing or optional writes."""
    environment = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
    environment.update(GIT_OPTIONAL_LOCKS='0', GIT_TERMINAL_PROMPT='0')
    return subprocess.run(['git', '-C', str(root), *arguments], check=True,
                          capture_output=True, text=True, timeout=30, env=environment).stdout.strip()


def fixture() -> tuple[Path, str]:
    """Reject live repositories and nonlocal remotes before any build operation."""
    root = Path.cwd().resolve()
    requested = os.environ.get('EGI_RELEASE_FIXTURE_ROOT')
    if (not requested or Path(requested).resolve() != root or
            not root.parent.name.startswith('egi_lane_c_release_') or
            (root / '.git').is_symlink() or not (root / '.git').is_dir()):
        raise ValueError('Release disabled outside an owned local fixture')
    marker = json.loads((root / '.egi-release-fixture.json').read_text())
    remote = root.parent / 'remote.git'
    parsed = urlparse(git(root, 'remote', 'get-url', 'origin'))
    if (parsed.scheme != 'file' or parsed.netloc or parsed.query or parsed.fragment or
            Path(unquote(parsed.path)).resolve() != remote or remote.resolve() != remote or
            marker.get('format') != 'egi-release-fixture/1' or marker.get('root') != str(root) or
            marker.get('remote') != str(remote)):
        raise ValueError('Invalid local release fixture')
    baseline = git(root, 'rev-parse', 'refs/tags/v0.2.0')
    if baseline != marker.get('baseline_revision'):
        raise ValueError('Release baseline mismatch')
    git(root, 'merge-base', '--is-ancestor', baseline, 'HEAD')
    if git(root, 'status', '--porcelain', '--untracked-files=normal'):
        raise ValueError('Release requires a clean fixture revision')
    return root, git(root, 'rev-parse', 'HEAD')


def identity(root: Path, version: str, revision: str) -> dict:
    """Validate the calculated release against the checkout and Python mapping."""
    sys.path.insert(0, str(root))
    from app.backend.release import FORMAT, REVISION, python_version
    if not REVISION.fullmatch(revision) or revision != git(root, 'rev-parse', 'HEAD'):
        raise ValueError('Release revision mismatch')
    normalized = python_version(version)
    return dict(format=FORMAT, version=version, python_version=normalized,
                channel='rc' if '-rc.' in version else 'stable', revision=revision)


def digest(path: Path) -> str:
    """Hash artifact contents for the receipt and idempotent retry checks."""
    return hashlib.sha256(path.read_bytes()).hexdigest()


def prepare(root: Path, metadata: dict) -> Path:
    """Build wheel and sdist in an exported tree and atomically retain a receipt."""
    import setuptools
    if setuptools.__version__ != '75.1.0':
        raise ValueError('The approved setuptools 75.1.0 build environment is required')
    destination = root / '.release-artifacts' / metadata['version']
    if destination.parent.is_symlink() or destination.is_symlink():
        raise ValueError('Artifact destinations must remain inside the owned fixture')
    if destination.exists():
        receipt = json.loads((destination / 'receipt.json').read_text())
        checksums = receipt.get('sha256', {})
        if (len(checksums) != 2 or any(Path(name).name != name or
                (destination / name).is_symlink() or not (name.endswith('.whl') or name.endswith('.tar.gz'))
                for name in checksums)):
            raise ValueError('Invalid artifact receipt')
        if receipt['identity'] != metadata or any(
                digest(destination / name) != checksum for name, checksum in receipt['sha256'].items()):
            raise ValueError('Existing release receipt conflicts with this preparation')
        return destination
    destination.parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='build-', dir=destination.parent) as temporary:
        staging = Path(temporary)
        source = staging / 'source'
        source.mkdir()
        archive = staging / 'source.tar'
        git_environment = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
        git_environment['GIT_OPTIONAL_LOCKS'] = '0'
        with archive.open('wb') as output:
            subprocess.run(['git', '-C', str(root), 'archive', '--format=tar', 'HEAD'],
                           check=True, stdout=output, timeout=30, env=git_environment)
        with tarfile.open(archive) as exported:
            exported.extractall(source, filter='data')
        (source / 'app' / '_release.json').write_text(json.dumps(metadata, sort_keys=True) + '\n')
        artifacts = staging / 'artifacts'
        artifacts.mkdir()
        environment = dict(os.environ, SOURCE_DATE_EPOCH=git(root, 'show', '-s', '--format=%ct', 'HEAD'),
                           PYTHONPATH=str(source))
        command = ('import setuptools.build_meta as backend; '
                   'backend.build_wheel(' + repr(str(artifacts)) + '); '
                   'backend.build_sdist(' + repr(str(artifacts)) + ')')
        build_started = time.monotonic()
        subprocess.run([sys.executable, '-c', command], cwd=source, env=environment,
                       check=True, timeout=180, stdout=sys.stderr)
        print(json.dumps({'egi_release_backend_seconds': round(time.monotonic() - build_started, 4)}), file=sys.stderr)
        files = sorted(artifacts.iterdir())
        if len(files) != 2 or not any(p.suffix == '.whl' for p in files) or not any(p.name.endswith('.tar.gz') for p in files):
            raise ValueError('Expected exactly one wheel and one source distribution')
        receipt = dict(format='egi-app-artifacts/1', identity=metadata,
                       compatibility={'application': metadata['revision'], 'providers': 'not-yet-verified'},
                       sha256={path.name: digest(path) for path in files})
        (artifacts / 'receipt.json').write_text(json.dumps(receipt, sort_keys=True, indent=2) + '\n')
        # A same-filesystem rename exposes only the complete prepared artifact set.
        artifacts.rename(destination)
    return destination


def main() -> None:
    """Expose the limited lifecycle bridge; errors never fall back to publishing."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=('verify', 'prepare'))
    parser.add_argument('--version')
    parser.add_argument('--revision')
    arguments = parser.parse_args()
    root, revision = fixture()
    if bool(arguments.version) != bool(arguments.revision):
        parser.error('version and revision must be supplied together')
    metadata = identity(root, arguments.version, arguments.revision) if arguments.version else None
    if arguments.action == 'prepare':
        if metadata is None:
            parser.error('prepare requires the calculated version and revision')
        prepare(root, metadata)
    elif revision != git(root, 'rev-parse', 'HEAD'):
        raise ValueError('Fixture changed during verification')


if __name__ == '__main__':
    main()
