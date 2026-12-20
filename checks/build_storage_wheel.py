"""Build and verify the pinned Storage importer wheel from a clean Git archive."""
import argparse
from datetime import datetime, timezone
import hashlib
from importlib import metadata
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from devchecks.integration import provider



def canonical_wheel(path, epoch):
    """Keep package bytes while fixing ZIP metadata and avoiding host zlib variation."""
    stamp = datetime.fromtimestamp(int(epoch), timezone.utc).timetuple()[:6]
    result = io.BytesIO()
    with zipfile.ZipFile(path) as source, zipfile.ZipFile(result, 'w', compression=zipfile.ZIP_STORED) as target:
        for name in sorted(source.namelist()):
            info = zipfile.ZipInfo(name, date_time=stamp)
            info.create_system = 3
            info.external_attr = (0o40755 if name.endswith('/') else 0o100644) << 16
            target.writestr(info, source.read(name))
    path.write_bytes(result.getvalue())


def require_build_tools(expected):
    """Reject backend version drift before creating a differently identified wheel."""
    for name, version in expected.items():
        if metadata.version(name) != version:
            raise ValueError('Storage build tool version mismatch: ' + name + ' requires ' + version)

def main():
    """Use declared existing build tools and require the reproducible artifact digest."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--destination', type=Path, default=Path('.local/artifacts'))
    args = parser.parse_args()
    app = Path(__file__).resolve().parents[1]
    policy = json.loads((app / '.checks/storage-integration.json').read_text())
    require_build_tools(policy['wheel']['build_tools'])
    source = provider(app, policy['importer'])
    destination = args.destination.resolve()
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='egi-storage-build-') as name:
        staging = Path(name)
        content = subprocess.check_output(['git', '-C', str(source), 'archive', 'HEAD'])
        with tarfile.open(fileobj=io.BytesIO(content)) as archive:
            archive.extractall(staging, filter='data')
        subprocess.run([sys.executable, '-m', 'pip', 'wheel', '--no-deps', '--no-build-isolation',
                        '--wheel-dir', str(destination), str(staging)],
                       env=dict(os.environ, SOURCE_DATE_EPOCH=policy['wheel']['source_date_epoch']), check=True)
    wheel = destination / Path(policy['wheel']['path']).name
    canonical_wheel(wheel, policy['wheel']['source_date_epoch'])
    digest = hashlib.sha256(wheel.read_bytes()).hexdigest()
    if digest != policy['wheel']['sha256']:
        raise ValueError('Rebuilt Storage wheel digest mismatch: ' + digest)
    print(json.dumps({'wheel': str(wheel), 'sha256': digest, 'source': policy['importer']['revision']}))


if __name__ == '__main__':
    main()
