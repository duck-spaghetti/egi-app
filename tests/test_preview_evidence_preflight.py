"""Exercise the actual catalogue HTTP failure and preview's read-only preflight."""
from contextlib import contextmanager
import importlib.util
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.backend.api.community.catalogue_reads import CatalogueReads
from app.backend.api.community.catalogue_routes import create_catalogue_router

spec = importlib.util.spec_from_file_location('preview_cli', Path(__file__).parents[1] / 'scripts/preview.py')
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)


class EvidencePreflightTests(unittest.TestCase):
    """Missing SQL installation is observable through the real HTTP route."""

    def test_missing_sql_function_http_response(self):
        """Classify the real 503 produced by CatalogueReads and CatalogueRoute."""
        @contextmanager
        def transaction():
            yield SimpleNamespace(execute=lambda *args: SimpleNamespace(fetchone=lambda: (False,)))
        sessions = SimpleNamespace(transactions=lambda *args, **kwargs: transaction)
        app = FastAPI()
        app.include_router(create_catalogue_router(sessions, '00000000-0000-0000-0000-000000000001'))
        with patch.object(CatalogueReads, 'snapshot', return_value={}), TestClient(app) as client:
            response = client.get('/api/community/catalogo/00000000-0000-0000-0000-000000000002/fonti',
                params={'version': '00000000-0000-0000-0000-000000000003'},
                headers={'x-egi-catalogue-snapshot': '{}'})
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()['error'], 'field_evidence_unavailable')
        self.assertEqual(preview.classify_probe(response.status_code, response.json()), 'missing-installation')

    def test_refuse_unowned_database_before_connecting(self):
        """Retained ports and mismatched database names cannot be probed."""
        for port, database in [('55132', 'egi_preview_test'), ('5432', 'egi_original')]:
            with patch.dict('os.environ', {'PGHOST': '/tmp', 'PGPORT': port, 'PGDATABASE': database}, clear=True), \
                 patch('psycopg.connect') as connect:
                with self.assertRaises(RuntimeError):
                    preview.evidence_preflight({'owned_database': 'egi_preview_test'})
                connect.assert_not_called()
