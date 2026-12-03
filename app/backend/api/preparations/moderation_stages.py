"""Compare authorized worksheet rows, resolve individual cases and hand off exact revisions."""
from uuid import UUID, uuid5

from fastapi import APIRouter, Query, Request
import psycopg
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from ..moderation.places import pattern
from ..moderation.router import moderation, signed_in
from .review_schedules import adopt
from .http import Failure, PreparationRoute, execute, identifier, read_json, reply, session

router = APIRouter(prefix='/moderazione/revisione', route_class=PreparationRoute)
STAGES = {'identity': 'Identità', 'geography': 'Posizione', 'classification': 'Categoria',
          'evidence': 'Fonti', 'hours': 'Orari', 'conflict': 'Conflitti', 'missing': 'Lacune'}
TARGET = ('edition_id', 'row_id', 'row_head', 'review_version')


def target(row):
    """Parse an exact snapshot from the displayed row."""
    return tuple(identifier(row[k], nullable=k == 'review_version') for k in TARGET)


@router.get('')
def page(request: Request):
    """Render the stage queues using the moderation session and its CSRF token."""
    module = moderation(request)
    return module.render(request, 'stages.html', signed_in(request, module), stages=STAGES)


@router.get('/righe')
async def rows(request: Request, edition: UUID | None = None, stage: str | None = None,
               offset: int = Query(0, ge=0), limit: int = Query(40, ge=1, le=100)):
    """Read a bounded queue globally or within one edition."""
    if stage and stage not in STAGES:
        raise Failure(422, 'invalid_request')
    return await display_rows(request,'preparation.moderation_rows(%s,%s,%s,%s)',(edition,stage,offset,limit))


@router.get('/selezione')
async def selection(request: Request, row: list[UUID] = Query(max_length=100)):
    """Refresh only the visible worksheet cards or pinned comparison pair."""
    return await display_rows(request,'preparation.moderation_selection(%s::uuid[])',(row,))


async def display_rows(request, projection, params):
    """Attach database-rendered display text so JS and Python cannot round source numbers."""
    sql = f"""SELECT coalesce(jsonb_agg(row||jsonb_build_object('display',coalesce((
        SELECT jsonb_object_agg(key,jsonb_build_object('value',value->>'value','evidence',coalesce((
            SELECT jsonb_agg(e->>'value' ORDER BY n) FROM jsonb_array_elements(value->'evidence') WITH ORDINALITY t(e,n)),
            '[]'::jsonb))) FROM jsonb_each(row->'cells')),'{{}}'::jsonb)) ORDER BY ordinal),'[]'::jsonb) AS result
        FROM jsonb_array_elements({projection}) WITH ORDINALITY AS r(row,ordinal)"""
    return reply(await execute(request,sql,params))


@router.get('/offerte')
async def services(request: Request, q: str = Query(min_length=1, max_length=200)):
    """Find existing working offers by title and pin the candidate shown."""
    result = await execute(request, """SELECT coalesce(jsonb_agg(to_jsonb(h)),'[]') AS result FROM
        (SELECT w.entity_id AS service_id,w.revision_id,n.original_text AS name
         FROM governance.working_heads w JOIN data.service_revisions s USING(revision_id)
         JOIN i18n.content_units n ON n.content_id=s.name_content_id WHERE n.original_text ILIKE %s
         ORDER BY n.original_text,w.entity_id LIMIT 25) h""", (pattern(q),))
    return reply(result)


@router.get('/offerte/{service}/revisioni/{revision}')
async def candidate(request: Request, service: UUID, revision: UUID):
    """Preview canonical fields and exact revision before a moderator confirms the association."""
    return reply(await execute(request, '''SELECT (SELECT jsonb_build_object('body',editorial.revision_body(h.revision_id))
        FROM governance.working_heads h JOIN data.services s USING(entity_id)
        WHERE h.entity_id=%s AND h.revision_id=%s) AS result''',(service,revision)))


@router.post('/associa')
async def bind(request: Request):
    """Associate a reviewed canonical candidate with the displayed worksheet version."""
    b = await read_json(request, (*TARGET, 'service_id', 'revision_id'))
    result = await execute(request, 'SELECT preparation.bind_offering_review(%s,%s,%s,%s,%s,%s) AS result',
                           (*target(b), identifier(b['service_id']), identifier(b['revision_id'])), True)
    return reply({'review_version': result})


@router.post('/decisione')
async def decide(request: Request):
    """Resolve one displayed case, retaining the remaining fields in their queues."""
    b = await read_json(request, (*TARGET, 'stage', 'field', 'action', 'reason'))
    if not all(isinstance(b[k], str) for k in ('stage', 'field', 'action', 'reason')) or b['stage'] not in STAGES:
        raise Failure(422, 'invalid_request')
    result = await execute(request, 'SELECT preparation.decide_moderation_case(%s,%s,%s,%s,%s,%s,%s,%s) AS result',
                           (*target(b), b['stage'], b['field'], b['action'], b['reason']), True)
    return reply({'review_version': result})


@router.post('/confronto')
async def compare_decision(request: Request):
    """Preserve the exact two compared rows before applying a reversible identity decision."""
    b = await read_json(request, ('left','right','action','reason'))
    action, reason = b['action'], b['reason']
    if not isinstance(action,str) or action not in ('merge_into','keep_distinct','defer','corroborate') or not isinstance(reason,str) or not 1 <= len(reason.strip()) <= 700:
        raise Failure(422, 'invalid_request')
    pairs = [b['left'], b['right']]
    if any(not isinstance(p,dict) or set(p) != set((*TARGET,'revision_id','service_id')) for p in pairs):
        raise Failure(422, 'invalid_request')
    ids = [identifier(p['row_id']) for p in pairs]
    if ids[0] == ids[1]:
        raise Failure(422, 'invalid_request')
    digest = session(request, True)

    def apply():
        """Lock in stable order and write the canonical decision and case atomically."""
        with moderation(request).desk.acting(digest) as (c, _):
            left, right = pairs
            c.execute('SELECT preparation.lock_review_selection(%s::uuid[],%s::uuid[])',
                      ([identifier(left['edition_id'])],[identifier(right['edition_id'])]))
            visible = c.execute('SELECT preparation.moderation_selection(%s::uuid[]) AS rows',(ids,)).fetchone()['rows']
            current = {row['row_id']:row for row in visible}
            for expected in pairs:
                row = current.get(expected['row_id'])
                if not row or any(row[k] != expected[k] for k in (*TARGET,'service_id','revision_id')):
                    raise Failure(409,'review_changed')
            # The reference can belong to a read-only workspace. Recheck its canonical head under the lock.
            head = c.execute('SELECT revision_id::text AS id FROM governance.working_heads WHERE entity_id=%s',
                             (right['service_id'],)).fetchone()
            if not head or head['id'] != right['revision_id']:
                raise Failure(409,'review_changed')
            version = identifier(left['review_version'])
            trace = f"{reason.strip()} · {right['row_id']} / {right['row_head']} / {right['revision_id']}"
            if action in ('merge_into','keep_distinct'):
                if left['service_id'] == right['service_id']:
                    raise Failure(422,'invalid_request')
                existing = c.execute('SELECT editorial.revision_body(%s) AS body', (left['revision_id'],)).fetchone()['body']
                matches = [m for m in existing.get('offering_matches', []) if m['other_service'] != right['service_id']]
                existing['offering_matches'] = [*matches, {'other_service':right['service_id'],'decision':action,'reason':reason}]
                public = c.execute('SELECT revision_id FROM governance.published_heads WHERE entity_id=%s',
                                   (left['service_id'],)).fetchone()
                rev = c.execute("""SELECT governance.save_revision('service',%s,%s,%s,
                    jsonb_set(editorial.revision_body(%s),'{offering_matches}',%s),%s) AS id""",
                    (left['service_id'],left['revision_id'],public and public['revision_id'],left['revision_id'],
                     Jsonb(existing['offering_matches']),reason)).fetchone()['id']
                version = c.execute('SELECT preparation.bind_offering_review(%s,%s,%s,%s,%s,%s) AS v',
                                    (*target(left),left['service_id'],rev)).fetchone()['v']
            c.execute('SELECT preparation.decide_moderation_case(%s,%s,%s,%s,%s,%s,%s,%s)',
                      (*target(left)[:3],version,'identity',right['service_id'],
                       'resolved' if action == 'merge_into' else action,trace))
            return {'row_id': left['row_id']}
    return reply(await run_in_threadpool(apply))


@router.post('/orari')
async def schedule(request: Request):
    """Confirm the explicit days and times for one accepted, cited worksheet proposal."""
    b = await read_json(request,(*TARGET,'revision_id','proposal_id','weekdays','opens','closes','reason','permit_excerpt','relation','existing'),('uncertain',))
    digest = session(request,True)
    keys = target(b)
    def apply():
        with moderation(request).desk.acting(digest) as (c,_):
            c.execute('SELECT preparation.lock_review_selection(%s::uuid[],ARRAY[]::uuid[])',([keys[0]],))
            visible = c.execute('SELECT preparation.moderation_selection(%s::uuid[]) AS rows',([keys[1]],)).fetchone()['rows']
            if not visible or any(visible[0][k] != b[k] for k in (*TARGET,'revision_id')) or visible[0]['handoff_id']:
                raise Failure(409,'review_changed')
            row = visible[0]
            revision, uncertain = adopt(c,row,b)
            review = c.execute('SELECT preparation.bind_offering_review(%s,%s,%s,%s,%s,%s) AS v',
                               (*keys,row['service_id'],revision)).fetchone()['v']
            for interval in uncertain:
                review = c.execute("""SELECT preparation.decide_moderation_case(%s,%s,%s,%s,'hours',%s,'open',%s) AS v""",
                                   (*keys[:3],review,interval,'Associazione al corso incerta')).fetchone()['v']
            return {'review_version':review,'revision_id':revision}
    return reply(await run_in_threadpool(apply))


@router.post('/pronte')
async def ready(request: Request):
    """Confirm the displayed selection atomically, deriving repeatable per-row receipt keys."""
    b = await read_json(request, ('rows','note','request_key'))
    key = identifier(b['request_key'])
    rows = b['rows']
    if not isinstance(rows,list) or not 1 <= len(rows) <= 100 or not isinstance(b['note'],str) or len(b['note']) > 1000:
        raise Failure(422,'invalid_request')
    if any(not isinstance(row,dict) or set(row) != set((*TARGET,'revision_id')) for row in rows):
        raise Failure(422,'invalid_request')
    parsed = [(*target(row),identifier(row['revision_id'])) for row in rows]
    if len({r[1] for r in parsed}) != len(parsed):
        raise Failure(422,'invalid_request')
    digest = session(request, True)

    def confirm():
        """Commit all selected rows, or roll them back together on stale input."""
        with moderation(request).desk.acting(digest) as (c, _):
            c.execute('SELECT preparation.lock_review_selection(%s::uuid[],ARRAY[]::uuid[])',
                      (list({r[0] for r in parsed}),))
            receipts = []
            for selection in sorted(parsed):
                try:
                    result = c.execute('SELECT preparation.mark_offering_ready(%s,%s,%s,%s,%s,%s,%s) AS receipt',
                        (*selection,b['note'],uuid5(key,str(selection[1])))).fetchone()
                except psycopg.Error as error:
                    if error.sqlstate not in ('40001','55000'):
                        raise
                    raise SelectionChanged(selection[1],error.diag.message_primary) from None
                receipts.append(result['receipt'])
            return receipts
    try:
        return reply(await run_in_threadpool(confirm))
    except SelectionChanged as error:
        return reply({'row_id':str(error.row),'code':error.code},409)


class SelectionChanged(Exception):
    """Roll back the batch and identify the operator's own submitted row needing review."""

    def __init__(self,row,reason):
        self.row = row
        self.code = reason if reason in {'outstanding_moderation','reopen_required','review_changed',
            'updated_revision_required','update_draft_required','offering_revision_changed','worksheet_head_changed'} else 'version_conflict'
        super().__init__(self.code)



@router.post('/riapri')
async def reopen(request: Request):
    """Supersede the exact handoff explicitly with its reason."""
    b = await read_json(request, ('edition_id','row_id','handoff_id','reason','request_key'))
    return reply(await execute(request,'SELECT preparation.reopen_offering(%s,%s,%s,%s,%s) AS result',
                               (identifier(b['edition_id']),identifier(b['row_id']),identifier(b['handoff_id']),
                                b['reason'],identifier(b['request_key'])),True))


@router.get('/consegne')
async def history(request: Request, offset: int = Query(0,ge=0)):
    """List accepted gaps and superseded handoffs for the authorized admin."""
    return reply(await execute(request,'SELECT editorial.list_ready_handoffs(%s,40) AS result',(offset,)))
