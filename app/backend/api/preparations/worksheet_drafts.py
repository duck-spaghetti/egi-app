"""Enqueue selected public worksheet passages and collect durable proposals for editorial review."""
from uuid import UUID

from fastapi import APIRouter, Request
from psycopg.types.json import Jsonb

from .http import Failure, PreparationRoute, execute, identifier, read_json, reply
from .worksheet import FIELDS, worksheet_result

router = APIRouter(prefix='/moderazione/contribuisci/api/preparazioni', route_class=PreparationRoute)


def selection(body):
    """Validate an explicitly typed and bounded set of exact row/field targets."""
    targets = body['targets']
    if not isinstance(targets, list) or not 1 <= len(targets) <= 100:
        raise Failure(422, 'invalid_draft_selection')
    result = []
    for target in targets:
        if (not isinstance(target, dict) or target.keys() != {'row_id','head','field'}
                or target['field'] not in FIELDS):
            raise Failure(422, 'invalid_draft_selection')
        result.append((identifier(target['row_id']), identifier(target['head']), target['field']))
    if len(result) != len(set(result)):
        raise Failure(422, 'duplicate_draft_target')
    return Jsonb([{'row_id':str(row),'head':str(head),'field':field} for row,head,field in result])


def require_development(request):
    """Gate the development-only worker operation independently of workspace authority."""
    if not request.app.state.resources.configuration.development_drafts:
        raise Failure(404, 'draft_analysis_unavailable')


@router.post('/{workspace}/bozze')
async def generate(request: Request, workspace: UUID):
    """Enqueue eligible sources or replay the committed receipt before checking current row heads."""
    require_development(request)
    body = await read_json(request, ('targets','request_key','public_attestation'))
    if body['public_attestation'] is not True:
        raise Failure(422, 'draft_attestation_required')
    result = await execute(request,'SELECT preparation.enqueue_worksheet_analysis(%s,%s,%s) AS result',
                           (workspace,identifier(body['request_key']),selection(body)),True)
    return reply(result, 202 if result['status'] in ('queued','running') else 200)


@router.get('/{workspace}/bozze')
async def outstanding(request: Request, workspace: UUID, edition: UUID):
    """Recover this operator's uncollected jobs after opening a new browser session."""
    require_development(request)
    return reply(await execute(request,'SELECT preparation.list_worksheet_analyses(%s,%s) AS result',
                               (workspace,edition)))


@router.post('/{workspace}/bozze/risultato')
async def collect(request: Request, workspace: UUID):
    """Collect the requested batch once, including diagnostics and all-abstention outcomes."""
    require_development(request)
    body = await read_json(request, ('targets','request_key'))
    result = await execute(request,'SELECT preparation.read_worksheet_analysis(%s,%s,%s) AS result',
                           (workspace,identifier(body['request_key']),selection(body)),True)
    if result is None:
        raise Failure(404,'draft_analysis_unavailable')
    return reply(result)


@router.post('/{workspace}/bozze/{proposal}/accetta')
async def accept(request: Request, workspace: UUID, proposal: UUID):
    """Apply only an explicitly accepted proposal after rechecking its target and context."""
    body = await read_json(request, ('request_key',))
    return await worksheet_result(request,'SELECT preparation.apply_worksheet_proposal(%s,%s,%s)::text AS result',
                               (workspace,proposal,identifier(body['request_key'])),True)
