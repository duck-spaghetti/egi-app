"""Exercise the installed Geocoder in the existing pinned M4 native worker fixture.

The caller supplies a fresh owned M4 composition and the installed application
directory. Only the fixture copy is modified; original worktrees remain intact.
"""
import argparse
from pathlib import Path
import shutil
import subprocess
import sys


def main():
    """Add class assertions at the existing assigned-record fixture's real seam."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixture', type=Path)
    parser.add_argument('installed', type=Path)
    args = parser.parse_args()
    fixture, installed = args.fixture.resolve(), args.installed.resolve()
    source = installed / 'app/backend/geocoding'
    target = fixture / 'app/backend/geocoding'
    if not source.is_dir() or target.exists() or fixture == installed:
        raise SystemExit('Select a fresh M4 fixture and a separately installed Geocoder')
    shutil.copytree(source, target)
    path = fixture / 'tests/test_school_sync_native.py'
    text = path.read_text()
    anchor = '                for bad_key, expected in [(key[:-1]+["Via Estranea 13 Roma"],psycopg.errors.InvalidParameterValue),'
    if text.count(anchor) != 1:
        raise SystemExit('Pinned M4 native fixture changed; review its new seam')
    assertions = '''                import asyncio
                from app.backend.geocoding import Geocoder, AddressInput, ResolutionRequest
                from app.backend.geocoding.registry import AssignedRegistry
                class NoCalls:
                    """Fail if the assigned-record path reaches any provider."""
                    public = True
                    name = "must-not-call"
                    async def search(self, *args):
                        """Reject an unexpected external call in this native fixture."""
                        raise AssertionError("worker issued an external request")
                request = ResolutionRequest(AddressInput("Via Esempio 12", "Roma"))
                module = Geocoder(AssignedRegistry(c,*key), [NoCalls()], mode="sync")
                proposal = asyncio.run(module.resolve(request))
                self.assertEqual(proposal.assessment,"verified_registry")
                self.assertEqual(proposal.attempts,())
                with self.assertRaises(PermissionError), c.transaction():
                    asyncio.run(module.resolve(ResolutionRequest(AddressInput("Via Estranea 13","Roma"))))
                with self.assertRaises(psycopg.errors.InsufficientPrivilege), c.transaction():
                    asyncio.run(Geocoder(AssignedRegistry(c,uuid4(),*key[1:]),[NoCalls()],mode="sync").resolve(request))
                with self.assertRaises(psycopg.errors.InvalidParameterValue), c.transaction():
                    asyncio.run(Geocoder(AssignedRegistry(c,*key[:3],"Via Esempio 13 Roma"),[NoCalls()],mode="sync").resolve(
                        ResolutionRequest(AddressInput("Via Esempio 13","Roma"))))
                print("Geocoder worker: verified hit, zero provider calls, foreign row/address/literal denied")
'''
    path.write_text(text.replace(anchor, assertions + anchor))
    return subprocess.run([sys.executable, '-m', 'unittest', '-v',
        'tests.test_school_sync_native.SchoolSyncHttpTests.test_delivery'], cwd=fixture).returncode


if __name__ == '__main__':
    raise SystemExit(main())
