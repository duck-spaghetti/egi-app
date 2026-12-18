"""Bind B121 ephemeral projections to real B101/RR catalogue authorization.

Each prepare/status/chunk/cancel rechecks current capabilities, epoch and the full
catalogue/geographic snapshot. Builds retain only thin serialized allowlist rows.
"""
import hashlib
import json
from uuid import UUID

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse, Response
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from .catalogue_reads import CatalogueReads
from .catalogue_routes import CatalogueRoute, SNAPSHOT
from .library import LibraryFailure
from .map_projections import MapProjections


class MapProjectionGateway:
    """Keep policy in existing scoped SQL readers, not in the in-memory cache."""

    def __init__(self, sessions, default_preparation, cache):
        """Own no connections outside the supplied verified transaction factory."""
        self.sessions, self.default_preparation, self.cache = sessions, default_preparation, cache

    def reader(self, request, intent=False):
        """Protected preparation/cancel is read intent and requires no edit capability."""
        return CatalogueReads(self.sessions.transactions(request, purpose='catalogue', repeatable_read=True,
                              require_token=intent), self.default_preparation)

    def selection(self, request):
        """Require exact context and bounded snapshot headers; never infer a fallback."""
        key = request.headers.get('x-egi-local-catalogue')
        raw = request.headers.get(SNAPSHOT, '')
        if key is None or len(raw.encode()) > 16384:
            raise LibraryFailure(422, 'invalid_request')
        try:
            expected = json.loads(raw)
        except (ValueError, TypeError):
            raise LibraryFailure(422, 'invalid_request') from None
        if not isinstance(expected, dict):
            raise LibraryFailure(422, 'invalid_request')
        return key, expected

    def scope(self, request):
        """Bind both current actor/epoch/instance and this actual signed browser session."""
        return self.sessions.quota_scope(request) + ':' + self.sessions.digest(self.sessions.token(request))

    def validate(self, reader, key, expected, stored=None):
        """Recheck A094 and B data revisions in a fresh verified RR on every request."""
        def read(db):
            """The selected context grants read access before cached metadata is returned."""
            current = reader.snapshot(db, key)
            db.execute('SELECT editorial.catalogue_map_check(%s,%s,%s)', (*reader.resolve(key), Jsonb(expected)))
            if stored is not None:
                if stored['context_key'] != key:
                    raise LibraryFailure(403, 'permission_denied')
                db.execute('SELECT editorial.catalogue_map_check(%s,%s,%s)', (*reader.resolve(key), Jsonb(stored)))
            return current
        return reader.run(read)

    def builder(self, reader, key, snapshot, language):
        """Create one scoped RR build; no cursor/transaction survives the build itself."""
        def build(begin, emit, check, register_cancel):
            """Collect counts/vocabulary/identity evidence from the same streamed rows."""
            def read(db):
                """Read exact SQL thin rows with current session and geographic dependencies."""
                current = reader.snapshot(db, key)
                db.execute('SELECT editorial.catalogue_map_check(%s,%s,%s)', (*reader.resolve(key), Jsonb(snapshot)))
                mode, pid = reader.resolve(key)
                register_cancel(db.cancel)
                header = db.execute('SELECT editorial.catalogue_map_header(%s,%s,%s,%s)',
                                    (mode, pid, Jsonb(snapshot), language)).fetchone()[0]
                header['vocabulary'] = reader.vocabulary(mode, header['vocabulary'])
                begin(header)
                ids, markers, access = [], set(), {}
                with_point = proposals = proposed_services = 0
                with db.cursor(name='egi_private_map_projection') as cursor:
                    cursor.execute('SELECT v FROM editorial.catalogue_map_rows(%s,%s,%s,%s) v',
                                   (mode, pid, Jsonb(snapshot), language))
                    for (row,) in cursor:
                        check()
                        ids.append(str(UUID(row['id'])))
                        pointed = False
                        for site in row['sites']:
                            if site['geometry'] is not None:
                                pointed = True
                                markers.add((site['site_namespace'], site['site_id']))
                            if mode == 'trial':
                                for condition in site['filter_facts'].get('conditions', []):
                                    kind = condition.get('type')
                                    if kind:
                                        code = 'cm-condition/'+kind
                                        access[code] = {'code': code, 'axis': 'access', 'label': {
                                            'appointment': 'Su appuntamento', 'documents': 'Documenti richiesti'}.get(kind, kind)}
                        with_point += pointed
                        amount = row['active_proposals'] or 0
                        proposals += amount
                        proposed_services += amount > 0
                        emit(row)
                if len(ids) != header['total'] or len(set(ids)) != len(ids):
                    raise LibraryFailure(409, 'catalogue_changed')
                if mode == 'trial':
                    header['vocabulary']['access'] = reader.vocabulary(mode, {'access': [access[key] for key in sorted(access)]})['access']
                header['result_counts'] = dict(services_total=len(ids), services_filtered=len(ids), services_with_point=with_point,
                    services_without_point=len(ids)-with_point, markers=len(markers), active_proposals=proposals,
                    services_with_active_proposals=proposed_services, ready_for_publication=None, blocked_for_publication=None)
                header['row_order_sha256'] = hashlib.sha256('\n'.join(ids).encode()).hexdigest()
                header['row_ids_sha256'] = hashlib.sha256('\n'.join(sorted(ids)).encode()).hexdigest()
                return header
            return reader.run(read)
        return build

    def prepare(self, request, language):
        """Authorize before cache admission; a hit is explicit normal response metadata."""
        reader = self.reader(request, True)
        key, expected = self.selection(request)
        snapshot = self.validate(reader, key, expected)
        scope = self.scope(request)
        return self.cache.prepare(scope, snapshot, language, self.builder(reader, key, snapshot, language))

    def access(self, request, job_id, *, intent=False):
        """Verify ownership then current authorization before status, bytes or cancellation."""
        reader = self.reader(request, intent)
        key, expected = self.selection(request)
        scope = self.scope(request)
        stored = self.cache.lookup(job_id, scope)
        try:
            self.validate(reader, key, expected, stored)
        except LibraryFailure:
            self.cache.invalidate(job_id, scope)
            raise
        return scope


def mount_map_projections(application, sessions, default_preparation):
    """Install the explicitly opted-in B121 transport and application-owned cache."""
    cache = MapProjections()
    gateway = MapProjectionGateway(sessions, default_preparation, cache)
    application.state.map_projections = cache
    router = APIRouter(route_class=CatalogueRoute)
    headers = {'Cache-Control': 'no-store', 'Vary': 'Cookie, X-EGI-Local-Catalogue'}

    @router.post('/api/community/map-projections')
    async def prepare(request: Request):
        """Start/reuse a protected read build with a closed small language-only body."""
        raw = bytearray()
        async for part in request.stream():
            if len(raw)+len(part) > 1024:
                raise LibraryFailure(413, 'request_too_large')
            raw.extend(part)
        try:
            body = json.loads(raw)
        except (ValueError, TypeError):
            raise LibraryFailure(422, 'invalid_request') from None
        if not isinstance(body, dict) or set(body) != {'language'} or not isinstance(body['language'], str):
            raise LibraryFailure(422, 'invalid_request')
        import re
        if re.fullmatch(r'[a-z]{2}(-[A-Z]{2})?', body['language']) is None:
            raise LibraryFailure(422, 'invalid_request')
        value = await run_in_threadpool(gateway.prepare, request, body['language'])
        return JSONResponse(value, status_code=200 if value['state'] == 'ready' else 202, headers=headers)

    @router.get('/api/community/map-projections/{job_id}')
    def status(request: Request, job_id: str):
        """Return only actual progress after current ACL/epoch/A094 revision checks."""
        scope = gateway.access(request, job_id)
        return JSONResponse(cache.status(job_id, scope), headers=headers)

    @router.get('/api/community/map-projections/{job_id}/chunks')
    def chunk(request: Request, job_id: str, offset: int = Query(0, ge=0), limit: int = Query(50, ge=50, le=200)):
        """Serve bounded complete blocks; no first page is adopted as a full catalogue."""
        scope = gateway.access(request, job_id)
        return Response(cache.chunk(job_id, scope, offset, limit), media_type='application/json', headers=headers)

    @router.delete('/api/community/map-projections/{job_id}')
    def cancel(request: Request, job_id: str):
        """Cancel this protected read job without touching any editorial state."""
        scope = gateway.access(request, job_id, intent=True)
        lease = request.headers.get('x-egi-map-lease')
        if not isinstance(lease, str) or len(lease) != 43:
            raise LibraryFailure(422, 'invalid_request')
        cache.cancel(job_id, scope, lease)
        return JSONResponse({'cancelled': True}, headers=headers)

    application.include_router(router)
    return gateway
