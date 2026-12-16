"""Resolve one immutable release identity or a clearly identified source build.

Artifact metadata is validated without consulting Git. Source development inspects
only its own checkout, once per process; web requests reuse the cached identity.
This module never calculates release increments, writes files or creates Git refs.
"""
from dataclasses import dataclass
from functools import lru_cache
import json
import os
from pathlib import Path
import re
import subprocess

BASE_VERSION = '0.2.0'
FORMAT = 'egi-app-release/1'
SEMVER = re.compile(r'(?P<base>(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))(?:-rc\.(?P<rc>[1-9][0-9]*))?')
REVISION = re.compile(r'[0-9a-f]{40}')


@dataclass(frozen=True)
class Release:
    """Keep the software identity distinct from data and preparation revisions."""
    version: str
    python_version: str
    channel: str
    revision: str
    dirty: bool = False

    @property
    def label(self) -> str:
        """Identify source builds explicitly instead of presenting them as stable."""
        return f'{self.python_version} · sviluppo' if self.channel == 'development' else self.version


def python_version(version: str) -> str:
    """Normalize only the selected stable/rc SemVer policy to Python metadata."""
    match = SEMVER.fullmatch(version)
    if match is None:
        raise ValueError('Invalid application release version')
    return match['base'] + (f'rc{match["rc"]}' if match['rc'] else '')


def unique_fields(pairs: list[tuple[str, object]]) -> dict:
    """Reject duplicate fields in the small packaged metadata document."""
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('Duplicate release metadata field')
    return result


def artifact_release(path: Path) -> Release:
    """Reject absent, malformed or contradictory artifact metadata without fallback."""
    try:
        if path.stat().st_size > 8192:
            raise ValueError('oversized')
        data = json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique_fields)
        required = {'format', 'version', 'python_version', 'channel', 'revision'}
        if not isinstance(data, dict) or set(data) != required | ({'dirty'} if data.get('channel') == 'development' else set()):
            raise ValueError('shape')
        version, revision = data['version'], data['revision']
        if not isinstance(version, str) or not isinstance(revision, str) or not REVISION.fullmatch(revision):
            raise ValueError('identity')
        if data['format'] != FORMAT:
            raise ValueError('format')
        if data['channel'] == 'development':
            if not isinstance(data['dirty'], bool):
                raise ValueError('development state')
            expected = development_release(revision, data['dirty'])
            if (version, data['python_version']) != (expected.version, expected.python_version):
                raise ValueError('development identity')
            return expected
        normalized = python_version(version)
        channel = 'rc' if '-rc.' in version else 'stable'
        if data['format'] != FORMAT or data['channel'] != channel or data['python_version'] != normalized:
            raise ValueError('contradictory identity')
        return Release(version, normalized, channel, revision)
    except (OSError, UnicodeError, ValueError, TypeError, KeyError) as error:
        raise RuntimeError('Invalid application release metadata') from error


def source_release(root: Path) -> Release:
    """Identify this checkout and dirty state without reading another repository."""
    if not (root / '.git').exists():
        raise RuntimeError('Application release metadata unavailable')
    environment = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
    environment['GIT_OPTIONAL_LOCKS'] = '0'
    try:
        revision = subprocess.run(['git', '-C', str(root), 'rev-parse', '--verify', 'HEAD'],
            check=True, capture_output=True, text=True, timeout=5, env=environment).stdout.strip()
        status = subprocess.run(['git', '-C', str(root), 'status', '--porcelain', '--untracked-files=normal'],
            check=True, capture_output=True, text=True, timeout=5, env=environment).stdout
        if not REVISION.fullmatch(revision):
            raise ValueError('revision')
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise RuntimeError('Application source identity unavailable') from error
    return development_release(revision, bool(status))


def development_release(revision: str, dirty: bool) -> Release:
    """Use the declared development representation without calculating a next release."""
    suffix = f'g{revision[:12]}' + ('.dirty' if dirty else '')
    return Release(f'{BASE_VERSION}-dev.0+{suffix}', f'{BASE_VERSION}.dev0+{suffix}',
                   'development', revision, dirty)


def resolve_release(root: Path) -> Release:
    """Prefer packaged metadata; source builds must not mask stale release files."""
    metadata = root / 'app' / '_release.json'
    if metadata.exists():
        release = artifact_release(metadata)
        if (root / '.git').exists():
            source = source_release(root)
            if source.dirty or source.revision != release.revision:
                raise RuntimeError('Application release metadata does not match the source checkout')
        return release
    return source_release(root)


@lru_cache(maxsize=1)
def current_release() -> Release:
    """Resolve at process startup; templates and API reuse the same immutable value."""
    return resolve_release(Path(__file__).resolve().parents[2])
