"""Exercise routing with synthetic capability observations and uncertain writes."""
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parents[1] / 'scripts'))
from devchecks.routing import Capability, discover, reconcile, select_route
from devchecks.report import public_excerpt


class RoutingTests(unittest.TestCase):
    """No remote mutation is used as a permission probe."""

    def test_visibility_authorization_and_invalidation(self):
        """A public read never implies a private or write capability."""
        routes = [Capability('connector', 'session', frozenset({'read'}), 'today', 'public'),
                  Capability('gh', 'session', frozenset({'read', 'comment'}), 'today', 'private')]
        self.assertIsNone(select_route(routes, 'comment', 'private', authorized=False))
        self.assertIsNone(select_route(routes, 'comment', 'public', authorized=True))
        self.assertEqual(select_route(routes, 'comment', 'private', authorized=True), 'gh')
        self.assertIsNone(select_route(routes, 'comment', 'private', authorized=True, invalidated={'gh'}))

    def test_reconciliation_and_bounded_discovery(self):
        """Uncertain writes require a unique readback and omissions are visible."""
        self.assertEqual(reconcile('x', [{'marker': 'x'}]), 'confirmed')
        self.assertEqual(reconcile('x', [{'marker': 'x'}, {'marker': 'x'}]), 'unresolved')
        self.assertEqual(reconcile('x', []), 'unresolved')
        result = discover([{'name': 'github_read', 'description': 'x' * 500},
                           {'name': 'github_write', 'description': 'write'}], ['github'], 1)
        self.assertTrue(result['truncated'])
        self.assertEqual(len(result['operations']), 1)

    def test_public_diagnostics(self):
        """Credentials and oversized output never appear intact in public excerpts."""
        excerpt, truncated = public_excerpt('token=secret-value ' + 'x' * 5000, limit=100)
        self.assertTrue(truncated)
        self.assertNotIn('secret-value', excerpt)
        excerpt, _ = public_excerpt('password=secret-value')
        self.assertNotIn('secret-value', excerpt)
