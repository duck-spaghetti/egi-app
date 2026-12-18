"""Check the published-only site view model independently of database authority."""
import unittest

from app.backend.api.community.public_site_facts import canonical_common, published_site_context


class PublishedSiteFactTests(unittest.TestCase):
    """Preserve published weekly facts, empty overrides and separate common values."""

    def setUp(self):
        """Use only already protected canonical display data and exact binding specifics."""
        self.card={'offers':[{'code':'p','label':'P','need':'salute'}],
            'contacts':[{'type':'phone','value':'123','label':'Numero pubblico'}],
            'conditions':[{'kind':'documents','text':'Documento','state':'unknown'}],
            'cost_tag':'free','cost_note':'Gratuito'}
        self.detail={'weekly_hours':[{'schedule_id':'schedule','scope_code':'service','timezone_name':'Europe/Rome',
            'iso_weekday':1,'opens_at':'22:00:00','closes_at':'02:00:00','end_day_offset':1,
            'valid_from':'2026-01-01','valid_until':'2026-12-31','completeness':'partial','day_completeness':'partial','day_state':'intervals'}]}
        self.row={'service_id':'service','service_revision_id':'published-v1','places':[
            {'binding_id':'first','site_id':'location-1','filter_facts':{'prestations':[]},'geography':None},
            {'binding_id':'second','site_id':'location-2','filter_facts':{'prestations':[{'code':'p','label':'P','category':'salute'}]},'geography':None}]}

    def test_weekly_validity_unknown_conditions_and_public_contacts(self):
        """Weekly intervals retain validity/overnight and do not become an opening decision."""
        common=canonical_common(self.detail,self.card)
        self.assertTrue(common['schedules'][0]['intervals'][0]['overnight'])
        self.assertEqual(common['schedules'][0]['valid_to'],'2026-12-31')
        self.assertIn('parziale',common['schedules'][0]['text'])
        self.assertIn('da verificare',common['conditions'][0]['text'])
        self.assertEqual(common['contacts'][0]['value'],'123')
        self.assertNotIn('opening',common)

    def test_empty_specifics_override_while_absence_inherits_and_no_first(self):
        """One binding clears common values; another inherits without concatenation."""
        value=published_site_context(self.row,self.detail,self.card,{'first':{'prestations':[],'contacts':[],'directions':'Ingresso laterale'}})
        first,second=value['sites']
        self.assertEqual(first['effective']['prestations'],[]);self.assertEqual(first['effective']['contacts'],[])
        self.assertNotIn('contacts',first['inherited_keys']);self.assertEqual(first['effective']['directions'],'Ingresso laterale')
        self.assertEqual(second['effective']['prestations'],value['common']['prestations'])
        self.assertIn('contacts',second['inherited_keys']);self.assertTrue(value['selection_required'])
        self.assertNotIn('selected_binding_id',value);self.assertEqual(value['target_kind'],'published')
        self.assertFalse(value['geography_available'])

    def test_unrelated_specifics_and_raw_dossier_do_not_enter_site_view(self):
        """Display sanitization excludes evidence and extras even inside public components."""
        self.row['places'][0]['filter_facts']['prestations']=[{'code':'p','label':'P','category':'salute','evidence':['private'],'source_code':'raw'}]
        value=published_site_context(self.row,self.detail,self.card,{'first':{'prestations':[{}],'editorial_note':'private'},'foreign':{'contacts':[]}})
        self.assertNotIn('editorial_note',value['sites'][0]['specific'])
        self.assertNotIn('evidence',value['sites'][0]['effective']['prestations'][0])
        self.assertNotIn('source_code',value['sites'][0]['effective']['prestations'][0])
        self.assertEqual(value['sites'][1]['specific'],{})
