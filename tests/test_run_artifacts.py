"""Verify concurrent immutable reports and the compatible latest pointer."""
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
from pathlib import Path
import tempfile
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parents[1] / 'scripts'))
SPEC = importlib.util.spec_from_file_location('egi_check_cli', Path(__file__).parents[1] / 'scripts/check.py')
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class RunArtifactsTests(unittest.TestCase):
    """Each invocation retains its own report even when latest races."""

    def test_concurrent_reports(self):
        """Both complete reports survive and latest is one complete JSON object."""
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            reports = [{'run': {'id': value}, 'status': 'passed'} for value in ('a' * 32, 'b' * 32)]
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(lambda report: MODULE.retain_report(root, 'quick', report), reports))
            folder = root / '.local/checks'
            for report in reports:
                actual = json.loads((folder / 'runs' / report['run']['id'] / 'report.json').read_text())
                self.assertEqual(actual, report)
            self.assertIn(json.loads((folder / 'quick.json').read_text()), reports)
            with self.assertRaises(FileExistsError):
                MODULE.retain_report(root, 'quick', reports[0])
