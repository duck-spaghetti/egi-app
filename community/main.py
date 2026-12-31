"""Standalone Community ASGI entrypoints. The desk is a local preview only."""
import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI,Request
from fastapi.responses import RedirectResponse,JSONResponse,FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from starlette.middleware.trustedhost import TrustedHostMiddleware
from . import moderation,catalogues
from .sheets import api,budget,repository
from .store import connection

ROOT=Path(__file__).parent
assets=ROOT.parent/"app/frontend/static"
templates=Jinja2Templates(directory=ROOT/"templates")


async def worker():
    while True:
        try:
            await asyncio.to_thread(repository.process)
        except Exception:
            logging.exception("Geocodifica sospesa")
        await asyncio.sleep(4)


def create(operator=False):
    @asynccontextmanager
    async def lifespan(app):
        job=asyncio.create_task(worker()) if operator else None
        try:
            yield
        finally:
            if job:
                job.cancel()

    app=FastAPI(lifespan=lifespan,docs_url=None,redoc_url=None,openapi_url=None)
    app.add_middleware(TrustedHostMiddleware,allowed_hosts=["127.0.0.1","localhost"])

    @app.middleware("http")
    async def local(request:Request,call_next):
        if operator and (not request.client or request.client.host not in ("127.0.0.1","::1")):
            return JSONResponse({},403)
        if request.method=="POST":
            if request.headers.get("origin")!=str(request.base_url).rstrip("/") or request.headers.get("content-type","").split(";")[0]!="application/json":
                return JSONResponse({"detail":"Origine non valida"},403)
            length=request.headers.get("content-length","")
            if not length.isdecimal() or int(length)>(30000000 if operator else 32000):
                return JSONResponse({"detail":"Richiesta troppo grande"},413)
        request.state.actor="Operatore locale"
        response=await call_next(request)
        response.headers["Content-Security-Policy"]="default-src 'self'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
        response.headers["X-Content-Type-Options"]="nosniff"
        if not request.url.path.startswith(("/shared/","/static/")):
            response.headers["Cache-Control"]="no-store"
        return response

    @app.exception_handler(ValueError)
    async def invalid(request,exc):
        return JSONResponse({"detail":str(exc)},422)

    def page(request,section,**kwargs):
        return templates.TemplateResponse(request=request,name="community.html",
            context=dict(section=section,desk=operator,**kwargs))

    @app.get("/")
    @app.get("/community")
    def start():
        return RedirectResponse("/community/cataloghi")

    @app.get("/map")
    def public_map():
        """The local standalone desk and the canonical map run on separate origins."""
        return RedirectResponse(os.getenv("COMMUNITY_MAP_URL", "http://127.0.0.1:4348/map"))

    @app.get("/community/segnala")
    def form(request:Request):
        return page(request,"segnala")

    app.post("/api/community/segnalazioni")(moderation.submit)

    @app.get("/community/cataloghi")
    def listing(request:Request):
        return page(request,"cataloghi",catalogues=catalogues.listing(operator))

    @app.get("/community/cataloghi/{cid}/mappa")
    @app.get("/community/cataloghi/{cid}")
    def detail(request:Request,cid:str):
        data=catalogues.catalogue(cid,operator)
        return page(request,"cataloghi",cid=cid,catalogues=catalogues.listing(operator),name=data["name"],mapping=request.url.path.endswith("/mappa"))

    @app.get("/api/cataloghi/{cid}")
    def data(cid:str):
        return catalogues.catalogue(cid,operator)

    @app.get("/community/cataloghi/{cid}/erogazioni.csv")
    def download(cid:str):
        return catalogues.export(cid,operator)

    @app.post("/community/cataloghi/{cid}/erogazioni.csv")
    def filtered_download(cid:str, ids:list[str]):
        return catalogues.export(cid,operator,set(ids))

    @app.get("/static/assets/icons/egi-wordmark.svg")
    def wordmark():
        return FileResponse(assets/"assets/icons/egi-wordmark.svg")

    if operator:
        app.include_router(api.router)
        app.include_router(moderation.router)

        @app.get("/community/preparazioni")
        @app.get("/community/preparazioni/{uid}")
        @app.get("/community/preparazioni/{uid}/foglio")
        def preparations(request:Request):
            return page(request,"preparazioni",uid=request.path_params.get("uid", ""),
                        sheet=request.url.path.endswith("/foglio"))

        @app.get("/community/moderazione")
        def review(request:Request):
            with connection() as db:
                choices = [("","Tutti i cataloghi"),("general","Senza catalogo")]
                if moderation.archive()[0]:
                    choices.append(("prova","Catalogo di prova"))
                choices.extend(db.execute("""SELECT i.id,c.name FROM community.inboxes i
                    JOIN community.catalogues c ON i.catalogue=c.id ORDER BY c.name""").fetchall())
            return page(request,"moderazione",choices=choices)

        @app.get("/community/ia")
        def costs(request:Request):
            with connection() as db:
                return page(request,"ia",ledger=budget.summary(db))

    for name in ("fonts","js"):
        app.mount("/static/"+name,StaticFiles(directory=assets/name))
        app.mount("/shared/"+name,StaticFiles(directory=assets/name))
    for name in ("categories", "default", "ui", "brands"):
        app.mount("/static/assets/icons/"+name, StaticFiles(directory=assets/"assets/icons"/name))
    for name,folder in [("maplibre","maplibre-gl-6.19.0"),("leaflet","leaflet-1.9.4"),("pmtiles","pmtiles-4.3.0")]:
        app.mount("/static/egi/"+name,StaticFiles(directory=assets/"vendor"/folder))
    if os.getenv("COMMUNITY_RESOURCES"):
        base=Path(os.environ["COMMUNITY_RESOURCES"])/"static/egi/basemap"
        @app.get("/static/egi/basemap/roma.pmtiles")
        def tiles():
            return FileResponse(base/"roma.pmtiles")
        app.mount("/static/egi/basemap/fonts",StaticFiles(directory=base/"fonts"))
    app.mount("/static",StaticFiles(directory=ROOT/"static"))
    return app


app=create()
desk=create(True)
