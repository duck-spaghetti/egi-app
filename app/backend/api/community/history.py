"""Read-only, paginated access to original findings, identity checks and new cards."""
from fastapi import APIRouter, Query, Request
from .local import connect
from .catalogue import archive

router = APIRouter()


KINDS = {'moderazione': 'Moderazione', 'identita': 'Identità', 'modifiche': 'Modifiche',
         'segnalazioni': 'Segnalazioni', 'stato': 'Stato'}
MONTHS = ('gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic')

# Dated facts of one preparation's cards, grouped per day, kind and producer; undated decisions stay out.
EVENTS = """WITH m AS (SELECT DISTINCT source_key FROM editorial.preparation_members
        WHERE %(p)s::uuid IS NULL OR preparation_id=%(p)s::uuid),
    ev AS (
        SELECT (f.payload->>'created_at')::timestamptz AS at, 'moderazione' AS kind, 'rilievi' AS what, f.payload->>'producer' AS actor
        FROM editorial.catalogue_findings f WHERE f.payload->>'service_id' IN (SELECT source_key FROM m)
        UNION ALL
        SELECT e.recorded_at, 'moderazione', 'decisioni', e.actor::text
        FROM editorial.catalogue_events e WHERE e.source_key IN (SELECT source_key FROM m)
        UNION ALL
        SELECT (i.value->>'created_at')::timestamptz, 'identita', 'proposte', i.value->>'producer'
        FROM editorial.catalogue_archives a CROSS JOIN LATERAL jsonb_each(a.payload->'identity_proposals') i
        WHERE a.archive='runtime' AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(i.value->'service_ids') s(key)
            WHERE s.key IN (SELECT source_key FROM m))
        UNION ALL
        SELECT v.created_at, 'modifiche', CASE WHEN v.version=0 THEN 'importate' ELSE 'modificate' END, NULL
        FROM editorial.catalogue_versions v WHERE v.source_key IN (SELECT source_key FROM m)
        UNION ALL
        SELECT r.submitted_at, 'segnalazioni', 'ricevute', NULL
        FROM editorial.private_item_reports r WHERE %(p)s::uuid IS NULL OR r.preparation_id=%(p)s::uuid
        UNION ALL
        SELECT l.created_at, 'stato', 'creata', NULL
        FROM editorial.preparation_library l WHERE l.preparation_id=%(p)s::uuid)
    SELECT (at AT TIME ZONE 'Europe/Rome')::date, kind, what, actor, count(*)
    FROM ev WHERE at IS NOT NULL AND (%(k)s::text IS NULL OR kind=%(k)s::text)
    GROUP BY 1,2,3,4 ORDER BY 1 DESC, 5 DESC LIMIT 200"""


def event_text(what, count):
    """Describe one grouped fact in the moderator's words."""
    n = f'{count:,}'.replace(',', '.')
    one = count == 1
    return {'rilievi': f'{n} {"rilievo da valutare" if one else "rilievi da valutare"}',
            'decisioni': f'{n} {"decisione di moderazione" if one else "decisioni di moderazione"}',
            'proposte': f'{n} {"proposta di identità" if one else "proposte di identità"}',
            'importate': f'{n} {"scheda importata" if one else "schede importate"}',
            'modificate': f'{n} {"scheda modificata" if one else "schede modificate"}',
            'ricevute': f'{n} {"segnalazione ricevuta" if one else "segnalazioni ricevute"}',
            'creata': 'Preparazione creata'}[what]


def timeline(rows):
    """Group the read by day, newest first, keeping each fact's kind for filtering and links."""
    days = []
    for day, kind, what, actor, count in rows:
        if not days or days[-1]['day'] != day:
            days.append({'day': day, 'label': f'{day.day} {MONTHS[day.month - 1]} {day.year}', 'events': []})
        days[-1]['events'].append({'kind': kind, 'kind_label': KINDS[kind], 'text': event_text(what, count),
            'actor': actor or ('Sistema' if kind in ('modifiche', 'stato') else '')})
    return days


@router.get('/community/storico')
def history(request: Request, section: str='eventi', tipo: str|None=None, page: int=Query(1,ge=1)):
    """Keep archived proposals out of operational actions."""
    # The protection layer binds the verified preparation; rows outside its members are not its history.
    preparation = getattr(request.state, 'preparation_id', None)
    kind = tipo if tipo in KINDS else None
    if section=='eventi':
        with connect() as db:
            days = timeline(db.execute(EVENTS, {'p': preparation, 'k': kind}).fetchall())
        return request.app.state.resources.templates.TemplateResponse(request=request,name='community/history.html',
            context=dict(rows=[],days=days,kinds=KINDS,kind=kind,section=section,page=1,more=False))
    with connect() as db:
        if section=='identita':
            data = db.execute("""WITH a AS MATERIALIZED (
                SELECT payload->'identity_proposals' AS items FROM editorial.catalogue_archives WHERE archive='runtime')
                SELECT key,value FROM a CROSS JOIN LATERAL jsonb_each(items)
                WHERE %(p)s::uuid IS NULL OR EXISTS (SELECT 1 FROM editorial.preparation_members m
                    WHERE m.preparation_id=%(p)s::uuid AND m.source_key IN (SELECT jsonb_array_elements_text(value->'service_ids')))
                ORDER BY key LIMIT 21 OFFSET %(o)s""",{'p':preparation,'o':(page-1)*20}).fetchall()
        elif section=='nuove':
            data = [(r['id'],r) for r in archive(db,'metadata')['seeds']]
        else:
            data = db.execute("""SELECT f.archive||' · '||f.run||' · '||f.finding,
                f.payload || jsonb_build_object('eventi', (SELECT jsonb_agg(e ORDER BY e.version)
                FROM editorial.catalogue_events e WHERE (e.archive,e.run,e.finding)=(f.archive,f.run,f.finding)))
                FROM editorial.catalogue_findings f
                WHERE %(p)s::uuid IS NULL OR EXISTS (SELECT 1 FROM editorial.preparation_members m
                    WHERE m.preparation_id=%(p)s::uuid AND m.source_key=f.payload->>'service_id')
                ORDER BY f.archive,f.run,f.finding LIMIT 21 OFFSET %(o)s""",
                {'p':preparation,'o':(page-1)*20}).fetchall()
    return request.app.state.resources.templates.TemplateResponse(request=request,name='community/history.html',
        context=dict(rows=data[:20],section=section,page=page,more=len(data)>20))


@router.get('/api/queue/table')
def table():
    """Return latest table annotations independent of approved service revisions."""
    with connect() as db:
        return dict(db.execute("""SELECT DISTINCT ON (payload->>'key') payload->>'key',payload
            FROM editorial.catalogue_archives WHERE archive LIKE 'table/%'
            ORDER BY payload->>'key',(payload->>'version')::int DESC"""))


@router.post('/api/queue/table')
def note(data: dict):
    """Append a versioned annotation without overwriting shared entities."""
    import hashlib
    import json
    from fastapi import HTTPException
    from psycopg.types.json import Jsonb
    key,value = data.get('key'),data.get('value')
    if not isinstance(key,str) or not key.startswith(('entity.','fields.')) or not isinstance(value,dict):
        raise HTTPException(422)
    digest = hashlib.sha256(json.dumps(data,sort_keys=True).encode()).hexdigest()
    prefix = 'table/'+hashlib.sha256(key.encode()).hexdigest()+'/'
    with connect() as db:
        db.execute('SELECT pg_advisory_xact_lock(hashtext(%s))',(prefix,))
        version = db.execute('SELECT count(*) FROM editorial.catalogue_archives WHERE archive LIKE %s',(prefix+'%',)).fetchone()[0]
        if version!=data.get('version'):
            raise HTTPException(409)
        return db.execute("""INSERT INTO editorial.catalogue_archives SELECT %s,%s,
            jsonb_build_object('key',%s::text,'value',%s::jsonb,'version',%s::int,
                'actor',governance.current_actor(),'at',now()),now() RETURNING payload""",
            (prefix+str(version+1),digest,key,Jsonb(value),version+1)).fetchone()[0]
