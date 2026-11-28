"""Provider-result precision is checked before a civic candidate can stop fallback."""
import unittest

from app.backend.api.preparations.geography import PROVIDERS, RetainedGeocoders


class RetainedPrecisionTests(unittest.TestCase):
    def test_poi_and_street_do_not_count_as_building_results(self):
        """A POI can repeat the exact street and civic without verifying an entrance."""
        adapter = RetainedGeocoders()
        street = 'Via Prova 12/A'
        key = street+', Roma'
        address = dict(country_code='it',city='Roma',road='Via Prova',house_number='12/A')
        poi = dict(lon='12.5',lat='41.9',address=address,addresstype='amenity',type='clinic')
        adapter.responses[PROVIDERS[0],key] = [poi]
        self.assertEqual(adapter.candidates(PROVIDERS[0],'Roma',street),[])
        adapter.responses[PROVIDERS[0],key].append({**poi,'class':'building','type':'residential'})
        self.assertEqual(len(adapter.candidates(PROVIDERS[0],'Roma',street)),1)
        props = dict(countrycode='IT',city='Roma',street='Via Prova',housenumber='12/A',type='house')
        feature = dict(geometry={'type':'Point','coordinates':[12.5,41.9]},properties={**props,'osm_key':'amenity'})
        adapter.responses[PROVIDERS[1],key] = {'features':[feature]}
        self.assertEqual(adapter.candidates(PROVIDERS[1],'Roma',street),[])
        feature['properties']['osm_key']='building'
        self.assertEqual(len(adapter.candidates(PROVIDERS[1],'Roma',street)),1)
