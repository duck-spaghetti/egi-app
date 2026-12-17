"""Scoped site reads/writes over B101; geography is factual and separately authorized.

The existing library owns error/budget translation; LocalSessions owns identity.
C owns selection/facts presentation. This module never decides publication.
"""
import json
from urllib.parse import urlencode
from uuid import UUID

from fastapi import APIRouter, Request
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from .catalogue_reads import CatalogueReads
from .library import Library, LibraryFailure
from .preparations import BASE, LibraryRoute

GEOGRAPHY_FIELDS = frozenset(('state','valid','latitude','longitude','precision',
    'method','directions','banner','useful','declared_doubt_pending','staged'))
SITE_FIELDS = frozenset(('binding_id','binding_version_id','site_id','site_version_id',
    'label','address','history_availability'))


def display_facts(value):
    """Keep the CM display grammar without source payloads or editorial notes."""
    result=CatalogueReads.display_details(value)
    if 'directions' in value:
        result['directions']=value['directions']
    return result


def read_sites(db, preparation, item, version=None, *, geographic=False):
    """Read exact owned bindings and current A095 projections in the same RR."""
    value=db.execute('SELECT editorial.read_preparation_sites(%s,%s,%s)',
        (preparation,item,version)).fetchone()[0]
    installed=db.execute("SELECT to_regprocedure('editorial.read_geographic_site(uuid,uuid,uuid)') IS NOT NULL").fetchone()[0]
    result={key:value[key] for key in ('schema_version','preparation_id','item_id',
        'item_version_id','target_kind','selection_required')}
    result['common']=display_facts(value.get('common',{}))
    result['geography_available']=bool(installed and version is None)
    result['sites']=[]
    for site in value['sites']:
        current={key:value for key,value in site.items() if key in SITE_FIELDS}
        geo=site.get('geography') or {}
        if installed and version is None:
            geo=db.execute('SELECT editorial.read_geographic_site(%s,%s,%s)',
                (preparation,item,site['binding_id'])).fetchone()[0]['geography']
        current['geography']={key:value for key,value in geo.items() if key in GEOGRAPHY_FIELDS}
        current['specific']=display_facts(site.get('specific',{}))
        # Preserve absent vs explicit empty: display_facts fills optional arrays.
        current['specific']={key:current['specific'][key] for key in site.get('specific',{}) if key in current['specific']}
        current['effective']=display_facts(site.get('effective',{}))
        current['inherited_keys']=site.get('inherited_keys',[])
        current['actions']=[]
        if geographic and installed and version is None:
            descriptor=db.execute('SELECT editorial.preparation_descriptor(%s)',(preparation,)).fetchone()[0]
            if descriptor['capabilities']['edit']['available']:
                current['actions']=[{'key':'geography','available':True,'label':'Esamina la posizione di questa sede',
                    'href':f'/community/geografia/{preparation}/{item}?'+urlencode({'binding':site['binding_id']})}]
        result['sites'].append(current)
    return Library.bounded(result)


def mount_sites(application, sessions):
    """Opt in once to scoped site transport without changing the public app."""
    if getattr(application.state,'preparation_sites_reader',None) is not None:
        raise ValueError('site routes already mounted')
    router=APIRouter(route_class=LibraryRoute)

    def provider(request,preparation,item,mutation=False):
        """Bind scope and identity to this operation, using RR only for reads."""
        return Library(sessions.transactions(request,mutation=mutation,preparation_id=preparation,
            item_id=item,purpose='library',repeatable_read=not mutation))

    def read(request,preparation,item,version=None):
        """Expose current facts only when the exact geographic factory is installed."""
        factory=getattr(application.state,'community_geography_factory',None)
        geographic=getattr(factory,'site_review_version',None)==1
        value=provider(request,preparation,item).run(lambda db:read_sites(db,preparation,item,version,geographic=geographic))
        selected=request.query_params.get('binding')
        if selected is not None:
            try:selected=str(UUID(selected))
            except ValueError:raise LibraryFailure(422,'invalid_request') from None
            if not any(site['binding_id']==selected for site in value['sites']):
                raise LibraryFailure(404,'preparation_not_found')
        value['selected_binding_id']=selected
        return value

    @router.get(BASE+'/{preparation}/schede/{item}/sedi')
    def sites(request:Request,preparation:UUID,item:UUID,version:UUID|None=None):
        """Read one current or retained item, never a parent as authorization."""
        return read(request,preparation,item,version)

    @router.post(BASE+'/{preparation}/schede/{item}/sedi')
    async def save(request:Request,preparation:UUID,item:UUID):
        """Explicitly save owned site operations with CAS and retry receipt."""
        current=provider(request,preparation,item,True)
        raw=bytearray()
        async for part in request.stream():
            raw.extend(part)
            if len(raw)>262144:raise LibraryFailure(413,'page_too_large')
        try:data=json.loads(raw)
        except (ValueError,UnicodeDecodeError):raise LibraryFailure(422,'invalid_request') from None
        if not isinstance(data,dict) or set(data)!= {'expected_item_version','operations','reason','request_key'}:
            raise LibraryFailure(422,'invalid_request')
        if not isinstance(data['reason'],str) or not 1<=len(data['reason'].strip())<=1000:
            raise LibraryFailure(422,'invalid_request')
        if not isinstance(data['operations'],list) or not 1<=len(data['operations'])<=200:
            raise LibraryFailure(422,'invalid_request')
        expected=Library.identifier(data['expected_item_version']);key=Library.identifier(data['request_key'])
        return await run_in_threadpool(current.run,lambda db:Library.bounded(db.execute(
            'SELECT editorial.save_preparation_sites(%s,%s,%s,%s,%s,%s)',
            (preparation,item,expected,Jsonb(data['operations']),data['reason'],key)).fetchone()[0]))

    application.state.preparation_sites_reader=read
    application.include_router(router)
