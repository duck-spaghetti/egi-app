"""Inspect/start/restart only this worktree's owned loopback preview.

Receipts, a per-start HTTP identity and the OS process fingerprint establish
ownership independently. This command never starts/stops a database or worker.
"""
import argparse
import fcntl
import importlib
import hashlib
import urllib.error
import json
import os
from pathlib import Path
import secrets
import re
import uuid
import signal
import socket
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / '.local/preview'
IDENTITY = '/__egi_preview_identity'


def effective():
    """Capture the same effective input identity used by the owning checks."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from devchecks.inputs import capture
    return capture(ROOT)


def redact(text):
    """Remove credentials from operator output using the shared redactor."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from devchecks.redaction import redact as redact_value
    return redact_value(text)



def latest_log():
    """Locate the most recent owned startup log without reading its contents."""
    candidates = list((RUNTIME / 'runs').glob('*/server.log'))
    return max(candidates, key=lambda path: path.stat().st_mtime_ns) if candidates else RUNTIME / 'server.log'


def git(*args):
    """Read the actual owning checkout identity without changing Git state."""
    return subprocess.check_output(['git', '-C', str(ROOT), *args], text=True).strip()


def fingerprint(pid):
    """Identify a running process using creation time and exact invocation."""
    result = subprocess.run(['ps', '-p', str(pid), '-o', 'lstart=', '-o', 'command='],
                            capture_output=True, text=True)
    if result.returncode:
        return None
    observed = result.stdout.strip()
    # macOS venv launchers exec Python.app without changing PID/creation time.
    # Keep exact script/arguments and creation time; do not pin that launcher name.
    script = str(Path(__file__).resolve())
    position = observed.find(script)
    return observed[:24] + ' ' + observed[position:] if position >= 0 else observed


def get(url):
    """Read bounded local JSON without proxy routing or exposing response errors."""
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url, timeout=.6) as response:
            return json.loads(response.read(32768))
    except (OSError, ValueError):
        return None


def available(port):
    """Check the exact loopback port; do not choose a replacement origin."""
    with socket.socket() as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(('127.0.0.1', port))
            return True
        except OSError:
            return False


def evidence_preflight(plan):
    """Verify the configured owned socket and function in a read-only transaction."""
    import psycopg
    host = os.environ.get('PGHOST', '')
    database = os.environ.get('PGDATABASE', '')
    port = os.environ.get('PGPORT', '5432')
    expected = plan.get('owned_database')
    if (not host.startswith('/') or ',' in host or os.environ.get('PGHOSTADDR')
            or os.environ.get('PGSERVICE') or port in ('55126', '55132')
            or not expected or database != expected or not database.startswith(('egi_preview', 'egi_test', 'egi_lane_b_preview'))):
        raise RuntimeError('Explicit owned socket database is required for evidence preflight')
    try:
        with psycopg.connect(host=host, dbname=database, port=port, connect_timeout=4) as db:
            db.execute('SET TRANSACTION READ ONLY')
            name, address, actual_port, installed = db.execute(
                "SELECT current_database(), inet_server_addr(), current_setting('port'), "
                "CASE WHEN to_regprocedure('editorial.catalogue_field_evidence(text,uuid,uuid,uuid,uuid,jsonb,text,text)') IS NULL "
                "THEN false ELSE has_function_privilege(current_user, "
                "to_regprocedure('editorial.catalogue_field_evidence(text,uuid,uuid,uuid,uuid,jsonb,text,text)'), 'EXECUTE') END"
            ).fetchone()
            if name != expected or address is not None or actual_port in ('55126', '55132') or not installed:
                raise RuntimeError('Evidence function or permission unavailable on selected owned database')
    except psycopg.Error:
        raise RuntimeError('Owned evidence database preflight unavailable') from None


def configuration_identity(target, port, path=None):
    """Validate the selected private plan before any lifecycle mutation."""
    if port in (4328, 4335, 55126, 55128, 55130, 55132) or not 1024 <= port <= 65535:
        raise RuntimeError('Reserved or invalid preview origin')
    plan = {}
    if path:
        plan = json.loads(Path(path).read_text())
        if plan.get('schema_version') != 1 or plan.get('target') != target or plan.get('port') != port:
            raise RuntimeError('Private preview configuration does not match target and origin')
        required = plan.get('required_environment', [])
        if not isinstance(required, list) or not all(isinstance(key, str) and key.startswith('EGI_') for key in required):
            raise RuntimeError('Invalid private environment requirements')
        if any(not os.environ.get(key) for key in required):
            raise RuntimeError('Required private preview configuration is unavailable')
    elif target in ('app.backend.main:app', 'app.backend.api.community.local:build'):
        raise RuntimeError('An explicit private preview configuration is required')
    if target == 'app.backend.main:app':
        sys.path.insert(0, str(ROOT))
        from app.backend.config import Configuration
        cfg = Configuration.load()
        if plan.get('canonical') is not cfg.canonical:
            raise RuntimeError('Configured backend mode differs from the private plan')
    required_caps = plan.get('required_capabilities', [])
    if not isinstance(required_caps, list) or not set(required_caps) <= {'source_evidence'}:
        raise RuntimeError('Unknown required preview capability')
    if 'source_evidence' in required_caps:
        if target != 'app.backend.api.community.local:build':
            raise RuntimeError('Source evidence requires the local Community composition')
        evidence_preflight(plan)
    keys = list(plan.get('required_environment', []))
    if target == 'app.backend.api.community.local:build':
        keys.extend(('PGHOST', 'PGPORT', 'PGDATABASE', 'EGI_LOCAL_OPERATOR_ACTOR', 'EGI_LOCAL_DEFAULT_PREPARATION'))
    observed = {'plan': plan, 'environment': {key: os.environ.get(key) for key in keys}}
    return hashlib.sha256(json.dumps(observed, sort_keys=True).encode()).hexdigest()


def classify_probe(status, body, reference=False):
    """Distinguish read-only evidence failures without exposing response content."""
    if status == 503 and body.get('error') == 'field_evidence_unavailable':
        return 'missing-installation'
    if status in (401, 403):
        return 'insufficient-permission'
    if status == 409:
        return 'stale-catalogue-context'
    if status == 404:
        return 'missing-fragment' if reference else 'missing-catalogue-or-item'
    if status == 200:
        return 'available' if not reference or isinstance(body.get('reference'), dict) and body['reference'].get('quote') else 'missing-fragment'
    return 'unavailable'


def probe(receipt, path):
    """Read an explicitly selected local evidence request without recording its headers."""
    plan = json.loads(Path(path).read_text())
    route = plan.get('path', '')
    if not re.fullmatch(r'/api/community/catalogo/[a-fA-F0-9-]+/fonti(?:\?[^#]*)?', route):
        raise RuntimeError('Invalid local evidence probe')
    headers = plan.get('headers', {})
    allowed = {'x-egi-local-catalogue', 'x-egi-catalogue-snapshot', 'cookie'}
    if not isinstance(headers, dict) or any(key.lower() not in allowed for key in headers):
        raise RuntimeError('Invalid private probe headers')
    request = urllib.request.Request(receipt['url'] + route, headers=headers)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=3) as response:
            status, body = response.status, json.loads(response.read(65536))
    except urllib.error.HTTPError as error:
        status = error.code
        try:
            body = json.loads(error.read(65536))
        except (ValueError, TypeError):
            body = {}
    return classify_probe(status, body, 'reference=' in route)


def state():
    """Observe receipt/process/server separately and withhold the ownership token."""
    receipt = json.loads((RUNTIME / 'runtime.json').read_text()) if (RUNTIME / 'runtime.json').exists() else None
    result = {'worktree': str(ROOT), 'branch': git('branch', '--show-current'),
              'source': git('rev-parse', 'HEAD'), 'logs': str(latest_log()),
              'server': 'stopped', 'ownership': 'unregistered', 'database': 'unprobed',
              'worker_provider': 'disabled', 'browser': 'unprobed'}
    if not receipt:
        return result, None
    current = effective()
    result.update(url=receipt['url'], pid=receipt['pid'], started_source=receipt['source'],
                  preview_id=receipt.get('preview_id'), effective_fingerprint=(current or {}).get('fingerprint'),
                  started_fingerprint=receipt.get('input_fingerprint'),
                  restart_needed=not current or receipt.get('input_fingerprint') != current.get('fingerprint'),
                  capabilities={'source_evidence': 'unprobed', 'catalogue': 'unprobed'})
    identity = get(receipt['url'] + IDENTITY)
    alive = fingerprint(receipt['pid'])
    expected = {'token': receipt['token'], 'worktree': str(ROOT), 'preview_id': receipt.get('preview_id'),
                'input_fingerprint': receipt.get('input_fingerprint'), 'configuration': receipt.get('configuration')}
    matches = (receipt['worktree'] == str(ROOT) and alive == receipt['fingerprint']
               and isinstance(identity, dict) and all(identity.get(key) == value for key, value in expected.items()))
    result['ownership'] = 'owned' if matches else 'conflict' if alive or identity or not available(receipt['port']) else 'stale'
    result['server'] = 'healthy' if matches else 'unverified' if alive else 'stopped'
    if matches:
        health = get(receipt['url'] + '/health')
        result['backend_identity'] = 'verified'
        result['capabilities'] = identity.get('capabilities', {'source_evidence': 'unprobed'})
        try:
            configured = configuration_identity(receipt['target'], receipt['port'], receipt.get('config_path'))
            result['restart_needed'] |= configured != receipt.get('configuration')
        except (OSError, ValueError, RuntimeError):
            result['restart_needed'] = True
            result['configuration'] = 'preflight-blocked'
        result['database'] = 'selected-reader-responding' if health and health.get('status') == 'ok' else 'unavailable-or-unprobed'
    return result, receipt


def stop(receipt):
    """Terminate only a revalidated owned web server; preserve all data/other processes."""
    observed, current = state()
    if observed['ownership'] != 'owned' or current != receipt:
        raise RuntimeError('Ownership cannot be established; refusing to stop process')
    os.kill(receipt['pid'], signal.SIGTERM)
    deadline = time.monotonic() + 8
    while not available(receipt['port']) and time.monotonic() < deadline:
        time.sleep(.05)
    if not available(receipt['port']):
        raise RuntimeError('Owned server did not release its port; inspect logs')


def start(port, target, timeout, config=None):
    """Start a loopback-only child with provider dispatch unavailable and record identity."""
    if port in (4328, 4335):
        raise RuntimeError('Reserved existing Community/saved-list origin; preserve its current owner')
    if not available(port):
        raise RuntimeError('Port occupied; refusing substitution or foreign process termination')
    config_identity = configuration_identity(target, port, config)
    current = effective()
    if not current:
        raise RuntimeError('Effective source identity unavailable')
    token = secrets.token_hex(24)
    preview_id = uuid.uuid4().hex
    env = {k: v for k, v in os.environ.items() if not k.startswith(('OPENAI_', 'EGI_COMMUNITY_'))}
    env.update(EGI_PREVIEW_TOKEN=token, EGI_COMMUNITY_LIVE_AUTHORIZED='0',
               EGI_PREVIEW_ID=preview_id, EGI_PREVIEW_INPUT=current['fingerprint'],
               EGI_PREVIEW_CONFIG_ID=config_identity)
    logs = RUNTIME / 'runs' / preview_id
    logs.mkdir(parents=True, mode=0o700)
    log_path = logs / 'server.log'
    child = None
    sink = None
    try:
        with log_path.open('x') as log:
            log_path.chmod(0o600)
            child = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), '--serve',
                                      '--port', str(port), '--target', target], cwd=ROOT,
                                     env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                     start_new_session=True)
            sink = subprocess.Popen([sys.executable, str(Path(__file__).resolve().parent / 'devchecks/redaction.py')],
                                    stdin=child.stdout, stdout=log, stderr=subprocess.DEVNULL,
                                    start_new_session=True)
            child.stdout.close()
        receipt = {'pid': child.pid, 'fingerprint': fingerprint(child.pid), 'token': token,
                   'port': port, 'url': f'http://127.0.0.1:{port}', 'worktree': str(ROOT),
                   'source': git('rev-parse', 'HEAD'), 'target': target,
                   'preview_id': preview_id, 'input_fingerprint': current['fingerprint'],
                   'configuration': config_identity, 'config_path': str(Path(config).resolve()) if config else None}
        path = RUNTIME / 'runtime.json'
        path.write_text(json.dumps(receipt)); path.chmod(0o600)
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if child.poll() is not None or sink.poll() is not None:
                raise RuntimeError('Preview startup failed; inspect the recorded server log')
            # The macOS launcher may exec Python.app after Popen returns.
            # Bind the stable fingerprint only after the new child's token responds.
            identity = get(receipt['url'] + IDENTITY)
            if (isinstance(identity, dict) and identity.get('token') == token
                    and identity.get('worktree') == str(ROOT)
                    and identity.get('preview_id') == preview_id and child.poll() is None):
                current_fingerprint = fingerprint(child.pid)
                if current_fingerprint and current_fingerprint != receipt['fingerprint']:
                    receipt['fingerprint'] = current_fingerprint
                    path.write_text(json.dumps(receipt)); path.chmod(0o600)
            if state()[0]['ownership'] == 'owned':
                return
            time.sleep(.05)
        raise RuntimeError('Preview startup timed out; inspect the recorded server log')
    except BaseException:
        # The Popen handle is the capability for this newly acquired child only.
        try:
            if child is not None:
                discard_startup(child)
        except (OSError, subprocess.SubprocessError) as error:
            raise RuntimeError('Owned preview startup cleanup failed; inspect the recorded server log') from error
        raise


def discard_startup(child):
    """Reap a just-created preview after any failed acquisition, with bounded kill fallback."""
    if child.poll() is not None:
        return
    child.terminate()
    try:
        child.wait(timeout=8)
    except subprocess.TimeoutExpired:
        child.kill()
        child.wait(timeout=8)


def serve(target, port):
    """Wrap the selected existing ASGI app with an internal lifecycle identity probe."""
    sys.path.insert(0, str(ROOT))
    import uvicorn
    module, name = target.split(':')
    application = getattr(importlib.import_module(module), name)
    if target == 'app.backend.api.community.local:build':
        application = application(catalogue=True)

    async def owned(scope, receive, send):
        """Expose no app credentials or data through the ownership probe."""
        if scope['type'] == 'http' and scope['path'] == IDENTITY:
            routes = getattr(application, 'routes', [])
            evidence = any(getattr(route, 'path', '') == '/api/community/catalogo/{entry}/fonti' for route in routes)
            body = json.dumps({'token': os.environ['EGI_PREVIEW_TOKEN'], 'worktree': str(ROOT),
                               'preview_id': os.environ['EGI_PREVIEW_ID'],
                               'input_fingerprint': os.environ['EGI_PREVIEW_INPUT'],
                               'configuration': os.environ['EGI_PREVIEW_CONFIG_ID'],
                               'capabilities': {'source_evidence': 'installed' if evidence else 'missing-installation'}}).encode()
            await send({'type': 'http.response.start', 'status': 200, 'headers': [(b'content-type', b'application/json'), (b'cache-control', b'no-store')]})
            await send({'type': 'http.response.body', 'body': body})
        else:
            await application(scope, receive, send)

    uvicorn.run(owned, host='127.0.0.1', port=port, access_log=False, log_level='warning')


def main():
    """Serialize lifecycle mutations and print bounded safe machine-readable status."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', nargs='?', choices=['status', 'start', 'restart', 'stop', 'logs', 'probe'], default='status')
    parser.add_argument('--port', type=int, default=None)
    parser.add_argument('--target', default=None, help='Trusted local ASGI module:app')
    parser.add_argument('--timeout', type=float, default=12)
    parser.add_argument('--config', help='Explicit private preview configuration')
    parser.add_argument('--probe-file', help='Private read-only evidence request specification')
    parser.add_argument('--lines', type=int, default=40, help='Maximum log lines (1–200)')
    parser.add_argument('--serve', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.serve:
        serve(args.target, args.port)
        return 0
    if args.operation in ('status', 'logs', 'probe'):
        try:
            observed, receipt = state()
            if args.operation == 'probe':
                if observed['ownership'] != 'owned' or not args.probe_file:
                    raise RuntimeError('An owned preview and private probe are required')
                capability = observed.get('capabilities', {}).get('source_evidence')
                outcome = probe(receipt, args.probe_file) if capability == 'installed' else 'missing-installation'
                observed = {'preview_id': receipt['preview_id'], 'source_evidence': outcome}
            if args.operation == 'logs':
                if not 1 <= args.lines <= 200 or not receipt or not receipt.get('preview_id'):
                    raise RuntimeError('No identified log or invalid bound')
                identity = receipt['preview_id']
                if not re.fullmatch('[0-9a-f]{32}', identity):
                    raise RuntimeError('Invalid log identity')
                path = RUNTIME / 'runs' / identity / 'server.log'
                with path.open('rb') as stream:
                    size = path.stat().st_size
                    stream.seek(max(0, size - 65536))
                    lines = stream.read(65536).decode(errors='replace').splitlines()
                observed = {'preview_id': identity, 'lines': [redact(line) for line in lines[-args.lines:]],
                            'truncated': size > 65536 or len(lines) > args.lines}
            print(json.dumps(observed))
            return 2 if observed.get('ownership') == 'conflict' else 0
        except (RuntimeError, OSError, ValueError, KeyError, subprocess.SubprocessError):
            print(json.dumps({'status': 'blocked', 'reason': 'Preview identity or log unavailable'}))
            return 2
    RUNTIME.mkdir(parents=True, exist_ok=True, mode=0o700)
    started = time.monotonic()
    with (RUNTIME / 'lock').open('w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        try:
            observed, receipt = state()
            if args.operation != 'status':
                if observed['ownership'] == 'conflict':
                    raise RuntimeError('Conflicting or stale process identity; refusing lifecycle mutation')
                if receipt and ((args.port is not None and args.port != receipt['port']) or (args.target and args.target != receipt['target'])):
                    raise RuntimeError('Recorded origin/target differs; refusing silent substitution')
                port = receipt['port'] if receipt else args.port or 4340
                target = receipt['target'] if receipt else args.target or 'app.backend.main:app'
                config = args.config or (receipt.get('config_path') if receipt else None)
                if args.operation in ('start', 'restart'):
                    identity = configuration_identity(target, port, config)
                    # Validate the new plan before stopping the old owned process.
                if args.operation in ('restart', 'stop') and observed['ownership'] == 'owned':
                    stop(receipt)
                if args.operation in ('start', 'restart') and not (args.operation == 'start' and observed['ownership'] == 'owned'):
                    start(receipt['port'] if receipt else args.port or 4340,
                          target, args.timeout, config)
                observed, receipt = state()
            observed['seconds'] = round(time.monotonic() - started, 3)
            print(json.dumps(observed))
            return 2 if observed['ownership'] == 'conflict' else 0
        except (RuntimeError, OSError, ValueError, KeyError, subprocess.SubprocessError):
            print(json.dumps({'status': 'blocked', 'reason': 'Preview ownership, origin or startup check failed; inspect configuration and local server log', 'logs': str(latest_log())}))
            return 2


if __name__ == '__main__':
    raise SystemExit(main())
