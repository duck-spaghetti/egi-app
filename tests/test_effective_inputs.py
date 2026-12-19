"""Exercise working-tree identity with disposable Git repositories."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from devchecks.inputs import capture
from devchecks.report import Check, report


class EffectiveInputsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.git('init', '-q')
        (self.root / 'tests').mkdir()
        self.file = self.root / 'tests/example.py'
        self.file.write_text('one')
        self.git('add', '.')
        self.git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
                 'commit', '-qm', 'fixture')

    def git(self, *args):
        env = {k: v for k, v in os.environ.items() if not k.startswith('GIT_')}
        return subprocess.check_output(['git', '-C', str(self.root), *args], env=env)

    def test_worktree_staging_deletion_and_untracked(self):
        initial = capture(self.root)
        self.assertFalse(initial['dirty'])
        self.assertEqual(initial, capture(self.root))
        self.file.write_text('two')
        self.git('add', '.')
        staged = capture(self.root)['fingerprint']
        self.file.write_text('three')
        self.assertNotEqual(staged, capture(self.root)['fingerprint'])
        self.file.unlink()
        deleted = capture(self.root)['fingerprint']
        (self.root / 'tests/new.py').write_text('new')
        self.assertNotEqual(deleted, capture(self.root)['fingerprint'])
        before = capture(self.root)['fingerprint']
        (self.root / 'tests/.env').write_text('secret')
        self.assertEqual(before, capture(self.root)['fingerprint'])

    def test_changed_during_run_blocks_final_claim(self):
        def checks():
            self.file.write_text('changed')
            yield Check('example', 'passed')
        result = report('app', 'quick', self.root, checks())
        self.assertEqual(result['status'], 'blocked')
        self.assertEqual(result['checks'][-1]['name'], 'effective-inputs')

    def test_check_policy_scripts_and_binary_assets_are_inputs(self):
        for name in ('.checks/integration.json', 'scripts/check.sh', 'tests/fixture.png'):
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b'one')
            self.git('add', str(path.relative_to(self.root)))
            before = capture(self.root)['fingerprint']
            path.write_bytes(b'two')
            self.assertNotEqual(before, capture(self.root)['fingerprint'], name)
