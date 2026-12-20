"""Run Storage SQL, source, HTTP/cache and Restic suites on owned fixtures.

The standard Integration selector supplies the current integrated schema. The
importer checkout, built wheel and loaded archive modules must match the pinned
inputs before any database is started. No cloud endpoint is configured.
"""
import argparse
import getpass
import hashlib
import importlib
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from devchecks.integration import provider
from ci_library import RecordingResult, test_ids

MODULES = ('test_storage_backup_native', 'test_storage_sources_native',
           'test_storage_flow_native', 'test_archive_cache_native', 'test_archive_integration_native')


def prerequisites(app):
    """Verify provider identity and every packaged Python module before execution."""
    policy = json.loads((app / '.checks/storage-integration.json').read_text())
    if policy['schema_version'] != 1:
        raise ValueError('Unsupported Storage integration manifest')
    source = provider(app, policy['importer'])
    entry = policy['wheel']
    wheel = Path(os.environ.get(entry['environment'], str(app / entry['path']))).resolve()
    if hashlib.sha256(wheel.read_bytes()).hexdigest() != entry['sha256']:
        raise ValueError('Storage importer wheel digest mismatch')
    with zipfile.ZipFile(wheel) as archive:
        for name in archive.namelist():
            if not name.endswith('.py'):
                continue
            expected = archive.read(name)
            if (source / name).read_bytes() != expected:
                raise ValueError('Storage wheel/source mismatch: ' + name)
            module_name = name.removesuffix('.py').replace('/', '.').removesuffix('.__init__')
            module = importlib.import_module(module_name)
            if Path(module.__file__).read_bytes() != expected:
                raise ValueError('Storage loaded module mismatch: ' + name)
    restic = shutil.which(os.environ.get('EGI_ARCHIVE_RESTIC', 'restic'))
    if not restic:
        raise ValueError('Explicit local Restic executable required')
    return restic


def main():
    """Account for each native test and positively close only newly owned resources."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    args = parser.parse_args()
    app = Path(__file__).resolve().parents[1]
    database = args.database.resolve()
    os.environ['EGI_DATABASE_REPO'] = str(database)
    sys.path[:0] = [str(app), str(app / 'tests')]
    restic = prerequisites(app)
    os.environ['EGI_ARCHIVE_RESTIC'] = restic
    from tests.native import Cluster
    cluster = None
    executed = []
    closed = False
    passed = False
    try:
        cluster = Cluster(55439, 'sgf_synthetic', repository=database)
        cluster.file(database / 'tests/contract/134-archive-flows.sql')
        with tempfile.TemporaryDirectory(prefix='egi-storage-synthetic-') as scratch:
            os.environ.update(SGF_OWNED_SOCKET=str(cluster.base), SGF_ROOT=scratch,
                              SGF_ADMIN=getpass.getuser(), SGF_RESTIC=restic)
            suite = unittest.TestSuite(unittest.defaultTestLoader.loadTestsFromName(name) for name in MODULES)
            expected = test_ids(suite)
            if not expected or any('_FailedTest' in name for name in expected):
                raise RuntimeError('Storage native discovery failed')
            result = unittest.TextTestRunner(verbosity=2, resultclass=RecordingResult).run(suite)
            executed = result.executed_ids
            passed = result.wasSuccessful() and not result.skipped and sorted(executed) == sorted(expected)
            if result.skipped:
                print('Storage native skips are forbidden: ' + repr(result.skipped), file=sys.stderr)
    finally:
        if cluster is not None:
            cluster.close()
            closed = not cluster.base.exists()
        print('EGI_STORAGE_GROUP=' + json.dumps({'passed': passed, 'resources_closed': closed}))
        print('EGI_TEST_IDS=' + json.dumps(executed), flush=True)
    return 0 if passed and closed else 1


if __name__ == '__main__':
    raise SystemExit(main())
