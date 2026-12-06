"""Exercise bounded mode preference with real grouped-stop ranking."""
import unittest
from app.backend.api.transport.nearby import rank_stops


class TransitPriorityTests(unittest.TestCase):
    """Keep the 500m hierarchy and relative window deterministic at their boundaries."""

    def test_preference_and_boundaries(self):
        """Mode preference is bounded and does not depend on input order."""
        def stop(mode, distance):
            """Describe one grouped stop using its public ranking fields."""
            return {'modes': [mode], 'distance_m': distance, 'stop_name': mode,
                    'stop_ids': [mode]}
        cases = [([stop('bus', 19), stop('metro', 500.01)], 'bus'),
                 ([stop('bus', 600), stop('rail', 780)], 'rail'),
                 ([stop('bus', 600), stop('rail', 780.01)], 'bus'),
                 ([stop('bus', 19), stop('metro', 74)], 'metro'),
                 ([stop('bus', 19), stop('metro', 300)], 'metro'),
                 ([stop('bus', 19), stop('metro', 500)], 'metro'),
                 ([stop('bus', 100), stop('rail', 130)], 'rail'),
                 ([stop('bus', 100), stop('rail', 500)], 'rail'),
                 ([stop('bus', 0), stop('rail', 1)], 'rail'),
                 ([stop('bus', 100), stop('tram', 125), stop('rail', 150)], 'rail')]
        for rows, first in cases:
            with self.subTest(rows=rows):
                actual = rank_stops(rows)
                self.assertEqual(actual[0]['modes'][0], first)
                self.assertEqual(actual, rank_stops(list(reversed(rows))))
                self.assertEqual(len(actual), len(rows))
