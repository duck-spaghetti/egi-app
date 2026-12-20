"""Register private spreadsheet originals and return durable edition receipts."""
import hashlib
import json
from urllib.parse import unquote
from uuid import UUID

from fastapi import APIRouter, Request
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from .edition_files import FileProblem, MAX_FILE, index_file
from .http import (Failure, PreparationRoute, bounded_bytes, execute, identifier,
                   reply, session, unique_object)

router = APIRouter(prefix='/moderazione/contribuisci/api/preparazioni', route_class=PreparationRoute)


def upload_options(headers):
    """Read bounded parser options and an explicitly declared source and scope."""
    try:
        header = headers.get('x-egi-edition-options','{}')
        if len(header)>4096:
            raise ValueError
        options = json.loads(unquote(header,errors='strict'), object_pairs_hook=unique_object)
        if not isinstance(options,dict) or options.keys() - {
                'encoding','delimiter','record_path','complete','scope','source_id','source_version','source_date'}:
            raise ValueError
        if type(options.get('complete',False)) is not bool:
            raise ValueError
        scope = options.get('scope','')
        if not isinstance(scope,str) or len(scope)>500:
            raise ValueError
        if options.get('complete') and (not scope.strip() or not options.get('source_id')):
            raise ValueError
        if options.get('source_id'):
            identifier(options['source_id'])
        for name in ('source_version','source_date'):
            if name in options and (not isinstance(options[name],str) or len(options[name])>120):
                raise ValueError
        return options
    except (ValueError, UnicodeError):
        raise Failure(422,'invalid_edition_options') from None


@router.post('/{workspace}/edizioni')
async def register(request: Request, workspace: UUID):
    """Register one original after verifying the moderator and deriving its record index."""
    session(request, True)
    delivery = identifier(request.headers.get('x-egi-request-key'))
    fmt = {'text/csv':'csv','application/json':'json'}.get(request.headers.get('content-type','').split(';')[0].lower())
    options = upload_options(request.headers)
    meta = await execute(request,'SELECT preparation.read_workspace(%s) AS result',(workspace,))
    if meta['permission'] not in ('owner','edit'):
        raise Failure(403,'preparation_permission_denied')
    if options.get('source_id') and options['source_id'] != meta['source_id']:
        raise Failure(422,'invalid_edition_source')
    raw = await bounded_bytes(request,MAX_FILE)
    encoding = options.get('encoding','UTF8')
    from .archive import selected, acquire_edition
    if selected(request) is not None:
        result, status = await acquire_edition(request, workspace, raw, delivery, options, fmt, meta)
        return reply(result, status)
    try:
        index = await run_in_threadpool(index_file,raw,fmt,encoding,options.get('delimiter'),options.get('record_path'))
    except FileProblem as error:
        details = {'code':error.code}
        if error.record is not None:
            details['record_no'] = error.record
        return reply(details,422)
    member = {'key':'upload','format':fmt,'encoding':encoding,'sha256':hashlib.sha256(raw).hexdigest()}
    manifest = {'members':[member],'complete':options.get('complete', False),
                'scope':{'label':options['scope']} if options.get('scope') else {}}
    for key in ('source_date','source_version'):
        if options.get(key):
            manifest[key] = options[key]
    result = await execute(request,'SELECT preparation.register_edition(%s,%s,%s,%s::bytea[],%s) AS result',
                           (workspace,delivery,Jsonb(manifest),[raw],Jsonb([index])),True)
    return reply(result,201)


@router.get('/{workspace}/edizioni/ricevute/{delivery}')
async def receipt(request: Request, workspace: UUID, delivery: UUID):
    """Read a previously committed delivery receipt under current workspace authority."""
    from .archive import selected
    if selected(request) is not None:
        stored = await execute(request, 'SELECT preparation.read_archived_delivery(%s,%s) AS result', (workspace, delivery))
        if stored and not stored.get('edition_member_id'):
            return reply(stored)
    return reply(await execute(request,'SELECT preparation.read_edition_receipt(%s,%s) AS result',(workspace,delivery)))
