"""Moderation queue read: open items of the bound preparation's cards, with where each card sits."""
from contextlib import contextmanager
from datetime import datetime, timezone
import json
import unittest
from types import SimpleNamespace
from unittest import mock

from app.backend.api.community import moderation


class FakeDb:
    def __init__(self, answers):
        self.answers, self.calls = list(answers), []

    def execute(self, sql, params=()):
        self.calls.append((' '.join(sql.split()), params))
        rows = self.answers.pop(0)
        return SimpleNamespace(fetchall=lambda: rows, fetchone=lambda: rows[0])


CARD = {'id': 'k-1', 'name': 'Mensa — Centro', 'organization': 'Centro Astalli', 'address': 'Via degli Astalli 14',
        'places': [{'key': 'a-1', 'address': 'Via degli Astalli 14'}, {'name': 'senza chiave'}]}


class ModerationReadTest(unittest.TestCase):
    def read(self, managed=True):
        db = FakeDb([
            [('k-1', 'f-1', 'Orari', 'Spiega', 'Astra', '2026-12-16T10:00:00Z', 'high', 'pending')],
            [(managed,)],
            [('k-1', 'r-1', 'Chiuso\n il lunedì', datetime(2026, 12, 18, tzinfo=timezone.utc), 'open')],
            [(CARD, 'Mensa serale')],
        ])

        @contextmanager
        def connect():
            yield db
        request = SimpleNamespace(state=SimpleNamespace(preparation_id='p-1'))
        with mock.patch.object(moderation, 'connect', connect):
            return json.loads(moderation.moderation(request).body), db.calls

    def test_items_carry_their_card_and_reports_link_to_management(self):
        body, _ = self.read()
        agent, report = body['items']
        self.assertEqual((agent['kind'], agent['service'], agent['title'], agent['producer']), ('agent', 'k-1', 'Orari', 'Astra'))
        self.assertEqual(report['title'], 'Chiuso il lunedì')
        self.assertEqual(report['href'], '/community/preparazioni/p-1/segnalazioni/r-1')
        self.assertEqual(body['services']['k-1'], {'name': 'Mensa serale', 'organization': 'Centro Astalli',
            'address': 'Via degli Astalli 14', 'places': [{'key': 'a-1', 'name': 'Via degli Astalli 14', 'address': 'Via degli Astalli 14'}]})

    def test_every_read_is_bound_to_the_preparation(self):
        _, calls = self.read()
        agent, _, reports, cards = calls
        self.assertIn('m.preparation_id=%s', agent[0])
        self.assertEqual(agent[1], ('p-1', ['pending', 'deferred']))
        self.assertIn('r.preparation_id=%s', reports[0])
        self.assertEqual(reports[1], ('p-1', ['received', 'open', 'in_progress']))
        self.assertEqual(cards[1], (['k-1'],))

    def test_without_report_management_reports_count_as_received(self):
        _, calls = self.read(managed=False)
        self.assertIn("'received' AS state", calls[2][0])


if __name__ == '__main__':
    unittest.main()
