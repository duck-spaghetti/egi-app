"""Bound ephemeral Map projections to one verified session and immutable snapshot.

Only serialized allowlisted rows/metadata are retained. The gateway supplies real
B101/snapshot checks before every operation; this module owns no database policy.
"""
from collections import OrderedDict
from datetime import datetime, timezone
import json
import secrets
from threading import Event, RLock, Thread
import time

from .library import LibraryFailure


def encoded(value):
    """Use the same compact UTF-8 bytes for accounting and transport."""
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode()


class MapProjections:
    """Own one active build and at most two ready projections within32MiB/300s."""

    def __init__(self, *, maximum_bytes=32*1024*1024, ttl=300, clock=time.monotonic):
        """Allow deterministic clocks/small budgets in tests without global state."""
        self.maximum_bytes, self.ttl, self.clock = maximum_bytes, ttl, clock
        self.entries = OrderedDict()
        self.lock = RLock()
        self.closed = False
        self.workers = set()

    def _remove(self, key):
        """Release bytes and cancel the exact owned build/cursor if still running."""
        job = self.entries.pop(key, None)
        if job is not None:
            job['cancelled'].set()
            callback = job.get('cancel')
            if callback is not None:
                try:
                    callback()
                except Exception:
                    # A completed RR may already have closed its connection.
                    # The cancellation event, SQL timeout and close/join remain authoritative.
                    pass
        return job

    def _prune(self):
        """Expire entries without extending their lifetime on reads/cache hits."""
        for key, job in list(self.entries.items()):
            if job['expires'] <= self.clock():
                self._remove(key)

    def _reserve(self, job, size):
        """Evict old completed bytes before admission; never truncate a projection."""
        for key, other in list(self.entries.items()):
            if sum(v['bytes'] for v in self.entries.values()) + size <= self.maximum_bytes:
                break
            if other is not job and other['state'] != 'building':
                self._remove(key)
        if size < 0 or sum(v['bytes'] for v in self.entries.values()) + size > self.maximum_bytes:
            raise LibraryFailure(413, 'map_projection_too_large')
        job['bytes'] += size

    def _lease(self, job):
        """Bound and account an independent consumer of this shared read job."""
        if len(job['leases']) >= 128:
            raise LibraryFailure(503, 'map_projection_busy')
        lease = secrets.token_urlsafe(32)
        self._reserve(job, len(lease)+1)
        job['leases'].add(lease)
        return lease

    def prepare(self, scope, snapshot, language, builder):
        """Reuse only the exact scope/snapshot; run a single cancellable RR build."""
        identity = json.dumps([scope, snapshot, language], sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()
        with self.lock:
            if self.closed:
                raise LibraryFailure(503, 'map_projection_unavailable')
            self._prune()
            for key, job in list(self.entries.items()):
                if job['identity'] == identity:
                    if job['state'] != 'error':
                        return self._status(job, True, self._lease(job))
                    self._remove(key)
                    continue
                if job['scope'] == scope and job['snapshot']['context_key'] == snapshot['context_key'] and job['snapshot'] != snapshot:
                    self._remove(key)
            if any(job['state'] == 'building' for job in self.entries.values()) or self.workers:
                raise LibraryFailure(503, 'map_projection_busy')
            key = secrets.token_urlsafe(32)
            now = self.clock()
            job = dict(job_id=key, identity=identity, scope=scope, snapshot=dict(snapshot), language=language,
                       state='building', bytes=0, loaded=0, total=None, blocks=[], metadata=None, leases=set(),
                       pending=[], cancelled=Event(), expires=now+self.ttl,
                       build_started_at=datetime.now(timezone.utc).isoformat(), ready_at=None,
                       expires_at=datetime.fromtimestamp(time.time()+self.ttl, timezone.utc).isoformat())
            self.entries[key] = job
            lease = self._lease(job)
            worker = Thread(target=self._build, args=(job, builder), name='egi-map-projection', daemon=True)
            self.workers.add(worker)
            worker.start()
            return self._status(job, False, lease)

    def _build(self, job, builder):
        """Retain bytes once; callbacks never publish a partially successful result."""
        def check():
            """Stop cancelled/expired builders between rows and before adoption."""
            if job['cancelled'].is_set() or self.closed or self.clock() >= job['expires']:
                raise LibraryFailure(409, 'map_projection_expired')

        def register_cancel(callback):
            """Let explicit cancellation interrupt the worker's actual SQL query."""
            with self.lock:
                check()
                job['cancel'] = callback

        def begin(metadata):
            """Account the immutable header before accepting any row bytes."""
            data = encoded(metadata)
            with self.lock:
                check()
                if job['metadata'] is not None or not isinstance(metadata.get('total'), int) or metadata['total'] < 0:
                    raise LibraryFailure(503, 'map_projection_unavailable')
                self._reserve(job, len(data))
                job['metadata'] = data
                job['total'] = metadata['total']

        def emit(row):
            """Bound each50-row block and all admitted serialized bytes."""
            data = encoded(row)
            with self.lock:
                check()
                if job['total'] is None or job['loaded'] >= job['total']:
                    raise LibraryFailure(503, 'map_projection_unavailable')
                if 2+sum(map(len, job['pending']))+len(job['pending'])+len(data) > 512*1024:
                    raise LibraryFailure(413, 'page_too_large')
                self._reserve(job, len(data)+1+(2 if not job['pending'] else 0))
                job['pending'].append(data)
                job['loaded'] += 1
                if len(job['pending']) == 50:
                    job['blocks'].append(b','.join(job['pending']))
                    job['pending'].clear()

        try:
            final = builder(begin, emit, check, register_cancel)
            with self.lock:
                check()
                if job['metadata'] is None or job['loaded'] != job['total']:
                    raise LibraryFailure(503, 'map_projection_unavailable')
                if final is not None:
                    if final.get('total') != job['total']:
                        raise LibraryFailure(503, 'map_projection_unavailable')
                    data = encoded(final)
                    change = len(data)-len(job['metadata'])
                    if change > 0:
                        self._reserve(job, change)
                    else:
                        job['bytes'] += change
                    job['metadata'] = data
                if job['pending']:
                    job['blocks'].append(b','.join(job['pending']))
                    job['pending'].clear()
                ready = [key for key, other in self.entries.items() if other is not job and other['state'] == 'ready']
                while len(ready) >= 2:
                    self._remove(ready.pop(0))
                job['state'] = 'ready'
                job['ready_at'] = datetime.now(timezone.utc).isoformat()
        except Exception as error:
            with self.lock:
                job['blocks'].clear()
                job['pending'].clear()
                job['metadata'] = None
                job['bytes'] = sum(len(lease)+1 for lease in job['leases'])
                job['state'] = 'error'
                # Retain no exception/traceback: it may own the entire private build.
                allowed = {'session_invalid': 401, 'permission_denied': 403, 'context_not_found': 404,
                           'catalogue_changed': 409, 'map_projection_expired': 409, 'page_too_large': 413,
                           'map_projection_too_large': 413, 'invalid_request': 422,
                           'context_unavailable': 503, 'map_projection_unavailable': 503}
                code = error.code if isinstance(error, LibraryFailure) and error.code in allowed else 'map_projection_unavailable'
                job['failure'] = (allowed[code], code)
                failures = [key for key, other in self.entries.items() if other['state'] == 'error']
                while len(failures) > 2:
                    self._remove(failures.pop(0))
        finally:
            from threading import current_thread
            with self.lock:
                job.pop('cancel', None)
                self.workers.discard(current_thread())

    def _status(self, job, reused=False, lease=None):
        """Expose truthful build/cache evidence without session or private raw bytes."""
        if job['state'] == 'error':
            raise LibraryFailure(*job['failure']) from None
        return {**({'lease_id': lease} if lease is not None else {}), **job['snapshot'], 'projection_schema_version': 1, 'job_id': job['job_id'],
                'state': job['state'], 'loaded': job['loaded'], 'total': job['total'],
                'cache_reused': reused, 'build_started_at': job['build_started_at'],
                'ready_at': job['ready_at'], 'expires_at': job['expires_at']}

    def lookup(self, key, scope):
        """Check opaque job ownership before any gateway revalidation or metadata."""
        with self.lock:
            self._prune()
            job = self.entries.get(key)
            if job is None:
                raise LibraryFailure(409, 'map_projection_expired')
            if job['scope'] != scope:
                raise LibraryFailure(403, 'permission_denied')
            return dict(job['snapshot'])

    def status(self, key, scope):
        """Return progress only after the gateway verified current ACL/revisions."""
        with self.lock:
            self.lookup(key, scope)
            return self._status(self.entries[key])

    def chunk(self, key, scope, offset=0, limit=50):
        """Serve serialized complete blocks only after authoritative revalidation."""
        if type(offset) is not int or offset < 0 or offset % 50 or type(limit) is not int or limit not in (50, 100, 150, 200):
            raise LibraryFailure(422, 'invalid_request')
        with self.lock:
            self.lookup(key, scope)
            job = self.entries[key]
            self._status(job)
            if job['state'] != 'ready':
                raise LibraryFailure(409, 'map_projection_not_ready')
            rows = b','.join(job['blocks'][offset//50:(offset+limit)//50])
            header = json.loads(job['metadata'])
            coverage = dict(offset=offset, limit=limit, total=job['total'], returned=min(limit, max(0, job['total']-offset)),
                            next_offset=offset+limit if offset+limit < job['total'] else None, complete=offset+limit >= job['total'])
            envelope = {**job['snapshot'], **header, 'projection_schema_version': 1, 'job_id': key, 'coverage': coverage}
            # Header and brackets are included in the existing payload guard.
            result = encoded(envelope)[:-1] + b',"items":[' + rows + b']}'
            if len(result) > 512*1024*(limit//50):
                raise LibraryFailure(413, 'page_too_large')
            return result

    def cancel(self, key, scope, lease):
        """Release only this consumer; another tab can finish its shared build."""
        with self.lock:
            self.lookup(key, scope)
            job = self.entries[key]
            if lease not in job['leases']:
                raise LibraryFailure(403, 'permission_denied')
            job['leases'].remove(lease)
            job['bytes'] -= len(lease)+1
            if not job['leases'] and job['state'] != 'ready':
                self._remove(key)

    def invalidate(self, key, scope):
        """Drop all consumers after an authoritative ACL/revision refusal."""
        with self.lock:
            self.lookup(key, scope)
            self._remove(key)

    def close(self):
        """Cancel owned builds and release every byte at application shutdown."""
        with self.lock:
            self.closed = True
            for key in list(self.entries):
                self._remove(key)
            workers = list(self.workers)
        for worker in workers:
            worker.join(timeout=12)
        if any(worker.is_alive() for worker in workers):
            raise RuntimeError('Map projection worker did not close')

    def expire(self):
        """Release expired serialized bytes even when no new request arrives."""
        with self.lock:
            self._prune()
