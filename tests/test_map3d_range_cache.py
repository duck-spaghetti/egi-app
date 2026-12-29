"""Shared cache behavior, without a network or a database."""
from concurrent.futures import ThreadPoolExecutor
from threading import Event
import unittest

from app.backend.api.map3d.range_cache import RangeCache


class RangeCacheTests(unittest.TestCase):
    """Cover correctness across objects, blocks, cache pressure and failed transfers."""

    def setUp(self):
        """Use deliberately small blocks and a partial final block."""
        self.data = bytes(range(37))
        self.cache = RangeCache(24, block_size=8)
        self.calls = []

    def fetch(self, key, span):
        """Record the exact origin read."""
        self.calls.append((key, span))
        return self.data if span is None else self.data[span[0]:span[1]+1]

    def read(self, span, key='a'):
        """Compare every returned range to its original bytes."""
        body, state = self.cache.read(key, 37, span, self.fetch)
        self.assertEqual(body, self.data if span is None else self.data[span[0]:span[1]+1])
        return state

    def test_overlap_tail_isolation_eviction(self):
        """Prove that nearby intervals share bytes, and eviction and filenames isolate them."""
        self.assertEqual(self.read((2, 9)), 'MISS')
        self.assertEqual(self.read((1, 15)), 'HIT')
        self.assertEqual(self.read((12, 16)), 'MISS')
        self.assertEqual(self.calls, [('a', (0, 15)), ('a', (16, 23))])
        self.assertEqual(self.read((1, 4), 'b'), 'MISS')
        self.assertEqual(self.read((1, 4)), 'MISS')
        self.assertEqual(self.read((30, 36)), 'MISS')
        self.assertEqual(self.calls[-1], ('a', (24, 36)))
        self.assertEqual(self.read((31, 33)), 'HIT')
        self.assertLessEqual(len(self.cache.ready), 3)
        self.assertEqual(self.read(None), 'BYPASS')
        self.assertEqual(self.read((1, 35)), 'BYPASS')

    def test_failures_are_not_cached(self):
        """A truncated read never poisons a later successful request."""
        with self.assertRaises(OSError):
            self.cache.read('a', 37, (1, 4), lambda *_: b'x')
        self.assertFalse(self.cache.pending)
        self.assertEqual(self.read((1, 4)), 'MISS')
        self.assertEqual(self.read((2, 5)), 'HIT')

    def test_parallel_read(self):
        """Wait for one shared GET while other keys can progress independently."""
        started, release = Event(), Event()

        def slow(key, span):
            """Block the initial read to exercise simultaneous requests."""
            started.set()
            if not release.wait(5):
                raise TimeoutError
            return self.fetch(key, span)

        with ThreadPoolExecutor(max_workers=8) as pool:
            first = pool.submit(self.cache.read, 'a', 37, (0, 3), slow)
            self.assertTrue(started.wait(5))
            others = [pool.submit(self.cache.read, 'a', 37, (1, 4), slow) for _ in range(6)]
            self.assertEqual(self.read((1, 3), 'b'), 'MISS')
            release.set()
            self.assertEqual(first.result(), (self.data[:4], 'MISS'))
            for result in others:
                self.assertEqual(result.result()[0], self.data[1:5])
        self.assertEqual(len(self.calls), 2)
