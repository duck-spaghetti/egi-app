"""Bind manual intake and the existing native worksheet to a verified library preparation.

Every database call uses the local-session transaction owner and one bounded SQL
entrypoint. Native editorial cookies, account creation and generic SQL are excluded.
"""
import base64
import csv
import hashlib
import json
from decimal import Decimal
from io import StringIO
from uuid import UUID, uuid4

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from ...config import ROOT
from ...presentation.catalog import Catalog
from .library import Library, LibraryFailure
from .preparations import LibraryRoute
from ..preparations.edition_files import FileProblem, MAX_FILE, index_file
from ..preparations.editions import upload_options
from ..preparations.http import Failure, unique_object, reject_constant
from ..preparations.worksheet import FIELDS, EXAMPLE, exact_json, exact_reply, original_records

FIELDS_MANUAL = ('name', 'category', 'organization', 'address', 'description', 'hours', 'access', 'contacts', 'source', 'original_text')


def manual_packet(fields):
    """Preserve literal input separately from the small, explicitly unverified native card."""
    if not isinstance(fields, dict) or set(fields) != set(FIELDS_MANUAL):
        raise LibraryFailure(422, 'invalid_request')
    if any(not isinstance(value, str) or len(value) > (16000 if key == 'original_text' else 4000)
           for key, value in fields.items()) or any(not fields[key].strip() for key in ('name', 'category', 'address')):
        raise LibraryFailure(422, 'invalid_request')
    service = {'name': fields['name'].strip()}
    if fields['description'].strip():
        service['description'] = fields['description'].strip()
    payload = {'schema_version': 1, 'target': {'kind': 'new'}, 'service': service,
        'location': {'kind': 'new', 'body': {'addresses': [{'component_id': str(uuid4()),
            'address_kind': 'physical', 'formatted': fields['address'].strip()}]}},
        'field_origins': {}, 'evidence': [], 'outcome': 'confirmed'}
    return payload


def router(sessions):
    """Mount only scoped pages and a closed set of native worksheet operations."""
    routes = APIRouter(route_class=LibraryRoute)
    text = Catalog(ROOT / 'translations').languages['it']['community']
    labels = {**text['field_labels'], 'organization_name': text['literal_org'],
              'category_label': text['literal_category'], 'address': text['field_labels']['formatted'],
              'course': text['worksheet_course']}
    api = '/api/community/preparazioni/{preparation}'
    page = '/community/preparazioni/{preparation}'

    def provider(request, pid, mutation=False):
        """Keep the chosen preparation immutable in the consuming transaction."""
        return Library(sessions.transactions(request, mutation=mutation, preparation_id=pid))

    def call(request, pid, action, body=None, key=None, original=None, manifest=None, indexes=None, mutation=False):
        """Translate native failures through the existing content-free library boundary."""
        return provider(request, pid, mutation).run(lambda db: json.loads(db.execute(
            'SELECT editorial.library_intake(%s,%s,%s::jsonb,%s,%s,%s::jsonb,%s::jsonb)::text',
            (pid, action, exact_json(body or {}), key, original,
             exact_json(manifest) if manifest is not None else None,
             exact_json(indexes) if indexes is not None else None)).fetchone()[0], parse_float=Decimal))

    async def data(request, required):
        """Bound and close JSON input without returning parser diagnostics or private values."""
        try:
            raw = await bounded(request, 300000)
            value = json.loads(raw, parse_float=Decimal, object_pairs_hook=unique_object, parse_constant=reject_constant)
            if not isinstance(value, dict) or set(value) != set(required):
                raise ValueError
            return value
        except (ValueError, TypeError, RecursionError, UnicodeError):
            raise LibraryFailure(422, 'invalid_request') from None

    async def bounded(request, limit):
        """Reject oversized streams before buffering complete originals."""
        raw = bytearray()
        async for part in request.stream():
            if len(raw) + len(part) > limit:
                raise LibraryFailure(413, 'input_too_large')
            raw.extend(part)
        return bytes(raw)

    def render(request, pid, template, **extra):
        """Read the descriptor before showing an intake destination or its originals."""
        descriptor = provider(request, pid).descriptor(pid)
        if descriptor['binding_kind'] == 'recovered_archive':
            raise LibraryFailure(409, 'preparation_read_only')
        request.state.preparation_id = str(pid)
        request.state.preparation = descriptor
        return request.app.state.resources.templates.TemplateResponse(request=request,
            name='community/' + template + '.html', context={'preparation': descriptor,
                'worksheet_fields': FIELDS, 'worksheet_labels': {field: labels[field] for field in FIELDS},
                'community_intake_available': True, 'intake_api': f'/api/community/preparazioni/{pid}/foglio', **extra})

    @routes.get(page + '/inserimento')
    def single_page(request: Request, preparation: UUID):
        """Offer a preview without writing a draft or changing the selected preparation."""
        return render(request, preparation, 'manual-entry')

    @routes.post(api + '/inserimenti')
    async def single(request: Request, preparation: UUID):
        """Submit one idempotent manual item to exactly the selected private queue."""
        value = await data(request, ('fields', 'request_key'))
        fields = value['fields']
        # Derive stable component identities from the receipt key so retries retain identical bodies.
        from uuid import uuid5
        key = Library.identifier(value['request_key'])
        payload = manual_packet(fields)
        payload['location']['body']['addresses'][0]['component_id'] = str(uuid5(key, 'address'))
        original = json.dumps(fields, ensure_ascii=False).encode('utf-8')
        return await run_in_threadpool(call, request, preparation, 'single', {'payload': payload, 'fields': fields}, key, original, None, None, True)

    @routes.get(page + '/inserimenti')
    def queue_page(request: Request, preparation: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
        """Display one bounded page of retained manual submissions from the chosen queue."""
        result = call(request, preparation, 'queue', {'offset': offset, 'limit': limit})
        return render(request, preparation, 'manual-queue', submissions=result['items'], total=result['total'], offset=offset, limit=limit)

    @routes.get(api + '/inserimenti')
    def queue(request: Request, preparation: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
        """Return the selected preparation's bounded private intake queue."""
        return call(request, preparation, 'queue', {'offset': offset, 'limit': limit})

    @routes.get(page + '/foglio')
    def sheet(request: Request, preparation: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=200)):
        """Show existing library members as a read-only sheet, alongside retained input editions."""
        rows = provider(request, preparation).items(preparation, offset, limit)
        return render(request, preparation, 'library-worksheet', sheet=rows, sheet_limit=limit)

    @routes.get(api + '/foglio/dati')
    def complete_sheet_data(request: Request, preparation: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
        """Batch the existing authorized item/version reader; never create a workspace or cache."""
        library = Library(sessions.transactions(request, preparation_id=preparation, repeatable_read=True))

        def read(db):
            """Keep descriptor, membership and exact row versions coherent within this page."""
            descriptor = db.execute('SELECT editorial.preparation_descriptor(%s)', (preparation,)).fetchone()[0]
            listing = db.execute('SELECT editorial.list_preparation_items(%s,%s,%s)', (preparation, offset, limit)).fetchone()[0]
            rows = []
            for member in listing['items']:
                raw = db.execute('SELECT editorial.read_preparation_item(%s,%s,%s)::text',
                    (preparation, member['item_id'], member.get('item_version_id'))).fetchone()[0]
                item = json.loads(raw, parse_float=Decimal)
                original, draft = item.get('original') or {}, item.get('draft') or {}
                detail = original.get('r2_detail') if isinstance(original.get('r2_detail'), dict) else {}
                working = {**detail, 'name': member.get('name') or original.get('name', '')}
                place = original.get('place')
                if isinstance(place, dict):
                    working['address'] = place.get('address', '')
                edits = draft.get('edits')
                if isinstance(edits, dict):
                    working.update(edits)
                cells = {}
                def add(prefix, values):
                    """Preserve complete structured values and exact numeric text in each source column."""
                    for key, value in values.items():
                        cells[prefix + key] = value if isinstance(value, str) else exact_json(value)
                add('Lavoro · ', working)
                add('Originale · ', original)
                if isinstance(original.get('source_values'), dict):
                    add('Fonte · ', original['source_values'])
                add('Bozza · ', {key: value for key, value in draft.items() if key != 'edits'})
                add('Riferimento · ', {key: item.get(key) for key in ('item_id', 'item_version_id', 'canonical_service_id', 'source_key')})
                rows.append({'item_id': item['item_id'], 'version': item.get('item_version_id'), 'cells': cells})
            return {'schema_version': 1, 'preparation_id': str(preparation), 'metadata_revision': descriptor['metadata_revision'],
                'offset': offset, 'total': listing['total'], 'rows': rows}
        return library.run(read)

    @routes.get(api + '/foglio/modello.csv')
    def model(request: Request, preparation: UUID):
        """Reuse the native versioned CSV model after authorization."""
        provider(request, preparation).descriptor(preparation)
        stream = StringIO(newline='')
        writer = csv.writer(stream)
        writer.writerows((FIELDS, EXAMPLE))
        return Response(stream.getvalue().encode('utf-8-sig'), media_type='text/csv',
            headers={'Content-Disposition': 'attachment; filename="servizi-v1.csv"'})

    @routes.get(api + '/foglio/edizioni')
    def editions(request: Request, preparation: UUID):
        """List retained originals without creating a workspace on a read."""
        return call(request, preparation, 'editions')

    @routes.post(api + '/foglio/edizioni')
    async def upload(request: Request, preparation: UUID):
        """Parse complete original bytes once and register an edition atomically."""
        provider(request, preparation, True)  # Verify Origin and token before processing private bytes.
        try:
            options = upload_options(request.headers)
            if options.get('complete') or options.get('source_id'):
                raise LibraryFailure(422, 'complete_source_intake_unavailable')
            fmt = {'text/csv': 'csv', 'application/json': 'json'}.get(request.headers.get('content-type', '').split(';')[0])
            if not fmt:
                raise LibraryFailure(422, 'invalid_file_type')
            raw = await bounded(request, MAX_FILE)
            encoding = options.get('encoding', 'UTF8')
            index = await run_in_threadpool(index_file, raw, fmt, encoding, options.get('delimiter'), options.get('record_path'))
            manifest = {'members': [{'key': 'upload', 'format': fmt, 'encoding': encoding,
                'sha256': hashlib.sha256(raw).hexdigest()}], 'complete': False, 'scope': {}}
            value = await run_in_threadpool(call, request, preparation, 'upload', {}, Library.identifier(request.headers['x-egi-request-key']),
                raw, manifest, [index], True)
            return exact_reply(value, 201)
        except (Failure, FileProblem) as error:
            raise LibraryFailure(422, error.code) from None
        except (KeyError, ValueError):
            raise LibraryFailure(422, 'invalid_request') from None

    @routes.get(api + '/foglio/edizioni/{edition}/righe')
    def rows(request: Request, preparation: UUID, edition: UUID, offset: int = Query(0, ge=0), limit: int = Query(50, ge=1, le=100)):
        """Read exact native cell values and original coordinates with bounded paging."""
        return exact_reply(call(request, preparation, 'rows', {'edition_id': str(edition), 'offset': offset, 'limit': limit}))

    @routes.get(api + '/foglio/edizioni/{edition}/membri/{member}')
    def member(request: Request, preparation: UUID, edition: UUID, member: UUID):
        """Read a retained original only through its selected preparation."""
        return exact_reply(original_records(call(request, preparation, 'member', {'edition_id': str(edition), 'member_id': str(member)})))

    @routes.get(api + '/foglio/edizioni/{edition}/membri/{member}/originale')
    def download(request: Request, preparation: UUID, edition: UUID, member: UUID):
        """Download retained bytes without reconstructing them from edited cells."""
        value = call(request, preparation, 'member', {'edition_id': str(edition), 'member_id': str(member)})
        return Response(base64.b64decode(value['original_base64']), media_type='application/octet-stream',
            headers={'Content-Disposition': 'attachment; filename="originale"'})

    @routes.get(api + '/foglio/fatti/{locator}')
    def fact(request: Request, preparation: UUID, locator: UUID):
        """Keep worksheet citations under the same authorization as their original."""
        return exact_reply(call(request, preparation, 'fact', {'locator_id': str(locator)}))

    @routes.post(api + '/foglio/righe')
    async def save(request: Request, preparation: UUID):
        """Reuse native row CAS, manual reasons, selections and receipt replay."""
        value = await data(request, ('changes', 'request_key'))
        try:
            for change in value['changes']:
                for cell in change.get('cells', {}).values():
                    if 'value_json' in cell:
                        if 'value' in cell:
                            raise ValueError
                        cell['value'] = json.loads(cell.pop('value_json'), parse_float=Decimal, object_pairs_hook=unique_object, parse_constant=reject_constant)
            result = await run_in_threadpool(call, request, preparation, 'save_rows', {'changes': value['changes']}, Library.identifier(value['request_key']), None, None, None, True)
            return exact_reply(result)
        except (ValueError, TypeError, AttributeError):
            raise LibraryFailure(422, 'invalid_request') from None

    @routes.post(api + '/foglio/mappatura/anteprima')
    async def preview(request: Request, preparation: UUID):
        """Preview the native mapping without changing original or working values."""
        value = await data(request, ('mapping', 'selected_heads'))
        return exact_reply(await run_in_threadpool(call, request, preparation, 'preview_mapping', value, None, None, None, None, True))

    @routes.post(api + '/foglio/mappatura')
    async def mapping(request: Request, preparation: UUID):
        """Apply only the mapping and row heads explicitly reviewed in the preview."""
        value = await data(request, ('mapping_version', 'selected_heads', 'mapping', 'request_key'))
        key = Library.identifier(value.pop('request_key'))
        return exact_reply(await run_in_threadpool(call, request, preparation, 'apply_mapping', value, key, None, None, None, True))

    @routes.post(api + '/foglio/edizioni/{edition}/righe')
    async def add(request: Request, preparation: UUID, edition: UUID):
        """Create another offered service from one retained record using native validation."""
        value = await data(request, ('index_id', 'record_no', 'request_key'))
        key = Library.identifier(value.pop('request_key'))
        value['edition_id'] = str(edition)
        return exact_reply(await run_in_threadpool(call, request, preparation, 'add_row', value, key, None, None, None, True), 201)

    return routes
