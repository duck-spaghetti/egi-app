"""Read-only, paginated access to original findings, identity checks and new cards."""
from fastapi import APIRouter, Query, Request
from .local import connect
from .catalogue import archive

router = APIRouter()


@router.get('/community/storico')
def history(request: Request, section: str='revisioni', page: int=Query(1,ge=1)):
    """Keep archived proposals out of operational actions."""
    # The protection layer binds the verified preparation; rows outside its members are not its history.
    preparation = getattr(request.state, 'preparation_id', None)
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
