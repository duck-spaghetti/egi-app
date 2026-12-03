"""Visitor contributions through HTTP into the private store (EGI-22).

Needs EGI_DATABASE_REPO (see tests/native.py). The public reader sees the canonical
fixture's "Public service"; the intake login can only submit.
"""
import base64
from dataclasses import replace
from uuid import uuid4
import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
import psycopg

from app.backend.api.preview.subjects import StaticSubjectSource
from app.backend.config import Configuration, DirectorySettings, EditorialSettings, profile
from app.backend.main import create_app
from tests.native import REPOSITORY, Cluster, people

ORIGIN = {'origin': 'http://testserver'}
ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(REPOSITORY, 'needs explicit EGI_DATABASE_REPO native schema fixture')
class ContributeTests(unittest.TestCase):
    """Forms, validation, storage, honeypot, switch and public isolation."""

    @classmethod
    def setUpClass(cls):
        """Deploy, load the public fixture and create the intake login."""
        cls.cluster = Cluster(65442, 'egi_contribute')
        cls.addClassCleanup(cls.cluster.close)
        cls.cluster.file(Path(REPOSITORY)/'tests/contract/fixtures.sql', Path(REPOSITORY)/'tests/contract/helpers.sql',
                         ROOT/'tests/canonical-fixture.sql')
        cls.cluster.sql('CREATE ROLE egi_test_intake LOGIN IN ROLE egi_intake')
        cls.cluster.sql('CREATE ROLE egi_attachment_reader LOGIN IN ROLE egi_editorial')
        cls.cluster.sql('CREATE ROLE egi_visitor_worker LOGIN IN ROLE egi_preparation_worker')
        people(cls.cluster, 'egi_attachment_reader')
        cls.owner = psycopg.connect(cls.cluster.dsn(__import__('getpass').getuser()), autocommit=True)
        cls.addClassCleanup(cls.owner.close)
        cls.service, cls.revision = cls.owner.execute(
            "SELECT h.entity_id::text,h.revision_id::text FROM governance.published_heads h JOIN data.services s USING(entity_id)").fetchone()
        errors = tempfile.TemporaryDirectory()
        cls.addClassCleanup(errors.cleanup)
        cls.configuration = Configuration(profile(), canonical=True, error_dir=Path(errors.name),
            directory=DirectorySettings(database_url=cls.cluster.dsn('egi_app_test_reader')),
            editorial=EditorialSettings(database_url=cls.cluster.dsn('egi_attachment_reader'),
                                       cookie_secret='e' * 40, secure_cookie=False),
            intake_url=cls.cluster.dsn('egi_test_intake'))

    def client(self, configuration=None) -> TestClient:
        """Return a client for an app built from `configuration`."""
        client = TestClient(create_app(configuration or self.configuration, {'source': StaticSubjectSource([])}))
        client.__enter__()
        self.addCleanup(client.__exit__, None, None, None)
        return client

    def rows(self, sql: str):
        """Read the private store as the owner."""
        return self.owner.execute(sql).fetchall()

    def test_forms_validate_store_and_confirm_receipt_only(self):
        """Report, still-valid and proposal journeys; nothing public changes."""
        client = self.client()
        before = client.get('/api/public/services').json()
        self.assertIn('Proponi un servizio', client.get('/contribuisci').text)
        self.assertIn('Public service', client.get('/contribuisci', params={'issue': 'error', 'poi_id': self.service}).text)
        self.assertEqual(client.get('/contribuisci', params={'issue': 'error', 'poi_id': '00000000-0000-0000-0000-000000000000'}).status_code, 404)

        report = {'issue': 'error', 'poi_id': self.service, 'lang': 'it', 'category': 'hours', 'message': 'Chiude prima',
                  'value': 'Lun 9-12', 'contact': 'reporter@example.invalid'}
        self.assertEqual(client.post('/contribuisci', data=report).status_code, 403, 'no Origin')
        refused = client.post('/contribuisci', data=report, headers=ORIGIN)
        self.assertEqual(refused.status_code, 400)
        self.assertIn('serve il consenso', refused.text)
        self.assertEqual(client.post('/contribuisci', data={**report, 'category': ''}, headers=ORIGIN).status_code, 400)
        received = client.post('/contribuisci', data={**report, 'consent': '1'}, headers=ORIGIN)
        self.assertEqual(received.status_code, 200)
        self.assertIn('Abbiamo ricevuto la segnalazione', received.text)
        self.assertNotIn('reporter@example.invalid', received.text)

        self.assertIn('ricevuto la conferma', client.post('/contribuisci', data={'issue': 'still_valid', 'poi_id': self.service},
                                                          headers=ORIGIN).text)
        self.assertEqual(client.post('/contribuisci', data={'name': 'Mensa'}, headers=ORIGIN).status_code, 400, 'offer missing')
        proposal = client.post('/contribuisci', data={'name': 'Mensa San Paolo', 'offer': 'Pasti caldi', 'online': '1'}, headers=ORIGIN)
        self.assertIn('ricevuto la proposta', proposal.text)
        trapped = client.post('/contribuisci', data={'name': 'Spam', 'offer': 'Spam', 'website': 'http://spam.invalid'}, headers=ORIGIN)
        self.assertEqual(trapped.status_code, 200, 'a bot sees the same receipt')

        stored = self.rows("SELECT kind,category,service_id::text,public_revision_id::text,text,contact FROM editorial.contributions ORDER BY created_at")
        self.assertEqual(stored, [('report', 'hours', self.service, self.revision, 'Chiude prima', 'reporter@example.invalid'),
                                  ('still_valid', None, self.service, self.revision, None, None),
                                  ('new_service', None, None, None, None, None)])
        self.assertEqual(self.rows("SELECT field,value#>>'{}' FROM editorial.proposals ORDER BY field"),
                         [('hours', 'Lun 9-12'), ('name', 'Mensa San Paolo'), ('offer', 'Pasti caldi'), ('online', 'sì')])

        after = client.get('/api/public/services').json()
        self.assertEqual(before, after, 'public reads are unchanged')
        self.assertNotIn('reporter@example.invalid', client.get(f'/api/public/services/{self.service}').text)

        self.owner.execute('UPDATE editorial.intake_settings SET open=false')
        self.addCleanup(self.owner.execute, 'UPDATE editorial.intake_settings SET open=true')
        later = client.post('/contribuisci', data={'issue': 'still_valid', 'poi_id': self.service}, headers=ORIGIN)
        self.assertEqual(later.status_code, 503)
        self.assertIn('Riprova più tardi', later.text)

    def test_private_attachment_staging_and_submission_replay(self):
        """A visitor can retry a file contribution, and only its owner can submit it."""
        client, other = self.client(), self.client()
        for browser in (client, other):
            browser.get('/contribuisci')
        data = {'request_key': str(uuid4()), 'public_attestation': False, 'text': 'Segnalazione',
                'attachment': base64.b64encode(b'allegato\x00privato').decode(), 'media_type': 'application/octet-stream'}
        staged = client.post('/contribuisci/bozze', json=data, headers=ORIGIN)
        self.assertEqual(staged.status_code, 201, staged.text)
        self.assertEqual(staged.json(), client.post('/contribuisci/bozze', json=data, headers=ORIGIN).json())
        self.assertEqual(client.post('/contribuisci/bozze', json={**data, 'text': 'Altro'}, headers=ORIGIN).status_code, 409)
        draft = staged.json()
        form = {'name': 'Sportello', 'offer': 'Orientamento', 'draft_submit_key': str(uuid4()),
                'draft_version': 1, 'draft_id': draft['draft_id'], 'draft_evidence': draft['evidence_id']}
        self.assertEqual(other.post('/contribuisci', data=form, headers=ORIGIN).status_code, 404)
        for _ in range(2):
            self.assertIn('ricevuto la proposta', client.post('/contribuisci', data=form, headers=ORIGIN).text)
        sealed = self.owner.execute('SELECT d.contribution_id,e.original FROM editorial.visitor_drafts d '
            'JOIN editorial.visitor_evidence e ON e.draft_id=d.id WHERE d.id=%s', (draft['draft_id'],)).fetchall()
        self.assertEqual(len(sealed), 1)
        self.assertEqual(sealed[0][1], b'allegato\x00privato')
        path = f"/moderazione/contributo/{sealed[0][0]}/allegato/{draft['evidence_id']}"
        self.assertNotEqual(client.get(path).content, sealed[0][1])
        moderator = self.client()
        moderator.cookies.set('egi_moderation','mod1',path='/moderazione')
        self.assertIn(path, moderator.get('/moderazione/contributo/' + str(sealed[0][0])).text)
        download = moderator.get(path)
        self.assertEqual(download.status_code, 200, download.text)
        self.assertEqual(download.content, sealed[0][1])
        self.assertIn('attachment', download.headers['content-disposition'])
        conflict = client.post('/contribuisci', data={**form,'offer':'Altro'}, headers=ORIGIN)
        self.assertEqual(conflict.status_code, 409)

    def test_visitor_development_draft_preserves_selected_text_citation(self):
        """Run an anonymous development job, use one supported field, and keep its quote on submission."""
        from app.backend.api.preparations.draft_worker import run_visitor_once
        client = self.client(replace(self.configuration, development_drafts=True))
        self.assertIn('visitor-generate', client.get('/contribuisci').text)
        text = 'Nome: Punto Città\nOfferta: Orientamento'
        staged = client.post('/contribuisci/bozze', headers=ORIGIN,
            json={'text':text,'public_attestation':True,'source':'Bollettino del servizio','request_key':str(uuid4())}).json()
        path = '/contribuisci/bozze/' + staged['draft_id']
        request = {'version':1,'request_key':str(uuid4())}
        self.assertEqual(self.client().post(path+'/analisi', json=request, headers=ORIGIN).status_code,404)
        self.assertEqual(client.post(path+'/analisi',json=request,headers=ORIGIN).json()['status'],'queued')
        run_visitor_once(self.cluster.dsn('egi_visitor_worker'))
        done = client.post(path+'/risultato',headers=ORIGIN).json()
        self.assertEqual(done['status'],'completed',done)
        cited, other = done['result']['candidates']
        self.assertEqual(cited['quote'],text[cited['start']:cited['end']])
        form = {'name':cited['value'],'offer':'Scelta manuale','draft_id':staged['draft_id'],
                'draft_submit_key':str(uuid4()),'draft_version':1,'draft_fields':'["name"]'}
        self.assertIn('ricevuto la proposta',client.post('/contribuisci',data=form,headers=ORIGIN).text)
        rows = self.owner.execute('SELECT citation FROM editorial.visitor_citations c JOIN editorial.visitor_drafts d '
                                  'USING(contribution_id) WHERE d.id=%s',(staged['draft_id'],)).fetchall()
        self.assertEqual(rows,[({**cited,'source':'Bollettino del servizio'},)])
        self.assertEqual(client.post(path+'/risultato',headers=ORIGIN).status_code,404)

    def test_without_intake_contributions_are_unavailable(self):
        """No intake login, or preview mode: the page only explains."""
        for configuration in (Configuration(profile(), canonical=True, error_dir=self.configuration.error_dir,
                                            directory=self.configuration.directory),
                              Configuration(profile(), error_dir=self.configuration.error_dir)):
            client = self.client(configuration)
            self.assertIn('non sono ancora disponibili', client.get('/contribuisci').text)
            self.assertIn('non sono ancora disponibili', client.post('/contribuisci', data={'name': 'x', 'offer': 'y'}, headers=ORIGIN).text)
