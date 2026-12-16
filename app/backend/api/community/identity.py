"""Record current-run identity plans independently, never merge service content."""
import hashlib
import json
from uuid import UUID
from fastapi import APIRouter, HTTPException
from psycopg.types.json import Jsonb
from .catalogue import archive, RUN
from .local import connect
from .decisions import baseline

router = APIRouter()
PREFIX = RUN+'/identity/'


def fingerprint(value):
    """Compare exact member versions, options and prior receipts."""
    return hashlib.sha256(json.dumps(value,sort_keys=True,default=str).encode()).hexdigest()


def latest(db):
    """Read the most recent decision per proposal without activating prior archives."""
    return dict(db.execute("""SELECT DISTINCT ON (payload->>'proposal_id') payload->>'proposal_id',payload
        FROM editorial.catalogue_archives WHERE archive LIKE %s
        ORDER BY payload->>'proposal_id',imported_at DESC""",(PREFIX+'%',)))


def plan(db,data):
    """Lock members in a fixed order and refuse stale or unsupported plans."""
    pid = data['proposal_id']
    proposal = archive(db,RUN)['identity_proposals'].get(pid)
    if not proposal:
        raise HTTPException(404)
    if data.get('reviewer_options') or data.get('overrides'):
        raise HTTPException(422,'Salva prima le modifiche nella scheda')
    ids = sorted(set(proposal['service_ids']))
    db.execute('SELECT source_key FROM editorial.catalogue_cards WHERE source_key=ANY(%s) ORDER BY source_key FOR UPDATE',(ids,)).fetchall()
    members = []
    blocked = []
    bases = {b['service_id']:b['fields'] for b in proposal['bases']}
    for key,original,draft,rev in db.execute("""SELECT c.source_key,c.original,h.draft,h.revision_id
        FROM editorial.catalogue_cards c JOIN editorial.catalogue_heads h USING(source_key)
        WHERE c.source_key=ANY(%s) ORDER BY c.source_key""",(ids,)):
        fields = {**baseline(original),**draft.get('edits',{})}
        if fields!=bases.get(key):
            blocked.append('Base cambiata · '+fields['name'])
        members.append(dict(service_id=key,fields=fields,name=fields['name'],revision=str(rev)))
    if len(members)!=len(ids) or not members:
        raise HTTPException(409)
    if db.execute('SELECT 1 FROM editorial.catalogue_queue WHERE source_key=ANY(%s)',(ids,)).fetchone():
        blocked.append('Decidi prima le proposte sui servizi collegati.')
    previous = latest(db).get(pid)
    token = fingerprint([proposal,members,blocked,previous])
    return dict(preview_token=token,kind=proposal['kind'],action=proposal['action'],members=members,
                result={**members[0]['fields'],**proposal['result']['fields']},retained_ids=ids,
                related=[],origins={},order=['Registra solo il piano di identità'],blocked=blocked,
                conflicts=[],reviewer_options=[],overrides={},previous_receipt=(previous or {}).get('receipt'))


@router.post('/api/queue/reconciliation-preview')
def preview(data: dict):
    """Expose the exact current members and non-mutating result."""
    with connect() as db:
        return plan(db,data)


def decide(db,data):
    """Persist an auditable decision without changing any service, location or provider."""
    receipt = str(UUID(data['request_key']))
    key = PREFIX+receipt
    current = plan(db,data)
    saved = db.execute('SELECT digest,payload FROM editorial.catalogue_archives WHERE archive=%s',(key,)).fetchone()
    if saved and saved[0]==fingerprint(data):
        return saved[1]
    if saved or current['preview_token']!=data['preview_token'] or (current['blocked'] and data['action']=='approved_plan'):
        raise HTTPException(409)
    if data['action'] not in ('approved_plan','rejected','deferred') or not data['note'].strip():
        raise HTTPException(422)
    return db.execute("""INSERT INTO editorial.catalogue_archives SELECT %s,%s,
        %s::jsonb || jsonb_build_object('actor',governance.current_actor(),'at',now()),now() RETURNING payload""",
        (key,fingerprint(data),Jsonb(dict(data,receipt=receipt,plan=current)))).fetchone()[0]


@router.post('/api/queue/reconciliation-decision')
def decision(data: dict):
    """Reject concurrent changes and malformed decisions."""
    try:
        with connect() as db:
            return decide(db,data)
    except (ValueError,TypeError,KeyError) as exc:
        raise HTTPException(422) from exc
