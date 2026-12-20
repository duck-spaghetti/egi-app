"""Run catalogue test groups with their own schemas and account for every discovered case."""
from collections import Counter
import json
import os
import subprocess
import sys

from .integration import provider

GROUPS = {
    'storage': {'test_archive_cache_native', 'test_archive_integration_native',
                'test_storage_backup_native', 'test_storage_sources_native', 'test_storage_flow_native'},
    'geography': {'test_catalogue_geocoder_native', 'test_geocoder_local_session_native',
                  'test_geocoder_sites_native', 'test_geographic_reaffirmation_native',
                  'test_geocoder_lifecycle_native'},
    'library': {'test_preparation_legacy_scope_native', 'test_private_reports_native',
                'test_preparation_history_http_native', 'test_local_preparation_session_native',
                'test_map_projection_http_native', 'test_preparation_library_http_native',
                'test_library_intake_native', 'test_preparation_library_native', 'test_preparation_sites_http_native',
                'test_report_management_http_native'},
}


def case_names(suite):
    """Flatten the exact IDs produced by unittest discovery before execution."""
    for test in suite:
        if hasattr(test, 'id'):
            yield test.id()
        else:
            yield from case_names(test)


def compare_results(expected, output):
    """Reject missing, extra or duplicated tests and missing child evidence."""
    records = [line.removeprefix('EGI_TEST_IDS=') for line in output.splitlines()
               if line.startswith('EGI_TEST_IDS=')]
    if len(records) != 1:
        raise ValueError('Missing or ambiguous native test report')
    actual = [name.removeprefix('tests.') for name in json.loads(records[0])]
    if not actual or Counter(actual) != Counter(expected):
        raise ValueError(f'Native test identities differ: missing {set(expected)-set(actual)}, extra {set(actual)-set(expected)}')
    return [{'name': name, 'status': 'passed'} for name in actual]


def run_groups(root, groups):
    """Run isolated native suites serially, never substituting a skipped prerequisite."""
    policy = json.loads((root / '.checks/integration.json').read_text())
    source = provider(root, policy['catalogue_schema'])
    for group, expected in groups.items():
        cmd = [sys.executable, '-B', str(root / 'checks' / f'ci_{group}.py'), str(source)]
        # Keep the pilot server, DSNs and private inputs out of the synthetic suites.
        inherited = {'EGI_PG_BIN', 'EGI_SQITCH', 'EGI_RESOURCE_RUN', 'EGI_RESOURCE_CAPABILITY',
                     'EGI_STORAGE_IMPORTER_SOURCE', 'EGI_STORAGE_IMPORTER_WHEEL', 'EGI_ARCHIVE_RESTIC'}
        env = {k: v for k, v in os.environ.items()
               if k in inherited or not k.startswith(('EGI_', 'PG'))}
        env.update(PYTHONPATH=os.pathsep.join(map(str, (root, root / 'scripts'))),
                   PYTHONDONTWRITEBYTECODE='1')
        child = subprocess.run(cmd, cwd=root, env=env, text=True, capture_output=True)
        if child.returncode:
            raise ValueError(f'{group} tests exited {child.returncode}: {child.stdout[-800:]} {child.stderr[-2200:]}')
        yield from compare_results(expected, child.stdout)
