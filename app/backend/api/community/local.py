"""Compose the canonical application for a single local operator using a Unix socket."""
import os
from pathlib import Path

import psycopg
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, Response

from ...config import Configuration, profile
from ...main import create_app
from ..directory.projection import area
from ..directory.exceptions import DirectoryError


def connect():
    """Forbid remote database connections and use one transaction per operation."""
    socket = os.environ['PGHOST']
    if not Path(socket).is_absolute() or ',' in socket or os.getenv('PGHOSTADDR'):
        raise RuntimeError('private PostgreSQL socket required')
    return psycopg.connect(host=socket,dbname=os.environ['PGDATABASE'],connect_timeout=4)


class PublishedDirectory:
    """Expose only allowlisted facts from actually published governance heads."""

    def __init__(self, policy):
        """Use the same territory profile as the map shell."""
        self.policy = policy
        with connect() as db:
            self.categories = db.execute("SELECT payload->'categories' FROM editorial.catalogue_archives WHERE archive='metadata'").fetchone()[0]

    def snapshot(self, language='it'):
        """Provide the public health and city context."""
        with connect() as db:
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

    def services(self, selection=None):
        """Read published versions only. Never return the internal draft envelope."""
        if selection and selection.area_id != 1:
            raise DirectoryError(404)
        with connect() as db:
            records = db.execute("""SELECT p.service_id,c.original,v.draft,l.entity_id,l.longitude,l.latitude
              FROM api.published_catalogue_versions p JOIN editorial.catalogue_cards c USING(service_id)
              JOIN editorial.catalogue_versions v ON v.revision_id=p.revision_id
              LEFT JOIN data.service_places sp ON sp.revision_id=p.revision_id
              LEFT JOIN governance.published_heads h ON h.entity_id=sp.location_id
              LEFT JOIN data.location_revisions l ON l.revision_id=h.revision_id
              ORDER BY p.service_id LIMIT %s""",(selection.limit if selection else 5000,)).fetchall()
        return [public_card(*record) for record in records]

    def detail(self, identifier, language):
        """Resolve only a published UUID."""
        for card in self.services():
            if card['id']==str(identifier):
                return card
        raise DirectoryError(404)

    def points(self):
        """Supply transport with valid published geometry only."""
        return {r['place']['id']:tuple(r['place']['geometry']['coordinates']) for r in self.services() if r['place']['geometry']}


def public_card(sid, original, draft, location, lon, lat):
    """Project supported card fields, excluding private notes, original payloads and receipts."""
    values = draft.get('edits',{})
    title = values.get('name',original['name'])
    point = dict(type='Point',coordinates=[lon,lat]) if lon is not None and lat is not None else None
    address = values.get('address',original.get('place',{}).get('address',''))
    result = dict(id=str(sid),name=title,service_title=title,category=original.get('category'),
                  needs=original.get('needs',[]),operational_status=values.get('operational_status',original.get('operational_status')),
                  description=values.get('description',original.get('description','')),
                  place=dict(id=str(location) if location else None,address=address,geometry=point))
    detail = {}
    for key,allowed in dict(contacts='channel value display',prestations='label category code prestation_id',
                            conditions='type text',costs='type amount currency',schedules='scope intervals appointment h24').items():
        rows = values.get(key,original.get('r2_detail',{}).get(key,[]))
        detail[key] = [{k:v for k,v in row.items() if k in allowed.split()} for row in rows]
    result['offers'] = [dict(code=r.get('code'),label=r.get('label'),need=r.get('category')) for r in detail['prestations']]
    result['contacts'] = [dict(type=r.get('channel'),value=r.get('value'),label=r.get('display') or r.get('value')) for r in detail['contacts']]
    result['r2_detail'] = dict(detail,description=result['description'])
    return result


def build():
    """Install the community only in this explicit loopback composition."""
    policy = profile()
    reader = PublishedDirectory(policy)
    cfg = Configuration(policy=policy,canonical=True,map3d_root=Path(os.environ['EGI_MAP3D_ROOT']) if os.getenv('EGI_MAP3D_ROOT') else Configuration.map3d_root)
    app = create_app(cfg,overrides={'reader':reader,'directory':reader})
    app.state.community = True

    @app.middleware('http')
    async def local_only(request: Request, call_next):
        """Prevent remote access, cross-origin changes and proxy header trust."""
        if not request.client or request.client.host not in ('127.0.0.1','::1','testclient'):
            return Response(status_code=403)
        if request.method not in ('GET','HEAD') and request.headers.get('origin') != str(request.base_url).rstrip('/'):
            return Response(status_code=403)
        return await call_next(request)

    @app.get('/community',response_class=HTMLResponse)
    def community(request: Request):
        """Open the local workspace without a login."""
        return request.app.state.resources.templates.TemplateResponse(request=request,name='community/home.html',context={})

    @app.get('/community/acquisizioni')
    def acquisitions(request: Request):
        """Browse actual retained acquisition metadata without rendering source HTML."""
        with connect() as db:
            rows = db.execute("""SELECT c.archive,c.source_key,a.payload->'evidence_sources'->c.source_key->>'final_url'
              FROM editorial.catalogue_captures c JOIN editorial.catalogue_archives a USING(archive)
              WHERE c.archive='reviewer-tools-pilot/runtime' ORDER BY 2""").fetchall()
        return request.app.state.resources.templates.TemplateResponse(request=request,name='community/sources.html',context={'rows':rows})

    from .catalogue import router
    from .decisions import router as decisions
    app.include_router(router)
    app.include_router(decisions)
    return app
