"""Verify explicit keep, declared doubt and causal concurrency on real A/B providers."""
import asyncio
from contextlib import contextmanager
from concurrent.futures import ThreadPoolExecutor
import getpass
import os
from pathlib import Path
from threading import Barrier
import unittest
from uuid import uuid4

import psycopg
from psycopg.types.json import Jsonb

from app.backend.geocoding import Candidate
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.reviews import CatalogueGeocoder
from tests.test_catalogue_geocoder_native import CatalogueGeocoderNativeTests
from tests.test_geocoder import Provider


class GeographicReaffirmationNativeTests(CatalogueGeocoderNativeTests):
    """Use actual journals/heads while provider responses and clock skew stay synthetic."""

    @classmethod
    def fixture_source(cls, fixture):
        """Create a complete service at bootstrap instead of bypassing CM writer grants."""
        source = super().fixture_source(fixture)
        original = "'name','Geographic fixture','delivery_mode'"
        if source.count(original) != 1:
            raise RuntimeError('owning publication fixture changed')
        return source.replace(original,"'name','Geographic fixture','description','Complete synthetic publication baseline','delivery_mode'",1)

    @classmethod
    def setUpClass(cls):
        """Install a fixture-only clock trigger without changing the host clock."""
        super().setUpClass()
        cls.cluster.sql("""CREATE SCHEMA egi_geo_fixture;
          CREATE FUNCTION egi_geo_fixture.clock_skew() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
           IF current_setting('egi.test.clock_skew',true)='ahead' THEN NEW.created_at:=NEW.created_at+interval '1 day'; END IF;
           RETURN NEW; END $$;
          CREATE TRIGGER fixture_clock_skew BEFORE INSERT ON editorial.geographic_reviews
           FOR EACH ROW EXECUTE FUNCTION egi_geo_fixture.clock_skew()""")

    @contextmanager
    def transaction(self):
        """Apply clock skew only to this fixture's explicit declaration transaction."""
        with super().transaction() as db:
            if getattr(self, 'clock_skew', False):
                db.execute("SET LOCAL egi.test.clock_skew='ahead'")
            yield db

    def search(self, service, context, heads, purpose, providers=()):
        """Start one intentional research reason without inferring it from provider results."""
        chosen = {**context, 'purpose': purpose}
        return asyncio.run(service.search(chosen, heads,
            dict(line1='Via Esempio 12', municipality='Roma', country='IT'), providers, uuid4()))

    def impact(self, context, review):
        """Read the real current site preview for this owned synthetic root."""
        with self.transaction() as db:
            return db.execute('SELECT editorial.site_impact(%s)', (review['review']['location_id'],)).fetchone()[0]

    def test_reaffirm_declared_doubt_keeps_point_and_publication(self):
        """Keep preserves acceptance without verification; doubt gates only new readiness."""
        one = Provider('one', ProviderReply((Candidate('one',41.95,12.55,'Roma','Via Esempio 12',precision='building'),)))
        two = Provider('two', ProviderReply((Candidate('two',41.96,12.56,'Roma','Via Esempio 12',precision='building'),)))
        service = CatalogueGeocoder(self.transaction,self.registry,[one,two],scope='verified-fixture-session')
        context, heads, initial = self.context(service)
        with self.transaction() as db:
            for revision in (heads['location_work'],heads['service_work']):
                decision = db.execute('SELECT governance.review_revision(%s,NULL,%s,%s)',
                    (revision,'approved','Publish only the synthetic baseline')).fetchone()[0]
                db.execute('SELECT governance.publish_revision(%s,%s,NULL)',(revision,decision))
        published = service.item(context)['details']['public_point']
        self.assertIsNotNone(published)
        for precision, expected in (('civic','accepted_exact'),('civic_estimate','accepted_approximate')):
            context, heads, _ = self.context(service)
            research = self.search(service,context,heads,'comparison')
            choice = dict(action='manual',scope='single',note='Explicit baseline choice fixture',verify=False,
                point=dict(latitude=41.94,longitude=12.54),precision=precision,method='documented manual pin')
            if precision=='civic_estimate':
                choice.update(useful=True,directions='Follow the signed entrance from the approximate point')
            accepted = service.decide(context,research['review']['review_id'],heads,self.impact(context,research),choice,uuid4())
            context, heads, before = self.context(service)
            comparison = self.search(service,context,heads,'comparison',('one','two'))
            self.assertEqual(service.item(context)['geography']['state'],expected)
            self.clock_skew = True
            doubt = self.search(service,context,heads,'doubt')
            self.clock_skew = False
            suspended = service.item(context)
            self.assertEqual(suspended['geography']['state'],'to_verify')
            self.assertTrue(suspended['geography']['declared_doubt_pending'])
            self.assertEqual(suspended['context'],before['context'])
            self.assertEqual(suspended['details']['public_point'],published)
            keep = dict(action='keep',scope='single',note='Explicitly reaffirm this same adopted point',verify=False)
            with self.assertRaises(psycopg.Error) as stale:
                service.decide(context,comparison['review']['review_id'],heads,self.impact(context,comparison),keep,uuid4())
            self.assertEqual(stale.exception.sqlstate,'40001')
            self.assertEqual(stale.exception.diag.message_primary,'geographic_review_state_changed')
            request_key = uuid4()
            saved = service.decide(context,doubt['review']['review_id'],heads,self.impact(context,doubt),keep,request_key)
            self.assertIsNone(saved['verification_id'])
            self.assertEqual(saved['choice']['retained_from_decision_id'],accepted['decision_id'])
            after = service.item(context)
            self.assertEqual(after['geography']['state'],expected)
            self.assertFalse(after['geography']['declared_doubt_pending'])
            self.assertEqual(after['context'],before['context'])
            self.assertEqual(after['geography']['latitude'],before['geography']['latitude'])
            self.assertEqual(after['details']['public_point'],published)
            self.assertGreater(saved['activity_order'],doubt['review']['activity_order'])
            self.assertLess(saved['created_at'],doubt['review']['created_at'])
            self.assertEqual(service.decide(context,doubt['review']['review_id'],heads,self.impact(context,doubt),keep,request_key),saved)
        with self.transaction() as db:
            total = db.execute('SELECT count(*) FROM governance.publications').fetchone()[0]
        self.assertEqual(total,2)
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            self.assertEqual(owner.execute('SELECT count(*) FROM editorial.civic_positions').fetchone()[0],1)

    def test_reaffirm_private_compatible_proof_and_address_change(self):
        """Reaffirm private evidence across a new item version without changing the parent."""
        service = CatalogueGeocoder(self.transaction,self.registry,scope='verified-fixture-session')
        context, heads, before = self.context(service,private=True)
        root_ids = dict(preparation_id='90000000-0000-0000-0000-000000000090',item_id='92000000-0000-0000-0000-000000000090')
        parent = service.item(root_ids)
        comparison = self.search(service,context,heads,'comparison')
        doubt = self.search(service,context,heads,'doubt')
        self.assertEqual(service.item(context)['geography']['state'],'to_verify')
        keep = dict(action='keep',scope='single',note='Reaffirm private point and compatible retained proof',verify=False)
        with self.assertRaises(psycopg.Error) as stale:
            service.decide(context,comparison['review']['review_id'],heads,[],keep,uuid4())
        self.assertEqual(stale.exception.sqlstate,'40001')
        receipt = uuid4()
        kept = service.decide(context,doubt['review']['review_id'],heads,[],keep,receipt)
        self.assertIsNone(kept['verification_id'])
        self.assertEqual(kept['choice']['retained_from_decision_id'],before['geography']['decision_id'])
        self.assertEqual(service.item(context)['geography']['state'],'accepted_approximate')
        self.assertEqual(service.item(context)['geography']['latitude'],before['geography']['latitude'])
        self.assertEqual(service.item(root_ids),parent)

        self.assertEqual(service.decide(context,doubt['review']['review_id'],heads,[],keep,receipt),kept)
        version = kept['application']['output_version_id']
        with self.transaction() as db:
            edited = db.execute('SELECT editorial.save_preparation_work(%s,%s,%s,%s,%s,%s,%s)',
                (self.private_pid,self.private_item,version,Jsonb(dict(name='Private name only')),
                 'Da verificare','Change one independent field',uuid4())).fetchone()[0]
        context, heads, _ = self.context(service,private=True)
        self.assertEqual(service.item(context)['geography']['state'],'to_verify')
        new = self.search(service,context,heads,'comparison')
        reaffirmed = service.decide(context,new['review']['review_id'],heads,[],keep,uuid4())
        self.assertEqual(service.item(context)['geography']['state'],'accepted_approximate')
        self.assertEqual(service.item(root_ids),parent)
        with self.transaction() as db:
            db.execute('SELECT editorial.save_preparation_work(%s,%s,%s,%s,%s,%s,%s)',
                (self.private_pid,self.private_item,reaffirmed['application']['output_version_id'],
                 Jsonb(dict(address='Via Nuova 99, Roma')),'Da verificare','Explicit private address change',uuid4()))
        context, heads, missing = self.context(service,private=True)
        self.assertEqual(missing['geography']['state'],'missing')
        new = self.search(service,context,heads,'missing')
        with self.assertRaises(psycopg.Error) as no_point:
            service.decide(context,new['review']['review_id'],heads,[],keep,uuid4())
        self.assertEqual(no_point.exception.diag.message_primary,'geographic_reaffirmation_requires_point')
        self.assertEqual(service.item(root_ids),parent)

    def test_reaffirm_concurrent_keep_requires_fresh_confirmation(self):
        """Serialize competing choices even when neither changes a canonical head."""
        service = CatalogueGeocoder(self.transaction,self.registry,scope='verified-fixture-session')
        context, heads, before = self.context(service)
        first = self.search(service,context,heads,'comparison')
        second = self.search(service,context,heads,'comparison')
        preview = self.impact(context,first)
        choice = dict(action='keep',scope='single',note='Explicit concurrent reaffirmation',verify=False,
                      precision='civic',method='Synthetic baseline documentation')
        barrier = Barrier(2)
        keys = [uuid4(),uuid4()]

        def choose(index):
            """Use a separate verified transaction after both contenders are ready."""
            barrier.wait(timeout=5)
            try:
                result = service.decide(context,(first,second)[index]['review']['review_id'],
                                        heads,preview,choice,keys[index])
                return index,result,None
            except psycopg.Error as error:
                return index,None,(error.sqlstate,error.diag.message_primary)

        with ThreadPoolExecutor(max_workers=2) as pool:
            outcomes = list(pool.map(choose,range(2)))
        winners = [row for row in outcomes if row[1] is not None]
        self.assertEqual(len(winners),1)
        self.assertEqual([row[2] for row in outcomes if row[2]],
                         [('40001','geographic_review_state_changed')])
        index,saved,_ = winners[0]
        self.assertEqual(service.decide(context,(first,second)[index]['review']['review_id'],
                                       heads,preview,choice,keys[index]),saved)
        self.assertEqual(service.item(context)['context'],before['context'])

    def test_reaffirm_history_prevents_destructive_rollback(self):
        """Refuse rollback over retained decisions without deleting their evidence."""
        source = Path(os.environ['EGI_DATABASE_REPO'])/'revert/092_geographic_reaffirmation.sql'
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as owner:
            before = owner.execute('SELECT count(*) FROM editorial.geographic_decisions').fetchone()[0]
            self.assertGreater(before,0)
            with self.assertRaises(psycopg.Error) as refusal:
                owner.execute(source.read_text())
            self.assertEqual(refusal.exception.diag.message_primary,'geographic_reaffirmation_history_present')
            owner.rollback()
            self.assertEqual(owner.execute('SELECT count(*) FROM editorial.geographic_decisions').fetchone()[0],before)


def load_tests(loader, tests, pattern):
    """Keep owning base scenarios in their suite and run only this migration's cases."""
    return unittest.TestSuite(GeographicReaffirmationNativeTests(name)
        for name in loader.getTestCaseNames(GeographicReaffirmationNativeTests) if name.startswith('test_reaffirm_'))
