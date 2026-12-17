"""Protect opaque transition receipts, compatibility reporting and private values."""
import unittest
from types import SimpleNamespace

from starlette.requests import Request

from app.backend.api.community.operation import selection

from app.backend.api.community.catalogue_reads import CatalogueReads
from app.backend.api.community.catalogue_transition import CatalogueTransitions, normalize_transition
from app.backend.api.community.library import LibraryFailure


class CatalogueTransitionTests(unittest.TestCase):
    """Verify behavior at the session-bound metadata and context boundaries."""

    def test_malformed_preparation_cannot_override_a_valid_catalogue(self):
        """Malformed legacy context remains a fixed422, never a fallback or SQL error."""
        pid='10000000-0000-0000-0000-000000000001'
        app=SimpleNamespace(state=SimpleNamespace(catalogue_validate_context=lambda request:{'preparation_id':pid}))
        request=Request({'type':'http','method':'GET','path':'/community/storico',
                         'query_string':('catalogue=trial%2F'+pid+'&preparation=invalid').encode(),
                         'headers':[], 'app':app})
        with self.assertRaises(LibraryFailure) as error:
            selection(request,pid)
        self.assertEqual((error.exception.status,error.exception.code),(422,'invalid_context'))

    def test_receipt_is_bound_to_scope_target_and_expiry(self):
        """Neither another session/target nor expiry can reuse private transition state."""
        clock = [10]
        store = CatalogueTransitions(clock=lambda:clock[0], ttl=5)
        state = {'state':{'filters':{'q':'private search'}}}
        key = store.put('actor-epoch-session','trial/a',state)
        self.assertNotIn('private',key)
        state['state']['filters']['q']='changed'
        self.assertEqual(store.get(key,'actor-epoch-session','trial/a')['state']['filters']['q'],'private search')
        for scope,target in (('other','trial/a'),('actor-epoch-session','published')):
            with self.assertRaises(LibraryFailure) as error:
                store.get(key,scope,target)
            self.assertEqual(error.exception.status,403)
        clock[0]=15
        with self.assertRaises(LibraryFailure) as error:
            store.get(key,'actor-epoch-session','trial/a')
        self.assertEqual(error.exception.code,'transition_expired')

    def test_evicted_receipt_is_explicitly_unavailable(self):
        """The memory cap cannot return another user's or a newer receipt's data."""
        store=CatalogueTransitions(maximum=1)
        old=store.put('same','published',{'state':{}})
        store.put('same','published',{'state':{'filters':{'q':'new'}}})
        with self.assertRaises(LibraryFailure):
            store.get(old,'same','published')

    def test_normalization_preserves_compatible_state_and_reports_removals(self):
        """Search, position/view and valid needs survive without becoming URL data."""
        result=normalize_transition({'filters':{'cats':['salute','removed'],'offersOff':['known','old'],
            'q':'private phrase','openNow':True,'favoritesOnly':True,'order':'name'},
            'center':[12.5,41.9],'zoom':13,'view':'3d','language':'it','city_id':1},
            {'categories':[{'code':'salute'}],'concepts':[{'key':'known'}]},'trial')
        self.assertEqual(result['state']['filters']['cats'],['salute'])
        self.assertEqual(result['state']['filters']['offersOff'],['known'])
        self.assertEqual(result['state']['filters']['q'],'private phrase')
        self.assertFalse(result['state']['filters']['favoritesOnly'])
        self.assertEqual(len(result['removed_filters']),4)
        self.assertEqual(result['state']['center'],[12.5,41.9])

    def test_invalid_state_does_not_infer_values_or_accept_entities(self):
        """Refuse raw rows, malformed coordinates, unknown filters and invalid types."""
        for state in ({'pois':[]},{'center':[999,41]},{'zoom':True},{'filters':{'cats':'salute'}},
                      {'filters':{'openNow':'yes'}},{'filters':{'unknown':'x'}},{'userLoc':{'lat':41,'lng':12,'actor':'x'}}):
            with self.subTest(state=state),self.assertRaises(LibraryFailure):
                normalize_transition(state,{},'trial')

    def test_context_identity_is_canonical_and_not_a_free_source_key(self):
        """Only exact registry UUID keys or global published are parseable."""
        self.assertEqual(CatalogueReads.resolve('published'),('published',None))
        for value in ('provisional','trial/rome','trial/','trial/99000000000000000000000000000001','published/other',None):
            with self.subTest(value=value),self.assertRaises(LibraryFailure):
                CatalogueReads.resolve(value)

    def test_nested_display_evidence_is_excluded(self):
        """Display fields preserve source values while dossier references remain private."""
        source={'description':'Source prose','private_note':'do not expose',
                'contacts':[{'channel':'phone','value':'123','evidence':[{'quote':'private'}]}],
                'schedules':[{'scope':'service','intervals':[{'start':'09:00','end':'10:00','evidence':'private'}]}]}
        result=CatalogueReads.display_details(source)
        self.assertNotIn('private_note',result)
        self.assertNotIn('evidence',result['contacts'][0])
        self.assertEqual(result['schedules'][0]['intervals'],[{'start':'09:00','end':'10:00'}])


if __name__=='__main__':
    unittest.main()
