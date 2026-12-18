"""Exercise the local entry and unchanged public intake without a database."""
from pathlib import Path
import tempfile
import unittest
from uuid import UUID

from fastapi.testclient import TestClient
from app.backend.config import Configuration, profile
from app.backend.main import create_app
from app.backend.api.directory.exceptions import DirectoryError

PUBLIC = str(UUID(int=1))


class Reader:
    """Supply only a synthetic public territory to the production page composition."""

    def snapshot(self, language='it'):
        """Return no services; report targets are provided by the public-directory seam."""
        return {'territory': {'code': 'roma'}, 'services': []}

    def close(self):
        """Own no external resources."""


class PublicDirectory:
    """Resolve exactly one public target and reject every private or unknown ID."""

    def detail(self, identifier, language):
        """Expose the public card only after exact identity matching."""
        if str(identifier) != PUBLIC:
            raise DirectoryError(404)
        return {'id': PUBLIC, 'name': 'Servizio pubblico sintetico'}


class Intake:
    """Record submissions without touching public data or a database."""

    def __init__(self):
        """Start with an empty private receipt ledger."""
        self.calls = []
        self.result = 'stored'

    def submit(self, *values):
        """Retain only the synthetic submission passed by the real HTTP handler."""
        self.calls.append(values)
        return self.result


class ContributionInterfaceTests(unittest.TestCase):
    """Distinguish local navigation from public contextual contributions."""

    def client(self, *, community=False, intake=True):
        """Compose a fresh in-process application with synthetic private dependencies."""
        folder = self.enterContext(tempfile.TemporaryDirectory(prefix='egi_lane_c_'))
        self.intake = Intake()
        overrides = {'reader': Reader(), 'directory': PublicDirectory()}
        if intake:
            overrides['intake'] = self.intake
        app = create_app(Configuration(policy=profile(), canonical=True,
            error_dir=Path(folder) / 'errors'), overrides)
        if community:
            app.state.community = True
        return self.enterContext(TestClient(app))

    def test_map_has_one_local_entry_and_public_mode_keeps_intake(self):
        """The local mount replaces the generic menu action without enabling it publicly."""
        local = self.client(community=True).get('/map?lang=it')
        self.assertEqual(local.status_code, 200)
        self.assertEqual(local.text.count('id="open-community"'), 1)
        self.assertIn('EGI Community', local.text)
        self.assertNotIn('Aggiungere un luogo', local.text)
        ordinary = self.client().get('/map?lang=it')
        self.assertNotIn('id="open-community"', ordinary.text)
        self.assertIn('Aggiungere un luogo', ordinary.text)
        self.assertEqual(self.client().get('/community').status_code, 404)

    def test_local_generic_entry_is_useful_even_without_intake(self):
        """A local generic URL explains Community without binding a visitor draft."""
        response = self.client(community=True, intake=False).get('/contribuisci?lang=ar')
        self.assertEqual(response.status_code, 200)
        self.assertIn('Apri EGI Community', response.text)
        self.assertIn('/community/inserimento?tipo=singolo', response.text)
        self.assertIn('/map?lang=ar', response.text)
        self.assertNotIn('egi_visitor_draft', response.cookies)
        self.assertNotIn('<form', response.text)

    def test_reports_keep_public_targets_and_receipt(self):
        """Local Community never replaces the specific error/confirmation handlers."""
        client = self.client(community=True)
        for issue in ('error', 'still_valid'):
            response = client.get('/contribuisci', params={'issue': issue, 'poi_id': PUBLIC})
            self.assertEqual(response.status_code, 200)
            self.assertIn('Servizio pubblico sintetico', response.text)
            self.assertIn(f'name="issue" value="{issue}"', response.text)
            self.assertNotIn('Apri EGI Community', response.text)
        self.assertEqual(client.get('/contribuisci?issue=error&poi_id=private:one').status_code, 404)
        self.assertEqual(client.get('/contribuisci?issue=error&poi_id=' + str(UUID(int=2))).status_code, 404)
        values = {'issue': 'error', 'poi_id': PUBLIC, 'category': 'hours', 'message': 'Orari cambiati'}
        self.assertEqual(client.post('/contribuisci', data=values).status_code, 403)
        invalid = client.post('/contribuisci', data={**values, 'category': ''}, headers={'Origin': 'http://testserver'})
        self.assertEqual(invalid.status_code, 400)
        self.assertIn('Orari cambiati', invalid.text)
        response = client.post('/contribuisci', data=values, headers={'Origin': 'http://testserver'})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.intake.calls[0][0:2], ('report', PUBLIC))
        self.assertNotIn('<form', response.text)

    def test_public_proposal_and_unavailable_states_remain_explicit(self):
        """No-intake and retry states remain visible outside the local workspace."""
        client = self.client()
        self.assertIn('Proponi un servizio', client.get('/contribuisci').text)
        values = {'name': 'Servizio nuovo', 'offer': 'Orientamento'}
        self.intake.result = 'limited'
        self.assertEqual(client.post('/contribuisci', data=values, headers={'Origin': 'http://testserver'}).status_code, 503)
        no_intake = self.client(intake=False).get('/contribuisci')
        self.assertEqual(no_intake.status_code, 200)
        self.assertIn('<h1>', no_intake.text)
        self.assertNotIn('<form', no_intake.text)
        self.assertNotIn('Apri EGI Community', no_intake.text)
