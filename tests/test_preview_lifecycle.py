"""Exercise the public lifecycle command against isolated real web processes."""
import importlib.util
import contextlib
import io
import json
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock


class PreviewLifecycleTests(unittest.TestCase):
    """Ownership checks preserve foreign processes, fixed origins and local data."""

    def setUp(self):
        """Create an owned Git fixture and minimal ASGI app without database access."""
        self.temp = tempfile.TemporaryDirectory(prefix='egi-preview-test-')
        self.root = Path(self.temp.name)
        (self.root / 'scripts').mkdir()
        shutil.copy(Path(__file__).parents[1] / 'scripts/preview.py', self.root / 'scripts/preview.py')
        shutil.copytree(Path(__file__).parents[1] / 'scripts/devchecks', self.root / 'scripts/devchecks',
                        ignore=shutil.ignore_patterns('__pycache__'))
        (self.root / 'fixture.py').write_text('''import os
async def app(scope, receive, send):
    if scope['type']=='lifespan':
        while True:
            message=await receive()
            await send({'type':message['type']+'.complete'})
            if message['type']=='lifespan.shutdown': return
    else:
        await send({'type':'http.response.start','status':200,'headers':[]})
        await send({'type':'http.response.body','body':b'{"status":"ok"}'})
''')
        subprocess.run(['git', 'init', '-q', str(self.root)], check=True)
        subprocess.run(['git', '-C', str(self.root), '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'EGI-134: Fixture'], check=True)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); self.port = sock.getsockname()[1]

    def tearDown(self):
        """Stop only a fixture whose ownership still validates, then remove its files."""
        self.command('stop')
        self.temp.cleanup()

    def command(self, operation, *args):
        """Invoke the shipped CLI from an unrelated caller working directory."""
        result = subprocess.run([sys.executable, self.root / 'scripts/preview.py', operation, *args], cwd='/', capture_output=True, text=True, timeout=25)
        return result, json.loads(result.stdout)

    def test_start_reuse_restart_preserve_origin_and_data(self):
        """A healthy owned preview is reused; restart replaces only its server."""
        result, first = self.command('start', '--port', str(self.port), '--target', 'fixture:app')
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertEqual(first['ownership'], 'owned')
        sentinel = self.root / '.local/visitor-data'; sentinel.write_text('preserve')
        _, again = self.command('start'); self.assertEqual(first['pid'], again['pid'])
        _, restarted = self.command('restart'); self.assertNotEqual(first['pid'], restarted['pid'])
        self.assertEqual(first['url'], restarted['url'])
        self.assertEqual(sentinel.read_text(), 'preserve')
        self.assertEqual(restarted['worker_provider'], 'disabled')
        self.assertEqual(restarted['browser'], 'unprobed')
        result, _ = self.command('start', '--port', str(self.port + 1))
        self.assertEqual(result.returncode, 2)

    def test_preflight_refusal_preserves_running_preview(self):
        """A missing private prerequisite cannot stop a healthy owned child."""
        result, first = self.command('start', '--port', str(self.port), '--target', 'fixture:app')
        self.assertEqual(result.returncode, 0)
        plan = self.root / 'private.json'
        plan.write_text(json.dumps({'schema_version': 1, 'target': 'fixture:app', 'port': self.port,
                                    'required_environment': ['EGI_MISSING_PREVIEW_TEST']}))
        result, blocked = self.command('restart', '--config', str(plan))
        self.assertEqual(result.returncode, 2)
        self.assertEqual(blocked['status'], 'blocked')
        _, current = self.command('status')
        self.assertEqual(current['pid'], first['pid'])
        self.assertEqual(current['ownership'], 'owned')

    def test_identified_logs_and_read_only_status(self):
        """Status is nonmutating and bounded logs retain their preview identity."""
        result, first = self.command('start', '--port', str(self.port), '--target', 'fixture:app')
        self.assertEqual(result.returncode, 0)
        result, logs = self.command('logs', '--lines', '2')
        self.assertEqual(result.returncode, 0)
        self.assertEqual(logs['preview_id'], first['preview_id'])
        result, _ = self.command('logs', '--lines', '201')
        self.assertEqual(result.returncode, 2)
        self.assertEqual(self.command('status')[1]['capabilities']['source_evidence'], 'missing-installation')

    def test_probe_classification_and_redaction(self):
        """Evidence outcomes remain distinct and logs redact credentials."""
        spec = importlib.util.spec_from_file_location('preview_probe', self.root / 'scripts/preview.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        for status, reference, expected in [(403, False, 'insufficient-permission'),
                (409, False, 'stale-catalogue-context'), (404, True, 'missing-fragment'),
                (404, False, 'missing-catalogue-or-item'), (200, True, 'missing-fragment')]:
            self.assertEqual(module.classify_probe(status, {}, reference), expected)
        self.assertNotIn('secret-value', module.redact('token=secret-value'))
        self.assertNotIn('password-value', module.redact('postgresql://user:password-value@localhost/db'))

    def test_sensitive_child_output_is_redacted_before_persistence(self):
        """Both public excerpts and stored child logs remove complete credentials."""
        from scripts.devchecks.report import public_excerpt
        samples = [
            'Authorization: Bearer SYNTHETIC_BEARER',
            'Cookie: first=SYNTHETIC_ONE; second=SYNTHETIC_TWO third=SYNTHETIC_THREE',
            '{"token": "SYNTHETIC_JSON"}',
            "password='SYNTHETIC_FIRST SYNTHETIC_SECOND'",
            'token="SYNTHETIC_FIRST SYNTHETIC_SECOND"',
            "password='SYNTHETIC_FIRST \\' SYNTHETIC_SECOND'",
            'https://example.invalid/path?query=SYNTHETIC_QUERY',
        ]
        for sample in samples:
            excerpt, _ = public_excerpt(sample)
            self.assertNotIn('SYNTHETIC_', excerpt)
        with (self.root / 'fixture.py').open('a') as fixture:
            fixture.write('\nimport sys\n')
            for sample in samples:
                fixture.write('print(' + repr(sample) + ', file=sys.stderr, flush=True)\n')
            fixture.write("print('REDACTION_COMPLETE', file=sys.stderr, flush=True)\n")
        result, first = self.command('start', '--port', str(self.port), '--target', 'fixture:app')
        self.assertEqual(result.returncode, 0, result.stdout)
        path = self.root / '.local/preview/runs' / first['preview_id'] / 'server.log'
        import time
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and 'REDACTION_COMPLETE' not in path.read_text():
            time.sleep(.05)
        content = path.read_text()
        self.assertIn('REDACTION_COMPLETE', content)
        self.assertIn('<redacted>', content)
        self.assertNotIn('SYNTHETIC_', content)

    def test_foreign_port_and_reserved_origins_are_preserved(self):
        """Occupied or reserved origins fail without terminating/substituting anything."""
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', self.port)); sock.listen()
            result, _ = self.command('start', '--port', str(self.port))
            self.assertEqual(result.returncode, 2)
            self.assertEqual(sock.getsockname()[1], self.port)
        result, _ = self.command('start', '--port', '4328')
        self.assertEqual(result.returncode, 2)

    def test_stale_pid_receipt_cannot_stop_another_process(self):
        """A changed process fingerprint blocks before signaling the recorded PID."""
        result, first = self.command('start', '--port', str(self.port), '--target', 'fixture:app')
        self.assertEqual(result.returncode, 0)
        path = self.root / '.local/preview/runtime.json'; original = path.read_text()
        receipt = json.loads(original); receipt['fingerprint'] = 'stale-reused-pid'
        path.write_text(json.dumps(receipt))
        try:
            result, _ = self.command('restart'); self.assertEqual(result.returncode, 2)
        finally:
            path.write_text(original)
        _, after = self.command('status'); self.assertEqual(after['pid'], first['pid'])
        self.assertEqual(after['ownership'], 'owned')

    def test_failed_start_exposes_log_not_secret(self):
        """An import failure is nonzero, bounded and points to durable diagnostics."""
        result, value = self.command('start', '--port', str(self.port), '--target', 'missing_module:app')
        self.assertEqual(result.returncode, 2)
        self.assertIn('logs', value)
        self.assertNotIn('Traceback', result.stdout)
        self.assertTrue(Path(value['logs']).exists())

    def load_command(self):
        """Load the copied owning command for fault injection around a real child."""
        spec = importlib.util.spec_from_file_location('preview_under_test', self.root / 'scripts/preview.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.RUNTIME.mkdir(parents=True)
        return module

    def test_launcher_exec_fingerprint_is_bound_after_readiness(self):
        """A transient launcher identity is replaced only after the owned child responds."""
        module = self.load_command()
        original = module.fingerprint
        calls = []
        def changing_fingerprint(pid):
            calls.append(pid)
            return 'transient-launcher' if len(calls) == 1 else original(pid)
        with patch.object(module, 'fingerprint', side_effect=changing_fingerprint):
            module.start(self.port, 'fixture:app', 10)
            observed, receipt = module.state()
            self.assertEqual(observed['ownership'], 'owned')
            try:
                self.assertNotEqual(receipt['fingerprint'], 'transient-launcher')
            finally:
                module.stop(receipt)

    def test_receipt_write_failure_reaps_new_child(self):
        """A real child cannot outlive failed receipt persistence or source initialization."""
        module = self.load_command()
        children = []
        launch = subprocess.Popen
        write = Path.write_text
        def remember(*args, **kwargs):
            """Retain only the newly acquired child handle for the postcondition."""
            child = launch(*args, **kwargs)
            children.append(child)
            return child
        def fail_receipt(path, *args, **kwargs):
            """Inject a storage failure only at the preview ownership receipt."""
            if path == module.RUNTIME / 'runtime.json':
                raise OSError('controlled receipt storage failure')
            return write(path, *args, **kwargs)
        with patch.object(module.subprocess, 'Popen', side_effect=remember), patch.object(Path, 'write_text', fail_receipt):
            with self.assertRaisesRegex(OSError, 'controlled receipt'):
                module.start(self.port, 'fixture:app', 2)
        self.assertTrue(children)
        self.assertIsNotNone(children[0].poll())
        self.assertTrue(module.available(self.port))

    def test_startup_shutdown_timeout_uses_bounded_kill_fallback(self):
        """A slow owned child is killed and reaped instead of escaping with a timeout."""
        module = self.load_command()
        child = Mock()
        child.poll.return_value = None
        child.wait.side_effect = [subprocess.TimeoutExpired('preview', 8), 0]
        module.discard_startup(child)
        child.terminate.assert_called_once()
        child.kill.assert_called_once()
        self.assertEqual(child.wait.call_count, 2)

    def test_source_initialization_failure_returns_blocked_json_and_reaps_child(self):
        """A source lookup failure after launch preserves the public JSON contract and cleanup."""
        module = self.load_command()
        children = []
        launch = subprocess.Popen
        lookup = module.git
        def remember(*args, **kwargs):
            """Retain only the web process allocated by this invocation."""
            child = launch(*args, **kwargs)
            if '--serve' in args[0]:
                children.append(child)
            return child
        def fail_source(*args):
            """Fail source initialization only after the new child was acquired."""
            if children and args == ('rev-parse', 'HEAD'):
                raise subprocess.CalledProcessError(1, 'controlled source lookup')
            return lookup(*args)
        output = io.StringIO()
        with patch.object(module.subprocess, 'Popen', side_effect=remember), patch.object(module, 'git', side_effect=fail_source), patch.object(sys, 'argv', ['preview', 'start', '--port', str(self.port), '--target', 'fixture:app']), contextlib.redirect_stdout(output):
            self.assertEqual(module.main(), 2)
        self.assertEqual(json.loads(output.getvalue())['status'], 'blocked')
        self.assertTrue(children)
        self.assertIsNotNone(children[0].poll())
        self.assertTrue(module.available(self.port))
