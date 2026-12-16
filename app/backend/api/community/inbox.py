"""Private handoff from the four local editors, with explicit same-origin confirmation."""
import hashlib
import json
from urllib.parse import parse_qs
from uuid import uuid5, NAMESPACE_URL, UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from psycopg.types.json import Jsonb
from .local import connect

router = APIRouter()
ORIGINS = {'http://localhost:4332': 'singolo', 'http://localhost:4331': 'gruppo',
           'http://127.0.0.1:4410': 'storico', 'http://127.0.0.1:4411': 'storico'}
LOCAL = "http://127.0.0.1:4420"
LIMIT = 96 * 1024 * 1024
OPEN = """FROM editorial.community_snapshots s JOIN editorial.contributions c USING(contribution_id)
          WHERE s.source_metadata->>'channel' IN ('singolo','gruppo') AND c.state IN ('new','waiting')"""


def digest(value):
    """Fingerprint content independently of JSON key order."""
    return hashlib.sha256(json.dumps(value, sort_keys=True, allow_nan=False).encode()).hexdigest()


def validate(packet, *, previewing=False):
    """Reject malformed or partial batches before writing any rows."""
    origin = packet.get('origin')
    mode = packet.get('mode')
    rows = packet.get('rows')
    if not isinstance(origin,str) or not (mode in ('singolo','gruppo') if origin==LOCAL else origin in ORIGINS and mode in ('storico',ORIGINS[origin])):
        raise HTTPException(422,'Origine non riconosciuta')
    if not isinstance(rows,list) or len(rows)>5000 or (mode=='singolo' and len(rows)!=1):
        raise HTTPException(422,'Numero di righe non valido')
    keys = set()
    for row in rows:
        if not isinstance(row,dict) or not isinstance(row.get('key'),str) or not row['key'].strip() or row['key'] in keys:
            raise HTTPException(422,'Identificativo mancante o ripetuto')
        keys.add(row['key'])
        if mode=='storico':
            if not row['key'].startswith(('egi-','egi.catalogue.local.v1.')) or 'document' not in row:
                raise HTTPException(422,'Documento non riconosciuto')
            continue
        fields = row.get('fields')
        if not isinstance(fields,dict) or any(not isinstance(fields.get(k),str) or not fields[k].strip()
                                              for k in (('name','address') if previewing and mode=='gruppo' else ('name','address','cat'))):
            raise HTTPException(422,'Completa nome, indirizzo e categoria')
        confirmed = origin == LOCAL and row.get('confirmedForReview') is True
        if fields.get('target') or (mode=='gruppo' and not previewing and row.get('ready') is not True and not confirmed):
            raise HTTPException(422,'Sono ammesse solo nuove schede pronte')
    return rows


def receive(db, packet):
    """Use external preparation identities and immutable Community snapshots, never public heads."""
    rows = validate(packet)
    mode, origin = packet['mode'], packet['origin']
    if mode!='storico':
        categories = {r[0] for r in db.execute("SELECT DISTINCT summary#>>'{category,label}' FROM editorial.catalogue_cards")}
        if any(row['fields']['cat'] not in categories for row in rows):
            raise HTTPException(422,'Seleziona una categoria del catalogo')
    added = 0
    for row in sorted(rows,key=lambda r:r['key']):
        content = row if mode != 'gruppo' else {k:v for k,v in row.items() if k != 'confirmedForReview'}
        fingerprint = digest([origin,mode,content])
        if mode=='storico':
            result = db.execute("""INSERT INTO editorial.catalogue_archives(archive,digest,payload)
                VALUES(%s,%s,%s) ON CONFLICT DO NOTHING""",
                ('browser/'+fingerprint,fingerprint,Jsonb(dict(row,origin=origin))))
            added += result.rowcount
            continue
        workspace = uuid5(NAMESPACE_URL, origin+'/'+row['key'].split('/')[0])
        item = uuid5(workspace,row['key'])
        version = uuid5(item,fingerprint)
        db.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))',(str(item),))
        if db.execute('SELECT 1 FROM editorial.community_snapshots WHERE item_version_id=%s',(version,)).fetchone():
            continue
        prior = db.execute('''SELECT contribution_id FROM editorial.community_snapshots
            WHERE item_id=%s ORDER BY submitted_at DESC LIMIT 1''',(item,)).fetchone()
        cid = db.execute("""INSERT INTO editorial.contributions(kind,author_kind)
            VALUES('new_service','community') RETURNING contribution_id""").fetchone()[0]
        fields = row['fields']
        service = dict(name=fields['name'].strip())
        if isinstance(fields.get('description'),str) and fields['description'].strip():
            service['description'] = fields['description'].strip()
        address = dict(component_id=str(uuid5(item,'address')),address_kind='physical',formatted=fields['address'].strip())
        values = dict(schema_version=1,target=dict(kind='new'),service=service,
                      location=dict(kind='new',body=dict(addresses=[address])),field_origins={},outcome='confirmed')
        db.execute("SELECT preparation.validate_body(%s,'service'),preparation.validate_body(%s,'location')",
                   (Jsonb(service),Jsonb(values['location']['body'])))
        metadata = dict(channel=mode,origin=origin,external_key=row['key'],fields=fields,
                        source=row.get('source'),digest=fingerprint)
        if mode == 'gruppo':
            metadata.update(ready=row.get('ready') is True, confirmedForReview=row.get('confirmedForReview') is True)
        db.execute("""INSERT INTO editorial.community_snapshots(contribution_id,submitted_by,preparation_id,
            item_id,item_version_id,source_id,submission_key,parent_contribution_id,values,evidence,source_metadata)
            VALUES(%s,governance.current_actor(),%s,%s,%s,
            (SELECT source_id FROM sources.registry WHERE code='community_r2'),%s,%s,%s,%s,%s)""",
            (cid,workspace,item,version,version,prior and prior[0],Jsonb(values),Jsonb(row.get('evidence',[])),Jsonb(metadata)))
        db.execute("""INSERT INTO editorial.events(contribution_id,actor_id,action)
            VALUES(%s,governance.current_actor(),'submitted')""",(cid,))
        added += 1
    return dict(added=added,existing=len(rows)-added)


def render(request, **context):
    """Never cache private documents and prevent framing the confirmation."""
    return request.app.state.resources.templates.TemplateResponse(request=request,name='community/inbox.html',
        context=context,headers={'Cache-Control':'no-store','Content-Security-Policy':"frame-ancestors 'none'"})


@router.post('/community/anteprima')
async def preview(request: Request):
    """Read-only form navigation. Only an explicit local confirmation can write."""
    origin = request.headers.get('origin')
    if origin == 'http://localhost:4420':
        origin = LOCAL
    if origin not in (*ORIGINS,LOCAL) or request.headers.get('content-type','').split(';')[0]!='application/x-www-form-urlencoded':
        raise HTTPException(403)
    body = bytearray()
    async for chunk in request.stream():
        if len(body)+len(chunk)>LIMIT:
            raise HTTPException(413,'Preparazione troppo grande')
        body.extend(chunk)
    try:
        packet = json.loads(parse_qs(body.decode(),max_num_fields=1)['packet'][0])
        packet['origin'] = origin
        validate(packet,previewing=True)
    except (ValueError,TypeError,KeyError,RecursionError) as error:
        raise HTTPException(422,'Preparazione non leggibile') from error
    with connect() as db:
        labels = db.execute("""SELECT DISTINCT summary#>>'{category,label}' FROM editorial.catalogue_cards
            WHERE summary#>>'{category,label}' IS NOT NULL ORDER BY 1""").fetchall()
    return render(request,packet=packet,labels=labels)


@router.post('/api/queue/community')
def submit(packet: dict):
    """Commit a complete selection in one transaction."""
    with connect() as db:
        return receive(db,packet)


@router.get('/community/contributi')
def inbox(request: Request, storico: bool=False, valutati: bool=False):
    """Show submissions separately from the latest automated reviewer."""
    with connect() as db:
        selection = OPEN.replace("('new','waiting')","('closed','claimed')") if valutati else OPEN
        records = db.execute('SELECT contribution_id,source_metadata,submitted_at,state,values,evidence '+selection+
                             ' ORDER BY submitted_at DESC').fetchall()
        copies = db.execute("""SELECT archive,payload->>'origin',payload->>'key',imported_at
            FROM editorial.catalogue_archives WHERE archive LIKE 'browser/%' ORDER BY imported_at DESC""").fetchall()
        restored = db.execute("""SELECT DISTINCT v.source_key,c.summary->>'name' FROM editorial.catalogue_versions v
            JOIN editorial.catalogue_cards c USING(source_key) WHERE v.draft ? 'recovery_archive' ORDER BY 2""").fetchall()
    return render(request,valutati=valutati,restored=restored,records=records,copies=copies,storico=storico,origins=ORIGINS)


@router.get('/community/recuperati/{fingerprint}')
def recovered(fingerprint: str):
    """Return one exact saved document for offline inspection."""
    with connect() as db:
        row = db.execute("""SELECT payload->'document' FROM editorial.catalogue_archives
           WHERE archive=%s AND digest=%s""",('browser/'+fingerprint,fingerprint)).fetchone()
    if not row:
        raise HTTPException(404)
    return Response(json.dumps(row[0],ensure_ascii=False),media_type='application/json',
        headers={'Content-Disposition':'attachment; filename="salvataggio.json"','Cache-Control':'no-store'})


def moderate(db, cid, expected, action):
    """Lock one private submission and keep its submitted snapshot unchanged."""
    record = db.execute('SELECT c.state,s.source_metadata '+OPEN+
                        ' AND c.contribution_id=%s FOR UPDATE OF c',(cid,)).fetchone()
    if not record or record[0]!=expected:
        raise HTTPException(409,'Contributo già valutato. Aggiorna la coda.')
    if action=='draft':
        db.execute("""UPDATE editorial.contributions SET state='claimed',waiting_reason=NULL,
            claimed_by=governance.current_actor() WHERE contribution_id=%s""",(cid,))
        db.execute("""INSERT INTO editorial.catalogue_archives(archive,digest,payload)
            VALUES(%s,%s,%s)""",('community/drafts/'+str(cid),digest(record[1]),Jsonb(record[1])))
        event = 'claimed'
    elif action=='reject':
        db.execute("""UPDATE editorial.contributions SET state='closed',waiting_reason=NULL,
            outcome='rejected',closed_by=governance.current_actor(),closed_at=now()
            WHERE contribution_id=%s""",(cid,))
        event = 'closed'
    elif action=='defer' and expected=='new':
        db.execute("""UPDATE editorial.contributions SET state='waiting',waiting_reason='evidence'
            WHERE contribution_id=%s""",(cid,))
        event = 'waiting'
    else:
        raise HTTPException(422,'Decisione non disponibile')
    db.execute("""INSERT INTO editorial.events(contribution_id,actor_id,action,details)
        VALUES(%s,governance.current_actor(),%s,%s)""",(cid,event,Jsonb(dict(decision=action))))


@router.post('/api/queue/community/{cid}')
def decision(cid: UUID, packet: dict):
    """Apply a moderation decision without publishing any service."""
    with connect() as db:
        moderate(db,cid,packet.get('expected'),packet.get('action'))
    return dict(ok=True)
