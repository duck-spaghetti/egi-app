"""Explicit approval of an exact card and its displayed unpublished dependencies."""
import asyncio
import psycopg
from ...geocoding import Geocoder, ResolutionRequest
from ...geocoding.registry import ConnectedRegistry
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from urllib.parse import parse_qs

from .local import connect

router = APIRouter()


def dependencies(db, revision):
    """Pin new organization and location heads independently of the service."""
    return [dict(kind=kind,revision=str(rev),name=name,public=str(public) if public else None)
            for kind,rev,name,public in db.execute("""SELECT r.entity_kind,r.revision_id,
            coalesce(b->>'name', b#>>'{addresses,0,formatted}'),p.revision_id
            FROM governance.working_heads w JOIN governance.entity_revisions r USING(revision_id)
            LEFT JOIN governance.published_heads p ON p.entity_id=w.entity_id
            CROSS JOIN LATERAL editorial.revision_body(r.revision_id) b
            WHERE w.entity_id IN (SELECT location_id FROM data.service_places WHERE revision_id=%s
               UNION SELECT organization_id FROM data.service_organizations WHERE revision_id=%s)
            ORDER BY r.entity_id""",(revision,revision))]


@router.get('/api/queue/dependencies')
def check(revision: str):
    """Describe the exact linked entities that must be published together."""
    with connect() as db:
        return dependencies(db,revision)


def publish(db, data):
    """Approve explicitly confirmed dependencies and the service in one transaction."""
    key,rev = data['service_id'],data['revision']
    db.execute('SELECT service_id FROM editorial.catalogue_cards WHERE source_key=%s FOR UPDATE',(key,))
    current = db.execute('SELECT h.revision_id,h.version,p.revision_id FROM editorial.catalogue_heads h JOIN editorial.catalogue_cards c USING(source_key) LEFT JOIN governance.published_heads p ON p.entity_id=c.service_id WHERE h.source_key=%s',(key,)).fetchone()
    if not current or str(current[0])!=rev or current[1]!=data['version'] or (str(current[2]) if current[2] else None)!=data['public_revision']:
        raise HTTPException(409,'Versione superata')
    links = dependencies(db,rev)
    if links!=data['dependencies']:
        raise HTTPException(409,'Dipendenze cambiate')
    for link in links:
        if link['public']==link['revision']:
            continue
        if link['public'] and not db.execute('''SELECT 1 FROM editorial.catalogue_jobs j
            JOIN data.location_revisions l ON l.entity_id=j.location_id
            WHERE j.source_key=%s AND j.stage='resolved' AND l.revision_id=%s''',(key,link['revision'])).fetchone():
            raise HTTPException(409,'Dipendenza condivisa modificata. Riesamina la sede o l’ente.')
        target = link['revision']
        decision = db.execute("SELECT governance.review_revision(%s,%s,'approved','Conferma dipendenza Community')",(target,link['public'])).fetchone()[0]
        db.execute("SELECT governance.publish_revision(%s,%s,%s)",(target,decision,link['public']))
    if rev==data['public_revision']:
        return dict(publication=rev)
    result = db.execute('SELECT editorial.publish_card(%s,%s,%s,%s)',(key,data['version'],rev,data['public_revision'])).fetchone()
    return dict(publication=result[0])


@router.post('/api/queue/publish')
def approve(data: dict):
    """Return conflicts without exposing private database errors."""
    try:
        with connect() as db:
            return publish(db,data)
    except (KeyError,psycopg.Error) as exc:
        raise HTTPException(409,'Controlla versione, dati obbligatori, proposte aperte e sedi collegate.') from exc


@router.get('/community/geocoding')
def jobs(request: Request, cerca: str = ''):
    """Present unresolved addresses with their service and current job identifier."""
    with connect() as db:
        rows = db.execute("""SELECT j.job,j.address,c.summary->>'name' FROM editorial.catalogue_jobs j
            JOIN editorial.catalogue_cards c USING(source_key) WHERE stage='pending' ORDER BY created_at""").fetchall()
        result = None
        for job, address, _ in rows:
            if str(job) == cerca:
                country = request.app.state.resources.configuration.policy.fallback.country_code
                result = registry_position(db, address, country, cerca)
                break
    return request.app.state.resources.templates.TemplateResponse(request=request,name='community/jobs.html',
        context={'rows':rows, 'selected_job':cerca, 'result':result})


class LocalRegistry(ConnectedRegistry):
    """Use the local operator and the private lookup function on the isolated socket."""

    lookup_query = """SELECT editorial.lookup_civic_points(%s,%s,%s) AS result
                      WHERE governance.current_actor() IS NOT NULL"""


def registry_position(db, address, country, job):
    """Query only the verified local civic registry, without writing or calling providers."""
    resolver = Geocoder(LocalRegistry(db))
    normalized = resolver.normalize(address)
    if not normalized.country:
        normalized = resolver.normalize(dict(text=address, country=country))
    return asyncio.run(resolver.resolve(ResolutionRequest(normalized, input_revision=job)))


@router.post('/community/geocoding')
async def resolve(request: Request):
    """Apply a manually checked position to the exact pending address only."""
    from starlette.concurrency import run_in_threadpool
    values = parse_qs((await request.body()).decode())
    def apply():
        """Resolve the locked job on a worker connection."""
        with connect() as db:
            db.execute('SELECT editorial.resolve_catalogue_job(%s,%s,%s,%s)',
                       (values['job'][0],float(values['lat'][0]),float(values['lon'][0]),values['evidence'][0]))
    try:
        await run_in_threadpool(apply)
    except (KeyError,ValueError,psycopg.Error) as exc:
        raise HTTPException(409,'Posizione non valida o richiesta superata.') from exc
    return RedirectResponse('/community/geocoding',303)
