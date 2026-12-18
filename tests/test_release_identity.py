"""Verify release identity independently of any selected semantic-release plugin."""
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient
from app.backend.config import Configuration, profile
from app.backend.api.preview.subjects import StaticSubjectSource
from app.backend.main import create_app
from app.backend.release import artifact_release, current_release, python_version, resolve_release, source_release

REVISION = 'a' * 40


class ReleaseIdentityTests(unittest.TestCase):
    """Keep stable/rc metadata, source builds and consumer versions coherent."""

    def setUp(self):
        """Use a private metadata directory rather than the package under test."""
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory(prefix='egi_lane_c_release_')))
        self.metadata = self.folder / 'app' / '_release.json'
        self.metadata.parent.mkdir()

    def write(self, version='0.2.1', normalized='0.2.1', channel='stable'):
        """Produce one synthetic installed-artifact identity without Git refs."""
        self.metadata.write_text(json.dumps({'format': 'egi-app-release/1', 'version': version,
            'python_version': normalized, 'channel': channel, 'revision': REVISION}))

    def test_artifact_stable_and_rc_need_no_git(self):
        """Installed metadata has one identity, with declared Python rc normalization."""
        for version, normalized, channel in [('0.2.0', '0.2.0', 'stable'), ('0.2.1-rc.2', '0.2.1rc2', 'rc')]:
            self.write(version, normalized, channel)
            with patch('app.backend.release.subprocess.run', side_effect=AssertionError('Git unavailable for installed wheel')):
                value = resolve_release(self.folder)
            self.assertEqual((value.version, value.python_version, value.channel, value.revision),
                             (version, normalized, channel, REVISION))
            self.assertFalse(value.dirty)

    def test_development_artifact_is_explicit_and_needs_no_git(self):
        """An explicitly prepared development identity cannot masquerade as stable."""
        data = dict(format='egi-app-release/1', version='0.2.0-dev.0+gaaaaaaaaaaaa.dirty',
                    python_version='0.2.0.dev0+gaaaaaaaaaaaa.dirty', channel='development',
                    revision=REVISION, dirty=True)
        self.metadata.write_text(json.dumps(data))
        with patch('app.backend.release.subprocess.run', side_effect=AssertionError('No Git')):
            value = resolve_release(self.folder)
        self.assertTrue(value.dirty)
        self.assertIn('sviluppo', value.label)
        data['dirty'] = False
        self.metadata.write_text(json.dumps(data))
        with self.assertRaises(RuntimeError):
            resolve_release(self.folder)

    def test_malformed_metadata_never_falls_back_to_development(self):
        """Invalid shape, duplicate fields and contradictory versions fail closed."""
        self.write()
        original = self.metadata.read_text()
        examples = ['{', '[]', original.replace('0.2.1', '01.2.1'),
            original.replace('stable', 'rc'), original.replace(REVISION, 'not-a-revision'),
            original[:-1] + ', "version": "0.2.2"}', 'x' * 8193]
        for raw in examples:
            with self.subTest(raw=raw[:45]):
                self.metadata.write_text(raw)
                with self.assertRaises(RuntimeError):
                    resolve_release(self.folder)
        self.metadata.unlink()
        with self.assertRaisesRegex(RuntimeError, 'unavailable'):
            resolve_release(self.folder)

    def test_python_normalization_is_explicit_and_bounded(self):
        """Unselected pre-release formats cannot sneak into a release artifact."""
        self.assertEqual(python_version('10.20.30-rc.12'), '10.20.30rc12')
        for value in ['v0.2.0', '0.2', '0.2.0-beta.1', '0.2.0-rc.0', '0.2.0+build', '0.2.0;cmd']:
            with self.subTest(value=value), self.assertRaises(ValueError):
                python_version(value)

    def test_source_dirty_state_and_git_environment_are_explicit(self):
        """The source identity comes from this root, never inherited Git routing."""
        (self.folder / '.git').write_text('synthetic worktree marker')
        replies = [subprocess.CompletedProcess([], 0, stdout=REVISION + '\n'),
                   subprocess.CompletedProcess([], 0, stdout=' M app/backend/main.py\n')]
        with patch.dict('os.environ', {'GIT_DIR': '/another/repository'}), patch('app.backend.release.subprocess.run', side_effect=replies) as run:
            value = source_release(self.folder)
        self.assertEqual(value.python_version, '0.2.0.dev0+gaaaaaaaaaaaa.dirty')
        self.assertTrue(value.dirty)
        self.assertIn('sviluppo', value.label)
        for call in run.call_args_list:
            self.assertNotIn('GIT_DIR', call.kwargs['env'])
            self.assertEqual(call.kwargs['env']['GIT_OPTIONAL_LOCKS'], '0')
            self.assertEqual(call.args[0][1:3], ['-C', str(self.folder)])

    def test_source_cannot_mask_a_stale_artifact(self):
        """A copied metadata file never turns a changed checkout into a stable build."""
        self.write()
        (self.folder / '.git').write_text('synthetic worktree marker')
        with patch('app.backend.release.source_release') as source:
            source.return_value.dirty = True
            with self.assertRaisesRegex(RuntimeError, 'does not match'):
                resolve_release(self.folder)

    def test_api_and_rendered_map_use_one_cached_identity(self):
        """The app factory and page context reuse the same immutable source value."""
        identity = current_release()
        cfg = Configuration(policy=profile(), error_dir=self.folder / 'errors')
        with patch('app.backend.release.subprocess.run', side_effect=AssertionError('No Git per HTTP request')):
            with TestClient(create_app(cfg, {'source': StaticSubjectSource([])})) as client:
                self.assertEqual(client.get('/openapi.json').json()['info']['version'], identity.version)
                response = client.get('/map')
                self.assertEqual(response.status_code, 200)
                self.assertIn(identity.label, response.text)
                self.assertNotIn('v0.2.0</small>', response.text)

    def test_credits_menu_reuses_stable_and_rc_identity(self):
        """The actual credits markup shares the same stable/rc value as API and masthead."""
        for version, normalized, channel in [('0.3.1', '0.3.1', 'stable'), ('0.3.2-rc.3', '0.3.2rc3', 'rc')]:
            with self.subTest(version=version):
                self.write(version, normalized, channel)
                identity = resolve_release(self.folder)
                cfg = Configuration(policy=profile(), error_dir=self.folder / 'errors')
                with patch('app.backend.main.current_release', return_value=identity), patch('app.backend.api.pages.service.current_release', return_value=identity):
                    with TestClient(create_app(cfg, {'source': StaticSubjectSource([])})) as client:
                        self.assertEqual(client.get('/openapi.json').json()['info']['version'], version)
                        html = client.get('/map').text
                self.assertIn(f'<small>v{identity.label}</small>', html)
                self.assertTrue(f'<div class="v">v{identity.label} — ' in html, 'credits must use the shared identity')
                self.assertFalse('v0.2 preview' in html, 'fixed credits version must be absent')
