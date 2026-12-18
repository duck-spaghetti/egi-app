"""Exercise B121 byte/cache lifecycle independently of the SQL/B101 gateway."""
import json
from threading import Event
import time
import unittest

from app.backend.api.community.library import LibraryFailure
from app.backend.api.community.map_projections import MapProjections


class MapProjectionTests(unittest.TestCase):
    """Use explicit barriers instead of inferring cache/build state from timings."""

    def setUp(self):
        """Own a fresh cache and its worker shutdown for every test."""
        self.cache = MapProjections()
        self.addCleanup(self.cache.close)
        self.snapshot = {'context_key': 'trial/test', 'catalogue_revision': 'v1'}

    def build(self, count):
        """Return a deterministic allowlisted stand-in for the actual SQL builder."""
        def builder(begin, emit, check, cancel):
            """Generate every row once with no policy or transport mocks."""
            begin({'total': count, 'result_counts': {'services_total': count}})
            for i in range(count):
                check()
                emit({'id': str(i), 'name': 'caffè'})
        return builder

    def ready(self, cache, job):
        """Wait boundedly for an asynchronous worker and surface its real refusal."""
        end = time.monotonic() + 2
        while time.monotonic() < end:
            status = cache.status(job, 'scope')
            if status['state'] == 'ready':
                return status
            time.sleep(.001)
        self.fail('worker did not finish')

    def test_complete_blocks_and_exact_reuse(self):
        """No chunk is fabricated; exact scope/snapshot/language alone reuses it."""
        first = self.cache.prepare('scope', self.snapshot, 'it', self.build(123))
        self.assertFalse(first['cache_reused'])
        self.ready(self.cache, first['job_id'])
        same = self.cache.prepare('scope', self.snapshot, 'it', self.build(0))
        self.assertTrue(same['cache_reused'])
        self.assertEqual(first['job_id'], same['job_id'])
        blocks = [json.loads(self.cache.chunk(first['job_id'], 'scope', offset, 50)) for offset in (0, 50, 100)]
        self.assertEqual([row['id'] for block in blocks for row in block['items']], list(map(str, range(123))))
        self.assertEqual(blocks[-1]['coverage']['returned'], 23)
        self.assertTrue(blocks[-1]['coverage']['complete'])
        self.assertEqual(len(json.loads(self.cache.chunk(first['job_id'], 'scope', 0, 200))['items']), 123)
        with self.assertRaises(LibraryFailure) as error:
            self.cache.chunk(first['job_id'], 'foreign', 0, 50)
        self.assertEqual(error.exception.status, 403)

    def test_busy_cancel_and_no_partial_adoption(self):
        """Only one build exists; cancellation interrupts its registered SQL callback."""
        entered, release, cancelled = Event(), Event(), Event()
        def builder(begin, emit, check, cancel):
            """Pause after one actual row, so the partial-result guard is exercised."""
            cancel(lambda: (cancelled.set(), release.set()))
            begin({'total': 2})
            emit({'id': '1'})
            entered.set()
            release.wait(2)
            check()
        first = self.cache.prepare('scope', self.snapshot, 'it', builder)
        self.assertTrue(entered.wait(2))
        with self.assertRaises(LibraryFailure) as error:
            self.cache.chunk(first['job_id'], 'scope')
        self.assertEqual(error.exception.code, 'map_projection_not_ready')
        with self.assertRaises(LibraryFailure) as error:
            self.cache.prepare('foreign', self.snapshot, 'it', self.build(1))
        self.assertEqual(error.exception.code, 'map_projection_busy')
        self.cache.cancel(first['job_id'], 'scope', first['lease_id'])
        self.assertTrue(cancelled.wait(1))
        with self.assertRaises(LibraryFailure) as error:
            self.cache.status(first['job_id'], 'scope')
        self.assertEqual(error.exception.code, 'map_projection_expired')

    def test_expiry_and_two_ready_limit(self):
        """Hits never extend TTL; a third ready result evicts the oldest one."""
        now = [0]
        self.cache.close()
        self.cache = MapProjections(clock=lambda: now[0])
        self.addCleanup(self.cache.close)
        keys = []
        for n in range(3):
            job = self.cache.prepare('scope', {**self.snapshot, 'context_key': 'trial/'+str(n)}, 'it', self.build(0))
            keys.append(job['job_id'])
            self.ready(self.cache, job['job_id'])
        self.assertEqual(len(self.cache.entries), 2)
        with self.assertRaises(LibraryFailure):
            self.cache.lookup(keys[0], 'scope')
        now[0] = 300
        with self.assertRaises(LibraryFailure) as error:
            self.cache.lookup(keys[-1], 'scope')
        self.assertEqual(error.exception.code, 'map_projection_expired')
        self.assertEqual(len(self.cache.entries), 0)

    def test_byte_budget_and_failure_release(self):
        """Oversized jobs fail explicitly and release admitted rows/metadata bytes."""
        self.cache.close()
        self.cache = MapProjections(maximum_bytes=100)
        self.addCleanup(self.cache.close)
        job = self.cache.prepare('scope', self.snapshot, 'it', self.build(100))
        with self.assertRaises(LibraryFailure) as error:
            self.ready(self.cache, job['job_id'])
        self.assertEqual(error.exception.code, 'map_projection_too_large')
        failed = self.cache.entries[job['job_id']]
        self.assertLessEqual(failed['bytes'], 100)
        self.assertEqual(failed['blocks'], [])
        self.assertIsNone(failed['metadata'])

    def test_revision_invalidates_previous_ready(self):
        """A new snapshot cannot reuse or continue serving the earlier job."""
        first = self.cache.prepare('scope', self.snapshot, 'it', self.build(1))
        self.ready(self.cache, first['job_id'])
        second = self.cache.prepare('scope', {**self.snapshot, 'catalogue_revision': 'v2'}, 'it', self.build(2))
        self.ready(self.cache, second['job_id'])
        self.assertNotEqual(first['job_id'], second['job_id'])
        with self.assertRaises(LibraryFailure):
            self.cache.lookup(first['job_id'], 'scope')

    def test_explicit_recovery_after_failure_and_bounded_error_records(self):
        """Manual prepare retries transient errors; no traceback or automatic retry remains."""
        attempts = []
        def fail(begin, emit, check, cancel):
            """Represent an explicit safe gateway refusal after private allocation."""
            attempts.append(1)
            bytearray(2048)
            begin({'total': 1})
            raise LibraryFailure(503, 'map_projection_unavailable')
        first = self.cache.prepare('scope', self.snapshot, 'it', fail)
        with self.assertRaises(LibraryFailure):
            self.ready(self.cache, first['job_id'])
        self.assertEqual(len(attempts), 1)
        self.assertEqual(self.cache.entries[first['job_id']]['failure'], (503, 'map_projection_unavailable'))
        second = self.cache.prepare('scope', self.snapshot, 'it', self.build(1))
        self.ready(self.cache, second['job_id'])
        self.assertFalse(second['cache_reused'])
        self.assertNotEqual(first['job_id'], second['job_id'])
        for n in range(5):
            job = self.cache.prepare('scope', {**self.snapshot, 'context_key': 'error/'+str(n)}, 'it', fail)
            with self.assertRaises(LibraryFailure):
                self.ready(self.cache, job['job_id'])
        self.assertLessEqual(sum(job['state'] == 'error' for job in self.cache.entries.values()), 2)
        self.assertEqual(len(attempts), 6)
        with self.assertRaises(LibraryFailure) as error:
            self.cache.chunk(second['job_id'], 'scope', 0, 50.0)
        self.assertEqual(error.exception.status, 422)

    def test_two_tabs_share_build_but_one_cancel_does_not_cancel_other(self):
        """Independent read leases preserve the remaining tab and prevent partial reads."""
        entered, release, cancelled = Event(), Event(), Event()
        def builder(begin, emit, check, cancel):
            """Hold an actual shared build while one consumer leaves."""
            cancel(lambda: (cancelled.set(), release.set()))
            begin({'total': 1})
            entered.set()
            release.wait(2)
            check()
            emit({'id': 'shared'})
        first = self.cache.prepare('scope', self.snapshot, 'it', builder)
        self.assertTrue(entered.wait(2))
        second = self.cache.prepare('scope', self.snapshot, 'it', builder)
        self.assertEqual(first['job_id'], second['job_id'])
        self.assertNotEqual(first['lease_id'], second['lease_id'])
        self.cache.cancel(first['job_id'], 'scope', first['lease_id'])
        self.assertFalse(cancelled.is_set())
        with self.assertRaises(LibraryFailure) as error:
            self.cache.chunk(second['job_id'], 'scope')
        self.assertEqual(error.exception.code, 'map_projection_not_ready')
        release.set()
        self.ready(self.cache, second['job_id'])
        self.assertEqual(json.loads(self.cache.chunk(second['job_id'], 'scope'))['items'], [{'id': 'shared'}])
        self.cache.cancel(second['job_id'], 'scope', second['lease_id'])
        third = self.cache.prepare('scope', self.snapshot, 'it', self.build(0))
        self.assertTrue(third['cache_reused'])

    def test_second_language_never_interrupts_active_first_and_can_remain_ready(self):
        """Different language is busy during a build, then uses a separate ready slot."""
        entered, release, cancelled = Event(), Event(), Event()
        def builder(begin, emit, check, cancel):
            """Keep the first language in flight while testing admission."""
            cancel(lambda: (cancelled.set(), release.set()))
            begin({'total': 0})
            entered.set()
            release.wait(2)
            check()
        first = self.cache.prepare('scope', self.snapshot, 'it', builder)
        self.assertTrue(entered.wait(2))
        with self.assertRaises(LibraryFailure) as error:
            self.cache.prepare('scope', self.snapshot, 'en', self.build(0))
        self.assertEqual(error.exception.code, 'map_projection_busy')
        self.assertFalse(cancelled.is_set())
        self.assertIn(first['job_id'], self.cache.entries)
        release.set()
        self.ready(self.cache, first['job_id'])
        second = self.cache.prepare('scope', self.snapshot, 'en', self.build(0))
        self.ready(self.cache, second['job_id'])
        self.assertEqual(len(self.cache.entries), 2)
        reused = self.cache.prepare('scope', self.snapshot, 'it', self.build(100))
        self.assertTrue(reused['cache_reused'])
        self.assertEqual(reused['job_id'], first['job_id'])

    def test_application_lifespan_expires_idle_bytes_and_closes_cache(self):
        """The real app lifespan prunes without HTTP traffic and joins owned workers."""
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from fastapi.testclient import TestClient
        from app.backend.api.preview.subjects import StaticSubjectSource
        from app.backend.config import Configuration, profile
        from app.backend.main import create_app
        now = [0]
        self.cache.close()
        self.cache = MapProjections(clock=lambda: now[0])
        self.addCleanup(self.cache.close)
        with TemporaryDirectory() as root:
            app = create_app(Configuration(profile(), error_dir=Path(root)), {'source': StaticSubjectSource([])})
            app.state.map_projections = self.cache
            with TestClient(app):
                job = self.cache.prepare('scope', self.snapshot, 'it', self.build(1))
                self.ready(self.cache, job['job_id'])
                now[0] = 300
                end = time.monotonic()+3
                while self.cache.entries and time.monotonic()<end:
                    time.sleep(.01)
                self.assertEqual(len(self.cache.entries), 0)
            self.assertTrue(self.cache.closed)
            self.assertFalse(self.cache.workers)
