"""Prevent the optional storage dependency from becoming a producer control path."""
import ast
from pathlib import Path
import unittest

from fastapi.testclient import TestClient

from app.backend.main import create_app
from tests.test_map_readiness import fixture, readers
import tempfile
from unittest.mock import patch


class ProducerBoundaryTests(unittest.TestCase):
    """The producer owns its command line, source adapters and sync entry points."""

    def test_application_imports_only_archive_interfaces(self):
        """Review runtime imports without executing any optional packages."""
        root = Path(__file__).resolve().parents[1]
        allowed = {'sync.archive_flows', 'sync.archive_registry', 'egi_archive.objects',
                   'egi_archive.resources', 'egi_archive.storage'}
        for tree in ('app/backend', 'community'):
            for path in (root / tree).rglob('*.py'):
                if path.name.startswith('test_'):
                    continue
                for node in ast.walk(ast.parse(path.read_bytes())):
                    if isinstance(node, ast.ImportFrom) and not node.level:
                        names = [node.module]
                    elif isinstance(node, ast.Import):
                        names = [alias.name for alias in node.names]
                    else:
                        continue
                    for name in names:
                        self.assertFalse(name == 'app.operator' or name.startswith('app.operator.'), str(path))
                        if name.split('.')[0] in ('importers', 'transport', 'sync', 'egi_archive'):
                            self.assertIn(name, allowed, str(path))

    def test_duplicate_grants_fail_before_fencing(self):
        """Even a raw socket order must not reserve a head for conflicting replacements."""
        from pydantic import ValidationError
        from uuid import uuid4
        from app.editorial_transfer import Grant, Replace

        grant = Grant(kind="source", actor=uuid4(), resource=uuid4(), rights=["read"])
        with self.assertRaises(ValidationError):
            Replace(changes=[grant, grant.model_copy(update={"rights": []})])

    def test_reads_and_failures_without_a_producer(self):
        """Reject child launches or source-pipeline imports on these runtime paths."""
        with tempfile.TemporaryDirectory() as tmp:
            cfg = fixture(Path(tmp))
            overrides = readers()
            app = create_app(cfg, overrides)
            with patch('subprocess.Popen', side_effect=AssertionError('unexpected command')) as spawn, \
                    patch.dict('sys.modules', {'importers': None, 'sync.cli': None, 'egi_archive.jobs': None}):
                with TestClient(app) as client:
                    self.assertEqual(client.get('/health').status_code, 200)
                    self.assertEqual(client.get('/map3d/active').json()['availability'], 'available')
                (cfg.map3d_root / 'active.json').unlink()
                with self.assertRaisesRegex(RuntimeError, 'EGI_MAP3D_ROOT'):
                    with TestClient(app):
                        self.fail('unexpected repair')
                spawn.assert_not_called()
