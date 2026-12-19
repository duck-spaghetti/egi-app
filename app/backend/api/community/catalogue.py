"""Read the Community catalogue, operational queue and retained evidence from PostgreSQL."""
from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import StreamingResponse
from starlette.background import BackgroundTask
from fastapi import Request
from .workspace import page
from . import RUN
from .local import connect

router = APIRouter()



def archive(db, key):
    """Read a small named archive, never the bulk historical payload."""
    return db.execute('SELECT payload FROM editorial.catalogue_archives WHERE archive=%s',(key,)).fetchone()[0]


@router.get('/community/catalogo')
def catalogue_page(request: Request):
    """Serve the editor shell in the local application only."""
    return page(request,'catalogue')


@router.get('/api/catalogue')
def catalogue():
    """Return one catalogue of summaries with lazy service details."""
    with connect() as db:
        data = archive(db,'metadata')
        rows = [r[0] for r in db.execute('SELECT summary FROM editorial.catalogue_cards ORDER BY source_key')]
        concepts = [dict(concept_key=c['key'],category=c['category'],label=c['label']) for c in data['concepts']]
        return dict(rows=rows,concepts=concepts,categories=data['categories'],isolated_run=True)


@router.get('/api/service')
def service(id: str):
    """Return one original card, keeping later edits separate."""
    with connect() as db:
        row = db.execute('SELECT original FROM editorial.catalogue_cards WHERE source_key=%s',(id,)).fetchone()
        if not row:
            raise HTTPException(404)
        return row[0]


@router.get('/api/queue')
def queue():
    """Project active work and preserve prior decisions on the history tab."""
    with connect() as db:
        run = archive(db,RUN)
        drafts = {}
        for key,version,draft,rev,pub,entity in db.execute("""SELECT h.source_key,h.version,h.draft,h.revision_id,p.revision_id,c.service_id
                FROM editorial.catalogue_heads h JOIN editorial.catalogue_cards c USING(source_key)
                LEFT JOIN governance.published_heads p ON p.entity_id=c.service_id"""):
            drafts[key] = dict(draft,version=version,revision=rev,public_revision=pub,entity=entity)
        for key,stage,changed in db.execute('''SELECT j.source_key,j.stage,w.revision_id IS DISTINCT FROM p.revision_id FROM editorial.catalogue_jobs j
            JOIN editorial.catalogue_heads h USING(source_key) JOIN data.service_places sp USING(revision_id,location_id)
            JOIN governance.working_heads w ON w.entity_id=j.location_id
            LEFT JOIN governance.published_heads p ON p.entity_id=j.location_id'''):
            drafts[key]['geocoding']=stage
            drafts[key]['position_ready']=changed and stage=='resolved'
        active = []
        history = {}
        for key,fid,payload,decision in db.execute('SELECT source_key,finding,payload,decision FROM editorial.catalogue_queue'):
            assertions = [a for a in run['assertions'].values() if a['proposal']['id']==fid]
            changes = drafts[key].get('edits',{})
            stale = any(field in changes and changes[field]!=v for field,v in payload['dependencies'].items())
            active.append(dict(payload,decision=decision,assertions=assertions,stale=stale,proof_scope_warnings=[]))
        for key,title,when,action in db.execute("""SELECT f.source_key,f.payload->>'title',f.payload->>'created_at',
                coalesce(e.decision,f.payload->'decision')->>'action' FROM editorial.catalogue_findings f
                LEFT JOIN LATERAL (SELECT decision FROM editorial.catalogue_events x WHERE x.archive=f.archive
                  AND x.run=f.run AND x.finding=f.finding ORDER BY version DESC LIMIT 1) e ON true
                WHERE NOT EXISTS (SELECT FROM editorial.catalogue_queue a WHERE
                  (a.archive,a.run,a.finding)=(f.archive,f.run,f.finding))"""):
            history.setdefault(key,[]).append(dict(label=title+' · '+action,time=when or ''))
        from .identity import latest
        receipts = latest(db)
        identities = [dict(p,decision=receipts.get(k),related=[],assertions=[],proof_scope_warnings=[])
                      for k,p in run['identity_proposals'].items()]
        subsets = db.execute("""SELECT payload->'document' FROM editorial.catalogue_archives
            WHERE archive LIKE 'browser/%' AND payload->>'key'='egi-moderation-subsets-v1'
            ORDER BY imported_at DESC LIMIT 1""").fetchone()
        return dict(subsets=subsets[0] if subsets else [],drafts=drafts,history=history,findings=active,identity_proposals=identities,identity_checklists=run['identity_checklists'],
                    field_reviews=run['field_reviews'],review_batches=run['review_batches'],
                    evidence_sources=run['evidence_sources'],groups={},group_links={},editorial_rules={})


@router.get('/api/source')
def source(request: Request, id: str, start: int=0, end: int | None=None):
    """Return an exact excerpt from the selected retained source."""
    remote = getattr(request.app.state, 'object_archive', None)
    if remote is not None:
        from .operation import CURRENT
        operation = CURRENT.get()
        if operation is None:
            raise HTTPException(503, 'archive_context_required')
        alias = remote.resolve(operation.verified, operation.preparation, RUN, id)
        if alias is not None:
            from .archive_reader import excerpt
            with remote.open(operation.verified, operation.preparation,
                             alias['acquisition_id'], alias['extraction_id']) as stream:
                text, stop = excerpt(stream,start,end)
            with connect() as db:
                metadata = archive(db,RUN)['evidence_sources'][id]
            return dict(source=metadata,text=text,start=start,end=stop)
    with connect() as db:
        row = db.execute('SELECT extracted FROM editorial.catalogue_captures WHERE archive=%s AND source_key=%s',(RUN,id)).fetchone()
        if not row:
            raise HTTPException(404)
        end = len(row[0]) if end is None else end
        if not 0 <= start <= end <= len(row[0]):
            raise HTTPException(422)
        return dict(source=archive(db,RUN)['evidence_sources'][id],text=row[0][start:end],start=start,end=end)


@router.get('/api/source-original')
def original(request: Request, id: str, archive: str=RUN):
    """Download immutable original bytes as an attachment."""
    remote = getattr(request.app.state, 'object_archive', None)
    if remote is not None:
        from .operation import CURRENT
        operation = CURRENT.get()
        if operation is None:
            raise HTTPException(503, 'archive_context_required')
        alias = remote.resolve(operation.verified, operation.preparation, archive, id)
        if alias is not None:
            lease = remote.open(operation.verified,operation.preparation,alias['acquisition_id'])
            stream = lease.__enter__()
            closed = False
            def close():
                """Release the private cache lease exactly once, including cancellations."""
                nonlocal closed
                if not closed:
                    closed = True
                    lease.__exit__(None,None,None)
            def chunks():
                """Keep the verified cache lease until the bounded download finishes."""
                try:
                    while block := stream.read(1024*1024):
                        yield block
                finally:
                    close()
            return StreamingResponse(chunks(),media_type='application/octet-stream',background=BackgroundTask(close),headers={
                'Content-Disposition':'attachment; filename="fonte"','X-Content-Type-Options':'nosniff',
                'Cache-Control':'no-store'})
    with connect() as db:
        row = db.execute('SELECT original FROM editorial.catalogue_captures WHERE archive=%s AND source_key=%s',(archive,id)).fetchone()
        if not row:
            raise HTTPException(404)
        return Response(bytes(row[0]),media_type='application/octet-stream',
                        headers={'Content-Disposition':'attachment; filename="fonte"','X-Content-Type-Options':'nosniff',
                                 'Cache-Control':'no-store'})
