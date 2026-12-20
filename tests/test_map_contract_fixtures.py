"""Validate shared synthetic Map cases at the public projection boundary."""
import json
from pathlib import Path
import unittest

from app.backend.api.community.catalogue_reads import CatalogueReads
from app.backend.api.community.structured import validate_section

CORPUS = json.loads((Path(__file__).parent / 'fixtures/map_contracts.json').read_text())


class MapContractFixtures(unittest.TestCase):
    def test_schedule_contract_and_projection(self):
        for case in CORPUS['schedules']:
            with self.subTest(case=case['id']):
                value = case['value']
                self.assertEqual(validate_section('schedules', [value], []), [])
                projected = CatalogueReads.display_details({'schedules': [value]})['schedules'][0]
                self.assertEqual(projected['scope'], value['scope'])
                self.assertEqual(projected['intervals'], value.get('intervals', []))
                if case['expected'] not in ('overnight', 'unknown'):
                    self.assertEqual(projected['text'], case['expected'])

    def test_unknown_schedule_fields_fail_validation(self):
        value = {**CORPUS['schedules'][0]['value'], 'private_note': 'synthetic'}
        self.assertTrue(validate_section('schedules', [value], []))

    def test_reference_cases_have_named_outcomes_and_valid_quotes(self):
        quotes = {case['id']: case for case in CORPUS['quotes']}
        self.assertEqual(len(quotes), len(CORPUS['quotes']))
        for ref in CORPUS['references']:
            with self.subTest(reference=ref['id']):
                self.assertTrue(ref['expected'])
                if ref['availability'] == 'available':
                    self.assertIn(ref['quote_id'], quotes)
                else:
                    self.assertNotIn('quote_id', ref)

    def test_catalogue_bindings_and_position_examples(self):
        rows = CORPUS['catalogue_rows']
        self.assertEqual(len({row['item_id'] for row in rows}), len(rows))
        places = [place for row in rows for place in row['places']]
        self.assertEqual(len({place['binding_id'] for place in places}), len(places))
        self.assertEqual(places[0]['site_id'], places[2]['site_id'])
        self.assertNotEqual(places[0]['site_id'], places[1]['site_id'])
        self.assertEqual(CORPUS['position']['manual'], CORPUS['position']['gps'])
        self.assertEqual({row['schema_version'] for row in rows}, {1})
        self.assertEqual({row['row_schema_version'] for row in rows}, {1})

    def test_reference_fields_and_restatements_match_public_shapes(self):
        ref = CORPUS['reference_fields']
        self.assertEqual(ref['availability'], 'available')
        self.assertTrue(ref['source_id'].startswith('https://example.invalid/'))
        rows = CORPUS['weekday_restatements']
        self.assertEqual(validate_section('schedules', rows, []), [])
        projected = CatalogueReads.display_details({'schedules': rows})['schedules']
        self.assertEqual(projected, rows)
        self.assertEqual(len(projected), 10)
