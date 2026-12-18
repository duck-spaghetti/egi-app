"""Exercise real transition routes with observed SQL seams and unchanged validation.

These unit tests do not establish B101/SQL permissions; native HTTP tests cover those.
"""
import json
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.backend.api.community.catalogue_routes import create_catalogue_router
from app.backend.api.community.catalogue_transition import CatalogueTransitions
from app.backend.api.community.library import LibraryFailure

PID = '99000000-0000-0000-0000-000000000001'
SOURCE = 'trial/'+PID


class EmptyTransitionTests(unittest.TestCase):
    """Keep empty-code optimization distinct from ACL/snapshot/receipt behavior."""

    def setUp(self):
        """Record real router SQL calls behind a deterministic read provider seam."""
        self.sql = []
        self.snapshots = []
        self.denied = False
        self.current = {key:dict(context_key=key, mode='published' if key=='published' else 'trial',
            preparation_id=None if key=='published' else PID, preparation_revision='p1',
            catalogue_revision='c1', vocabulary_revision='v1', geography_revision='g1', row_schema_version=1)
            for key in (SOURCE,'published')}
        self.reader = SimpleNamespace(run=lambda callback:callback(self), snapshot=self.snapshot,
            resolve=lambda key:('published',None) if key=='published' else ('trial',PID),
            vocabulary=lambda mode,value:value)
        self.sessions = SimpleNamespace(transactions=Mock(return_value=object()), quota_scope=lambda request:'test-scope')
        self.receipts = CatalogueTransitions()
        self.factory = self.enterContext(patch('app.backend.api.community.catalogue_routes.CatalogueReads',return_value=self.reader))

    def snapshot(self, db, key):
        """Expose current source/target authorization before any receipt can exist."""
        self.snapshots.append(key)
        if self.denied and key==SOURCE:
            raise LibraryFailure(404,'context_not_found')
        return self.current[key]

    def execute(self, query, parameters):
        """Observe queries and emulate their stale-snapshot refusal, not SQL authority."""
        self.sql.append(str(query))
        if 'catalogue_taxonomy' in str(query) or 'catalogue_map_check' in str(query):
            expected=parameters[2].obj
            if expected.get('catalogue_revision')!='c1':
                raise LibraryFailure(409,'catalogue_changed')
        elif 'check_catalogue_snapshot' in str(query):
            if parameters[0].obj.get('catalogue_revision')!='c1':
                raise LibraryFailure(409,'catalogue_changed')
        return SimpleNamespace(fetchone=lambda:({'vocabulary':{'categories':[{'code':'salute'}],'concepts':[]}},))

    def request(self, state, *, projection=True, stale=False, target='published'):
        """Use actual body/header parsing, normalization and receipt issuance."""
        app=FastAPI()
        if projection:
            app.state.map_projections=object()
        app.include_router(create_catalogue_router(self.sessions,PID,self.receipts))
        expected={**self.current[SOURCE],**({'catalogue_revision':'old'} if stale else {})}
        with TestClient(app) as client:
            return client.post('/api/community/contesti/transizione',json={'target_context_key':target,'state':state},
                headers={'x-egi-local-catalogue':SOURCE,'x-egi-catalogue-snapshot':json.dumps(expected)})

    def test_empty_codes_skip_taxonomies_and_keep_both_context_checks(self):
        """Search/preferences/empty selections need no vocabulary scan on B121."""
        state={'filters':{'q':'Rome search','cats':[],'offersOff':[],'offersSelected':[],
                'access':'','audience':'','favoritesOnly':True,'openNow':False},'view':'3d','language':'it'}
        response=self.request(state)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['state'],state)
        self.assertFalse(any('catalogue_taxonomy' in query for query in self.sql))
        self.assertEqual(self.snapshots,['published',SOURCE])
        self.assertTrue(any('catalogue_map_check' in query for query in self.sql))
        self.assertEqual(len(self.receipts.entries),1)
        self.assertTrue(self.sessions.transactions.call_args.kwargs['require_token'])

    def test_nonempty_codes_keep_both_real_vocabulary_mapping_reads(self):
        """A positive selection still uses source/target semantics and receipt mapping."""
        response=self.request({'filters':{'cats':['salute']}})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['state']['filters']['cats'],['salute'])
        self.assertEqual(sum('catalogue_taxonomy' in query for query in self.sql),2)

    def test_legacy_mount_retains_existing_taxonomy_and_schema_requirements(self):
        """Non-B121 compositions never acquire a dependency on its SQL wrapper."""
        response=self.request({'filters':{}},projection=False)
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(sum('catalogue_taxonomy' in query for query in self.sql),2)
        self.assertFalse(any('catalogue_map_check' in query for query in self.sql))

    def test_stale_empty_source_and_revoked_source_mint_no_receipt(self):
        """Removing scans cannot remove source snapshot or authorization failures."""
        response=self.request({'filters':{}},stale=True)
        self.assertEqual(response.status_code,409,response.text)
        self.assertFalse(self.receipts.entries)
        self.denied=True
        response=self.request({'filters':{}})
        self.assertEqual(response.status_code,404,response.text)
        self.assertFalse(self.receipts.entries)

    def test_same_context_and_invalid_state_preserve_validation(self):
        """Same-context stale checks and closed filter shape remain effective."""
        response=self.request({'filters':{}},stale=True,target=SOURCE)
        self.assertEqual(response.status_code,409,response.text)
        response=self.request({'filters':{'cats':'not-a-list'}})
        self.assertEqual(response.status_code,422,response.text)
        self.assertFalse(self.receipts.entries)

    def test_unavailable_capability_removal_needs_no_taxonomy(self):
        """Unsupported open-now is still explicitly removed with its stated reason."""
        response=self.request({'filters':{'openNow':True}})
        self.assertEqual(response.status_code,200,response.text)
        self.assertFalse(response.json()['state']['filters']['openNow'])
        self.assertEqual(response.json()['removed_filters'][0]['reason_code'],'target_capability_unavailable')
        self.assertFalse(any('catalogue_taxonomy' in query for query in self.sql))
