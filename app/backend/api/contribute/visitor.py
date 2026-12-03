"""Keep one visitor's private file and draft bound to a same-site browser session."""
import base64
import binascii
import json
import re
import secrets
from uuid import UUID

from fastapi import APIRouter, Request
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from ..preparations.http import (Failure, PreparationRoute, bounded_bytes, identifier,
                                 reply, unique_object)

router = APIRouter(prefix='/contribuisci/bozze',route_class=PreparationRoute)
COOKIE = 'egi_visitor_draft'
MAX_ATTACHMENT = 5 * 1024 * 1024


def bind_browser(request, response):
    """Issue the random draft credential before staging so a lost receipt can be retried."""
    if not re.fullmatch(r'[a-f0-9]{64}', request.cookies.get(COOKIE,'')):
        response.set_cookie(COOKIE,secrets.token_hex(32),httponly=True,secure=request.url.scheme=='https',
                            samesite='strict',path='/contribuisci')
    return response


def credentials(request):
    """Require the same-origin browser and the isolated visitor session."""
    if request.headers.get('origin') != f'{request.url.scheme}://{request.url.netloc}':
        raise Failure(403,'invalid_origin')
    token = request.cookies.get(COOKIE,'')
    if not re.fullmatch(r'[a-f0-9]{64}',token):
        raise Failure(403,'visitor_session_required')
    resources = request.app.state.resources
    if not resources.configuration.canonical or resources.intake is None:
        raise Failure(503,'intake_unavailable')
    return resources.intake, token


async def visitor_body(request, maximum):
    """Decode bounded private JSON without logging form fields or attachment data."""
    if request.headers.get('content-type','').split(';')[0].strip()!='application/json':
        raise Failure(422,'invalid_content_type')
    try:
        value=json.loads((await bounded_bytes(request,maximum)).decode(),object_pairs_hook=unique_object)
        if not isinstance(value,dict):
            raise ValueError
        return value
    except (ValueError,UnicodeError,RecursionError):
        raise Failure(422,'invalid_request') from None


@router.post('')
async def stage(request: Request):
    """Stage the supplied single input and optional private attachment on the intake login."""
    intake, token = credentials(request)
    value = await visitor_body(request, MAX_ATTACHMENT*4//3 + 300000)
    if value.keys()-{'text','public_attestation','trap','request_key','attachment','media_type','source'}:
        raise Failure(422,'invalid_request')
    text = value.get('text')
    if not isinstance(text,str) or len(text)>4000 or type(value.get('public_attestation')) is not bool:
        raise Failure(422,'invalid_request')
    media_type = value.get('media_type')
    if ((media_type is None) != (value.get('attachment') is None)
        or media_type is not None and (not isinstance(media_type, str) or not 1 <= len(media_type) <= 128)
        or not isinstance(value.get('trap', ''), str)):
        raise Failure(422, 'invalid_request')
    body = None
    if value.get('attachment') is not None:
        try:
            body = base64.b64decode(value['attachment'],validate=True)
        except (ValueError,TypeError,binascii.Error):
            raise Failure(422,'invalid_attachment') from None
        if len(body)>MAX_ATTACHMENT:
            raise Failure(413,'input_too_large')
    single = {'text':text,'public_attestation':value['public_attestation'],'trap':value.get('trap','')}
    source = value.get('source')
    if source is not None:
        if not isinstance(source,str) or len(source)>2048 or '\x00' in source:
            raise Failure(422,'invalid_source')
        if source.strip():
            single['source'] = source.strip()
    outcome = await run_in_threadpool(intake.visitor_call,
        'SELECT editorial.stage_visitor_draft(%s,%s,%s,%s,%s)',
        (token,identifier(value.get('request_key')),Jsonb(single),body,value.get('media_type')))
    return reply(outcome,201 if outcome.get('status')=='staged' else 200)


def submit_staged(request, values, kind, card, proposals, contact):
    """Seal one's staged evidence with the new submission under the frozen version."""
    intake, token = credentials(request)
    try:
        draft = UUID(values['draft_id'])
        key = UUID(values['draft_submit_key'])
        version = int(values['draft_version'])
        evidence = str(UUID(values['draft_evidence'])) if values.get('draft_evidence') else None
    except (KeyError,ValueError,TypeError):
        return 'invalid'
    form = {'kind':kind,'service':card['id'] if card else None,'category':values.get('category') or None,
            'message':values.get('message') or None,'contact':contact or None,
            'contact_consent':bool(contact and values.get('consent')), 'proposals':proposals,
            'trap':values.get('website') or None}
    selected = {'evidence_id':evidence} if evidence else {}
    if values.get('draft_fields'):
        try:
            fields = json.loads(values['draft_fields'])
            if not isinstance(fields, list) or any(not isinstance(field, str) for field in fields):
                return 'invalid'
            selected['fields'] = fields
        except ValueError:
            return 'invalid'
    return intake.visitor_call('SELECT editorial.submit_visitor_draft(%s,%s,%s,%s,%s,%s)',
                               (draft,token,version,key,Jsonb(form),Jsonb(selected)))['status']


def development(request):
    """Require the explicit development fixture setting before enqueueing any analysis."""
    if not request.app.state.resources.configuration.development_drafts:
        raise Failure(404, 'draft_analysis_unavailable')


@router.post('/{draft}/analisi')
async def analyse(request: Request, draft: UUID):
    """Queue one analysis of this visitor's explicitly eligible text."""
    development(request)
    intake, token = credentials(request)
    body = await visitor_body(request, 1024)
    if body.keys() != {'version', 'request_key'} or type(body['version']) is not int or body['version'] != 1:
        raise Failure(422, 'invalid_request')
    result = await run_in_threadpool(intake.visitor_call,
        'SELECT editorial.request_visitor_draft_analysis(%s,%s,%s,%s)',
        (draft, token, body['version'], identifier(body['request_key'])))
    return reply(result, 202)


@router.post('/{draft}/risultato')
async def result(request: Request, draft: UUID):
    """Read only the calling visitor's private draft result."""
    development(request)
    intake, token = credentials(request)
    return reply(await run_in_threadpool(intake.visitor_call,
        'SELECT editorial.read_visitor_draft_result(%s,%s)', (draft, token)))
