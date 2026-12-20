"""History timeline: grouped facts read per day, kind and producer, newest day first."""
from datetime import date
import unittest

from app.backend.api.community.history import EVENTS, event_text, timeline


class TimelineTest(unittest.TestCase):
    def test_days_keep_read_order_and_label_in_italian(self):
        days = timeline([
            (date(2026, 12, 18), 'stato', 'creata', None, 1),
            (date(2026, 12, 16), 'moderazione', 'rilievi', 'Astra', 664),
            (date(2026, 12, 16), 'modifiche', 'modificate', None, 1),
        ])
        self.assertEqual([d['label'] for d in days], ['18 dic 2026', '16 dic 2026'])
        self.assertEqual(days[0]['events'][0], {'kind': 'stato', 'kind_label': 'Stato',
                                                'text': 'Preparazione creata', 'actor': 'Sistema'})
        self.assertEqual([e['text'] for e in days[1]['events']], ['664 rilievi da valutare', '1 scheda modificata'])
        self.assertEqual(days[1]['events'][0]['actor'], 'Astra')

    def test_counts_use_italian_grouping(self):
        self.assertEqual(event_text('importate', 1777), '1.777 schede importate')
        self.assertEqual(event_text('ricevute', 1), '1 segnalazione ricevuta')

    def test_read_is_scoped_to_the_preparation_members(self):
        self.assertIn('preparation_id=%(p)s::uuid', EVENTS)
        self.assertEqual(EVENTS.count('IN (SELECT source_key FROM m)'), 4)
        self.assertIn('r.preparation_id=%(p)s::uuid', EVENTS)


if __name__ == '__main__':
    unittest.main()
