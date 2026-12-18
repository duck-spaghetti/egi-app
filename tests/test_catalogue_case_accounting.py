"""Require the fixture runners to account exactly for unittest discovery."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from devchecks.catalogue_cases import compare_results


class CatalogueCaseAccountingTests(unittest.TestCase):
    """Match child test names even when the package import prefix differs."""

    def test_exact_membership(self):
        """Execution order may change, but identities and multiplicities cannot."""
        rows = compare_results(['a', 'b'], 'setup\nEGI_TEST_IDS=["tests.b","a"]')
        self.assertEqual(rows, [{'name': 'b', 'status': 'passed'}, {'name': 'a', 'status': 'passed'}])

    def test_missing_extra_duplicate_or_ambiguous_evidence(self):
        """A child exit code alone must never pass its group."""
        for data in ('', '[]', '["a"]', '["a","a"]', '["a","b","c"]', '["a","b"]\nEGI_TEST_IDS=["a","b"]'):
            with self.subTest(data=data), self.assertRaises(ValueError):
                compare_results(['a', 'b'], 'EGI_TEST_IDS=' + data)
