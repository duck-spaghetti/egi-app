"""Read worksheet originals and apply versioned selections, corrections and remappings."""
import base64
import csv
import json
from io import StringIO
from uuid import UUID

from fastapi import APIRouter, Query, Request
from fastapi.responses import Response
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from ..moderation.router import moderation
from .http import Failure, PreparationRoute, execute, identifier, read_json, reply, session

router = APIRouter(prefix='/moderazione/contribuisci/api', route_class=PreparationRoute)
# Stable template headings are also the worksheet's mappings. Complex cells retain their original text.
FIELDS = ('name', 'description', 'original_language', 'delivery_mode', 'organization_name',
          'category_label', 'address', 'contacts', 'cost_state', 'cost_note', 'schedules', 'course', 'scope')
EXAMPLE = ('Sportello Città', 'Orientamento, colloqui\ne accoglienza', 'it', 'in_person',
           'Associazione di quartiere', 'Orientamento', 'Via Città 3', '', 'free', '', '', '', '')


@router.get('/foglio/modello.csv')
def template(request: Request):
    """Download the versioned UTF-8 template with a round-trippable illustrative row."""
    with moderation(request).desk.acting(session(request)):
        pass
    stream = StringIO(newline='')
    writer = csv.writer(stream)
    writer.writerows((FIELDS, EXAMPLE))
    return Response(stream.getvalue().encode('utf-8-sig'), media_type='text/csv; charset=utf-8',
                    headers={'Content-Disposition': 'attachment; filename="servizi-v1.csv"'})


@router.get('/preparazioni/{workspace}/edizioni')
async def editions(request: Request, workspace: UUID):
    """List only available editions for the authorized workspace."""
    return reply(await execute(request, 'SELECT preparation.list_workspace_editions(%s) AS result', (workspace,)))


@router.get('/edizioni/{edition}/righe')
async def rows(request: Request, edition: UUID, offset: int = Query(0, ge=0),
               limit: int = Query(50, ge=1, le=100)):
    """Return one ordered page including current heads, selections, edits and proposals."""
    return reply(await execute(request, 'SELECT preparation.read_worksheet(%s,%s,%s) AS result',
                               (edition, offset, limit)))


def diagnostics(records, headers=None, header_no=None):
    """Mark empty identifying fields and exact name/address repetitions for review."""
    issues, seen = {}, {}
    for ordinal, record in enumerate(records):
        if ordinal == header_no or not record:
            continue
        fields = dict(zip(headers,record)) if headers is not None else record
        name = fields.get('name', fields.get('nome'))
        if name is None:
            continue
        if not isinstance(name,str) or not name.strip():
            issues[ordinal] = 'missing_name'
            continue
        address = fields.get('address',fields.get('indirizzo',''))
        key = (name.casefold().strip(), str(address).casefold().strip())
        if key in seen:
            issues[ordinal] = issues[seen[key]] = 'possible_duplicate'
        else:
            seen[key] = ordinal
    return issues


def original_records(member):
    """Read each original member once, preserving CSV ordinals and typed JSON record paths."""
    raw = base64.b64decode(member['original_base64'])
    settings = member['settings']
    if member['format'] == 'csv':
        text = raw.decode('utf-8-sig' if member['encoding'] == 'UTF8' else 'latin-1')
        records = list(csv.reader(StringIO(text, newline=''), delimiter=settings['delimiter'], strict=True))
        header_no = settings.get('header_record', 0)
        return {'format': 'csv', 'headers': records[header_no], 'records': records,
                'diagnostics': diagnostics(records, records[header_no], header_no)}
    root = json.loads(raw.decode('utf-8-sig'))
    path = settings.get('record_path', [])
    for key in path:
        root = root[key]
    records = root if isinstance(root, list) else [root]
    return {'format':'json', 'record_path':path, 'array':isinstance(root,list), 'records':records,
            'diagnostics':diagnostics(records)}


@router.get('/edizioni/{edition}/membri/{member}')
async def original(request: Request, edition: UUID, member: UUID):
    """Provide the complete original projection, including unmapped private cells."""
    data = await execute(request, 'SELECT preparation.read_edition_member(%s,%s) AS result', (edition, member))
    return reply(await run_in_threadpool(original_records, data))


@router.get('/edizioni/{edition}/membri/{member}/originale')
async def download(request: Request, edition: UUID, member: UUID):
    """Download exact, authorized source bytes with a fixed non-executable attachment name."""
    data = await execute(request, 'SELECT preparation.read_edition_member(%s,%s) AS result', (edition, member))
    return Response(base64.b64decode(data['original_base64']), media_type='application/octet-stream',
                    headers={'Content-Disposition':'attachment; filename="originale.' + data['format'] + '"'})


@router.get('/fatti/{locator}')
async def fact(request: Request, locator: UUID):
    """Resolve one retained citation under today's workspace rights and lifetime."""
    return reply(await execute(request, 'SELECT preparation.read_edition_fact(%s) AS result', (locator,)))


@router.post('/edizioni/{edition}/righe')
async def add(request: Request, edition: UUID):
    """Create another offered service for the same original record."""
    body = await read_json(request, ('index_id', 'record_no', 'request_key'))
    if type(body['record_no']) is not int or not 0 <= body['record_no'] < 2147483647:
        raise Failure(422, 'invalid_request')
    return reply(await execute(request, 'SELECT preparation.add_worksheet_row(%s,%s,%s,%s) AS result',
        (edition, identifier(body['index_id']), body['record_no'], identifier(body['request_key'])), True), 201)


@router.post('/preparazioni/{workspace}/righe')
async def save(request: Request, workspace: UUID):
    """Save only submitted edits, selections and states with the exact observed row heads."""
    body = await read_json(request, ('changes', 'request_key'))
    return reply(await execute(request, 'SELECT preparation.save_worksheet_rows(%s,%s,%s) AS result',
        (workspace, Jsonb(body['changes']), identifier(body['request_key'])), True))


@router.post('/preparazioni/{workspace}/mappatura/anteprima')
async def preview(request: Request, workspace: UUID):
    """Show the effect of mapping physical columns or typed relative paths."""
    body = await read_json(request, ('mapping', 'selected_heads'))
    return reply(await execute(request, 'SELECT preparation.preview_remap(%s,%s,%s) AS result',
        (workspace, Jsonb(body['mapping']), Jsonb(body['selected_heads'])), True))


@router.post('/preparazioni/{workspace}/mappatura')
async def remap(request: Request, workspace: UUID):
    """Apply the operator's preview conditionally and return its replayable receipt."""
    body = await read_json(request, ('mapping', 'selected_heads', 'mapping_version', 'request_key'))
    return reply(await execute(request, 'SELECT preparation.apply_remap(%s,%s,%s,%s,%s) AS result',
        (workspace, identifier(body['mapping_version'], nullable=True), Jsonb(body['selected_heads']),
         Jsonb(body['mapping']), identifier(body['request_key'])), True))
