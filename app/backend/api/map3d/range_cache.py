"""Bounded in-process range cache for one pinned, read-only PMTiles source."""
from collections import OrderedDict
from concurrent.futures import Future
from threading import Lock


class RangeCache:
    """Coalesce adjacent misses and share inflight blocks across readers of one version."""

    def __init__(self, budget, block_size=32768):
        """Limit resident data by count of fixed-size blocks, including the final short one."""
        if type(budget) is not int or budget < 0 or block_size < 1:
            raise ValueError('invalid_cache_size')
        self.size = block_size
        self.limit = budget // block_size
        self.ready = OrderedDict()
        self.pending = {}
        self.lock = Lock()

    def clear(self):
        """Drop completed blocks when the owning application's requests have drained."""
        with self.lock:
            self.ready.clear()

    def read(self, key, total, span, fetch):
        """Serve the exact requested bytes. Large transfers do not evict working sets."""
        if span is None or not self.limit:
            return fetch(key, span), 'BYPASS'
        first, last = span
        start, stop = first // self.size, last // self.size + 1
        if stop - start > min(self.limit, 64):
            return fetch(key, span), 'BYPASS'
        parts, missing = [], []
        with self.lock:
            for index in range(start, stop):
                slot = key, index
                if slot in self.ready:
                    self.ready.move_to_end(slot)
                    parts.append(self.ready[slot])
                else:
                    if slot not in self.pending:
                        self.pending[slot] = Future()
                        missing.append(index)
                    parts.append(self.pending[slot])
        if missing:
            # Reserve all missing blocks before doing I/O. Never wait under the lock.
            left = missing[0] * self.size
            right = min(total, (missing[-1] + 1) * self.size) - 1
            try:
                data = fetch(key, (left, right))
                if len(data) != right - left + 1:
                    raise OSError('incomplete_range')
            except BaseException as exc:
                with self.lock:
                    for index in missing:
                        self.pending.pop((key, index)).set_exception(exc)
                raise
            with self.lock:
                for index in missing:
                    slot = key, index
                    offset = index * self.size - left
                    block = data[offset:offset + self.size]
                    self.ready[slot] = block
                    if len(self.ready) > self.limit:
                        self.ready.popitem(last=False)
                    self.pending.pop(slot).set_result(block)
        state = 'MISS' if missing else 'WAIT' if any(isinstance(p, Future) for p in parts) else 'HIT'
        body = b''.join(p.result() if isinstance(p, Future) else p for p in parts)
        offset = first - start * self.size
        return body[offset:offset + last - first + 1], state
