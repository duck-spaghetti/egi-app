"""Exercise the ANNCSU adapter against the actual isolated restricted catalogue."""
import asyncio
import os
from pathlib import Path
import subprocess
import time
import unittest

from app.backend.address_catalog import AddressCatalog
from app.backend.geocoding import Geocoder
from app.backend.geocoding.anncsu import Anncsu
from tests.native import Cluster


@unittest.skipUnless(os.environ.get('EGI_DATABASE_REPO'), 'select the isolated database provider explicitly')
class AnncsuNativeTests(unittest.TestCase):
    """Use owned sockets and synthetic source records; never an ambient catalogue DSN."""

    @classmethod
    def setUpClass(cls):
        """Deploy the selected provider and activate a source-shaped test catalogue."""
        database = Path(os.environ.get('EGI_ANNCSU_DATABASE_REPO') or os.environ['EGI_DATABASE_REPO']).resolve()
        head = subprocess.check_output(['git', '-C', str(database), 'rev-parse', 'HEAD'], text=True).strip()
        if head != 'bc5714f29537ad7a837158aba7a5a0b80ea46f6a':
            raise RuntimeError('select the approved composed geographic database provider')
        cls.cluster = Cluster(int(os.environ.get('EGI_GEO_NATIVE_PORT', '55114')), 'egi_lane_a_anncsu_adapter',
                              repository=database)
        cls.addClassCleanup(cls.cluster.close)
        fixture = cls.cluster.base / 'anncsu-adapter-fixture.sql'
        fixture.write_text('\\ir ' + str(database / 'tests/contract/catalogue-fixture.sql') + '\n'
            "SELECT address_catalog.activate(pg_temp.catalogue_fixture('2026-12-01'));\n"
            'CREATE ROLE egi_anncsu_geo LOGIN IN ROLE egi_catalog_reader;\n')
        cls.cluster.file(fixture)
        cls.catalogue = AddressCatalog(cls.cluster.dsn('egi_anncsu_geo'))

    def search(self, line1, approximate=False):
        """Run an intentional local lookup with explicit territory and approximation policy."""
        address = Geocoder(None).normalize({'line1': line1, 'city': 'Roma', 'country': 'IT'})
        return asyncio.run(Anncsu(self.catalogue, allow_approximate_coordinates=approximate).search(
            address, time.monotonic() + 10, 'isolated-editorial-session'))

    def test_native_source_axes_and_suffix_identity(self):
        """A catalogued suffix retains source CRS; a different suffix inherits no point."""
        found = self.search('VIA OSTIENSE 12/A')
        self.assertEqual(len(found.candidates), 1)
        point = found.candidates[0]
        self.assertEqual(point.catalogue_evidence['point']['crs'], 'EPSG:6706')
        self.assertEqual(point.catalogue_evidence['map_point']['crs'], 'EPSG:4326')
        self.assertTrue(11.9 < point.longitude < 13 and 41.5 < point.latitude < 42.3)
        self.assertEqual(point.catalogue_evidence['point_kind'], 'source_civic')
        self.assertEqual(self.search('VIA OSTIENSE 12/G').candidates, ())

    def test_native_estimates_and_missing_coordinates(self):
        """Only an explicit opt-in permits interpolation or a representative street point."""
        self.assertEqual(self.search('VIA OSTIENSE 3').candidates, ())
        found = self.search('VIA OSTIENSE 3', True)
        self.assertEqual(len(found.candidates), 1)
        self.assertEqual(found.candidates[0].precision, 'civic_estimate')
        self.assertEqual(found.candidates[0].catalogue_evidence['point_kind'], 'interpolated_civic')
        self.assertEqual(self.search('VIA OSTIENSE 97').candidates, ())
        street = self.search('VIA OSTIENSE', True)
        self.assertTrue(street.candidates)
        self.assertTrue(all(point.precision == 'street' for point in street.candidates))
        self.cluster.sql("DO $$ BEGIN IF EXISTS(SELECT FROM editorial.civic_positions) THEN RAISE EXCEPTION 'lookup must not verify civic'; END IF; END $$")
