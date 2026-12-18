"""Run the 32 native geography cases from an app checkout, without skips.

Usage, from the app repository:
    python checks/ci_geography.py /absolute/path/to/egi-db

Requirements: the app's normal test dependencies, EGI_PG_BIN, EGI_SQITCH,
/private/tmp (created by the workflow), and full Git histories for both repos.
The DB checkout must contain integrated revision 79a1b14. Historical fixtures
already verify exact provider commits; disposable detached local clones satisfy
those checks honestly, without patching tests, changing branches or installing
anything. Every test runs its real owned PostgreSQL/ASGI fixture.

This orchestrates compatibility fixtures, not a substitute for testing the full
integrated DB plan. The workflow retains that separate Integration check.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

INTEGRATED_DB = '79a1b14'
SCHEMA_093 = 'bc5714f29537ad7a837158aba7a5a0b80ea46f6a'
SCHEMA_095 = 'd3b542ee1921fef77ab809da3b7fab1e0ae5945b'
LIBRARY_102 = '3d0e9017f7824bb9419e4be19628414ad735cb50'
LIBRARY_101 = '72e1800ed9262c342016ba0a536fc7492f2cdc9f'
SITE_PROVIDER = '1b4f208f6aeb6ac4b1af0c16d8cd2b6776e4e558'
APP_SESSION = '9cbe12c0a807b83ba7585e3b56bd71b9675c883d'
APP_LIFECYCLE = 'eb9132f38ad6f8d033b599c1fe9371f66cee3cbd'
# Respect each module's load_tests: no filtering inherited cases in this runner.
GROUPS = (
    ('tests.test_catalogue_geocoder_native', SCHEMA_093, LIBRARY_102, 2),
    ('tests.test_geographic_reaffirmation_native', SCHEMA_093, LIBRARY_102, 4),
    ('tests.test_geocoder_local_session_native', SCHEMA_093, LIBRARY_101, 8),
    ('tests.test_geocoder_lifecycle_native', SCHEMA_093, LIBRARY_101, 1),
    ('tests.test_geocoder_sites_native', SCHEMA_095, None, 17),
)
GROUP_MARKER = 'EGI_GEOGRAPHY_GROUP_RESULT='


def git(repository: Path, *arguments: str) -> str:
    """Read exact Git identities without inheriting redirection from another job."""
    environment = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    return subprocess.check_output(
        ['git', '-C', str(repository), *arguments], env=environment, text=True,
        stderr=subprocess.PIPE, timeout=60,
    ).strip()


def detached_copy(repository: Path, revision: str, destination: Path) -> Path:
    """Own a temporary detached checkout; never write the supplied repository."""
    environment = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
    subprocess.run(
        ['git', '-c', 'core.hooksPath=/dev/null', 'clone', '--quiet', '--shared',
         '--no-checkout', str(repository), str(destination)],
        env=environment, check=True, timeout=60,
    )
    subprocess.run(
        ['git', '-C', str(destination), '-c', 'core.hooksPath=/dev/null',
         'checkout', '--quiet', '--detach', revision],
        env=environment, check=True, timeout=60,
    )
    if git(destination, 'rev-parse', 'HEAD') != revision:
        raise RuntimeError('Temporary provider identity mismatch')
    return destination


def flatten(suite: unittest.TestSuite):
    """Observe real loader discovery before unittest consumes the suite."""
    for test in suite:
        if isinstance(test, unittest.TestSuite):
            yield from flatten(test)
        else:
            yield test


class ExecutedIds(unittest.TextTestResult):
    """Record actual startTest calls; skips remain visible and make CI fail."""

    def __init__(self, *args, **kwargs):
        """Retain IDs only, never fixture credentials or request payloads."""
        super().__init__(*args, **kwargs)
        self.executed_ids: list[str] = []

    def startTest(self, test):
        """Record the actual test ID, including any subsequently skipped case."""
        self.executed_ids.append(test.id())
        super().startTest(test)


def worker(module_name: str, expected_count: int) -> int:
    """Run one suite with real fixture lifecycles and a Linux-owned resource root."""
    app = Path.cwd().resolve()
    sys.path[:0] = [str(app), str(app / 'scripts')]
    from devchecks.resources import ResourceRun

    ids: list[str] = []
    passed = False
    run = ResourceRun(app, root=Path('/private/tmp'))
    os.environ['EGI_RESOURCE_RUN'] = str(run.path)
    os.environ['EGI_RESOURCE_CAPABILITY'] = run.token
    try:
        loader = unittest.TestLoader()
        suite = loader.loadTestsFromName(module_name)
        expected = [test.id() for test in flatten(suite)]
        if loader.errors or len(expected) != expected_count or len(set(expected)) != len(expected):
            raise RuntimeError('Unexpected geography discovery: ' + module_name)
        result = unittest.TextTestRunner(verbosity=2, resultclass=ExecutedIds).run(suite)
        ids = result.executed_ids
        passed = (result.wasSuccessful() and not result.skipped
                  and sorted(ids) == sorted(expected))
    finally:
        try:
            # Reconcile only the resource capability created in this process.
            # Cleanup errors fail the process; they are never converted to skips.
            run.close()
        finally:
            os.environ.pop('EGI_RESOURCE_RUN', None)
            os.environ.pop('EGI_RESOURCE_CAPABILITY', None)
            print(GROUP_MARKER + json.dumps({'ids': ids, 'passed': passed}), flush=True)
    return 0 if passed else 1


def orchestrate(database: Path, executed: list[str]) -> int:
    """Run all five native groups serially, overriding legacy DB env per child."""
    app = Path.cwd().resolve()
    if not (app / 'tests/test_geocoder_sites_native.py').is_file():
        raise RuntimeError('Run from the app repository root')
    if not database.is_absolute() or not (database / 'sqitch.plan').is_file():
        raise RuntimeError('Supply the absolute complete egi-db checkout path')
    if not Path('/private/tmp').is_dir():
        raise RuntimeError('Workflow must create /private/tmp before this step')
    if shutil.disk_usage('/private/tmp').free < 15 * 1024**3 + 64 * 1024**2:
        raise RuntimeError('Owned fixture requires 15 GiB plus 64 MiB free')
    for name in ('EGI_PG_BIN', 'EGI_SQITCH'):
        if not os.environ.get(name):
            raise RuntimeError('Missing required environment: ' + name)
    for name in ('initdb', 'pg_ctl', 'psql', 'createdb'):
        if not os.access(Path(os.environ['EGI_PG_BIN']) / name, os.X_OK):
            raise RuntimeError('PostgreSQL binary unavailable: ' + name)
    if not shutil.which(os.environ['EGI_SQITCH']):
        raise RuntimeError('EGI_SQITCH is not executable')
    # Missing history is an error, never a request to fetch/install or use HEAD instead.
    for revision in (INTEGRATED_DB, SCHEMA_093, SCHEMA_095, LIBRARY_102,
                     LIBRARY_101, SITE_PROVIDER):
        git(database, 'rev-parse', '--verify', revision + '^{commit}')
    git(database, 'merge-base', '--is-ancestor', INTEGRATED_DB, 'HEAD')
    for revision in (APP_SESSION, APP_LIFECYCLE):
        git(app, 'rev-parse', '--verify', revision + '^{commit}')
    failed = False
    with tempfile.TemporaryDirectory(prefix='egi-ci-geography-') as name:
        root = Path(name)
        revisions = sorted({revision for _, schema, library, _ in GROUPS
                            for revision in (schema, library) if revision})
        providers = {revision: detached_copy(database, revision, root / revision[:12])
                     for revision in revisions}
        for module, schema, library, count in GROUPS:
            environment = {k: v for k, v in os.environ.items()
                           if not k.startswith('GIT_') and k not in (
                               'EGI_RESOURCE_RUN', 'EGI_RESOURCE_CAPABILITY',
                               'EGI_DATABASE_THROUGH')}
            environment.update(
                EGI_DATABASE_REPO=str(providers[schema]),
                EGI_GEOGRAPHIC_SITE_DATABASE_REPO=str(providers[schema]),
                EGI_GEOGRAPHIC_LIBRARY_REPO=str(providers[library] if library else database),
                EGI_GEOGRAPHIC_LIBRARY_APP_REPO=str(app),
                EGI_GEOGRAPHIC_SITE_NATIVE='1', EGI_GEO_NATIVE_PORT='55118',
                PYTHONDONTWRITEBYTECODE='1',
            )
            print(json.dumps({'module': module, 'schema': schema,
                              'library': library or SITE_PROVIDER}), flush=True)
            result = subprocess.run(
                [sys.executable, str(Path(__file__).resolve()), '--worker', module, str(count)],
                cwd=app, env=environment, text=True, capture_output=True, timeout=600,
            )
            record = None
            for line in result.stdout.splitlines():
                if line.startswith(GROUP_MARKER):
                    record = json.loads(line[len(GROUP_MARKER):])
                else:
                    print(line)
            print(result.stderr, file=sys.stderr, end='')
            if record is None:
                failed = True
            else:
                executed.extend(record['ids'])
                failed |= not record['passed']
            failed |= result.returncode != 0
    failed |= len(executed) != 32 or len(set(executed)) != len(executed)
    return 1 if failed else 0


def main() -> int:
    """Emit executed IDs even on failure, so workflow reconciliation cannot hide gaps."""
    if len(sys.argv) == 4 and sys.argv[1] == '--worker':
        return worker(sys.argv[2], int(sys.argv[3]))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path, help='absolute complete integrated egi-db checkout')
    arguments = parser.parse_args()
    ids: list[str] = []
    status = 1
    try:
        status = orchestrate(arguments.database, ids)
    except (OSError, RuntimeError, subprocess.SubprocessError, ValueError) as error:
        print('Geography CI failed: ' + str(error), file=sys.stderr)
    finally:
        print('EGI_TEST_IDS=' + json.dumps(ids), flush=True)
    return status


if __name__ == '__main__':
    raise SystemExit(main())
