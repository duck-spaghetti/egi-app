"""Exercise common-schema interpretation through the actual class interface."""
import unittest
from app.backend.geocoding import Geocoder, AddressInput


class NormalizationTests(unittest.TestCase):
    """Preserve evidence and uncertainty while reconciling supported text layouts."""

    def test_common_fields_and_variants(self):
        """Equivalent supported variants retain the full civic and leading-zero ZIP."""
        module = Geocoder(None)
        for line in ('VIA ROMA 12/A, 00100 ROMA (RM), ITALIA',
                     'via roma 12a, 00100 roma (rm), italia',
                     'ViaRoma 12A, 00100 Roma (RM), IT'):
            with self.subTest(line=line):
                result = module.normalize(line)
                self.assertEqual((result.street, result.civic, result.city, result.zip, result.country),
                                 ('Via Roma', '12A', 'Roma', '00100', 'IT'))
                self.assertEqual(result.metadata['province_code'], 'RM')
                self.assertEqual(result.original, line)
                self.assertEqual(result.formatted_address, 'Via Roma 12A, Roma')
                self.assertTrue(result.complete)

    def test_structured_fields_and_abbreviations(self):
        """Structured input remains intact while safe expansions are attributed."""
        value = {'street': 'p.zza roma', 'civic': '12', 'city': 'roma', 'province': 'roma', 'country': 'IT'}
        result = Geocoder(None).normalize(value)
        self.assertEqual((result.street, result.province, result.zip), ('Piazza Roma', 'Roma', None))
        self.assertEqual(result.original, value)
        self.assertEqual(result.provenance['street'], 'explicit_field')

    def test_conflicts_missing_and_unsupported_civic(self):
        """Conflicting text and uncertain suffixes never produce complete identity."""
        module = Geocoder(None)
        for civic in ('12-A', '12 bis', 'SNC', '12-14'):
            result = module.normalize({'street': 'Via Roma', 'civic': civic, 'city': 'Roma', 'country': 'IT'})
            self.assertEqual(result.civic, civic)
            self.assertFalse(result.complete)
        conflict = module.normalize({'text': 'Via Roma 12, Roma', 'city': 'Milano', 'country': 'IT'})
        self.assertEqual(conflict.status, 'ambiguous')
        self.assertIn('conflicting_city', conflict.diagnoses)
        self.assertIsNone(module.normalize('').zip)
        self.assertFalse(module.normalize('Via 20 Settembre, Roma').complete)

    def test_legacy_view_is_unchanged(self):
        """Existing consumers keep their established normalization serialization."""
        result = Geocoder(None).normalize(AddressInput('Via Prova 12/A', 'Roma'))
        self.assertEqual((result.civic, result.municipality, result.line1), ('12A', 'Roma', 'Via Prova 12/A'))

    def test_equivalent_text_fields_are_not_a_conflict(self):
        """Supported slash suffixes and aliases compare after safe normalization."""
        result = Geocoder(None).normalize({'text': 'P.ZZA ROMA 12/A, 00100 ROMA (RM), IT',
            'street': 'Piazza Roma', 'civic': '12A', 'city': 'Roma', 'country': 'Italia'})
        self.assertEqual((result.status, result.diagnoses), ('parsed', ()))
        result = Geocoder(None).normalize({'text': 'Via Roma 12, Roma (RM)', 'province': 'MI', 'country': 'IT'})
        self.assertIn('conflicting_province', result.diagnoses)
        self.assertIsNone(result.province)
        self.assertEqual(result.metadata['province_code'], 'MI')


class PrefixFeedbackTests(unittest.TestCase):
    """Retain accepted Italian prefix normalization from laboratory feedback."""

    def test_unpunctuated_pzza(self):
        """The common undotted abbreviation reconciles with its dotted form."""
        from app.backend.geocoding import Geocoder
        module = Geocoder(None)
        self.assertEqual(module.normalize({'street': 'pzza roma'}).street,
                         module.normalize({'street': 'p.zza roma'}).street)

    def test_civic_after_street_comma(self):
        """Keep the civic before the city when the street is comma-separated."""
        module=Geocoder(None)
        for text,civic in (('Viale Stefanini, 15 Roma','15'),
                           ('Viale Stefanini, 15, Roma','15'),
                           ('Roma, Viale Stefanini, 15','15'),
                           ('Viale Stefanini, 15/A Roma','15A')):
            with self.subTest(text=text):
                result=module.normalize({'text':text,'country':'IT'})
                self.assertEqual((result.street,result.civic,result.city),('Viale Stefanini',civic,'Roma'))
                self.assertEqual(result.original['text'],text)
                self.assertTrue(result.complete)

    def test_comma_civic_keeps_uncertainty_and_numeric_street_names(self):
        """Only explicit adjacent civics are read; unsafe suffixes are not upgraded."""
        module=Geocoder(None)
        for text in ('Viale Stefanini, Roma','Viale Stefanini, 15-A Roma',
                     'Viale Stefanini, 15 bis Roma','Viale Stefanini, 12-14 Roma',
                     'Via 20 Settembre, Roma'):
            with self.subTest(text=text):
                self.assertFalse(module.normalize({'text':text,'country':'IT'}).complete)
        value=module.normalize({'text':'Via 20 Settembre, 12 Roma','country':'IT'})
        self.assertEqual((value.street,value.civic,value.city),('Via 20 Settembre','12','Roma'))
