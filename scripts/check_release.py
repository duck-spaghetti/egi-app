"""Exercise the real release engine against disposable local repositories only.

No network remote, real tag, deployment or provider database is used. Retained
logs and the report identify fixture evidence separately from application checks.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
from urllib.parse import quote
import zipfile
import tarfile

ROOT = Path(__file__).resolve().parents[1]


def run(arguments: list[str], cwd: Path, environment: dict | None = None, required: bool = True) -> subprocess.CompletedProcess:
    """Capture bounded lifecycle commands and preserve failures for diagnosis."""
    result = subprocess.run(arguments, cwd=cwd, env=environment, text=True,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=240)
    if required and result.returncode:
        raise RuntimeError(result.stdout[-12000:])
    return result


def git(root: Path, *arguments: str) -> str:
    """Operate only on the explicit disposable fixture or read source identity."""
    return run(['git', '-C', str(root), *arguments], ROOT).stdout.strip()


def fixture(parent: Path, name: str) -> Path:
    """Create a local bare remote and clean source fixture with a historic anchor."""
    folder = Path(tempfile.mkdtemp(prefix='egi_lane_c_release_', dir=parent)).resolve()
    root, remote = folder / 'app', folder / 'remote.git'
    root.mkdir()
    git(root, 'init', '-b', 'main')
    git(root, 'config', 'user.name', git(ROOT, 'config', 'user.name'))
    git(root, 'config', 'user.email', git(ROOT, 'config', 'user.email'))
    files = set(git(ROOT, 'ls-files').splitlines()) | {
        'app/_version.py', 'release.config.mjs', 'scripts/release-fixture.mjs',
        'scripts/release_package.py', 'scripts/check_release.py'}
    for relative in files:
        source = ROOT / relative
        if source.is_file():
            target = root / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
    (root / '.git' / 'info' / 'exclude').write_text(
        '\n.egi-release-fixture.json\nnode_modules\n.release-artifacts/\n')
    (root / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
    git(root, 'add', '.')
    git(root, 'commit', '-m', 'feat!: historical change excluded by baseline')
    baseline = git(root, 'rev-parse', 'HEAD')
    git(root, 'tag', 'v0.2.0')
    git(root, 'init', '--bare', '--initial-branch=main', str(remote))
    git(root, 'remote', 'add', 'origin', 'file://' + quote(str(remote)))
    git(root, 'push', 'origin', 'main', '--tags')
    (root / '.egi-release-fixture.json').write_text(json.dumps(dict(
        format='egi-release-fixture/1', root=str(root), remote=str(remote), baseline_revision=baseline)))
    return root


def commit(root: Path, message: str) -> None:
    """Add a deterministic tracked change for one Conventional Commit case."""
    target = root / 'release-fixture-change.txt'
    target.write_text((target.read_text() if target.exists() else '') + message + '\n')
    git(root, 'add', str(target))
    git(root, 'commit', '-m', message)
    git(root, 'push', 'origin', 'HEAD')


def release(root: Path, node: Path, python: Path, log: Path, success: bool = True) -> str:
    """Run the selected engine with user attribution and explicit local guards."""
    environment = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
    environment.update(EGI_RELEASE_FIXTURE_ROOT=str(root), EGI_RELEASE_PYTHON=str(python),
                       GIT_AUTHOR_NAME=git(ROOT, 'config', 'user.name'),
                       GIT_AUTHOR_EMAIL=git(ROOT, 'config', 'user.email'),
                       GIT_COMMITTER_NAME=git(ROOT, 'config', 'user.name'),
                       GIT_COMMITTER_EMAIL=git(ROOT, 'config', 'user.email'))
    started = time.monotonic()
    result = run([str(node), str(ROOT / 'node_modules/semantic-release/bin/semantic-release.js'),
                  '--no-ci'], root, environment, required=False)
    log.write_text(result.stdout)
    log.with_suffix('.timing.json').write_text(json.dumps({'lifecycle_seconds': round(time.monotonic() - started, 4), 'returncode': result.returncode}) + '\n')
    if (result.returncode == 0) != success:
        raise RuntimeError(result.stdout[-12000:])
    return result.stdout


def artifacts(root: Path, version: str, python: Path, runtime_python: Path) -> None:
    """Assert wheel/sdist/runtime identity and receipt hashes without installing dependencies."""
    from hashlib import sha256
    folder = root / '.release-artifacts' / version
    receipt = json.loads((folder / 'receipt.json').read_text())
    identity = receipt['identity']
    assert identity['version'] == version and identity['revision'] == git(root, 'rev-parse', 'HEAD')
    assert receipt['compatibility']['providers'] == 'not-yet-verified'
    for name, checksum in receipt['sha256'].items():
        path = folder / name
        assert sha256(path.read_bytes()).hexdigest() == checksum
        if name.endswith('.whl'):
            with zipfile.ZipFile(path) as wheel:
                assert json.loads(wheel.read('app/_release.json')) == identity
                package_metadata = wheel.read(next(n for n in wheel.namelist() if n.endswith('.dist-info/METADATA'))).decode()
                assert '\nVersion: ' + identity['python_version'] + '\n' in package_metadata
                assert not any(part in n.split('/') for n in wheel.namelist() for part in ('.local', '.git', '.env', 'originals', 'acquisitions'))
            target = folder / 'installed'
            if not target.exists():
                run([str(python), '-m', 'pip', 'install', '--no-index', '--no-deps', '--target', str(target), str(path)], root)
            code = ('import sys; sys.path.insert(0, ' + repr(str(target)) + '); '
                    'from importlib.metadata import version; from unittest.mock import patch; '
                    'from app.backend.release import current_release; '
                    'guard=patch("subprocess.run", side_effect=AssertionError("Git unavailable")); guard.start(); '
                    'value=current_release(); '
                    'assert value.version == ' + repr(version) + '; '
                    'assert version("egi-app") == value.python_version')
            # Run outside checkout; the artifact contains everything needed for identity.
            run([str(python), '-c', code], folder)
            api_code = code + ('; from fastapi.testclient import TestClient; '
                'from app.backend.config import Configuration, profile; '
                'from app.backend.api.preview.subjects import StaticSubjectSource; '
                'from app.backend.main import create_app; '
                'from pathlib import Path; '
                'cfg=Configuration(policy=profile(),error_dir=Path("errors")); '
                '\nwith TestClient(create_app(cfg,{"source":StaticSubjectSource([])})) as client:\n'
                ' assert client.get("/openapi.json").json()["info"]["version"]==value.version\n'
                ' assert value.label in client.get("/map").text\n')
            run([str(runtime_python), '-c', api_code], folder)
        else:
            with tarfile.open(path) as source:
                metadata = next(m for m in source.getmembers() if m.name.endswith('/app/_release.json'))
                assert json.load(source.extractfile(metadata)) == identity


def main() -> None:
    """Run the agreed stable/rc/negative matrix and retain reproducible local evidence."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--node', type=Path, required=True)
    parser.add_argument('--python', type=Path, required=True)
    parser.add_argument('--runtime-python', type=Path, required=True)
    arguments = parser.parse_args()
    output = ROOT / '.local/egi_lane_c/release-checks'
    output.mkdir(parents=True, exist_ok=True)
    started = time.monotonic()
    results = []
    for name, message, expected in (
        ('docs', 'docs: document fixture', None),
        ('refactor', 'refactor: reorganize fixture', None),
        ('test', 'test: cover fixture', None),
        ('chore', 'chore: maintain fixture', None),
        ('ci', 'ci: check fixture', None),
        ('fix', 'fix: repair fixture', '0.2.1'),
        ('feat', 'feat: extend fixture', '0.3.0'),
        ('breaking-header', 'feat(api)!: revise fixture contract', '1.0.0'),
        ('breaking-footer', 'fix: revise fixture\n\nBREAKING CHANGE: incompatible contract', '1.0.0'),
    ):
        root = fixture(output, name)
        commit(root, message)
        release(root, arguments.node.resolve(), arguments.python.absolute(), output / (name + '.log'))
        tags = git(root, 'tag').splitlines()
        assert tags == sorted(['v0.2.0'] + (['v' + expected] if expected else [])), (name, tags)
        if expected:
            artifacts(root, expected, arguments.python.absolute(), arguments.runtime_python.absolute())
            release(root, arguments.node.resolve(), arguments.python.absolute(), output / (name + '-retry.log'))
            assert git(root, 'tag').splitlines() == tags
        results.append({'case': name, 'status': 'passed', 'version': expected})
    root = fixture(output, 'rc')
    git(root, 'switch', '-c', 'release/rc')
    commit(root, 'fix: first candidate')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'rc1.log')
    artifacts(root, '0.2.1-rc.1', arguments.python.absolute(), arguments.runtime_python.absolute())
    commit(root, 'fix: second candidate')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'rc2.log')
    artifacts(root, '0.2.1-rc.2', arguments.python.absolute(), arguments.runtime_python.absolute())
    git(root, 'switch', 'main')
    git(root, 'merge', '--ff-only', 'release/rc')
    git(root, 'push', 'origin', 'main')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'stable-promotion.log')
    artifacts(root, '0.2.1', arguments.python.absolute(), arguments.runtime_python.absolute())
    results.append({'case': 'rc1-rc2-stable', 'status': 'passed'})
    root = fixture(output, 'negative')
    (root / 'dirty.txt').write_text('uncommitted')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'dirty.log', success=False)
    (root / 'dirty.txt').unlink()
    git(root, 'tag', '-d', 'v0.2.0')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'missing-baseline.log', success=False)
    results.append({'case': 'dirty-and-missing-baseline-blocked', 'status': 'passed'})
    root = fixture(output, 'revert')
    commit(root, 'feat: subsequently reverted')
    git(root, 'revert', '--no-edit', 'HEAD')
    git(root, 'push', 'origin', 'main')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'revert.log')
    assert git(root, 'tag').splitlines() == ['v0.2.0']
    results.append({'case': 'feature-and-revert-cancel', 'status': 'passed'})
    root = fixture(output, 'merge')
    git(root, 'switch', '-c', 'feature/fixture')
    commit(root, 'feat: retained branch change')
    git(root, 'switch', 'main')
    git(root, 'merge', '--no-ff', 'feature/fixture', '-m', 'Merge fixture branch')
    git(root, 'push', 'origin', 'main')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'merge.log')
    artifacts(root, '0.3.0', arguments.python.absolute(), arguments.runtime_python.absolute())
    results.append({'case': 'merge-retains-conventional-history', 'status': 'passed'})
    root = fixture(output, 'prepare-retry')
    project = root / 'pyproject.toml'
    original = project.read_text()
    project.write_text(original.replace('name = "egi-app"', 'invalid_name = "egi-app"'))
    commit(root, 'fix: deliberately invalid fixture packaging')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'prepare-failure.log', success=False)
    assert git(root, 'tag').splitlines() == ['v0.2.0']
    assert not (root / '.release-artifacts/0.2.1').exists()
    project.write_text(original)
    commit(root, 'fix: restore fixture packaging')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'prepare-retry.log')
    artifacts(root, '0.2.1', arguments.python.absolute(), arguments.runtime_python.absolute())
    tags_before = git(root, 'show-ref', '--tags')
    receipt_path = root / '.release-artifacts/0.2.1/receipt.json'
    receipt = json.loads(receipt_path.read_text())
    receipt['identity']['revision'] = 'b' * 40
    receipt_path.write_text(json.dumps(receipt))
    environment = dict(os.environ, EGI_RELEASE_FIXTURE_ROOT=str(root))
    conflict = run([str(arguments.python.absolute()), 'scripts/release_package.py', 'prepare',
                    '--version', '0.2.1', '--revision', git(root, 'rev-parse', 'HEAD')], root,
                   environment, required=False)
    assert conflict.returncode != 0 and 'conflicts' in conflict.stdout
    assert git(root, 'show-ref', '--tags') == tags_before
    results.append({'case': 'prepare-failure-retry-and-receipt-conflict-without-retagging', 'status': 'passed'})
    root = fixture(output, 'unsupported-branch')
    git(root, 'switch', '-c', 'ms/unreleased')
    commit(root, 'feat: branch remains development')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'unsupported-branch.log')
    assert git(root, 'tag').splitlines() == ['v0.2.0']
    results.append({'case': 'unsupported-branch-no-release', 'status': 'passed'})
    # The config rejects a remote URL before any semantic-release push/auth probe.
    root = fixture(output, 'remote-block')
    git(root, 'remote', 'set-url', 'origin', 'https://invalid.example/never-connect.git')
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'nonlocal-remote.log', success=False)
    results.append({'case': 'nonlocal-remote-blocked-at-config-load', 'status': 'passed'})
    root = fixture(output, 'wrong-anchor')
    commit(root, 'fix: after baseline')
    marker = json.loads((root / '.egi-release-fixture.json').read_text())
    marker['baseline_revision'] = git(root, 'rev-parse', 'HEAD')
    (root / '.egi-release-fixture.json').write_text(json.dumps(marker))
    release(root, arguments.node.resolve(), arguments.python.absolute(), output / 'wrong-anchor.log', success=False)
    results.append({'case': 'wrong-anchor-blocked', 'status': 'passed'})
    result = run([str(arguments.node.resolve()), '-e', "import('./release.config.mjs')"], ROOT, required=False)
    assert result.returncode != 0 and 'Release disabled' in result.stdout
    results.append({'case': 'real-repository-blocked-at-config-load', 'status': 'passed'})
    (output / 'report.json').write_text(json.dumps({'status': 'passed', 'seconds': round(time.monotonic()-started, 3), 'node': run([str(arguments.node.resolve()), '--version'], ROOT).stdout.strip(), 'cases': results}, indent=2) + '\n')
    print(json.dumps(results))


if __name__ == '__main__':
    main()
