"""Mount explicit private item reports, separately from work or public revisions.

This consumer reuses B101 transactions and Library's fixed errors/bounds. It owns
no session, database connection, publication, moderation or automatic send path.
"""
import json
from uuid import UUID

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .catalogue_routes import CatalogueRoute
from .library import Library, LibraryFailure
from .operation import context_summary

BASE='/api/community/preparazioni/{preparation}/segnalazioni'
PAGE='/community/preparazioni/{preparation}/segnalazioni'


def mount_private_reports(application,sessions):
    """Install the approved internal queue using the existing request identity owner."""
    routes=APIRouter(route_class=CatalogueRoute)

    def provider(request,preparation,item=None,mutation=False):
        """Bind the exact preparation/item, never an actor or a client permission."""
        return Library(sessions.transactions(request,mutation=mutation,preparation_id=preparation,item_id=item,purpose='library'))

    def destination(request,preparation):
        """Advertise the real authorized queue from a preparation, without a new report."""
        installed=provider(request,preparation).run(lambda db:db.execute("SELECT to_regprocedure('editorial.list_private_item_reports(uuid,uuid,integer,integer)') IS NOT NULL").fetchone()[0])
        return {'available':installed,**({'href':f'/community/preparazioni/{preparation}/segnalazioni'} if installed else {})}

    application.state.private_reports_destination=destination

    def response(value):
        """Never cache a private message, its queue or receipt in shared caches."""
        return JSONResponse(value,headers={'Cache-Control':'no-store','X-EGI-Data-Status':'private-item-report'})

    def render(request,preparation,template='community/private-reports.html',descriptor=None,**context):
        """Reuse the shared shell with real contextual destinations only."""
        validate=getattr(request.app.state,'catalogue_validate_context',None)
        if 'catalogue' in request.query_params:
            if not callable(validate):raise LibraryFailure(503,'context_unavailable')
            validate(request,preparation)
        destination=getattr(request.app.state,'catalogue_map_destination',None)
        destinations={'preparations':{'available':True},'publication':{'available':False,'reason':'Pubblicazione non disponibile'}}
        if callable(destination):destinations['map']=destination(request,preparation)
        result=request.app.state.resources.templates.TemplateResponse(request=request,name=template,
            context={**context,'preparation_id':str(preparation),'current_preparation_id':str(preparation),'community_destinations':destinations,
                **({'current_preparation':context_summary(descriptor)} if descriptor else {})})
        result.headers['Cache-Control']='no-store'
        return result

    application.state.private_reports_render=render

    @routes.get(BASE)
    def listing(request:Request,preparation:UUID,item:UUID|None=None,offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=200)):
        """Read an authorized bounded preparation queue or its exact item subset."""
        value=provider(request,preparation,item).run(lambda db:Library.bounded(db.execute(
            'SELECT editorial.list_private_item_reports(%s,%s,%s,%s)',(preparation,item,offset,limit)).fetchone()[0],limit))
        return response(value)

    @routes.post(BASE)
    async def submit(request:Request,preparation:UUID):
        """Record only an explicit bounded message against the version actually viewed."""
        raw=bytearray()
        async for chunk in request.stream():
            if len(raw)+len(chunk)>16384:raise LibraryFailure(413,'request_too_large')
            raw.extend(chunk)
        try:data=json.loads(raw)
        except (ValueError,TypeError):raise LibraryFailure(422,'invalid_request') from None
        if not isinstance(data,dict) or set(data)!={'item_id','viewed_version_id','message','request_key'} or not isinstance(data['message'],str) or not 1<=len(data['message'].strip())<=2000:
            raise LibraryFailure(422,'invalid_request')
        try:item,version,key=(UUID(str(data[name])) for name in ('item_id','viewed_version_id','request_key'))
        except (ValueError,TypeError):raise LibraryFailure(422,'invalid_request') from None
        operation=provider(request,preparation,item,True)
        value=await run_in_threadpool(operation.run,lambda db:db.execute(
            'SELECT editorial.submit_private_item_report(%s,%s,%s,%s,%s)',(preparation,item,version,data['message'],key)).fetchone()[0])
        return response(value)

    @routes.get(PAGE+'/nuova')
    def new(request:Request,preparation:UUID,item:UUID,version:UUID):
        """Open a form without creating a report or changing any work version."""
        current=provider(request,preparation,item)
        if not destination(request,preparation)['available']:raise LibraryFailure(503,'context_unavailable')
        descriptor=current.descriptor(preparation)
        if not descriptor['capabilities']['edit']['available']:raise LibraryFailure(403,'permission_denied')
        chosen=current.item(preparation,item,version)
        targets=getattr(application.state,'private_reports_targets',None)
        offered=targets(request,preparation,item,version) if callable(targets) else None
        bootstrap={'preparation_id':str(preparation),'item_id':str(item),'viewed_version_id':str(version)}
        if offered is not None:bootstrap.update(management=True,targets=offered,submit_path=f'/api/community/preparazioni/{preparation}/segnalazioni/classificate')
        return render(request,preparation,descriptor=descriptor,title=descriptor['title'],chosen_name=chosen['draft'].get('edits',{}).get('name') or chosen['original'].get('name','Scheda'),
            bootstrap=bootstrap)

    @routes.get(PAGE)
    def queue(request:Request,preparation:UUID,item:UUID|None=None,offset:int=Query(0,ge=0),limit:int=Query(50,ge=1,le=200)):
        """Consult immutable private messages and their original viewed-version links."""
        current=provider(request,preparation,item)
        descriptor=current.descriptor(preparation)
        extended=getattr(application.state,'private_reports_listing',None)
        value=extended(request,preparation,item,offset,limit) if callable(extended) else None
        if value is None:
            value=current.run(lambda db:Library.bounded(db.execute('SELECT editorial.list_private_item_reports(%s,%s,%s,%s)',(preparation,item,offset,limit)).fetchone()[0],limit))
        return render(request,preparation,descriptor=descriptor,title=descriptor['title'],reports=value,item_filter=item)

    application.include_router(routes)
    return routes
