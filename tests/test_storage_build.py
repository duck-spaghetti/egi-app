"""Check reproducible Storage packaging without changing package contents."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

SPEC = importlib.util.spec_from_file_location('storage_wheel_builder',
    Path(__file__).resolve().parents[1] / 'checks/build_storage_wheel.py')
BUILDER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(BUILDER)


class StorageWheelTests(unittest.TestCase):
    """Make equivalent wheels independent of compression and ZIP metadata."""

    def test_compression_metadata_and_order_preserve_exact_members(self):
        """Different ZIP writers yield identical archives without altering code or RECORD."""
        members = {'egi_archive/__init__.py': b'"""Synthetic package."""\n' * 40,
                   'egi_importer-0.6.0.dist-info/RECORD': b'unchanged synthetic record\n'}
        with tempfile.TemporaryDirectory(prefix='egi-storage-wheel-test-') as name:
            first, second = Path(name) / 'one.whl', Path(name) / 'two.whl'
            for path, method, order, system in [(first, zipfile.ZIP_DEFLATED, list(members), 0),
                                                (second, zipfile.ZIP_STORED, list(reversed(members)), 3)]:
                with zipfile.ZipFile(path, 'w') as archive:
                    for entry in order:
                        info = zipfile.ZipInfo(entry, date_time=(2025 + system // 3, 1, 1, 0, 0, 0))
                        info.create_system = system
                        info.external_attr = (0o100600 + system) << 16
                        info.compress_type = method
                        archive.writestr(info, members[entry])
            self.assertNotEqual(first.read_bytes(), second.read_bytes())
            for path in (first, second):
                BUILDER.canonical_wheel(path, '1797792283')
                with zipfile.ZipFile(path) as archive:
                    self.assertEqual({entry: archive.read(entry) for entry in archive.namelist()}, members)
                    self.assertEqual({info.compress_type for info in archive.infolist()}, {zipfile.ZIP_STORED})
            self.assertEqual(first.read_bytes(), second.read_bytes())
            before = first.read_bytes()
            BUILDER.canonical_wheel(first, '1797792283')
            self.assertEqual(first.read_bytes(), before)

    def test_build_tool_drift_is_rejected(self):
        """An alternate wheel backend must fail before producing another artifact identity."""
        expected = {'setuptools': '75.1.0', 'wheel': '0.43.0'}
        for selected, valid in [('0.43.0', True), ('0.48.0', False)]:
            with self.subTest(wheel=selected), patch.object(BUILDER.metadata, 'version',
                    side_effect=lambda name: selected if name == 'wheel' else '75.1.0'):
                if valid:
                    BUILDER.require_build_tools(expected)
                else:
                    with self.assertRaisesRegex(ValueError, 'version mismatch: wheel'):
                        BUILDER.require_build_tools(expected)
