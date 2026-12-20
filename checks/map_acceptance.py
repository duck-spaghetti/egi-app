"""Run required synthetic Map journeys without adopting an existing listener."""
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys


def main():
    """Return blocked for missing tools; preserve Playwright failures."""
    root = Path(__file__).resolve().parents[1]
    node = shutil.which('node')
    cli = root / 'node_modules/@playwright/test/cli.js'
    if not cli.is_file() and os.environ.get('EGI_PLAYWRIGHT_CLI'):
        cli = Path(os.environ['EGI_PLAYWRIGHT_CLI'])
    if not node or not cli.is_file():
        print('Required Node/Playwright unavailable')
        return 2
    env = dict(os.environ, EGI_CHECK_PYTHON=sys.executable, EGI_MAP_OWNED_FIXTURE="1")
    if 'EGI_MAP_TEST_PORT' not in env:
        with socket.socket() as reservation:
            reservation.bind(('127.0.0.1', 0))
            env['EGI_MAP_TEST_PORT'] = str(reservation.getsockname()[1])
    return subprocess.run([node, str(cli), 'test', '--config', 'checks/map-acceptance.playwright.cjs'],
                          cwd=root, env=env).returncode


if __name__ == '__main__':
    raise SystemExit(main())
