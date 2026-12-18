"""Exercise durable catalogue searches against the actual A/B database contracts."""
import asyncio
from contextlib import contextmanager
import getpass
import json
import os
from pathlib import Path
import subprocess
from types import SimpleNamespace
import unittest
from uuid import uuid4

import psycopg

from app.backend.geocoding import Candidate
from app.backend.geocoding.models import ProviderReply
from app.backend.geocoding.registry import CatalogueRegistry, EditorialRegistry
from app.backend.geocoding.reviews import CatalogueGeocoder
from tests.native import Cluster
from tests.test_geocoder import Provider


@unittest.skipUnless(os.environ.get('EGI_DATABASE_REPO') and os.environ.get('EGI_GEOGRAPHIC_LIBRARY_REPO'),
                     'select the actual isolated A/B providers explicitly')
class CatalogueGeocoderNativeTests(unittest.TestCase):
    """Use real identity, journal, registry and private writes with controlled providers."""

    library_revision = '3d0e9017f7824bb9419e4be19628414ad735cb50'
    library_changes = ('100_preparation_library','102_preparation_derivation')

    @classmethod
    def setUpClass(cls):
        """Compose pinned A/B providers and retain only synthetic fixture data."""
        database = Path(os.environ['EGI_DATABASE_REPO']).resolve()
        library = Path(os.environ['EGI_GEOGRAPHIC_LIBRARY_REPO']).resolve()
        for name in cls.library_changes:
            relative = 'deploy/' + name + '.sql'
            expected = subprocess.check_output(['git', '-C', str(library), 'show',
                cls.library_revision + ':' + relative])
            if (library / relative).read_bytes() != expected:
                raise RuntimeError('B geographic provider differs from its verified commit')
        cls.cluster = Cluster(int(os.environ.get('EGI_GEO_NATIVE_PORT', '55116')), 'egi_lane_a_catalogue_geocoder')
        cls.addClassCleanup(cls.cluster.close)
        cls.cluster.file(*(library / ('deploy/'+name+'.sql') for name in cls.library_changes))
        fixture = database / 'tests/integration/geographic-derived-reviews.sql'
        text = cls.fixture_source(fixture).replace('\\ir ../contract/helpers.sql', '\\ir ' + str(database / 'tests/contract/helpers.sql'))
        text = text.replace('\\ir ../contract/fixtures.sql', '\\ir ' + str(database / 'tests/contract/fixtures.sql'))
        retained = cls.cluster.base / 'catalogue-geocoder-fixture.sql'
        retained.write_text(text.rsplit('ROLLBACK;', 1)[0] + 'COMMIT;\n')
        cls.cluster.file(retained)
        cls.desk = SimpleNamespace(dsn=cls.cluster.dsn('egi_probe90'))
        with psycopg.connect(cls.cluster.dsn(getpass.getuser())) as owner:
            cls.private_pid, cls.private_item = owner.execute('SELECT preparation_id,item_id FROM editorial.geographic_reviews '
                'WHERE service_id IS NULL ORDER BY created_at DESC LIMIT 1').fetchone()

    @classmethod
    def fixture_source(cls, fixture):
        """Read the owning synthetic setup; specialized scenarios can supply fuller facts."""
        return fixture.read_text()

    @contextmanager
    def transaction(self):
        """Model B's injected verified transaction, without another session system."""
        with psycopg.connect(self.desk.dsn) as connection:
            connection.execute("SET LOCAL statement_timeout='5s'; SET LOCAL lock_timeout='3s'")
            connection.execute('SELECT access.verify_session(%s)', ('d' * 64,))
            yield connection

    def registry(self, resolved):
        """Use the real cancellable registry and scoped immutable verification references."""
        return CatalogueRegistry(self.desk, 'd' * 64, resolved['preparation_id'], resolved['item_id'])

    def context(self, service, private=False):
        """Read exact current heads rather than fabricate an input revision."""
        ids = dict(preparation_id=str(self.private_pid) if private else '90000000-0000-0000-0000-000000000090',
                   item_id=str(self.private_item) if private else '92000000-0000-0000-0000-000000000090')
        snapshot = service.item(ids)
        resolved = snapshot['context']
        context = {**ids, 'item_version_id': resolved['item_version_id'], 'mode': 'reexamine'}
        heads = dict(item_version_id=resolved['item_version_id']) if private else dict(
            service_work=resolved['canonical_work_revision_id'], service_public=resolved['canonical_public_revision_id'],
            location_work=resolved['location_work_revision_id'], location_public=resolved['location_public_revision_id'])
        return context, heads, snapshot

    def test_search_claim_proof_and_explicit_private_choice(self):
        """Retries never requery; actual proof and explicit choices survive new heads."""
        point = Candidate('controlled-one', 41.97, 12.57, 'Roma', 'Via Esempio 12', precision='building', origin='controlled')
        provider = Provider('controlled', ProviderReply((point,)))
        service = CatalogueGeocoder(self.transaction, self.registry, [provider], scope='verified-fixture-session')
        context, heads, _ = self.context(service)
        address = dict(line1='Via Esempio 12', city='Roma', country='IT')
        ordinary = {**context, 'mode': 'ordinary'}
        request_key = uuid4()
        self.assertEqual(service.plans(ordinary)['providers'][0]['name'], 'controlled')
        self.assertEqual(provider.calls, 0)
        def legacy_registry(resolved):
            """Expose the old coordinate-only reply to verify the evidence guard."""
            return EditorialRegistry(self.desk, 'd' * 64)
        unsafe = CatalogueGeocoder(self.transaction, legacy_registry, [provider], scope='verified-fixture-session')
        rejected = asyncio.run(unsafe.search(ordinary, heads, address, ['controlled'], uuid4()))
        self.assertEqual(rejected['proposal']['baseline']['outcome'], 'failed')
        self.assertTrue(any(row['payload'].get('diagnostic', {}).get('code')=='civic_verification_evidence_missing'
                            for row in rejected['observations']))
        self.assertEqual(provider.calls, 0)
        first = asyncio.run(service.search(ordinary, heads, address, ['controlled'], request_key))
        self.assertEqual(provider.calls, 0)
        registry = next(row for row in first['observations'] if row['provider'] == 'civic_registry' and row['stage'] == 'complete')
        self.assertTrue(registry['payload']['candidates'][0]['source_ref']['verifications'][0]['verification_id'])
        unused = next(row for row in first['observations'] if row['provider'] == 'controlled' and row['stage'] == 'complete')
        self.assertEqual((unused['outcome'], unused['payload']['diagnostic']['code']), ('not_executed', 'baseline_found'))
        retry = asyncio.run(service.search(ordinary, heads, address, ['controlled'], request_key))
        self.assertEqual(retry['review']['review_id'], first['review']['review_id'])
        self.assertEqual(provider.calls, 0)

        async def repeated():
            """Submit two actual requests with one receipt before either finishes its provider."""
            key = uuid4()
            return await asyncio.gather(*(service.search(context, heads, address, ['controlled'], key) for _ in range(2)))
        compared = asyncio.run(repeated())
        self.assertEqual(provider.calls, 1)
        review_id = compared[0]['review']['review_id']
        self.assertEqual(compared[1]['review']['review_id'], review_id)
        durable = service.review(context, review_id)
        candidate = next(row for row in durable['observations'] if row['provider'] == 'controlled' and row['stage'] == 'complete')
        self.assertEqual(candidate['payload']['candidates'][0]['precision'], 'civic_estimate')
        with self.transaction() as connection:
            impact = connection.execute('SELECT editorial.site_impact(%s)', (durable['review']['location_id'],)).fetchone()[0]
        choice = dict(action='adopt', scope='single', note='Explicit approximate candidate adoption', verify=False,
            observation_id=candidate['observation_id'], candidate_id='controlled-one', useful=True,
            directions='Entrance sign visible from this approximate point')
        service.decide(context, review_id, heads, impact, choice, uuid4())
        self.assertEqual(service.item(context)['geography']['state'], 'accepted_approximate')
        calls = provider.calls
        replay_after_choice = asyncio.run(service.search(ordinary, heads, address, ['controlled'], request_key))
        self.assertEqual(replay_after_choice['review']['review_id'], first['review']['review_id'])
        self.assertEqual(provider.calls, calls)

        # A new confirmation can reuse immutable observations at the new heads.
        refreshed, refreshed_heads, before_replay = self.context(service)
        replayed = asyncio.run(service.reconfirm(refreshed, refreshed_heads, review_id, uuid4()))
        self.assertEqual(provider.calls, calls)
        self.assertEqual(service.item(refreshed), before_replay)
        replay_point = next(row for row in replayed['observations'] if row['provider']=='controlled' and row['stage']=='complete')
        self.assertEqual(replay_point['payload']['cache'], 'review_replay')
        self.assertEqual(replay_point['payload']['candidates'][0]['source_ref']['original_observation_id'], candidate['observation_id'])

        private, private_heads, _ = self.context(service, private=True)
        root_before = service.item(context)['context']
        private_request = uuid4()
        searched = asyncio.run(service.search(private, private_heads, address, ['controlled'], private_request))
        private_review = searched['review']['review_id']
        observed = next(row for row in searched['observations'] if row['provider'] == 'controlled' and row['stage'] == 'complete')
        choice['observation_id'] = observed['observation_id']
        receipt = uuid4()
        saved = service.decide(private, private_review, private_heads, [], choice, receipt)
        self.assertNotEqual(saved['application']['output_version_id'], private['item_version_id'])
        self.assertEqual(service.decide(private, private_review, private_heads, [], choice, receipt), saved)
        self.assertEqual(service.item(context)['context'], root_before)
        self.assertEqual(service.item(private)['geography']['banner'], 'approssimazione al civico')
        calls = provider.calls
        self.assertEqual(asyncio.run(service.search(private, private_heads, address, ['controlled'], private_request))['review']['review_id'], private_review)
        self.assertEqual(provider.calls, calls)
        self.assertNotIn('candidates', json.dumps(service.history(private)))
        self.assertTrue(service.review(ordinary, first['review']['review_id'])['observations'])
        # A retired private item remains readable, but cannot start new research.
        current = service.item(private)['context']
        with self.transaction() as connection:
            items = connection.execute('SELECT editorial.list_preparation_items(%s)', (self.private_pid,)).fetchone()[0]['items']
            other = next(row for row in items if row['item_id'] != str(self.private_item))
            retired = connection.execute('SELECT editorial.resolve_preparation_identity(%s,%s,%s,%s,%s,%s,%s)',
                (self.private_pid, self.private_item, other['item_id'], current['item_version_id'], other['item_version_id'],
                 'Explicit private retirement fixture', uuid4())).fetchone()[0]
        retired_context = dict(preparation_id=str(self.private_pid), item_id=other['item_id'],
                               item_version_id=retired['retired_version_id'], mode='reexamine')
        calls = provider.calls
        with self.assertRaises(psycopg.Error) as refused:
            asyncio.run(service.search(retired_context, {'item_version_id': retired['retired_version_id']},
                                       address, ['controlled'], uuid4()))
        self.assertEqual(refused.exception.sqlstate, '55000')
        self.assertEqual(provider.calls, calls)
        self.assertEqual(service.history(retired_context)['total'], 0)

    def test_cancelled_search_keeps_point_and_records_interruption(self):
        """Cancel an actual awaited provider without losing evidence or changing the item."""
        class Slow(Provider):
            """Expose a cancellable provider wait without network access."""

            async def search(self, address, deadline, scope):
                """Announce the start and stay pending until the caller cancels."""
                self.calls += 1
                self.started.set()
                await asyncio.Event().wait()

        async def cancel():
            """Cancel after the claimed provider starts, then await journal persistence."""
            provider = Slow('slow')
            provider.started = asyncio.Event()
            service = CatalogueGeocoder(self.transaction, self.registry, [provider], scope='verified-fixture-session')
            context, heads, before = self.context(service)
            task = asyncio.create_task(service.search(context, heads,
                dict(line1='Via Esempio 12', city='Roma', country='IT'), ['slow'], uuid4()))
            await asyncio.wait_for(provider.started.wait(), 5)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertEqual(service.item(context), before)
            latest = service.history(context)['items'][0]['review_id']
            view = service.review(context, latest)
            self.assertTrue(any(row['provider'] == 'slow' and row['outcome'] == 'interrupted' for row in view['observations']))
            self.assertEqual(provider.calls, 1)
        asyncio.run(cancel())
