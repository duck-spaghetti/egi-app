"""Compose the exact B build/lifespan with A's default-provider installer."""
import getpass
from contextlib import contextmanager
import importlib
import io
import os
import re
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
from types import ModuleType
import unittest
from unittest import mock
from uuid import uuid4

from fastapi.testclient import TestClient
from jinja2 import ChoiceLoader, DictLoader
import psycopg
from psycopg.types.json import Jsonb
from pydantic import SecretStr

from app.backend.api.community.geography import install_geography
from app.backend.geocoding import site_reviews
from tests.test_geocoder_local_session_native import GeocoderLocalSessionNativeTests
from tests.test_geocoder import Provider
from app.backend.geocoding.models import ProviderReply


class GeocoderLifecycleNativeTests(GeocoderLocalSessionNativeTests):
    """Use real B101 identity and B's pinned production composition/resource owner."""

    build_revision = 'eb9132f38ad6f8d033b599c1fe9371f66cee3cbd'

    @classmethod
    def setUpClass(cls):
        """Snapshot B's exact commit without changing its worktree or importing drift."""
        super().setUpClass()
        peer = Path(os.environ['EGI_GEOGRAPHIC_LIBRARY_APP_REPO'])
        revision = 'eb9132f38ad6f8d033b599c1fe9371f66cee3cbd'
        cls.snapshot = Path(cls.enterClassContext(tempfile.TemporaryDirectory(prefix='egi-lane-a-b-lifespan-')))
        archive = subprocess.check_output(['git','-C',str(peer),'archive','--format=tar',revision])
        with tarfile.open(fileobj=io.BytesIO(archive)) as source:
            source.extractall(cls.snapshot,filter='data')
        package = ModuleType('_egi_b_geographic_lifecycle')
        package.__path__ = [str(cls.snapshot/'app')]
        sys.modules[package.__name__] = package
        cls.local = importlib.import_module(package.__name__+'.backend.api.community.local')
        cls.config = importlib.import_module(package.__name__+'.backend.config')
        cls.address_module = importlib.import_module(package.__name__+'.backend.address_catalog')
        database = Path(os.environ['EGI_DATABASE_REPO'])
        seed = cls.cluster.base/'lifecycle-anncsu.sql'
        seed.write_text('\\ir '+str(database/'tests/contract/catalogue-fixture.sql')+'\n'
            "SELECT address_catalog.activate(pg_temp.catalogue_fixture('2026-12-01'));\n")
        cls.cluster.file(seed)
        with psycopg.connect(cls.cluster.dsn(getpass.getuser())) as owner:
            owner.execute('CREATE ROLE egi_lane_a_catalog_reader LOGIN IN ROLE egi_catalog_reader')
            for name,payload in [('reviewer-tools-pilot/runtime',{'evidence_sources':{}}),('metadata',{'categories':[]})]:
                owner.execute('INSERT INTO editorial.catalogue_archives(archive,digest,payload) VALUES(%s,%s,%s) ON CONFLICT DO NOTHING',
                              (name,'synthetic-lifecycle-fixture',Jsonb(payload)))

    @contextmanager
    def connections(self):
        """Use B's local operator role, the owner of only this synthetic cluster."""
        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as db:
            yield db

    def setUp(self):
        """The actual local build owns sessions and routes in this composition."""

    def test_lifecycle_default_and_explicit_provider_selection(self):
        """Resolve defaults after startup; preserve absent/empty/explicit plans and one runtime."""
        root = Path(__file__).resolve().parents[1]
        ids = self.ids()
        page = '/community/geografia/'+ids['preparation_id']+'/'+ids['item_id']
        api = '/api/community/geography/v1/'+ids['preparation_id']+'/'+ids['item_id']
        explicit = Provider('controlled',ProviderReply(()))
        original = site_reviews.SiteCatalogueGeocoder
        catalogue_read = self.address_module.AddressCatalog._read
        for name,configured,providers,expected in (
            ('local-default',True,None,['anncsu']),('absent-default',False,None,[]),
            ('explicit-empty',True,[],[]),('explicit-controlled',True,[explicit],['controlled'])):
            with self.subTest(case=name), tempfile.TemporaryDirectory(prefix='egi-lane-a-lifecycle-config-') as directory:
                base = Path(directory)
                cfg = self.config.Configuration(self.config.profile(),canonical=True,error_dir=base/'errors',
                    rate_file=base/'rate.lock',cycle_root=base/'cycleways',map3d_root=base/'map3d',
                    address_catalog_database_url=SecretStr(self.cluster.dsn('egi_lane_a_catalog_reader')) if configured else None)
                consumers = []
                def captured(*args,**kwargs):
                    """Observe the actual per-request consumers without replacing their behavior."""
                    result = original(*args,**kwargs)
                    consumers.append(result)
                    return result
                def installer(application,sessions):
                    """Use A's unchanged opt-in signature at B's real pre-startup hook."""
                    self.assertFalse(hasattr(application.state,'resources'))
                    factory=install_geography(application,sessions,providers=providers)
                    self.assertEqual(factory.site_review_version,1)
                    return factory
                with mock.patch.dict(os.environ,{'EGI_LOCAL_OPERATOR_ACTOR':'10000000-0000-0000-0000-000000000001',
                        'EGI_LOCAL_DEFAULT_PREPARATION':ids['preparation_id']}), \
                        mock.patch.object(self.local,'operator_connect',self.connections), \
                        mock.patch.object(site_reviews,'SiteCatalogueGeocoder',side_effect=captured), \
                        mock.patch.object(self.address_module.AddressCatalog,'_read',side_effect=AssertionError('opening must not query ANNCSU')) as reads:
                    application = self.local.build(testing=True,configuration=cfg,geography=installer)
                    self.assertFalse(hasattr(application.state,'resources'))
                    with TestClient(application) as client:
                        resources = application.state.resources
                        self.assertEqual(resources.address_catalog is not None,configured)
                        # Only A's owned template is composed; B retains its actual shell.
                        resources.templates.env.loader = ChoiceLoader([DictLoader({
                            'community/geography.html':(root/'app/frontend/templates/community/geography.html').read_text()}),
                            resources.templates.env.loader])
                        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as db:
                            before = db.execute('SELECT (SELECT count(*) FROM editorial.geographic_reviews),'
                                '(SELECT count(*) FROM editorial.geographic_decisions)').fetchone()
                        response = client.get(page)
                        self.assertEqual(response.status_code,200,response.text[:300])
                        self.assertIn('geo-choice-preview',response.text)
                        for _ in range(2):
                            plan = client.get(api+'/plans')
                            self.assertEqual(plan.status_code,200,plan.text)
                            self.assertEqual([row['name'] for row in plan.json()['providers']],expected)
                        self.assertGreaterEqual(len(consumers),3)
                        self.assertEqual(len({id(service.suggestions) for service in consumers}),1)
                        if name=='local-default':
                            self.assertTrue(all(service.providers['anncsu'].catalogue is resources.address_catalog for service in consumers))
                        with psycopg.connect(self.cluster.dsn(getpass.getuser())) as db:
                            after = db.execute('SELECT (SELECT count(*) FROM editorial.geographic_reviews),'
                                '(SELECT count(*) FROM editorial.geographic_decisions)').fetchone()
                        self.assertEqual(before,after)
                        reads.assert_not_called()
                        self.assertEqual(explicit.calls,0)
                        if name=='local-default':
                            # Real SQL returns provenance/display metadata in addition to
                            # address facts. Normalization must consume only its own fields.
                            reads.side_effect = lambda sql,parameters: catalogue_read(resources.address_catalog,sql,parameters)
                            token = re.search(r'name="egi-local-token" content="([a-f0-9]+)"',response.text).group(1)
                            snapshot = client.get(api).json()
                            typed = client.post(api+'/autocomplete',json=dict(item_version_id=snapshot['context']['item_version_id'],
                                text='VIA OSTIENSE 12/A',city='Roma',country='IT',providers=[],input_id=str(uuid4()),revision=1,external=False),
                                headers={'origin':'http://testserver','x-egi-local-token':token})
                            self.assertEqual(typed.status_code,200,typed.text)
                            self.assertEqual(typed.json()['outcome'],'found')
                            self.assertEqual(typed.json()['suggestions'][0]['address']['civic'],'12A')
                            self.assertEqual(reads.call_count,1)


def load_tests(loader,tests,pattern):
    """Run only this lifecycle composition, not inherited stateful scenarios."""
    return unittest.TestSuite([GeocoderLifecycleNativeTests('test_lifecycle_default_and_explicit_provider_selection')])
