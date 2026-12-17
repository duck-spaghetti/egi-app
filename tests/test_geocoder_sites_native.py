"""Compose A095 with the exact B115 provider on a light, socket-only A fixture.

No retained database, HTTP server or live provider is used. Each ordinary test
rolls back its synthetic choices; the owned cluster always closes at class exit.
"""
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
import asyncio
import getpass
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from types import ModuleType
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

from app.backend.api.community.geography import install_geography
from app.backend.geocoding import Candidate
from app.backend.geocoding.catalogue_suggestions import CatalogueSuggestions
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.site_reviews import SiteCatalogueGeocoder
from tests.test_geocoder import Provider
from tests.test_geocoder_local_session_native import AutocompleteProvider
from tests.geocoder_ac12_fixture import seed_colocated_sites
from tests import native
from tests.native import PG


@unittest.skipUnless(os.environ.get('EGI_GEOGRAPHIC_SITE_NATIVE')=='1', 'explicit owned multisite fixture required')
class GeographicSitesNativeTests(unittest.TestCase):
    """Exercise durable per-site decisions against pinned B identities and writers."""

    provider_revision='04a6e599e032de39c46525f4fce13309296053bc'
    preparation='99000000-0000-0000-0000-000000000001'
    item='99100000-0000-0000-0000-000000000001'
    peer='99100000-0000-0000-0000-000000000002'
    session_hash='a'*64

    @classmethod
    def setUpClass(cls):
        """Freeze B's committed plan, compose A and bootstrap only fixture-local B101."""
        cls.app=Path(__file__).resolve().parents[1]
        cls.database=Path(os.environ['EGI_GEOGRAPHIC_SITE_DATABASE_REPO']).resolve()
        provider=Path(os.environ['EGI_GEOGRAPHIC_LIBRARY_REPO']).resolve()
        if shutil.disk_usage(cls.app).free/2**30<=15:
            raise RuntimeError('15 GiB geographic fixture floor')
        snapshot=tempfile.TemporaryDirectory(prefix='egi-a-sites-provider-')
        cls.addClassCleanup(snapshot.cleanup)
        cls.provider=Path(snapshot.name)
        archive=subprocess.check_output(['git','-C',str(provider),'archive',cls.provider_revision])
        with tarfile.open(fileobj=io.BytesIO(archive)) as files:
            files.extractall(cls.provider,filter='data')
        cls.port=int(os.environ.get('EGI_GEO_NATIVE_PORT','55118'))
        previous=native.REPOSITORY
        try:
            native.REPOSITORY=str(cls.database)
            cls.cluster=native.Cluster(cls.port,'egi_lane_a_site_reviews')
        finally:
            native.REPOSITORY=previous
        cls.addClassCleanup(cls.cluster.close)
        cls.resource=cls.cluster.resource
        cls.env=cls.resource.environment
        for line in (cls.provider/'sqitch.plan').read_text().splitlines():
            if line[:3].isdigit() and int(line[:3])>=100:
                cls.file(cls.provider/'deploy'/(line.split()[0]+'.sql'))
        cls.file(cls.database/'verify/095_geographic_site_reviews.sql')
        fixture=(cls.provider/'tests/contract/catalogue-preview-data.sql').read_text()
        fixture=fixture.replace('\\ir helpers.sql','\\ir '+str(cls.provider/'tests/contract/helpers.sql'))
        fixture=fixture.replace('\\ir fixtures.sql','\\ir '+str(cls.provider/'tests/contract/fixtures.sql'))
        fixture=fixture.replace('{"formatted":"Via prova 1"}',
            '{"formatted":"Via prova 1","country_code":"IT","locality":"Roma","line1":"Via prova 1"}')
        fixture_path=cls.resource.path/'site-fixture.sql'
        fixture_path.write_text('BEGIN;\n'+fixture+'\nCOMMIT;\n')
        cls.file(fixture_path)
        cls.instance=uuid4()
        with psycopg.connect(cls.dsn()) as db:
            baseline=db.execute('SELECT editorial.resolve_preparation_item(%s,%s,NULL)',(cls.preparation,cls.item)).fetchone()[0]
            for revision in (baseline['location_work_revision_id'],baseline['canonical_work_revision_id']):
                decision=db.execute('SELECT governance.review_revision(%s,NULL,\'approved\',%s)',
                    (revision,'Synthetic published baseline preserved by A095')).fetchone()[0]
                db.execute('SELECT governance.publish_revision(%s,%s,NULL)',(revision,decision))
            db.execute("SELECT editorial.configure_local_operator('10000000-0000-0000-0000-000000000001')")
            db.execute('SELECT editorial.start_local_instance(%s)',(cls.instance,))
            db.execute('SELECT editorial.open_local_session(%s,%s)',(cls.instance,cls.session_hash))

    @classmethod
    def dsn(cls):
        """Address only this owned socket and database."""
        return f'host={cls.resource.path} port={cls.port} dbname=egi_lane_a_site_reviews user={getpass.getuser()}'

    @classmethod
    def file(cls,path):
        """Execute a reviewed local SQL file with bounded native PostgreSQL output."""
        result=subprocess.run([PG/'psql','-Xq','-v','ON_ERROR_STOP=1','-f',path],env=cls.env,
                              capture_output=True,text=True,timeout=60)
        if result.returncode:
            raise AssertionError(result.stderr)

    @classmethod
    def sqitch(cls,*arguments,ok=True):
        """Use A's actual registry on the same owned socket; B remains runtime-composed."""
        result=subprocess.run([os.environ['EGI_SQITCH'],*arguments,'--db-client',PG/'psql',
            'db:pg:egi_lane_a_site_reviews'],cwd=cls.database,env=cls.env,capture_output=True,text=True,timeout=60)
        if ok and result.returncode:
            raise AssertionError(result.stdout+result.stderr)
        return result

    @contextmanager
    def transaction(self,item=None,*,verify=True):
        """Verify actual B101 mutation scope and roll back every ordinary scenario."""
        with psycopg.connect(self.dsn()) as db:
            if verify:
                db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                           (self.instance,self.session_hash,self.preparation,item or self.item))
            try:
                yield db
            finally:
                db.rollback()

    def value(self,db,expression,parameters=()):
        """Fetch one explicitly named operation without retaining an ambient connection."""
        return db.execute('SELECT editorial.'+expression,parameters).fetchone()[0]

    def sites(self,db,item=None):
        """Read the authorized current item snapshot."""
        return self.value(db,'read_preparation_sites(%s,%s)',(self.preparation,item or self.item))

    def add_site(self,db,address='Via Giolitti 241/g'):
        """Add an explicit owned fixture address without supplying any point."""
        current=self.sites(db)
        binding=str(uuid4())
        self.value(db,'save_preparation_sites(%s,%s,%s,%s,%s,%s)',(self.preparation,self.item,current['item_version_id'],
            Jsonb([dict(op='add',binding_id=binding,address=address,specific=dict(schedules=[dict(text='Scuola lunedi')],prestations=[]))]),
            'Independent synthetic school site',uuid4()))
        return binding

    def read(self,db,binding,item=None):
        """Get current A projection and all expected heads for one explicit binding."""
        return self.value(db,'read_geographic_site(%s,%s,%s)',(self.preparation,item or self.item,binding))

    def start(self,db,binding,purpose='comparison',item=None):
        """Freeze a research act without performing any provider call."""
        item=item or self.item
        snapshot=self.read(db,binding,item)
        resolved=snapshot['context']
        context={key:resolved[key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')}
        context.update(mode='compare',purpose=purpose)
        review=self.value(db,'start_geographic_site_review(%s,%s,%s,%s,%s)',(Jsonb(context),Jsonb(snapshot['expected_heads']),
            Jsonb(dict(literal=resolved['context']['geographical_body']['address'],normalized=dict(country='IT',municipality='Roma'))),
            Jsonb(dict(providers=['controlled'],policy_version='synthetic-sites/1')),uuid4()))
        return review

    def decide(self,db,review,action='manual',scope='single',request=None,**extra):
        """Preview the complete authoritative impact before an explicit decision."""
        impact=self.value(db,'read_preparation_site_impact(%s,%s,%s,%s,%s,%s,%s)',tuple(review[key] for key in
            ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id'))+(scope,))
        decision=dict(action=action,scope=scope,note='Explicit synthetic site decision',verify=False)
        decision.update(extra)
        return self.value(db,'decide_geographic_site_review(%s,%s,%s,%s,%s)',
            (review['review_id'],Jsonb(review['expected_heads']),Jsonb(impact),Jsonb(decision),request or uuid4()))

    def test_selected_root_and_unchanged_sibling_proof(self):
        """One site's new revision cannot erase another site's compatible accepted proof."""
        with self.transaction() as db:
            first=self.sites(db)['sites'][0]['binding_id']
            second=self.add_site(db)
            before=self.sites(db)
            original_public=db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall()
            review=self.start(db,first)
            kept=self.decide(db,review,'keep',precision='civic',method='Explicit fixture classification')
            self.assertEqual(self.sites(db)['item_version_id'],before['item_version_id'])
            self.assertTrue(self.read(db,first)['geography']['valid'])
            second_review=self.start(db,second)
            self.decide(db,second_review,point=dict(latitude=41.91,longitude=12.51),precision='street',method='Synthetic manual estimate',
                        useful=True,directions='Ingresso della scuola al241/g')
            after=self.sites(db)
            self.assertNotEqual(after['item_version_id'],before['item_version_id'])
            first_after=self.read(db,first)['geography']
            self.assertTrue(first_after['valid'])
            self.assertEqual(first_after['decision_id'],kept['decision_id'])
            self.assertIsNone(first_after['verification_id'])
            self.assertEqual(self.read(db,second)['geography']['banner'],'app. sulla via')
            self.assertEqual(original_public,db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall())

    def test_doubt_keep_and_cross_site_decision_guard(self):
        """Doubt affects only its binding and keep never creates an editorial verification."""
        with self.transaction() as db:
            first=self.sites(db)['sites'][0]['binding_id']
            second=self.add_site(db)
            initial=self.start(db,first)
            self.decide(db,initial,'keep',precision='civic',method='Explicit classification')
            before=self.sites(db)['item_version_id']
            doubt=self.start(db,first,'doubt')
            self.assertTrue(self.read(db,first)['geography']['declared_doubt_pending'])
            self.assertFalse(self.read(db,second)['geography']['declared_doubt_pending'])
            self.decide(db,doubt,'keep')
            self.assertFalse(self.read(db,first)['geography']['declared_doubt_pending'])
            self.assertEqual(self.sites(db)['item_version_id'],before)
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.civic_positions').fetchone()[0],0)
            with self.assertRaises(psycopg.errors.InvalidParameterValue),db.transaction():
                self.value(db,'decide_geographic_review(%s,%s,%s,%s,%s)',
                    (doubt['review_id'],Jsonb({}),Jsonb([]),Jsonb({}),uuid4()))

    def test_colocated_street_and_square_keep_distinct_owned_proofs(self):
        """Two streets without civics and a square can share coordinates without identity reuse."""
        with self.transaction() as db:
            original_public=db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall()
            seeded=seed_colocated_sites(db,self.preparation,self.item)
            self.assertTrue(seeded['public_unchanged'])
            self.assertEqual(seeded['provider_calls'],0)
            self.assertEqual(len(seeded['sites']),3)
            location_ids=set()
            for record in seeded['sites']:
                result=self.read(db,record['binding_id'])
                self.assertEqual(result,record['projection'])
                geography=result['geography']
                self.assertEqual(result['context']['context']['geographical_body']['address'],record['address'])
                location_ids.add(result['context']['site_id'])
                self.assertEqual((geography['latitude'],geography['longitude']),(41.91,12.51))
                self.assertEqual(geography['decision_id'],record['decision_id'])
                self.assertEqual(geography['precision'],record['precision'])
                self.assertEqual(geography['banner'],'app. sulla via')
                self.assertTrue(geography['valid'])
                self.assertIsNone(geography['verification_id'])
            self.assertEqual(len(location_ids),3)
            self.assertEqual(len({row['decision_id'] for row in seeded['sites']}),3)
            self.assertEqual(original_public,db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall())
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.civic_positions').fetchone()[0],0)

    def test_ac12_seed_on_derived_keeps_new_binding_identity(self):
        """The same seed must preserve the proposed owned binding after a private add."""
        with self.transaction(verify=False) as db:
            parents=db.execute('SELECT jsonb_agg(jsonb_build_object(\'preparation_id\',preparation_id,\'expected_metadata_revision\',metadata_revision) '
                'ORDER BY preparation_id) FROM editorial.preparation_library WHERE preparation_id IN (%s,%s)',
                (self.preparation,'99000000-0000-0000-0000-000000000002')).fetchone()[0]
            attempt=self.value(db,'prepare_preparation_union(%s,%s,%s)',(Jsonb(parents),'Synthetic AC12 derived seed',uuid4()))
            child=self.value(db,'confirm_preparation_union(%s,%s,%s)',(attempt['attempt_id'],attempt['digest'],uuid4()))['preparation_id']
            child_item=db.execute('SELECT item_id FROM editorial.preparation_members WHERE preparation_id=%s AND canonical_service_id='
                '(SELECT canonical_service_id FROM editorial.preparation_members WHERE item_id=%s)',(child,self.item)).fetchone()[0]
            parents_before=db.execute('SELECT entity_id,revision_id FROM governance.working_heads ORDER BY entity_id').fetchall()
            public_before=db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall()
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                (self.instance,self.session_hash,child,child_item))
            seeded=seed_colocated_sites(db,child,child_item)
            self.assertEqual(len(seeded['sites']),3)
            for record in seeded['sites']:
                projected=self.value(db,'read_geographic_site(%s,%s,%s)',(child,child_item,record['binding_id']))
                self.assertEqual(projected,record['projection'])
                self.assertEqual(projected['context']['target_kind'],'derived')
                self.assertEqual(projected['geography']['state'],'accepted_approximate')
                self.assertEqual(projected['geography']['decision_id'],record['decision_id'])
                self.assertEqual((projected['geography']['latitude'],projected['geography']['longitude']),(41.91,12.51))
                self.assertIsNone(projected['geography']['verification_id'])
            self.assertEqual(len({record['projection']['context']['site_id'] for record in seeded['sites']}),3)
            self.assertEqual(parents_before,db.execute('SELECT entity_id,revision_id FROM governance.working_heads ORDER BY entity_id').fetchall())
            self.assertEqual(public_before,db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall())

    def test_shared_receipt_rechecks_peer_state(self):
        """A committed-style receipt cannot retain edit access to an archived peer."""
        with self.transaction() as db:
            other='99000000-0000-0000-0000-000000000002'
            binding=self.sites(db)['sites'][0]['binding_id']
            site=self.read(db,binding)['context']['site_id']
            foreign_item='99100000-0000-0000-0000-000000000005'
            foreign=self.value(db,'resolve_preparation_item(%s,%s,NULL)',(other,foreign_item))
            body=self.value(db,'revision_body(%s)',(foreign['item_version_id'],))
            body.pop('places',None)
            body['place']=dict(location_id=site)
            revision=db.execute('SELECT governance.save_revision(\'service\',%s,%s,%s,%s,%s)',
                (foreign['canonical_service_id'],foreign['canonical_work_revision_id'],foreign['canonical_public_revision_id'],
                 Jsonb(body),'Synthetic third shared consumer')).fetchone()[0]
            self.value(db,'catalogue_record(%s,%s,%s,%s,%s,%s,%s)',('preview-foreign',foreign['item_version'],revision,
                Jsonb({}),uuid4(),'synthetic-third-consumer',Jsonb({})))
            review=self.start(db,binding)
            preview=self.value(db,'read_preparation_site_impact(%s,%s,%s,%s,%s,%s,%s)',
                tuple(review[key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id'))+('shared',))
            self.assertEqual(len(preview['targets']),3)
            self.assertEqual({row['item_id'] for row in preview['targets']},{self.item,self.peer,foreign_item})
            public_before=db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall()
            heads_before=db.execute('SELECT entity_id,revision_id FROM governance.working_heads ORDER BY entity_id').fetchall()
            service_id=self.read(db,binding)['context']['canonical_service_id']
            with db.transaction(force_rollback=True):
                single_review=self.start(db,binding)
                single=self.decide(db,single_review,point=dict(latitude=41.925,longitude=12.525),
                    precision='civic',method='Explicit single transfer among three consumers')
                self.assertEqual(len(single['application']['affected']),1)
                self.assertTrue(single['site_impact']['requires_detachment'])
                self.assertNotEqual(self.read(db,binding)['context']['site_id'],site)
                other_heads=db.execute('SELECT entity_id,revision_id FROM governance.working_heads ORDER BY entity_id').fetchall()
                original_entities={str(entity) for entity,_ in heads_before}
                self.assertEqual([row for row in heads_before if str(row[0])!=service_id],
                    [row for row in other_heads if str(row[0]) in original_entities and str(row[0])!=service_id])
                self.assertEqual(public_before,db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall())
            self.assertEqual(heads_before,db.execute('SELECT entity_id,revision_id FROM governance.working_heads ORDER BY entity_id').fetchall())
            request=uuid4()
            selected=dict(point=dict(latitude=41.92,longitude=12.52),precision='civic',method='Synthetic shared choice')
            result=self.decide(db,review,scope='shared',request=request,**selected)
            self.assertEqual(len(result['application']['affected']),3)
            self.assertEqual({row['item_id'] for row in result['application']['affected']},{self.item,self.peer,foreign_item})
            self.assertEqual(public_before,db.execute('SELECT entity_id,revision_id FROM governance.published_heads ORDER BY entity_id').fetchall())
            peer_binding=db.execute(
                'SELECT component_id FROM data.service_places WHERE entity_id=(SELECT canonical_service_id FROM editorial.preparation_members WHERE item_id=%s) '
                'AND revision_id=(SELECT revision_id FROM governance.working_heads WHERE entity_id=data.service_places.entity_id)',(self.peer,)).fetchone()[0]
            peer=self.value(db,'read_geographic_site(%s,%s,%s)',(self.preparation,self.peer,peer_binding))
            self.assertTrue(peer['geography']['valid'])
            self.value(db,'geographic_projection(%s,%s,%s)',
                (result['application']['affected'][0]['service_id'],result['application']['affected'][0]['item_version_id'],
                 result['application']['affected'][0]['site_version_id']))
            db.execute("UPDATE editorial.preparation_library SET state='archived' WHERE preparation_id=%s",(other,))
            decision=dict(action='manual',scope='shared',note='Explicit synthetic site decision',verify=False,**selected)
            with self.assertRaises(psycopg.errors.ObjectNotInPrerequisiteState),db.transaction():
                self.value(db,'decide_geographic_site_review(%s,%s,%s,%s,%s)',
                    (review['review_id'],Jsonb(review['expected_heads']),Jsonb(result['site_impact']),Jsonb(decision),request))

    def test_adoption_retains_proof_and_verifies_only_explicitly(self):
        """An immutable candidate can be adopted; civic verification is a separate intent."""
        with self.transaction() as db:
            binding=self.sites(db)['sites'][0]['binding_id']
            review=self.start(db,binding)
            candidate=dict(id='controlled-civic',latitude=41.93,longitude=12.53,precision='civic',method='controlled',
                           label='Synthetic address',source_ref=dict(origin='controlled',object_id='fixture-one'))
            for stage,outcome,candidates in [('attempt','started',[]),('complete','succeeded',[candidate])]:
                observation=self.value(db,'record_geographic_observation(%s,0,%s)',(review['review_id'],Jsonb(
                    dict(provider='controlled',stage=stage,outcome=outcome,candidates=candidates,request_key=str(uuid4())))))
            address=self.read(db,binding)['context']['context']['geographical_body']['addresses'][0]['address_id']
            result=self.decide(db,review,'adopt',observation_id=observation['observation_id'],candidate_id=candidate['id'],
                               **dict(verify=True,address_id=address,verification_precision='civic'))
            self.assertIsNotNone(result['verification_id'])
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.civic_positions').fetchone()[0],1)
            self.assertEqual(result['choice']['selected']['source_ref']['object_id'],'fixture-one')
            self.assertEqual(len(self.value(db,'read_geographic_site_review(%s)',(review['review_id'],))['observations']),2)
            kept=self.decide(db,self.start(db,binding),'keep')
            self.assertIsNone(kept['verification_id'])
            verifications=self.read(db,binding)['geography']['civic_verifications']
            self.assertEqual(len(verifications),1)
            self.assertEqual(verifications[0]['verification_id'],result['verification_id'])
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.civic_positions').fetchone()[0],1)

    def test_verification_downgrade_and_new_site_revision_preserve_history(self):
        """Retracted certainty and a later location revision cannot reuse an old civic claim."""
        with self.transaction() as db:
            binding=self.sites(db)['sites'][0]['binding_id']
            initial=self.read(db,binding)
            address=initial['context']['context']['geographical_body']['addresses'][0]['address_id']
            confirmed=self.decide(db,self.start(db,binding),point=dict(latitude=41.93,longitude=12.53),
                precision='civic',method='Synthetic explicit civic verification',verify=True,address_id=address,verification_precision='civic')
            current=self.read(db,binding)
            revision=current['context']['site_version_id']
            address=current['context']['context']['geographical_body']['addresses'][0]['address_id']
            self.assertEqual(self.value(db,'lookup_civic(%s,%s,%s)',('IT','Roma','Via prova 1'))['status'],'verified')
            uncertain=self.value(db,'verify_position(%s,%s,%s,%s,%s)',
                (revision,address,'approximate','other','Explicit synthetic retraction of civic certainty'))
            self.assertNotEqual(str(uncertain),confirmed['verification_id'])
            self.assertEqual(self.value(db,'lookup_civic(%s,%s,%s)',('IT','Roma','Via prova 1'))['status'],'missing')
            self.assertEqual(self.read(db,binding)['geography']['civic_verifications'][0]['precision'],'approximate')
            self.assertEqual(db.execute('SELECT count(*) FROM governance.verifications WHERE verification_id IN (%s,%s)',
                (confirmed['verification_id'],uncertain)).fetchone()[0],2)
            changed=self.decide(db,self.start(db,binding),point=dict(latitude=41.94,longitude=12.54),precision='civic',
                method='Explicit new location point without a new civic verification')
            self.assertIsNone(changed['verification_id'])
            self.assertNotEqual(self.read(db,binding)['context']['site_version_id'],revision)
            self.assertEqual(self.read(db,binding)['geography']['civic_verifications'],[])
            self.assertEqual(self.value(db,'lookup_civic(%s,%s,%s)',('IT','Roma','Via prova 1'))['status'],'missing')
            self.assertEqual(db.execute('SELECT count(*) FROM governance.verifications WHERE verification_id IN (%s,%s)',
                (confirmed['verification_id'],uncertain)).fetchone()[0],2)

    def test_derived_decision_is_private_and_sibling_evidence_survives(self):
        """Child site changes create only a private version and preserve every parent head."""
        with self.transaction(verify=False) as db:
            self.add_site(db)
            parents=db.execute('SELECT jsonb_agg(jsonb_build_object(\'preparation_id\',preparation_id,\'expected_metadata_revision\',metadata_revision) '
                'ORDER BY preparation_id) FROM editorial.preparation_library WHERE preparation_id IN (%s,%s)',
                (self.preparation,'99000000-0000-0000-0000-000000000002')).fetchone()[0]
            attempt=self.value(db,'prepare_preparation_union(%s,%s,%s)',(Jsonb(parents),'Synthetic child',uuid4()))
            child=self.value(db,'confirm_preparation_union(%s,%s,%s)',(attempt['attempt_id'],attempt['digest'],uuid4()))['preparation_id']
            child_item=db.execute('SELECT item_id FROM editorial.preparation_members WHERE preparation_id=%s AND canonical_service_id='
                '(SELECT canonical_service_id FROM editorial.preparation_members WHERE item_id=%s)',(child,self.item)).fetchone()[0]
            parents_before=db.execute('SELECT entity_id,revision_id FROM governance.working_heads ORDER BY entity_id').fetchall()
            self.preparation,self.item=str(child),str(child_item)
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                       (self.instance,self.session_hash,self.preparation,self.item))
            sites=self.sites(db)['sites']
            first=next(site['binding_id'] for site in sites if site['geography']['latitude'] is not None)
            second=next(site['binding_id'] for site in sites if site['binding_id']!=first)
            one=self.start(db,first)
            keep=self.decide(db,one,'keep',precision='civic',method='Explicit private classification')
            self.assertIsNone(keep['service_revision_id'])
            two=self.start(db,second)
            result=self.decide(db,two,point=dict(latitude=41.94,longitude=12.54),precision='civic_estimate',method='Controlled private estimate',
                               useful=True,directions='Ingresso della scuola')
            self.assertIsNone(result['verification_id'])
            self.assertTrue(self.read(db,first)['geography']['valid'])
            self.assertEqual(self.read(db,first)['geography']['decision_id'],keep['decision_id'])
            self.assertEqual(self.read(db,second)['geography']['banner'],'approssimazione al civico')
            self.assertEqual(parents_before,db.execute('SELECT entity_id,revision_id FROM governance.working_heads ORDER BY entity_id').fetchall())

    def test_transactional_token_rollback_and_stale_review(self):
        """A later doubt invalidates a previous confirmation even without changing heads."""
        with self.transaction() as db:
            binding=self.sites(db)['sites'][0]['binding_id']
            early=self.start(db,binding)
            old=self.value(db,'geographic_catalogue_revision()')
            with db.transaction(force_rollback=True):
                self.start(db,binding,'doubt')
                self.assertNotEqual(self.value(db,'geographic_catalogue_revision()'),old)
            self.assertEqual(self.value(db,'geographic_catalogue_revision()'),old)
            self.start(db,binding,'doubt')
            with self.assertRaises(psycopg.errors.SerializationFailure),db.transaction():
                self.decide(db,early,'keep',precision='civic',method='Explicit classification')

    def test_non_editorial_operator_acl_and_session_revocation(self):
        """The actual limited B101 role can use A APIs but cannot read journals directly."""
        with self.transaction(verify=False) as db:
            role='egi_lane_a_site_limited'
            actor=uuid4()
            db.execute('CREATE ROLE egi_lane_a_site_limited LOGIN IN ROLE egi_library_operator')
            db.execute('INSERT INTO governance.actors(actor_id,database_role,display_name) VALUES(%s,%s,%s)',
                       (actor,role,'Isolated limited geographic operator'))
            db.execute("INSERT INTO governance.actor_grants(actor_id,capability) SELECT %s,unnest(ARRAY['propose','verify'])",(actor,))
            metadata=self.value(db,'preparation_descriptor(%s)',(self.preparation,))['metadata_revision']
            self.value(db,'set_preparation_grants(%s,%s,%s,%s,%s)',(self.preparation,actor,['read','edit'],metadata,uuid4()))
            # Provision this test's first operator from a clean synthetic state.
            # The class bootstrap belongs to this rollback-only fixture, not a
            # live operator replacement; configure's immutability rule is kept.
            db.execute('DELETE FROM editorial.local_operator')
            db.execute('SET LOCAL SESSION AUTHORIZATION egi_lane_a_site_limited')
            self.value(db,'configure_local_operator(%s)',(actor,))
            instance=uuid4()
            self.value(db,'start_local_instance(%s)',(instance,))
            self.value(db,'open_local_session(%s,%s)',(instance,'b'*64))
            self.value(db,'verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                       (instance,'b'*64,self.preparation,self.item))
            binding=self.sites(db)['sites'][0]['binding_id']
            review=self.start(db,binding)
            result=self.decide(db,review,'keep',precision='civic',method='Explicit limited operator classification')
            self.assertEqual(result['actor_id'],str(actor))
            self.assertTrue(self.read(db,binding)['geography']['valid'])
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),db.transaction():
                db.execute('SELECT * FROM editorial.geographic_site_receipts')
            with self.assertRaises(psycopg.errors.NoDataFound),db.transaction():
                self.read(db,str(uuid4()))
            self.value(db,'revoke_local_sessions()')
            with self.assertRaises(psycopg.errors.InsufficientPrivilege),db.transaction():
                self.value(db,'verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                           (instance,'b'*64,self.preparation,self.item))

    def test_empty_reversal_and_populated_history_guard(self):
        """A095 reverses while empty and refuses to discard retained site research."""
        self.sqitch('verify','--from','095_geographic_site_reviews','--to','095_geographic_site_reviews')
        self.sqitch('revert','--to','094_geographic_catalogue_revision','--y')
        self.sqitch('deploy')
        self.sqitch('verify','--from','095_geographic_site_reviews','--to','095_geographic_site_reviews')
        with self.transaction() as db:
            binding=self.sites(db)['sites'][0]['binding_id']
            review=self.start(db,binding)
            sql=(self.database/'revert/095_geographic_site_reviews.sql').read_text()
            # Execute only the protected precondition in this rollback-owned tx;
            # a separate connection cannot see an uncommitted synthetic review.
            guard=sql.split('DO $$',1)[1].split('END $$;',1)[0]
            with self.assertRaises(psycopg.errors.ObjectNotInPrerequisiteState),db.transaction():
                db.execute('DO $$'+guard+'END $$;')
            self.assertEqual(self.value(db,'read_geographic_site_review(%s)',(review['review_id'],))['review']['review_id'],review['review_id'])

    def test_zz_populated_sqitch_revert_refuses_without_history_loss(self):
        """A real committed retained search blocks the full revert before any DDL."""
        with psycopg.connect(self.dsn()) as db:
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                       (self.instance,self.session_hash,self.preparation,self.item))
            binding=self.sites(db)['sites'][0]['binding_id']
            review=self.start(db,binding)
        result=self.sqitch('revert','--to','094_geographic_catalogue_revision','--y',ok=False)
        self.assertNotEqual(result.returncode,0)
        self.assertIn('geographic_site_history_present',result.stdout+result.stderr)
        self.sqitch('verify','--from','095_geographic_site_reviews','--to','095_geographic_site_reviews')
        with self.transaction() as db:
            self.assertEqual(self.value(db,'read_geographic_site_review(%s)',(review['review_id'],))['review']['review_id'],review['review_id'])

    def test_zx_consumer_search_choice_retry_and_reconfirm(self):
        """The real consumer requires selection, retains proof and reopens without a call."""
        with psycopg.connect(self.dsn()) as db:
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                       (self.instance,self.session_hash,self.preparation,self.item))
            binding=self.add_site(db)

        @contextmanager
        def transactions():
            """Open/verify/close each operation; no transaction spans a provider wait."""
            with psycopg.connect(self.dsn()) as db:
                db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                           (self.instance,self.session_hash,self.preparation,self.item))
                yield db

        point=Candidate('school',41.96,12.56,'Roma','Via Giolitti 241/g',precision='civic',origin='controlled')
        provider=Provider('controlled',ProviderReply((point,)))
        service=SiteCatalogueGeocoder(transactions,providers=[provider],scope='a095-controlled-site-consumer',suggestions=CatalogueSuggestions())
        ids=dict(preparation_id=self.preparation,item_id=self.item)
        chooser=service.item(ids)
        self.assertTrue(chooser['details']['selection_required'])
        service.plans(ids)
        self.assertEqual(provider.calls,0)
        address=dict(line1='Via Giolitti 241/g',city='Roma',country='IT')
        with self.assertRaises(ValueError):
            asyncio.run(service.search({**ids,'item_version_id':chooser['context']['item_version_id'],'mode':'compare','purpose':'missing'},
                {},address,['controlled'],uuid4()))
        self.assertEqual(provider.calls,0)
        snapshot=service.item({**ids,'binding_id':binding})
        self.assertIsNone(snapshot['details']['public_point'])
        self.assertEqual(snapshot['details']['public_points'][0]['site_relation'],'other_or_previous_site')
        self.assertEqual(snapshot['details']['public_points'][0]['site_label'],'Via prova 1')
        context={key:snapshot['context'][key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')}
        context.update(mode='reexamine',purpose='missing')
        found=asyncio.run(service.search(context,snapshot['expected_heads'],address,['controlled'],uuid4()))
        observation=next(row for row in found['observations'] if row['provider']=='controlled' and row['outcome']=='succeeded')
        self.assertEqual(provider.calls,1)
        preview=service.impact(context,found['review']['review_id'])
        decision=dict(action='adopt',scope='single',note='Explicit controlled school choice',verify=False,
                      observation_id=observation['observation_id'],candidate_id=observation['payload']['candidates'][0]['id'])
        key=uuid4()
        result=service.decide_preview(context,found['review']['review_id'],found['review']['expected_heads'],preview['digest'],decision,key)
        self.assertEqual(result,service.decide_preview(context,found['review']['review_id'],found['review']['expected_heads'],preview['digest'],decision,key))
        self.assertEqual(provider.calls,1)
        current=service.item({**ids,'binding_id':binding})
        self.assertTrue(current['geography']['valid'])
        newer={key:current['context'][key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')}
        newer.update(mode='compare',purpose='comparison')
        reopened=asyncio.run(service.reconfirm(newer,current['expected_heads'],found['review']['review_id'],uuid4()))
        self.assertEqual(reopened['provider_calls'],0)
        self.assertEqual(provider.calls,1)
        other=next(site['binding_id'] for site in current['site_context']['sites'] if site['binding_id']!=binding)
        with self.assertRaises(ValueError):
            service.review({**ids,'binding_id':other},found['review']['review_id'])
        self.assertTrue(any(row['action']=='adopt' for row in service.history({**ids,'binding_id':binding})['items']))

    def test_zv_new_process_reopens_all_outcomes_without_ephemeral_cache(self):
        """A new application process reads complete retained proof after selection expiry."""
        with psycopg.connect(self.dsn()) as db:
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                (self.instance,self.session_hash,self.preparation,self.item))
            binding=self.add_site(db)
            records=[]
            for action,outcome in [('manual','succeeded'),('adopt','succeeded'),('keep','succeeded'),('defer','failed'),('no_match','no_match')]:
                review=self.start(db,binding)
                candidates=[dict(id='retained-civic',latitude=41.93,longitude=12.53,precision='civic',method='controlled',
                    label='Synthetic durable proof',source_ref=dict(origin='controlled',object_id='retained-source'))] if outcome=='succeeded' else []
                for stage,status,points in [('attempt','started',[]),('complete',outcome,candidates)]:
                    observation=self.value(db,'record_geographic_observation(%s,0,%s)',(review['review_id'],Jsonb(dict(
                        provider='controlled',stage=stage,outcome=status,candidates=points,
                        diagnostic=dict(code='timeout' if outcome=='failed' else 'synthetic-retained-result'),request_key=str(uuid4())))))
                choice=dict(precision='civic',method='Explicit durable classification') if action in ('manual','keep') else {}
                if action=='manual':
                    choice['point']=dict(latitude=41.92,longitude=12.52)
                if action=='adopt':
                    choice.update(observation_id=observation['observation_id'],candidate_id='retained-civic')
                result=self.decide(db,review,action,**choice)
                records.append(dict(review_id=review['review_id'],action=action,decision_id=result['decision_id']))

        @contextmanager
        def transactions():
            """Open a fresh verified socket transaction for each application operation."""
            with psycopg.connect(self.dsn()) as db:
                db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                    (self.instance,self.session_hash,self.preparation,self.item))
                yield db

        clock=[0.0]
        runtime=CatalogueSuggestions(ttl=1,clock=lambda:clock[0])
        provider=AutocompleteProvider('controlled',ProviderReply((Candidate('temporary',41.92,12.52,'Roma','Via Esempio 12',precision='civic'),)))
        service=SiteCatalogueGeocoder(transactions,providers=[provider],scope='a095-durable-restart',suggestions=runtime)
        ids=dict(preparation_id=self.preparation,item_id=self.item,binding_id=binding)
        snapshot=service.item(ids)
        context={key:snapshot['context'][key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')}
        input_id=str(uuid4())
        typed=asyncio.run(service.autocomplete(context,'Via Esempio','Roma','IT',['controlled'],input_id,1,True))
        selected=typed['suggestions'][0]
        clock[0]=2.0
        with self.assertRaises(ValueError):
            asyncio.run(service.search({**context,'mode':'compare','purpose':'comparison'},snapshot['expected_heads'],
                selected['address'],['controlled'],uuid4(),dict(input_id=input_id,revision=1,id=selected['id'])))
        self.assertEqual(provider.calls,0)
        self.assertEqual(provider.typing_calls,1)
        for row in records:
            row['expected']=service.review(ids,row['review_id'])
        expected_history=service.history(ids)
        config=dict(dsn=self.dsn(),instance=str(self.instance),session_hash=self.session_hash,context=ids,records=records,
            history=expected_history)
        result=subprocess.run([sys.executable,'-m','tests.geocoder_durability_probe'],cwd=self.app,
            input=json.dumps(config),capture_output=True,text=True,timeout=30)
        self.assertEqual(result.returncode,0,result.stderr)
        reopened=json.loads(result.stdout)
        self.assertEqual(reopened,dict(retained_reviews=5,observations=10,provider_calls=0,ephemeral_entries=0,
            actions=['manual','adopt','keep','defer','no_match']))

    def test_zw_autocomplete_selection_cannot_cross_owned_bindings(self):
        """The real consumer rejects another site's selection before retaining a search."""
        with psycopg.connect(self.dsn()) as db:
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                       (self.instance,self.session_hash,self.preparation,self.item))
            second=self.add_site(db)
            first=next(site['binding_id'] for site in self.sites(db)['sites'] if site['binding_id']!=second)

        @contextmanager
        def transactions():
            """Keep every typing/research authorization in its own verified transaction."""
            with psycopg.connect(self.dsn()) as db:
                db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                           (self.instance,self.session_hash,self.preparation,self.item))
                yield db

        provider=AutocompleteProvider('controlled',ProviderReply((Candidate('typed',41.98,12.58,'Roma','Via Esempio 12',
                                                                         precision='civic',origin='controlled'),)))
        service=SiteCatalogueGeocoder(transactions,providers=[provider],scope='a095-owned-autocomplete',suggestions=CatalogueSuggestions())
        contexts=[]
        snapshots=[]
        input_id=str(uuid4())
        results=[]
        for binding in (first,second):
            snapshot=service.item(dict(preparation_id=self.preparation,item_id=self.item,binding_id=binding))
            context={key:snapshot['context'][key] for key in ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')}
            contexts.append(context)
            snapshots.append(snapshot)
            results.append(asyncio.run(service.autocomplete(context,'Via Esempio','Roma','IT',['controlled'],input_id,1,True)))
        self.assertEqual(provider.typing_calls,2)
        self.assertNotEqual(results[0]['suggestions'][0]['id'],results[1]['suggestions'][0]['id'])
        selection=dict(input_id=input_id,revision=1,id=results[0]['suggestions'][0]['id'])
        address=results[0]['suggestions'][0]['address']
        with psycopg.connect(self.dsn()) as db:
            before=db.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0]
        with self.assertRaises(ValueError):
            asyncio.run(service.search({**contexts[1],'mode':'compare','purpose':'comparison'},snapshots[1]['expected_heads'],
                                      address,['controlled'],uuid4(),selection))
        self.assertEqual(provider.calls,0)
        with psycopg.connect(self.dsn()) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.geographic_reviews').fetchone()[0],before)
        found=asyncio.run(service.search({**contexts[0],'mode':'compare','purpose':'comparison'},snapshots[0]['expected_heads'],
                                      address,['controlled'],uuid4(),selection))
        self.assertEqual(found['review']['binding_id'],first)
        self.assertEqual(provider.calls,1)

    def test_zy_concurrent_receipt_retry_and_distinct_confirmations(self):
        """Two real transactions produce one receipt or one actual stale-head refusal."""
        def opened(db):
            """Verify the same approved actor/item in each independently owned transaction."""
            self.value(db,'verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                       (self.instance,self.session_hash,self.preparation,self.item))

        def impact(db,review):
            """Freeze the full impact before starting either confirmation session."""
            return self.value(db,'read_preparation_site_impact(%s,%s,%s,%s,%s,%s,\'single\')',tuple(review[key] for key in
                ('preparation_id','item_id','item_version_id','binding_id','binding_version_id','site_version_id')))

        def confirm(parameters):
            """Execute a real atomic confirmation without retrying a failed CAS."""
            try:
                with psycopg.connect(self.dsn()) as db:
                    opened(db)
                    return self.value(db,'decide_geographic_site_review(%s,%s,%s,%s,%s)',parameters)
            except psycopg.Error as error:
                return error.sqlstate

        with psycopg.connect(self.dsn()) as db:
            opened(db)
            binding=self.add_site(db)
            review=self.start(db,binding)
            full=impact(db,review)
        decision=dict(action='manual',scope='single',note='Concurrent explicit site choice',verify=False,
                      point=dict(latitude=41.95,longitude=12.55),precision='civic',method='Synthetic concurrent choice')
        key=uuid4()
        parameters=(review['review_id'],Jsonb(review['expected_heads']),Jsonb(full),Jsonb(decision),key)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(confirm,[parameters,parameters]))
        self.assertIsInstance(results[0],dict)
        self.assertEqual(results[0],results[1])
        with psycopg.connect(self.dsn()) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.geographic_decisions WHERE request_key=%s',(key,)).fetchone()[0],1)
            opened(db)
            reviews=[self.start(db,binding),self.start(db,binding)]
            full=impact(db,reviews[0])
        attempts=[(r['review_id'],Jsonb(r['expected_heads']),Jsonb(full),Jsonb(decision),uuid4()) for r in reviews]
        with ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(confirm,attempts))
        self.assertEqual(sum(isinstance(result,dict) for result in results),1)
        self.assertIn('40001',results)

    def test_zx_http_binding_versions_and_scope_preview(self):
        """Real B101 transport protects previews and preserves readonly proof access."""
        with psycopg.connect(self.dsn()) as db:
            db.execute('SELECT editorial.verify_local_session(%s,%s,\'geography\',%s,%s,true)',
                       (self.instance,self.session_hash,self.preparation,self.item))
            binding=self.add_site(db)

        provider=Provider('controlled',ProviderReply((Candidate('http-school',41.97,12.57,'Roma','Via Giolitti 241/g',
                                                              precision='civic',origin='controlled'),)))
        runtime=CatalogueSuggestions()
        package=ModuleType('_egi_sites_http_b101')
        package.__path__=[str(self.app/'app/backend/api/community')]
        sys.modules[package.__name__]=package
        revision='9cbe12c0a807b83ba7585e3b56bd71b9675c883d'
        for name in ('library','session'):
            path='app/backend/api/community/'+name+'.py'
            source=subprocess.check_output(['git','-C',str(self.app),'show',revision+':'+path])
            module=ModuleType(package.__name__+'.'+name)
            module.__package__=package.__name__
            module.__file__=str(self.app/path)+'@'+revision
            sys.modules[module.__name__]=module
            exec(compile(source,module.__file__,'exec'),module.__dict__)
        session_module=sys.modules[package.__name__+'.session']

        @contextmanager
        def connections():
            """The real session provider opens only this owned fixture's connections."""
            with psycopg.connect(self.dsn()) as db:
                yield db

        def restore_fixture_instance():
            """Return later scenarios to their synthetic token via B's actual bootstrap."""
            instance=uuid4()
            session_hash=uuid4().hex+uuid4().hex
            with connections() as db:
                db.execute('SELECT editorial.start_local_instance(%s)',(instance,))
                db.execute('SELECT editorial.open_local_session(%s,%s)',(instance,session_hash))
            type(self).instance=instance
            type(self).session_hash=session_hash

        self.addCleanup(restore_fixture_instance)
        sessions=session_module.LocalSessions(connections,'10000000-0000-0000-0000-000000000001',testing=True)
        failure=session_module.LibraryFailure

        def build(local_sessions,suggestions):
            """Construct an independent ASGI application with one actual B101 instance."""
            application=FastAPI()

            @application.exception_handler(failure)
            async def refused(request,error):
                """Retain B's real session status without returning private request data."""
                return JSONResponse({'error':error.code},status_code=error.status)

            @application.get('/session')
            def bootstrap(request:Request):
                """Issue a real HttpOnly cookie and separate form token on a safe GET."""
                local_sessions.bootstrap(request)
                response=JSONResponse({'token':request.state.local_csrf})
                local_sessions.cookie(request,response)
                return response

            @application.middleware('http')
            async def private_response(request,call_next):
                """Apply the existing B cookie and private-response boundary."""
                response=await call_next(request)
                local_sessions.cookie(request,response)
                return response

            install_geography(application,local_sessions,providers=[provider],suggestions=suggestions)
            return application

        app=build(sessions,runtime)
        base=f'/api/community/geography/v1/{self.preparation}/{self.item}'
        with TestClient(app) as client:
            token=client.get('/session').json()['token']
            headers={'origin':'http://testserver','x-egi-local-token':token}
            chooser=client.get(base).json()
            self.assertTrue(chooser['details']['selection_required'])
            self.assertEqual(client.get(base+'?binding=invalid').status_code,422)
            self.assertEqual(client.get(base+'?binding='+str(uuid4())).status_code,404)
            self.assertEqual(client.get(base+'?binding='+binding+'&binding='+binding).status_code,422)
            selected=client.get(base,params=dict(binding=binding)).json()
            context={key:selected['context'][key] for key in ('item_version_id','binding_version_id','site_version_id')}
            body={**context,'mode':'reexamine','purpose':'missing','expected_heads':selected['expected_heads'],
                  'address':dict(line1='Via Giolitti 241/g',city='Roma',country='IT'),'providers':['controlled'],'request_key':str(uuid4())}
            incomplete={key:value for key,value in body.items() if key!='site_version_id'}
            self.assertEqual(client.post(base+'/search',params=dict(binding=binding),json=incomplete,headers=headers).status_code,422)
            self.assertEqual(provider.calls,0)
            found=client.post(base+'/search',params=dict(binding=binding),json=body,headers=headers)
            self.assertEqual(found.status_code,200,found.text)
            found=found.json()
            review=found['review']['review_id']
            observation=next(row for row in found['observations'] if row['provider']=='controlled' and row['outcome']=='succeeded')
            impact_url=base+'/reviews/'+review+'/impact'
            preview_body=dict(scope='single',offset=0,limit=50)
            self.assertEqual(client.get(impact_url,params=dict(binding=binding,scope='single')).status_code,403)
            self.assertEqual(client.get(impact_url,params=dict(binding=binding,scope='single'),headers=headers).status_code,403)
            for denied_headers in ({},{'origin':'http://testserver'},
                {'origin':'http://other.invalid','x-egi-local-token':token},
                {'origin':'http://testserver','x-egi-local-token':'0'*64}):
                self.assertEqual(client.post(impact_url,params=dict(binding=binding),json=preview_body,headers=denied_headers).status_code,403)
            with connections() as db:
                before=db.execute('SELECT (SELECT count(*) FROM editorial.geographic_reviews),'
                    '(SELECT count(*) FROM editorial.geographic_decisions),(SELECT count(*) FROM editorial.geographic_site_receipts),'
                    '(SELECT count(*) FROM editorial.civic_positions),'
                    '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.working_heads),'
                    '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.published_heads)').fetchone()
            preview=client.post(impact_url,params=dict(binding=binding),json=preview_body,headers=headers)
            self.assertEqual(preview.status_code,200,preview.text)
            preview=preview.json()
            repeated=client.post(impact_url,params=dict(binding=binding),json=preview_body,headers=headers)
            self.assertEqual(repeated.status_code,200,repeated.text)
            self.assertEqual(preview,repeated.json())
            with connections() as db:
                after=db.execute('SELECT (SELECT count(*) FROM editorial.geographic_reviews),'
                    '(SELECT count(*) FROM editorial.geographic_decisions),(SELECT count(*) FROM editorial.geographic_site_receipts),'
                    '(SELECT count(*) FROM editorial.civic_positions),'
                    '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.working_heads),'
                    '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.published_heads)').fetchone()
            self.assertEqual(before,after)
            self.assertEqual(provider.calls,1)
            decision=dict(expected_heads=found['review']['expected_heads'],impact_digest=preview['digest'],request_key=str(uuid4()),
                decision=dict(action='adopt',scope='shared',verify=False,note='Explicit HTTP scope choice',
                              observation_id=observation['observation_id'],candidate_id=observation['payload']['candidates'][0]['id']))
            self.assertEqual(client.post(base+'/reviews/'+review+'/decision',params=dict(binding=binding),json=decision,headers=headers).status_code,409)
            preview=client.post(impact_url,params=dict(binding=binding),json=dict(scope='shared',offset=0,limit=50),headers=headers).json()
            self.assertTrue(preview['items'][0]['label'])
            decision['impact_digest']=preview['digest']
            result=client.post(base+'/reviews/'+review+'/decision',params=dict(binding=binding),json=decision,headers=headers)
            self.assertEqual(result.status_code,200,result.text)
            self.assertEqual(client.get(base+'/reviews/'+review).status_code,422)
            retained_before_restart=client.get(base+'/reviews/'+review,params=dict(binding=binding))
            self.assertEqual(retained_before_restart.status_code,200)
            with connections() as db:
                db.execute("UPDATE editorial.preparation_library SET state='archived' WHERE preparation_id=%s",(self.preparation,))
            try:
                self.assertEqual(client.get(base+'/reviews/'+review,params=dict(binding=binding)).status_code,200)
                self.assertEqual(client.post(impact_url,params=dict(binding=binding),json=preview_body,headers=headers).status_code,409)
            finally:
                with connections() as db:
                    db.execute("UPDATE editorial.preparation_library SET state='working' WHERE preparation_id=%s",(self.preparation,))
            with connections() as db:
                db.execute('SELECT editorial.revoke_local_sessions()')
            self.assertEqual(client.post(impact_url,params=dict(binding=binding),json=preview_body,headers=headers).status_code,401)
            self.assertEqual(client.get(base+'/reviews/'+review,params=dict(binding=binding)).status_code,401)
            self.assertEqual(provider.calls,1)

        restarted=session_module.LocalSessions(connections,'10000000-0000-0000-0000-000000000001',testing=True)
        empty_runtime=CatalogueSuggestions()
        self.assertNotEqual(restarted.instance_id,sessions.instance_id)
        with connections() as db:
            before_restart_read=db.execute('SELECT (SELECT count(*) FROM editorial.geographic_reviews),'
                '(SELECT count(*) FROM editorial.geographic_observations),(SELECT count(*) FROM editorial.geographic_decisions),'
                '(SELECT count(*) FROM editorial.geographic_site_receipts),'
                '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.working_heads),'
                '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.published_heads)').fetchone()
        with TestClient(build(restarted,empty_runtime)) as fresh:
            fresh.cookies.update(client.cookies)
            self.assertEqual(fresh.get(base+'/reviews/'+review,params=dict(binding=binding)).status_code,401)
            fresh_token=fresh.get('/session').json()['token']
            self.assertNotEqual(fresh_token,token)
            self.assertEqual(fresh.post(impact_url,params=dict(binding=binding),json=preview_body,headers=headers).status_code,403)
            retained=fresh.get(base+'/reviews/'+review,params=dict(binding=binding))
            self.assertEqual(retained.status_code,200,retained.text)
            self.assertEqual(retained.json(),retained_before_restart.json())
            history=fresh.get(base+'/history',params=dict(binding=binding)).json()
            self.assertTrue(any(row['review_id']==review and row['action']=='adopt' for row in history['items']))
            self.assertEqual(provider.calls,1)
            self.assertEqual(empty_runtime.entries,{})
        with connections() as db:
            after_restart_read=db.execute('SELECT (SELECT count(*) FROM editorial.geographic_reviews),'
                '(SELECT count(*) FROM editorial.geographic_observations),(SELECT count(*) FROM editorial.geographic_decisions),'
                '(SELECT count(*) FROM editorial.geographic_site_receipts),'
                '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.working_heads),'
                '(SELECT string_agg(entity_id::text||revision_id::text,\'|\' ORDER BY entity_id) FROM governance.published_heads)').fetchone()
        self.assertEqual(before_restart_read,after_restart_read)

