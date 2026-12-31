"""Compose the selected endpoint families and own each application's resources."""
import asyncio
from contextlib import AsyncExitStack, asynccontextmanager
import logging
import psycopg
from fastapi import FastAPI, Request
from app.editorial_transfer import TransferError
from .db.catalogue import Unavailable
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from .config import Configuration, ROOT
from .dependencies import Resources
from .release import current_release
from .diagnostics import safe_response
from .exceptions import ApplicationError
from .api.moderation.desk import Refused
from fastapi.responses import RedirectResponse

# Database refusals that have their own moderation message; others read "refused".
MESSAGE_CODES = {'admin_required', 'last_admin', 'account_not_active', 'account_not_reissuable',
                 'display_name_required', 'second_factor_required', 'sign_in_refused', 'already_in_use'}


def create_app(configuration=None, overrides=None):
    """Create an isolated app; validate and construct dependencies in its lifespan."""
    async def cancel(task):
        """Wait for an owned task to finish before its resources close."""
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass

    @asynccontextmanager
    async def lifespan(application):
        """Finish startup before scheduling cleanup and unwind partially created resources."""
        cfg = configuration or Configuration.load()
        async with AsyncExitStack() as lifetime:
            resources = Resources.create(cfg, overrides)
            lifetime.callback(resources.close)
            application.state.resources = resources
            application.state.preparation_policy_channel = (overrides or {}).get("preparation_policy_channel")
            application.state.preparation_storage = (overrides or {}).get("preparation_storage")
            full = bool(cfg.community and cfg.community.session)
            if (cfg.editorial or full) and application.state.preparation_storage is None:
                import os
                if os.environ.get("EGI_STORAGE_ENABLED", "0") != "0":
                    from egi_archive.resources import StorageResources
                    application.state.preparation_storage = StorageResources.from_env()
                    if application.state.preparation_storage.profile not in ("read", "ingest"):
                        raise RuntimeError("invalid_editorial_storage_profile")
            if full and application.state.preparation_storage and application.state.preparation_storage.profile != "read":
                raise RuntimeError("invalid_community_storage_profile")
            logging.getLogger('uvicorn.access').disabled = True
            resources.diagnostics.prune()
            if full:
                from .api.community.tools.geocoder import LocalJobs
                application.state.community_tool_jobs = LocalJobs()
                lifetime.push_async_callback(application.state.community_tool_jobs.close)
            mount_selected(application, cfg)
            projections = getattr(application.state, 'map_projections', None)
            if projections is not None:
                async def expire_map_projections():
                    """Prune ephemeral read bytes independently of user traffic."""
                    while True:
                        await asyncio.sleep(1)
                        await asyncio.to_thread(projections.expire)

                lifetime.push_async_callback(asyncio.to_thread, projections.close)
                lifetime.push_async_callback(cancel, asyncio.create_task(expire_map_projections()))
            cleanup = resources.diagnostics.cleanup(resources.geocoder.expire_cache)
            lifetime.push_async_callback(cancel, asyncio.create_task(cleanup))
            yield

    application = FastAPI(title='EGI local directory', version=current_release().version, lifespan=lifespan)
    application.add_middleware(TrustedHostMiddleware, allowed_hosts=['127.0.0.1', 'localhost', '[::1]', 'testserver'])
    application.add_middleware(GZipMiddleware, minimum_size=1000, compresslevel=5)
    application.mount('/static', StaticFiles(directory=ROOT / 'app/frontend/static'), name='static')
    application.mount('/translations', StaticFiles(directory=ROOT / 'translations'), name='translations')

    def respond(request, status, code, error=None):
        """Use only the requesting application's safe diagnostic writer."""
        return safe_response(status, code, error, request.app.state.resources.diagnostics)

    @application.exception_handler(TransferError)
    async def transfer_failure(request: Request, error: TransferError):
        """Keep private archive diagnostics out of the web response and logs."""
        return respond(request, error.status, 'operator_unavailable')

    @application.exception_handler(Unavailable)
    async def unavailable(request: Request, error: Unavailable):
        """Fail closed on a changed contract, identity or recovery fence."""
        return respond(request, 503, 'directory_unavailable')

    @application.exception_handler(psycopg.Error)
    async def sql_failure(request: Request, error: psycopg.Error):
        """Do not put server detail, bound arguments or diagnostic SQL in responses."""
        if not request.app.state.resources.community:
            return respond(request, 500, 'internal_error', error)
        status = {'42501': 403, '54000': 429, '40001': 409, 'P0002': 404, '23505': 409, '23514': 422,
                  '23503': 422, '22000': 422, '22023': 422, '22P02': 422, '22001': 422, 'P0001': 422}.get(error.sqlstate, 503)
        return respond(request, status, 'invalid_request' if status == 422 else 'directory_unavailable')

    @application.exception_handler(RequestValidationError)
    async def invalid_request(request: Request, error: RequestValidationError):
        """Discard all input-bearing validation diagnostics."""
        return respond(request, 422, 'invalid_request')

    @application.exception_handler(ApplicationError)
    async def expected_failure(request: Request, error: ApplicationError):
        """Translate feature failures without exposing source or request details."""
        return respond(request, error.status, 'invalid_request' if error.status == 422 else error.code)

    @application.exception_handler(HTTPException)
    async def http_failure(request: Request, error: HTTPException):
        """Retain status codes while withholding HTTP exception contents."""
        return respond(request, error.status_code, 'invalid_request' if error.status_code == 422 else 'directory_unavailable')

    @application.exception_handler(Refused)
    async def refused(request: Request, error: Refused):
        """A database refusal on a moderation page: an expired session goes back to sign-in."""
        module = request.app.state.resources.moderation
        if error.code == 'session_invalid':
            response = RedirectResponse('/moderazione', status_code=303)
            module.end_session(response)
            return response
        return module.render(request, 'message.html', status=403 if error.code.endswith('required') else 400,
                             message=error.code if error.code in MESSAGE_CODES else 'refused')

    @application.middleware('http')
    async def private_responses(request: Request, call_next):
        """Contain unexpected failures and identify the selected data mode."""
        module = request.app.state.resources.community
        private = module and request.url.path.startswith(
            ('/moderazione', '/api/community/segnalazioni', '/api/agent/'))
        try:
            if (private and module.browser and not module.browser.settings.secure_cookie
                    and (not request.client or request.client.host not in ('127.0.0.1', '::1'))):
                response = respond(request, 403, 'invalid_request')
            else:
                response = await call_next(request)
        except Exception as error:
            response = respond(request, 500, 'internal_error', error)
        if not (request.url.path.startswith('/map3d/') and response.status_code in (200, 206)
                and request.url.path != '/map3d/active'):
            response.headers['Cache-Control'] = 'no-store'
        if module:
            response.headers['X-Content-Type-Options'] = 'nosniff'
            if private or request.url.path.startswith('/community'):
                response.headers['Referrer-Policy'] = 'same-origin'
                response.headers['X-Frame-Options'] = 'DENY'
                response.headers.setdefault('Content-Security-Policy',
                    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
                    "worker-src 'self' blob:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
            if private:
                response.headers['X-EGI-Data-Status'] = 'private-community'
        if 'X-EGI-Data-Status' not in response.headers:
            response.headers['X-EGI-Data-Status'] = ('approved-canonical-local' if request.app.state.resources.configuration.canonical else 'unreviewed-source-preview')
        return response
    return application


def mount_selected(application, configuration):
    """Install only the real endpoint families selected for this app, once."""
    if getattr(application.state, 'mounted', False):
        return
    from .api.pages.router import router as pages
    from .api.address_search.router import router as search
    from .api.map3d.router import router as map3d
    from .api.contribute.router import router as contribute
    from .api.address_catalog import router as address_catalog
    application.include_router(address_catalog)
    application.include_router(pages)
    if configuration.community:
        from .api.community.public import router as public
        from .api.community.visitors import router as visitors
        application.include_router(public)
        application.include_router(visitors)
        if configuration.community.session:
            from .api.community.desk import router as desk
            from .api.community.editorial import router as editorial
            from .api.community.reviewer import router as reviewer
            application.include_router(desk)
            application.include_router(editorial)
            application.include_router(reviewer)
            from .api.community.revisions import router as revisions
            from .api.community.catalogue_sources import router as sources
            application.include_router(revisions)
            application.include_router(sources)
            from .api.community.originals import router as originals
            application.include_router(originals)
            from .api.community.documentary import router as documentary
            application.include_router(documentary)
            from .api.community.document_review import router as document_review
            application.include_router(document_review)
            from .api.community.document_position import router as document_position
            application.include_router(document_position)
            from .api.community.tools.routes import router as worksheet_tools
            application.include_router(worksheet_tools)
    else:
        application.include_router(contribute)
    application.include_router(search)
    application.include_router(map3d)
    if configuration.canonical:
        from .api.directory.router import router as directory
        application.include_router(directory)
    else:
        from .api.preview.router import router as preview
        application.include_router(preview)
    if configuration.editorial:
        from .api.moderation.router import router as moderation
        application.include_router(moderation)
        from .api.preparations.router import router as preparations
        application.include_router(preparations)
        from .api.preparations.editions import router as editions
        application.include_router(editions)
        from .api.preparations.worksheet import router as worksheet
        application.include_router(worksheet)
        from .api.preparations.worksheet_drafts import router as worksheet_drafts
        application.include_router(worksheet_drafts)
        from .api.preparations.catalog import router as preparation_catalog
        application.include_router(preparation_catalog)
        from .api.preparations.workbench import router as preparation_workbench
        application.include_router(preparation_workbench)
        from .api.preparations.proposals import router as preparation_proposals
        application.include_router(preparation_proposals)
        from .api.preparations.groups import router as preparation_groups
        application.include_router(preparation_groups)
        from .api.preparations.geography import router as geography
        application.include_router(geography)
        from .api.geocoder.router import router as geocoder_router
        application.include_router(geocoder_router)
        from .api.preparations.moderation_stages import router as stages
        application.include_router(stages)
        from .api.preparations.pages import router as preparation_pages
        application.include_router(preparation_pages)
        from .api.preparations.native_pages import router as native_catalogue
        application.include_router(native_catalogue)
        from .api.preparations.review import router as community_review
        application.include_router(community_review)
    if not configuration.canonical or configuration.local_layers:
        from .api.transport.router import router as transport
        from .api.cycleways.router import router as cycleways
        application.include_router(transport)
        application.include_router(cycleways)
    application.state.mounted = True


app = create_app()
