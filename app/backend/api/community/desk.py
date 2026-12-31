"""Mount the verified catalogue desk without the historical editor or implicit actor."""

from uuid import UUID

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from psycopg.errors import InsufficientPrivilege
from starlette.concurrency import run_in_threadpool

from ..moderation import auth
from .requests import command
from .unified import DESK, LIBRARY, community, navigation, scope_query
from .worksheet import Freeze, Manage, NewPreparation, Rename, Save, Worksheet


API = DESK + "/api/worksheet"
router = APIRouter()


def worksheet(request):
    """Create a stateless adapter for this application's physical database."""
    return Worksheet(community(request).settings.target)


@router.get("/moderazione")
def login(request: Request):
    """Offer login or resume an already verified session."""
    browser = community(request).browser
    selectors = navigation(request.query_params)
    digest = browser.session_hash(request)
    if digest:
        try:
            worksheet(request).open(digest)
        except InsufficientPrivilege:
            response = browser.render(request, "login.html", navigation=selectors)
            browser.end_session(response)
            return response
        return RedirectResponse(LIBRARY + scope_query(selectors), status_code=303)
    return browser.render(request, "login.html", navigation=selectors)


async def form(request, browser):
    """Accept only a local browser form and keep credentials out of query strings."""
    if not browser.same_origin(request):
        raise HTTPException(403)
    if request.url.query or request.headers.get("content-type", "").split(";")[0] != "application/x-www-form-urlencoded":
        raise HTTPException(422)
    return await browser.form(request)


@router.post("/moderazione/accedi")
async def sign_in(request: Request):
    """Verify password and any required second factor through session_broker alone."""
    module = community(request)
    browser = module.browser
    module.limiter.check(request, "login")
    body = await form(request, browser)
    selectors = navigation(body)
    try:
        token = await run_in_threadpool(module.broker.sign_in, body.get("login", ""),
                                        body.get("password", ""), body.get("code", ""))
    except (PermissionError, InsufficientPrivilege):
        return browser.render(request, "login.html", status=401, error="wrong_credentials", navigation=selectors)
    response = RedirectResponse(LIBRARY + scope_query(selectors), status_code=303)
    browser.start_session(response, token)
    return response


@router.post("/moderazione/esci")
async def sign_out(request: Request):
    """Close the server session as well as deleting the narrowly scoped cookie."""
    module = community(request)
    digest = module.digest(request)
    body = await form(request, module.browser)
    token = body.get("form_token", "")
    if not token.isascii() or not auth.form_token_matches(module.browser.secret, digest, token):
        raise HTTPException(403)
    destination = "/community/cataloghi" + scope_query(body)
    await run_in_threadpool(module.broker.close, digest)
    response = RedirectResponse(destination, status_code=303)
    module.browser.end_session(response)
    return response


@router.get(DESK)
def desk(request: Request):
    """Validate the session before following a private bookmark."""
    worksheet(request).open(community(request).digest(request))
    return RedirectResponse(LIBRARY + scope_query(request.query_params), status_code=303)


@router.get(LIBRARY)
def library(request: Request):
    """Show the library shell only within a verified editorial session."""
    module = community(request)
    digest = module.digest(request)
    worksheet(request).open(digest)
    return module.page(request, "preparazioni", digest=digest)


@router.get(LIBRARY + "/{uid}")
@router.get(LIBRARY + "/{uid}/foglio")
def sheet(request: Request, uid: UUID):
    """Authorize the specific worksheet before exposing its title or opening its UI."""
    module = community(request)
    digest = module.digest(request)
    title = worksheet(request).open(digest, uid)
    return module.page(request, "preparazioni", digest=digest, name=title, uid=uid,
                       sheet=request.url.path.endswith("/foglio"))


@router.get(API)
def sheets(request: Request, uid: UUID | None = None, version: UUID | None = None):
    """Return only the current actor's library or the requested exact version."""
    return worksheet(request).library(community(request).digest(request), uid, version)


async def change(request, model, action, *, max_bytes=None):
    """Keep CSRF checks and command parsing ahead of blocking editorial work."""
    digest = community(request).digest(request, write=True)
    data = await command(request, model, max_bytes or (2**20 if model is Save else 65536))
    return await run_in_threadpool(action, digest, data)


@router.post(API + "/create")
async def create(request: Request):
    """Open an empty private worksheet without requiring an active catalogue."""
    return await change(request, NewPreparation, worksheet(request).create)


@router.post(API + "/rename")
async def rename(request: Request):
    """Record a title change independently of trash and creation."""
    return await change(request, Rename, worksheet(request).rename)


@router.post(API + "/manage")
async def manage(request: Request):
    """Move a specific revision into the bin or restore it."""
    return await change(request, Manage, worksheet(request).manage)


@router.post(API + "/freeze")
async def freeze(request: Request):
    """Pin one private selection without changing publication."""
    return await change(request, Freeze, worksheet(request).freeze)


@router.post(API + "/save")
async def save(request: Request):
    """Apply one version-checked batch of private changes."""
    return await change(request, Save, worksheet(request).save)
