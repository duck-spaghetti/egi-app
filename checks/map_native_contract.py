"""Verify the Map HTTP contract using a disposable copy of a selected database provider."""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def git(root, *args):
    """Read local Git objects without modifying provider checkouts."""
    env = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
    return subprocess.check_output(['git', '-C', str(root), *args], env=env, stderr=subprocess.PIPE)


def main():
    """Run the existing native test against an isolated socket-only database."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--database', type=Path, required=True, help='Explicit clean provider checkout')
    parser.add_argument('--tools-repository', type=Path, default=Path(__file__).resolve().parents[1])
    args = parser.parse_args()
    app = Path(__file__).resolve().parents[1]
    try:
        if git(args.database, 'status', '--porcelain').strip():
            raise ValueError('Database provider has uncommitted changes')
        import json
        policy = json.loads((args.database / '.checks/tool-source.json').read_text())
        revision = policy['revision']
        git(args.tools_repository, 'cat-file', '-e', revision + '^{commit}')
        with tempfile.TemporaryDirectory(prefix='egi-map-contract-') as temporary:
            root = Path(temporary)
            tools, database = root / 'tools', root / 'database'
            tools.mkdir(); database.mkdir()
            subprocess.run(['git', 'init', '-q', str(tools)], check=True)
            objects = git(args.tools_repository, 'rev-parse', '--path-format=absolute', '--git-path', 'objects').decode().strip()
            (tools / '.git/objects/info/alternates').write_text(objects + '\n')
            for destination, archive in ((tools, git(args.tools_repository, 'archive', revision, 'scripts')),
                                         (database, git(args.database, 'archive', 'HEAD'))):
                subprocess.run(['tar', '-x', '-C', str(destination)], input=archive, check=True)
            env = dict(os.environ, EGI_DEVTOOLS_SOURCE=str(tools), EGI_APP_SOURCE=str(app),
                       EGI_MAP_FIELD_EVIDENCE_NATIVE='1', PYTHONDONTWRITEBYTECODE='1')
            return subprocess.run([sys.executable, '-B', '-m', 'unittest', 'discover', '-s', 'tests',
                '-p', 'test_map_field_evidence_native.py', '-v'], cwd=database, env=env).returncode
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        print('Native prerequisite unavailable: ' + type(error).__name__, file=sys.stderr)
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
