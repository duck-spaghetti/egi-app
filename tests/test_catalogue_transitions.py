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

    def test_extra_filters_keep_same_context_and_explain_context_change(self):
        """Never transfer literal recipient meanings silently into another catalogue."""
        state = {'filters': {'refinement': {'audiences': ['literal:Adulti'], 'costs': ['free'], 'unknown': {'costs': True}, 'at': '2026-12-21T10:00'}}}
        same = normalize_transition(state, {}, 'trial', same_context=True)
        self.assertEqual(same['state'], state)
        other = normalize_transition(state, {}, 'published')
        self.assertEqual(other['state']['filters']['refinement'], {})
        self.assertEqual(other['removed_filters'][0]['reason_code'], 'target_context_changed')
        for invalid in [[], {'costs': 'free'}, {'unknown': {'costs': 1}}, {'at': '2026-02-31T10:00'}, {'actor': 'client'}]:
            with self.assertRaises(Exception):
                normalize_transition({'filters': {'refinement': invalid}}, {}, 'trial')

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
        self.assertTrue(result['state']['filters']['favoritesOnly'])
        self.assertEqual(len(result['removed_filters']),3)
        self.assertEqual(result['state']['center'],[12.5,41.9])

    def test_semantic_aliases_roundtrip_without_labels_or_cross_need_matches(self):
        """Only explicit code aliases in the same need/axis preserve a changed filter."""
        trial={'categories':[{'code':'salute','label':'Salute'}],
               'concepts':[{'key':'salute:school','category':'salute','original_codes':['school'],'label':'Lezioni'}],
               'access':[{'code':'cm-condition/documents','label':'Documenti'}]}
        public={'categories':[{'code':'health','original_codes':['salute'],'label':'Health'}],
                'concepts':[{'key':'health:lesson','category':'health','original_codes':['school'],'label':'Another label'}],
                'access':[{'code':'documents_required','original_codes':['documents'],'label':'Different'}]}
        trial=CatalogueReads.vocabulary('trial',trial)
        state={'filters':{'cats':['salute'],'offersOff':['salute:school'],'offersSelected':['salute:school'],'access':'cm-condition/documents'}}
        mapped=normalize_transition(state,public,'published',trial)
        self.assertEqual(mapped['state']['filters'],{'cats':['health'],'offersOff':['health:lesson'],'offersSelected':['health:lesson'],'access':'documents_required'})
        self.assertEqual(mapped['removed_filters'],[])
        back=normalize_transition(mapped['state'],trial,'trial',public)
        self.assertEqual(back['state'],state)
        wrong={**public,'concepts':[{'key':'food:lesson','category':'food','original_codes':['school'],'label':'Lezioni'}]}
        removed=normalize_transition(state,wrong,'published',trial)
        self.assertEqual(removed['state']['filters']['offersOff'],[])
        self.assertTrue(all(item['reason_label'] for item in removed['removed_filters']))

    def test_positive_offer_selection_is_bounded_and_reports_unmapped_codes(self):
        """A positive constraint uses semantic vocabulary mapping, never a fake code."""
        value=normalize_transition({'filters':{'offersSelected':['known','removed']}},
            {'categories':[],'concepts':[{'key':'known'}]},'trial')
        self.assertEqual(value['state']['filters']['offersSelected'],['known'])
        self.assertEqual(value['removed_filters'][0]['code'],'offersSelected')
        for invalid in (['known']*201, 'known', [None]):
            with self.assertRaises(LibraryFailure) as error:
                normalize_transition({'filters':{'offersSelected':invalid}}, {'concepts':[]},'trial')
            self.assertEqual(error.exception.status,422)

    def test_ambiguous_or_label_only_aliases_are_removed_with_distinct_reason(self):
        """Ambiguity is explicit; identical labels and malformed aliases prove nothing."""
        source={'categories':[{'code':'old','label':'Same'}]}
        for rows,reason in [([{'code':'new','label':'Same'}],'target_vocabulary_unavailable'),
                            ([{'code':'a','original_codes':['old']},{'code':'b','original_codes':['old']}],'ambiguous_target_semantics'),
                            ([{'code':'new','original_codes':'old'}],'target_vocabulary_unavailable')]:
            value=normalize_transition({'filters':{'cats':['old']}},{'categories':rows},'published',source)
            self.assertEqual(value['state']['filters']['cats'],[])
            self.assertEqual(value['removed_filters'][0]['reason_code'],reason)

    def test_term_uuid_fallback_is_available_on_all_canonical_axes(self):
        """Unadorned canonical terms retain their own identity, separate from labels."""
        value=CatalogueReads.vocabulary('published',{'access':[{'term_id':'term-access','label':'A'}],
            'audiences':[{'term_id':'term-audience','label':'B'}],'concepts':[{'term_id':'term-offer'}]})
        self.assertEqual(value['access'][0]['code'],'term-access')
        self.assertEqual(value['audiences'][0]['code'],'term-audience')
        self.assertEqual(value['concepts'][0]['key'],'term-offer')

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
