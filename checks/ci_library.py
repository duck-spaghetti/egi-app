"""Run all lane-B DSN-native tests on disposable socket-only databases.

Usage from the application checkout: python checks/ci_library.py /absolute/egi-db
Requires the existing EGI_PG_BIN and EGI_SQITCH tools and a writable /private/tmp
(the resource manager and existing test ownership guards use that canonical root).
Each module gets a fresh cluster. The standalone sites test uses a detached
schema checkout without the optional geographic provider. The final stdout
line lists the actual unittest IDs for integration discovery reconciliation.
"""
import argparse
import getpass
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from uuid import uuid4


# module -> DSN variable, fixture, database, port. Separate clusters prevent one
# module's committed epochs, publications or revisions from affecting another.
CASES = {
    'tests.test_library_intake_native': ('EGI_LIBRARY_INTAKE_TEST_DSN', 'context', 'egi_lane_b_intake', 55152),
    'tests.test_preparation_library_native': ('EGI_LIBRARY_APP_TEST_DSN', 'library', 'egi_lane_b_library', 55122),
    'tests.test_local_preparation_session_native': ('EGI_LIBRARY_APP_TEST_DSN', 'library', 'egi_lane_b_session', 55122),
    'tests.test_preparation_library_http_native': ('EGI_LIBRARY_APP_TEST_DSN', 'library', 'egi_lane_b_library_http', 55122),
    'tests.test_preparation_legacy_scope_native': ('EGI_LIBRARY_CONTEXT_TEST_DSN', 'context', 'egi_lane_b_context', 55124),
    'tests.test_preparation_sites_http_native': ('EGI_SITES_HTTP_TEST_DSN', 'catalogue', 'egi_lane_b_sites', 55129),
    'tests.test_private_reports_native': ('EGI_PRIVATE_REPORT_TEST_DSN', 'catalogue', 'egi_lane_b_private_reports', 55129),
    'tests.test_preparation_history_http_native': ('EGI_HISTORY_HTTP_TEST_DSN', 'catalogue', 'egi_lane_b_history_http', 55129),
    'tests.test_report_management_http_native': ('EGI_REPORT_MANAGEMENT_TEST_DSN', 'catalogue', 'egi_lane_b_report_management', 55129),
    'tests.test_map_projection_http_native': ('EGI_MAP_PROJECTION_TEST_DSN', 'catalogue', 'egi_lane_b_map_projection_http', 55129),
}
DSN_VARIABLES = {value[0] for value in CASES.values()}
IDS_PREFIX = 'EGI_TEST_IDS='
GROUP_PREFIX = 'EGI_LIBRARY_GROUP='


def test_ids(suite):
    """Collect expected IDs before unittest consumes the suite."""
    found = []
    for value in suite:
        if isinstance(value, unittest.TestSuite):
            found.extend(test_ids(value))
        else:
            found.append(value.id())
    return found


class RecordingResult(unittest.TextTestResult):
    """Record actually started cases without changing failures or skip behavior."""
    def __init__(self, *args, **kwargs):
        """Keep the normal unittest result and a separate accounting list."""
        super().__init__(*args, **kwargs)
        self.executed_ids = []

    def startTest(self, test):
        """Include every executed case, including a failed one, exactly once."""
        self.executed_ids.append(test.id())
        super().startTest(test)


def configure(app, database):
    """Select the complete supplied schema before importing any native helper."""
    if not (app/'tests/native.py').is_file():
        raise RuntimeError('Run from the application checkout root')
    required = ('095_geographic_site_reviews.sql', '104_preparation_history.sql',
                '115_preparation_sites.sql', '119_private_report_management.sql',
                '121_map_projection.sql')
    if not (database/'sqitch.plan').is_file() or any(not (database/'deploy'/name).is_file() for name in required):
        raise RuntimeError('The database argument must be the complete current schema checkout')
    for name in ('EGI_PG_BIN', 'EGI_SQITCH'):
        if not os.environ.get(name) or not Path(os.environ[name]).exists():
            raise RuntimeError(name+' must select the existing CI tool')
    if not Path('/private/tmp').is_dir() or not os.access('/private/tmp', os.W_OK):
        raise RuntimeError('CI must provision /private/tmp writable by its unprivileged runner')
    os.environ['EGI_DATABASE_REPO'] = str(database)
    os.environ.pop('EGI_DATABASE_THROUGH', None)
    for name in DSN_VARIABLES:
        os.environ.pop(name, None)
    sys.path[:0] = [str(app), str(app/'scripts')]


def library_seed(cluster, database):
    """Reuse the committed derivation contract and prepare its independent work."""
    source = (database/'tests/contract/91-preparation-derivation.sql').read_text()
    before, ending = source.rsplit('ROLLBACK;', 1)
    if ending.strip():
        raise RuntimeError('Unexpected derivation fixture transaction boundary')
    for name in ('helpers.sql', 'fixtures.sql'):
        (cluster.base/name).write_bytes((database/'tests/contract'/name).read_bytes())
    seed = cluster.base/'library-seed.sql'
    seed.write_text(before+'COMMIT;\n')
    cluster.file(seed)
    import psycopg
    from psycopg.types.json import Jsonb
    with psycopg.connect(cluster.dsn(getpass.getuser())) as db:
        parents = db.execute("""SELECT jsonb_agg(jsonb_build_object('preparation_id',preparation_id,
            'expected_metadata_revision',metadata_revision) ORDER BY preparation_id)
            FROM editorial.preparation_library WHERE binding_kind='cm_catalogue'""").fetchone()[0]
        attempt = db.execute('SELECT editorial.prepare_preparation_union(%s,%s,%s)',
                             (Jsonb(parents), 'Concurrent C', uuid4())).fetchone()[0]
        db.execute('SELECT editorial.confirm_preparation_union(%s,%s,%s)',
                   (attempt['attempt_id'], attempt['digest'], uuid4()))


def seed_fixture(cluster, fixture, database, app):
    """Use only committed, small synthetic fixtures appropriate to each module."""
    if fixture == 'library':
        library_seed(cluster, database)
    elif fixture == 'context':
        cluster.file(database/'tests/contract/helpers.sql', database/'tests/contract/fixtures.sql',
                     app/'tests/local-preparation-context-fixture.sql')
    elif fixture == 'catalogue':
        cluster.file(database/'tests/contract/catalogue-preview-fixture.sql')
    else:
        raise RuntimeError('Unknown native fixture')


def run_module(app, database, module):
    """Run one unmodified native module, failing on any error, skip or missing case."""
    from tests.native import Cluster
    from psycopg.conninfo import conninfo_to_dict
    variable, fixture, name, port = CASES[module]
    cluster = None
    executed = []
    passed = False
    closed = False
    try:
        cluster = Cluster(port, name)
        seed_fixture(cluster, fixture, database, app)
        dsn = cluster.dsn(getpass.getuser())
        target = conninfo_to_dict(dsn)
        if target['dbname'] != name or target['port'] != str(port) or not target['host'].startswith('/private/tmp/egi-resource-'):
            raise RuntimeError('Native fixture ownership mismatch')
        os.environ.update(cluster.environment)
        os.environ['EGI_DATABASE_REPO'] = str(database)
        os.environ[variable] = dsn
        os.environ['EGI_DATABASE_URL'] = dsn
        os.environ['EGI_LOCAL_OPERATOR_ACTOR'] = '10000000-0000-0000-0000-000000000001'
        os.environ['EGI_LOCAL_DEFAULT_PREPARATION'] = ('96000000-0000-0000-0000-000000000001'
            if fixture == 'context' else '99000000-0000-0000-0000-000000000001')
        suite = unittest.defaultTestLoader.loadTestsFromName(module)
        expected = test_ids(suite)
        if not expected or any('_FailedTest' in name for name in expected):
            raise RuntimeError('Native test discovery failed for '+module)
        result = unittest.TextTestRunner(verbosity=2, resultclass=RecordingResult).run(suite)
        executed = result.executed_ids
        passed = (result.wasSuccessful() and not result.skipped and sorted(executed) == sorted(expected)
                  and len(set(executed)) == len(executed))
        if result.skipped:
            print('Native skips are forbidden: '+repr(result.skipped), file=sys.stderr)
    finally:
        if cluster is not None:
            cluster.close()
            closed = not cluster.base.exists()
        print(GROUP_PREFIX+json.dumps({'module': module, 'passed': passed, 'resources_closed': closed}))
        print(IDS_PREFIX+json.dumps(executed))
    return 0 if passed and closed else 1


def main():
    """Serialize owned modules and emit their exact execution IDs for CI accounting."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path, help='Absolute complete database checkout, not the legacy schema')
    parser.add_argument('--module', choices=CASES, help=argparse.SUPPRESS)
    args = parser.parse_args()
    app, database = Path.cwd().resolve(), args.database.resolve()
    configure(app, database)
    if args.module == 'tests.test_preparation_sites_http_native':
        # This contract explicitly covers operation without the optional geographic provider.
        from ci_geography import detached_copy
        with tempfile.TemporaryDirectory(prefix='egi-ci-sites-') as name:
            standalone = detached_copy(database, 'ea596fcdce4cb29e351c4174670ad2285a90aac1',
                                       Path(name) / 'standalone')
            os.environ['EGI_DATABASE_REPO'] = str(standalone)
            return run_module(app, standalone, args.module)
    if args.module:
        return run_module(app, database, args.module)
    executed = []
    passed = True
    try:
        for module in CASES:
            print('Running '+module, file=sys.stderr, flush=True)
            environment = {**os.environ, 'PYTHONPATH': str(app)+os.pathsep+os.environ.get('PYTHONPATH', ''),
                           'PYTHONDONTWRITEBYTECODE': '1', 'EGI_DATABASE_REPO': str(database)}
            child = subprocess.run([sys.executable, Path(__file__).resolve(), str(database), '--module', module],
                cwd=app, env=environment, text=True, capture_output=True, timeout=300)
            if child.returncode:
                print(child.stderr, file=sys.stderr, end='')
            ids, group = None, None
            for line in child.stdout.splitlines():
                if line.startswith(IDS_PREFIX):
                    ids = json.loads(line[len(IDS_PREFIX):])
                elif line.startswith(GROUP_PREFIX):
                    group = json.loads(line[len(GROUP_PREFIX):])
                else:
                    print(line, file=sys.stderr)
            if ids is not None:
                executed.extend(ids)
            if child.returncode or ids is None or group is None or not group['passed']:
                passed = False
            if group is None or not group['resources_closed']:
                raise RuntimeError('Native child did not confirm resource cleanup: '+module)
    finally:
        print(IDS_PREFIX+json.dumps(executed), flush=True)
    if len(executed) != len(set(executed)):
        raise RuntimeError('Duplicate native test IDs')
    return 0 if passed else 1


if __name__ == '__main__':
    raise SystemExit(main())
