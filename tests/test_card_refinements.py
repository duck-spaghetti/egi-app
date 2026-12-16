"""Keep the organizer summary inside the already-public directory boundary."""

import unittest

from app.backend.api.directory.projection import cards
from checks.fixture_app import Reader


class OrganizerProjectionTests(unittest.TestCase):
    """Only a named, published organizer link can supply the summary cell."""

    def test_explicit_organizers_and_other_roles(self):
        """Retain resolved organizer names without guessing from hosts or sources."""
        snapshot = Reader().snapshot()
        service = snapshot['services'][0]
        self.assertEqual(cards(snapshot)[0]['organizers'], [])
        service['organizations'] = [
            {'organization_id': 'a', 'role': 'organizer', 'name': {'text': 'Ente città'}},
            {'organization_id': 'b', 'role': 'funder', 'name': {'text': 'Funder'}},
            {'organization_id': 'c', 'role': 'host', 'name': 'Host'},
            {'organization_id': 'd', 'role': 'organizer', 'name': {'text': ''}},
        ]
        self.assertEqual(cards(snapshot)[0]['organizers'], [{'id': 'a', 'name': 'Ente città'}])
