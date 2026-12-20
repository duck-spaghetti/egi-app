"""Compose the canonical application for a single local operator using a Unix socket."""
import os
from pathlib import Path
from uuid import UUID

import psycopg
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, Response

from . import RUN
from .citations import public_references
from ...config import Configuration, profile
from ...main import create_app
from ..directory.projection import area
from ..directory.exceptions import DirectoryError


def operator_connect():
    """Forbid remote database connections and use one transaction per operation."""
    socket = os.environ['PGHOST']
    if not Path(socket).is_absolute() or ',' in socket or os.getenv('PGHOSTADDR'):
        raise RuntimeError('private PostgreSQL socket required')
    return psycopg.connect(host=socket,dbname=os.environ['PGDATABASE'],connect_timeout=4)


def connect():
    """Use the bound verified transaction in HTTP; keep explicit native operator checks separate."""
    from .operation import CURRENT
    operation = CURRENT.get()
    return operation.connection() if operation is not None else operator_connect()


class PublishedDirectory:
    """Expose only allowlisted facts from actually published governance heads."""

    def __init__(self, policy):
        """Use the same territory profile as the map shell."""
        self.policy = policy
        with operator_connect() as db:
            self.web = db.execute("SELECT payload->'evidence_sources' FROM editorial.catalogue_archives WHERE archive=%s", (RUN,)).fetchone()[0]
            self.categories = db.execute("SELECT payload->'categories' FROM editorial.catalogue_archives WHERE archive='metadata'").fetchone()[0]

    def snapshot(self, language='it'):
        """Provide the public health and city context."""
        with operator_connect() as db:
            rows = db.execute('SELECT service_id FROM api.published_catalogue_versions').fetchall()
        return dict(territory=dict(territory_id=None,code=self.policy.territory_code),services=rows)

    def close(self):
        """Connections are already scoped to calls."""

    def vocabulary(self, language):
        """Retain the public taxonomy envelope."""
        return dict(version='community',needs=self.categories,offers=[],audiences=[],access=[],meal_times=[],course_levels=[],paths=[])

    def areas(self):
        """Use the existing area representation."""
        return [area(self.snapshot(),self.policy)]

    def services(self, selection=None, identifier=None):
        """Read published versions only. Never return the internal draft envelope."""
        if selection and selection.area_id != 1:
            raise DirectoryError(404)
        with operator_connect() as db:
            records = db.execute("""SELECT p.service_id,c.original,v.draft,l.entity_id,l.longitude,l.latitude
              FROM api.published_catalogue_versions p JOIN editorial.catalogue_cards c USING(service_id)
              JOIN editorial.catalogue_versions v ON v.revision_id=p.revision_id
              LEFT JOIN data.service_places sp ON sp.revision_id=p.revision_id
              LEFT JOIN governance.published_heads h ON h.entity_id=sp.location_id
              LEFT JOIN data.location_revisions l ON l.revision_id=h.revision_id
              WHERE (%s::text IS NULL OR p.service_id::text=%s) ORDER BY p.service_id LIMIT %s""",(identifier,identifier,selection.limit if selection else 5000)).fetchall()
        return [public_card(*record,self.web,self.categories) for record in records]

    def detail(self, identifier, language):
        """Resolve only a published UUID."""
        for card in self.services(identifier=str(identifier)):
            if card['id']==str(identifier):
                return card
        raise DirectoryError(404)

    def points(self):
        """Supply transport with valid published geometry only."""
        with operator_connect() as db:
            return {str(k):(lon,lat) for k,lon,lat in db.execute('''SELECT DISTINCT l.entity_id,l.longitude,l.latitude
                FROM api.published_catalogue_versions p JOIN data.service_places sp USING(revision_id)
                JOIN governance.published_heads h ON h.entity_id=sp.location_id
                JOIN data.location_revisions l ON l.revision_id=h.revision_id
                WHERE l.latitude IS NOT NULL AND l.longitude IS NOT NULL''')}


def public_card(sid, original, draft, location, lon, lat, web, categories=()):
    """Project supported card fields, excluding private notes, original payloads and receipts."""
    values = draft.get('edits',{})
    title = values.get('name',original['name'])
    point = dict(type='Point',coordinates=[lon,lat]) if lon is not None and lat is not None else None
    address = values.get('address',original.get('place',{}).get('address',''))
    result = dict(id=str(sid),name=title,service_title=title,category=original.get('category'),
                  needs=original.get('needs',[]),operational_status=values.get('operational_status',original.get('operational_status')),
                  description=values.get('description',original.get('r2_detail',{}).get('description') or original.get('description','')),
                  place=dict(id=str(location) if location else None,address=address,geometry=point))
    detail = {}
    for key,allowed in dict(contacts='channel value display',prestations='label category code prestation_id',
                            conditions='type text scope scope_ref combination scope_uncertain',costs='state amount currency scope scope_ref',schedules='scope text scope_ref prestation_refs calendar_state intervals appointment_required all_day valid_from valid_to review_state').items():
        rows = values.get(key,original.get('r2_detail',{}).get(key,[]))
        detail[key] = [{k:v for k,v in row.items() if k in allowed.split()} for row in rows]
    for row in detail['schedules']:
        row['intervals'] = [{k:v for k,v in interval.items() if k in ('start','end','weekday','overnight')}
                            for interval in row.get('intervals') or []]
    public_references(original.get('r2_detail',{}),draft,detail,result['description'],web)
    if 'prestations' in values and values['prestations'] != original.get('r2_detail',{}).get('prestations',[]):
        needs = list(dict.fromkeys(r['category'] for r in detail['prestations']))
        result['needs'] = needs
        primary = (result.get('category') or {}).get('code')
        if primary not in needs:
            result['category'] = next((c for c in categories if needs and c['code']==needs[0]),None)
    result['offers'] = [dict(code=r.get('code'),label=r.get('label'),need=r.get('category')) for r in detail['prestations']]
    result['contacts'] = [dict(type=r.get('channel'),value=r.get('value'),label=r.get('display') or r.get('value')) for r in detail['contacts']]
    result['r2_detail'] = dict(detail,description=result['description'])
    return result


def build(*, testing=False, configuration=None, geography=None, catalogue=False, sites=False, history=False, report_management=False, map_projection=False):
    """Install the community only in this explicit loopback composition."""
    policy = configuration.policy if configuration is not None else profile()
    actor = os.environ.get('EGI_LOCAL_OPERATOR_ACTOR')
    default = os.environ.get('EGI_LOCAL_DEFAULT_PREPARATION')
    if not actor or not default:
        raise RuntimeError('configured local operator actor and default preparation required')
    from .session import LocalSessions
    with operator_connect() as db:
        descriptor = db.execute('SELECT editorial.preparation_descriptor(%s)', (UUID(default),)).fetchone()[0]
        if descriptor['binding_kind'] != 'cm_catalogue' or descriptor['state'] != 'working':
            raise RuntimeError('working CM default preparation required')
    reader = PublishedDirectory(policy)
    sessions = LocalSessions(operator_connect, actor, testing=testing)
    cfg = configuration or Configuration(policy=policy,canonical=True,map3d_root=Path(os.environ['EGI_MAP3D_ROOT']) if os.getenv('EGI_MAP3D_ROOT') else Configuration.map3d_root)
    app = create_app(cfg,overrides={'reader':reader,'directory':reader})
    app.state.community = True
    from starlette.middleware.trustedhost import TrustedHostMiddleware
    app.add_middleware(TrustedHostMiddleware,allowed_hosts=['localhost','127.0.0.1','testserver'])

    @app.middleware('http')
    async def local_only(request: Request, call_next):
        """Prevent remote access, cross-origin changes and proxy header trust."""
        if not request.client or request.client.host not in ('127.0.0.1','::1','testclient'):
            return Response(status_code=403)
        if request.method=='POST' and request.url.path=='/community/anteprima':
            return await call_next(request)
        if request.method not in ('GET','HEAD') and request.headers.get('origin') != str(request.base_url).rstrip('/'):
            return Response(status_code=403)
        return await call_next(request)

    @app.get('/community',response_class=HTMLResponse)
    def community(request: Request):
        """Open the local workspace without a login."""
        with connect() as db:
            stats = db.execute('''SELECT count(*),count(DISTINCT nullif(summary->>'organization','')),
                (SELECT count(*) FROM editorial.catalogue_queue),
                (SELECT count(*) FROM editorial.catalogue_captures),
                (SELECT count(*) FROM editorial.catalogue_jobs WHERE stage='pending')
                FROM editorial.catalogue_cards''').fetchone()
            count = db.execute('SELECT count(*) '+OPEN).fetchone()[0]
            recent = db.execute('''SELECT c.source_key,coalesce(h.draft#>>'{edits,name}',c.summary->>'name'),
                c.summary->>'organization',c.summary#>>'{category,label}'
                FROM editorial.catalogue_cards c JOIN editorial.catalogue_heads h USING(source_key)
                ORDER BY EXISTS(SELECT FROM editorial.catalogue_queue q WHERE q.source_key=c.source_key) DESC,
                c.summary->>'name',c.source_key LIMIT 4''').fetchall()
        return request.app.state.resources.templates.TemplateResponse(request=request,name='community/home.html',
            context=dict(stats=stats,recent=recent,incoming=count))

    @app.get('/community/acquisizioni')
    def acquisitions(request: Request, page: int=1):
        """Browse actual retained acquisition metadata without rendering source HTML."""
        with connect() as db:
            rows = db.execute("""WITH a AS MATERIALIZED (SELECT archive,payload->'evidence_sources' AS sources
              FROM editorial.catalogue_archives WHERE archive IN ('runtime',%s))
              SELECT c.archive,c.source_key,a.sources->c.source_key->>'final_url'
              FROM editorial.catalogue_captures c JOIN a USING(archive)
              ORDER BY 1,2 LIMIT 31 OFFSET %s""",(RUN,max(0,page-1)*30)).fetchall()
        return request.app.state.resources.templates.TemplateResponse(request=request,name='community/sources.html',context=dict(rows=rows[:30],page=page,more=len(rows)>30))

    from .workspace import router as workspace
    app.include_router(workspace)
    from .inbox import router as incoming, OPEN
    app.include_router(incoming)
    from .catalogue import router
    from .decisions import router as decisions
    app.include_router(router)
    app.include_router(decisions)
    from .publication import router as publication
    app.include_router(publication)
    from .history import router as legacy_history
    from .candidates import router as candidates
    app.include_router(legacy_history)
    app.include_router(candidates)
    from .identity import router as identity
    app.include_router(identity)
    from .consulta import router as consulta
    app.include_router(consulta)
    from .moderation import router as moderation
    app.include_router(moderation)
    from .preparations import mount
    from .operation import install
    mount(app, sessions)
    if catalogue:
        from .catalogue_mount import mount_catalogue
        mount_catalogue(app, sessions, default)
    if map_projection:
        if not catalogue:
            raise ValueError('Map projection requires the explicit catalogue composition')
        from .map_projection_routes import mount_map_projections
        mount_map_projections(app, sessions, default)
    if geography is not None:
        factory = geography(app, sessions)
        if not callable(factory) or not any(getattr(route, 'path', '') == '/community/geografia/{preparation_id}/{item_id}' for route in app.routes):
            raise RuntimeError('incomplete geographic provider mount')
        app.state.community_geography_factory = factory
        app.state.community_geography_available = True
    if sites:
        from .preparation_sites import mount_sites
        mount_sites(app, sessions)
    if history:
        from .preparation_history import mount_history
        mount_history(app, sessions)
    if report_management:
        from .report_management import mount_report_management
        mount_report_management(app,sessions)
    install(app, sessions, default)

    return app
