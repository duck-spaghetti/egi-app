"""Opt-in catalogue geography HTTP operations over B's verified local factory.

create_geography_router exposes bounded private reads and intentional mutations.
It creates no session, provider, connection or application mount. The composition
supplies factory(request, mutation=bool) and the existing B error/session boundary.
"""
import asyncio
from contextlib import contextmanager
import json
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request
import psycopg


@contextmanager
def geographic_errors():
    """Translate internal refusals without returning SQL, addresses or provider keys."""
    try:
        yield
    except psycopg.Error as error:
        state = error.sqlstate
        status = 409 if state in ('40001','55000') else 404 if state=='P0002' else 403 if state=='42501' else 422 if state in ('22023','22P02') else 503
        code = {409:'geographic_confirmation_required',404:'geographic_item_not_found',403:'geographic_access_denied',
                422:'invalid_geographic_request',503:'geographic_unavailable'}[status]
        raise HTTPException(status,code) from None
    except (ValueError,TypeError,KeyError,AttributeError):
        raise HTTPException(422,'invalid_geographic_request') from None


async def bounded_body(request, required, optional=()):
    """Read at most 16 KiB, rejecting duplicate fields and unrecognized intent."""
    if request.headers.get('content-type','').split(';',1)[0].strip().lower()!='application/json':
        raise HTTPException(415,'geographic_json_required')
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data)>16384:
            raise HTTPException(413,'geographic_request_too_large')

    def unique(pairs):
        """Refuse repeated keys at every nested object boundary."""
        result = {}
        for key,value in pairs:
            if key in result:
                raise ValueError('duplicate field')
            result[key] = value
        return result

    def invalid_number(value):
        """Reject non-JSON NaN/infinity values before they can become coordinates."""
        raise ValueError('non-finite JSON value')

    try:
        value = json.loads(data,object_pairs_hook=unique,parse_constant=invalid_number)
        if not isinstance(value,dict) or not set(required)<=set(value) or set(value)-set(required)-set(optional):
            raise ValueError('invalid shape')
        return value
    except (ValueError,UnicodeDecodeError,RecursionError):
        raise HTTPException(422,'invalid_geographic_request') from None


def displayed_context(request,preparation_id,item_id):
    """Keep the explicit binding in the authorized route context, never a body override."""
    context=dict(preparation_id=str(preparation_id),item_id=str(item_id))
    if 'binding' in request.query_params:
        values=request.query_params.getlist('binding')
        if len(values)!=1:
            raise ValueError('ambiguous geographic site')
        context['binding_id']=str(UUID(values[0]))
    return context


def revision_context(request,preparation_id,item_id,body):
    """Require both expected site versions only for an explicitly selected binding."""
    context=displayed_context(request,preparation_id,item_id)
    context['item_version_id']=str(UUID(body['item_version_id']))
    if context.get('binding_id') is not None:
        for key in ('binding_version_id','site_version_id'):
            context[key]=str(UUID(body[key]))
    elif any(key in body for key in ('binding_version_id','site_version_id')):
        raise ValueError('site versions without explicit binding')
    return context


def choice_context(preparation_id,item_id,body,request=None):
    """Keep target identity in the route and only reviewed revision/intent in the body."""
    version = str(UUID(body['item_version_id']))
    mode, purpose = body['mode'], body['purpose']
    if mode not in ('ordinary','reexamine','compare') or purpose not in ('missing','doubt','comparison','address_changed'):
        raise ValueError('invalid geographic intent')
    context=revision_context(request,preparation_id,item_id,body) if request is not None else dict(
        preparation_id=str(preparation_id),item_id=str(item_id),item_version_id=version)
    return {**context,'mode':mode,'purpose':purpose}


def create_geography_router(factory):
    """Build internal routes only when B supplies its actual per-request factory."""
    router = APIRouter(prefix='/api/community/geography/v1/{preparation_id}/{item_id}',tags=['catalogue-geography'])

    @router.get('')
    async def item(request: Request,preparation_id: UUID,item_id: UUID):
        """Read current/public/source facts without initiating any lookup."""
        with geographic_errors():
            service = factory(request,mutation=False)
            return await asyncio.to_thread(service.item,displayed_context(request,preparation_id,item_id))

    @router.get('/plans')
    async def plans(request: Request,preparation_id: UUID,item_id: UUID):
        """Describe configured capabilities and limits without disclosure or spending."""
        with geographic_errors():
            return await asyncio.to_thread(factory(request,mutation=False).plans,
                displayed_context(request,preparation_id,item_id))

    @router.get('/history')
    async def history(request: Request,preparation_id: UUID,item_id: UUID,
                      offset: int=Query(0,ge=0),limit: int=Query(50,ge=1,le=200)):
        """Read a bounded page of immutable research and decision summaries."""
        with geographic_errors():
            return await asyncio.to_thread(factory(request,mutation=False).history,
                displayed_context(request,preparation_id,item_id),offset,limit)

    @router.get('/reviews/{review_id}')
    async def review(request: Request,preparation_id: UUID,item_id: UUID,review_id: UUID,
                     offset: int=Query(0,ge=0),limit: int=Query(50,ge=1,le=200)):
        """Read only a review bound to the displayed authorized item."""
        with geographic_errors():
            return await asyncio.to_thread(factory(request,mutation=False).review,
                displayed_context(request,preparation_id,item_id),str(review_id),offset,limit)

    @router.get('/reviews/{review_id}/impact')
    async def impact(request: Request,preparation_id: UUID,item_id: UUID,review_id: UUID,
                     offset: int=Query(0,ge=0),limit: int=Query(50,ge=1,le=200),scope: str=Query('single',pattern='^(single|shared)$')):
        """Preview all affected identities across pages before a scope choice."""
        with geographic_errors():
            context=displayed_context(request,preparation_id,item_id)
            parameters=(offset,limit,scope) if context.get('binding_id') is not None else (offset,limit)
            return await asyncio.to_thread(factory(request,mutation=False).impact,context,str(review_id),*parameters)

    @router.post('/reviews/{review_id}/impact')
    async def preview_impact(request: Request,preparation_id: UUID,item_id: UUID,review_id: UUID):
        """Authorize an intentional preview through B101 without adopting or querying a provider."""
        body=await bounded_body(request,('scope','offset','limit'))
        with geographic_errors():
            context=displayed_context(request,preparation_id,item_id)
            if context.get('binding_id') is None or body['scope'] not in ('single','shared'):
                raise ValueError('explicit geographic site scope required')
            return await asyncio.to_thread(factory(request,mutation=True).impact,context,str(review_id),
                                           body['offset'],body['limit'],body['scope'])

    @router.post('/search')
    async def search(request: Request,preparation_id: UUID,item_id: UUID):
        """Run only the explicitly selected configured provider plan at captured heads."""
        body = await bounded_body(request,('item_version_id','mode','purpose','expected_heads','address','providers','request_key'),('selection','binding_version_id','site_version_id'))
        with geographic_errors():
            context = choice_context(preparation_id,item_id,body,request)
            if not isinstance(body['providers'],list) or any(not isinstance(name,str) for name in body['providers']):
                raise ValueError('invalid providers')
            parameters = (context,body['expected_heads'],body['address'],body['providers'],UUID(body['request_key']))
            service = factory(request,mutation=True)
            return await service.search(*parameters,**({'selection':body['selection']} if 'selection' in body else {}))

    @router.post('/autocomplete')
    async def autocomplete(request: Request,preparation_id: UUID,item_id: UUID):
        """Keep typeahead intent, query revisions and opaque selections in a bound runtime."""
        body = await bounded_body(request,('item_version_id','text','city','country','providers','input_id','revision','external'),('binding_version_id','site_version_id'))
        with geographic_errors():
            if type(body['external']) is not bool or type(body['revision']) is not int or not 1<=body['revision']<=2**53:
                raise ValueError('invalid autocomplete intent')
            context = revision_context(request,preparation_id,item_id,body)
            return await factory(request,mutation=True).autocomplete(context,body['text'],body['city'],body['country'],
                body['providers'],str(UUID(body['input_id'])),body['revision'],body['external'])

    @router.post('/reconfirm')
    async def reconfirm(request: Request,preparation_id: UUID,item_id: UUID):
        """Reopen retained observations at new heads without any provider call."""
        body = await bounded_body(request,('item_version_id','mode','purpose','expected_heads','source_review_id','request_key'),('binding_version_id','site_version_id'))
        with geographic_errors():
            return await factory(request,mutation=True).reconfirm(choice_context(preparation_id,item_id,body,request),
                body['expected_heads'],str(UUID(body['source_review_id'])),UUID(body['request_key']))

    @router.post('/reviews/{review_id}/decision')
    async def decide(request: Request,preparation_id: UUID,item_id: UUID,review_id: UUID):
        """Commit an explicit choice after checking the complete impact digest again."""
        body = await bounded_body(request,('expected_heads','impact_digest','decision','request_key'))
        with geographic_errors():
            return await asyncio.to_thread(factory(request,mutation=True).decide_preview,
                displayed_context(request,preparation_id,item_id),str(review_id),body['expected_heads'],
                body['impact_digest'],body['decision'],UUID(body['request_key']))

    return router


def create_geography_view(factory):
    """Build the item-integrated page using B's bootstrap/session and shared shell.

    B's composition bootstraps safe page GETs and sets request.state.local_csrf.
    The optional catalogue query remains subject to that composition's validation;
    a missing selector does not prevent the preparation-library entry point.
    """
    router = APIRouter()

    @router.get('/community/geografia/{preparation_id}/{item_id}')
    async def page(request: Request,preparation_id: UUID,item_id: UUID):
        """Render current facts, configured plans and history without starting a search."""
        with geographic_errors():
            service = factory(request,mutation=False)
            context = displayed_context(request,preparation_id,item_id)
            snapshot = await asyncio.to_thread(service.item,context)
            plans = await asyncio.to_thread(service.plans,context)
            history = await asyncio.to_thread(service.history,context)
            if not getattr(request.state,'local_csrf',None):
                raise HTTPException(503,'geographic_local_factory_required')
            bootstrap = dict(snapshot=snapshot,plans=plans,history=history,
                api='/api/community/geography/v1/'+str(preparation_id)+'/'+str(item_id))
            response = request.app.state.resources.templates.TemplateResponse(request=request,
                name='community/geography.html',context=dict(geography_bootstrap=bootstrap,
                community_destinations={'preparations':{'available':True},
                    'publication':{'available':False,'reason':'Pubblicazione separata dalla scelta geografica'}}))
            response.headers['Cache-Control'] = 'no-store'
            response.headers['X-Content-Type-Options'] = 'nosniff'
            return response

    return router


def install_geography(application,sessions,*,providers=None,suggestions=None):
    """Install the reviewed component through B's explicit local-build hook.

    Only an already configured local catalogue is selected by default. Remote
    adapters require an explicit trusted provider list; this hook activates no
    live endpoint, new login, service or database. One selection runtime belongs
    to this application instance, separate from the durable database journal.
    """
    from ...geocoding.anncsu import Anncsu
    from ...geocoding.catalogue_suggestions import CatalogueSuggestions
    from ...geocoding.site_reviews import SiteCatalogueGeocoder
    if getattr(application.state,'catalogue_geography_installed',False):
        raise ValueError('catalogue geography already installed')
    configured = tuple(providers) if providers is not None else None
    runtime = suggestions if suggestions is not None else CatalogueSuggestions()

    def factory(request,*,mutation):
        """Reuse B's exact per-item transaction, safe page bootstrap and quota identity."""
        if request.url.path.startswith('/community/geografia/'):
            sessions.bootstrap(request)
        ids = {key:request.path_params[key] for key in ('preparation_id','item_id')}
        selected = configured
        if selected is None:
            resources = getattr(request.app.state,'resources',None)
            catalogue = getattr(resources,'address_catalog',None)
            selected = (Anncsu(catalogue),) if catalogue is not None else ()
        return SiteCatalogueGeocoder(sessions.transactions(request,mutation=mutation,**ids,purpose='geography'),
            providers=selected,scope=sessions.quota_scope(request),suggestions=runtime)

    application.include_router(create_geography_router(factory))
    application.include_router(create_geography_view(factory))
    application.state.catalogue_geography_installed = True
    # Advertise only this installed route/factory contract. B still checks its
    # actual A095 reader and item capability before emitting a per-site action.
    factory.site_review_version = 1
    return factory
