"""Offer only public catalogue data to visitors and logged-in users alike."""

import csv
from io import StringIO
from typing import Literal
from urllib.parse import quote
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import RootModel
from starlette.concurrency import run_in_threadpool

from ...config import ROOT
from ...presentation.languages import PUBLIC_LANGUAGES
from ..directory.dependencies import selector
from ..directory.published import community_card, map_card, triples, vocabulary
from .requests import command
from .unified import community


router = APIRouter()
STATIC = ROOT / "community/static"
VENDORS = {"leaflet": "leaflet-1.9.4", "maplibre": "maplibre-gl-6.19.0", "pmtiles": "pmtiles-4.3.0"}
MODULES = frozenset("""
    alphabet categories community egi-map evidence filters moderation-diff operator operator-card
    operator-evidence operator-grid operator-inspector operator-pair-ui operator-plans operator-reading
    operator-review operator-share operator-terms operator-values service-card unified visitors
    editorial desk-client queue releases reconciliation worksheet-tools document-table document-form reviewed-grid
""".split())
STYLES = {"operator.css", "operator-native.css", "operator-sheet.css", "community.css",
          "egi/map-markers.css", "sidebar.js", "egi/place-markers.mjs", "egi/basemap/style-egi.mjs"}


@router.get("/community/assets/{name:path}")
def asset(name: str):
    """Serve public UI files only. Reuse EGI's pinned library distributions."""
    parts = name.split("/")
    if len(parts) == 3 and parts[0] == "egi" and parts[1] in VENDORS and parts[2] in (
            "leaflet.js", "leaflet.css", "maplibre-gl.mjs", "maplibre-gl.css", "pmtiles.js"):
        return RedirectResponse("/static/vendor/" + VENDORS[parts[1]] + "/" + parts[2])
    if not (name in STYLES or (name.endswith(".mjs") and name[:-4] in MODULES)
            or (len(parts) == 3 and parts[:2] == ["egi", "categories"] and parts[-1].endswith(".svg"))):
        raise HTTPException(404)
    path = (STATIC / name).resolve()
    if not path.is_relative_to(STATIC) or not path.is_file():
        raise HTTPException(404)
    return FileResponse(path)


@router.get("/community")
def start(request: Request):
    """Preserve only public navigation selectors, never an arbitrary redirect."""
    query = "&".join(key + "=" + quote(request.query_params[key], safe="")
                     for key in ("lang", "catalogue_id", "territory_id") if key in request.query_params)
    return RedirectResponse("/community/cataloghi" + ("?" + query if query else ""), status_code=303)


@router.get("/community/cataloghi")
def listing(request: Request):
    """An empty publication list still provides the Community login."""
    module = community(request)
    return module.page(request, "cataloghi", catalogues=choices(module))


def choices(module):
    """Use public catalogue titles, including empty published releases."""
    return [dict(id=row["catalogue_id"], name=row["title"], version=row["public_sequence"],
                 count=row["count"], release=row["release_id"], intake=row["intake"])
            for row in module.public.summaries()]


@router.get("/community/cataloghi/{cid}")
@router.get("/community/cataloghi/{cid}/mappa")
def detail(request: Request, cid: UUID):
    """Resolve the public choice before displaying its name or map."""
    module = community(request)
    data = choices(module)
    selected = next((row for row in data if row["id"] == str(cid)), None)
    if not selected:
        raise HTTPException(404)
    return module.page(request, "cataloghi", cid=str(cid), name=selected["name"], catalogues=data,
                       release=selected["release"], mapping=request.url.path.endswith("/mappa"))


@router.get("/api/cataloghi/{cid}")
def data(request: Request, cid: UUID, lang: str = Query("it", max_length=16),
         view: Literal["community", "map", "sequence"] = "community"):
    """Read both surfaces with the same version, matching sites and current restrictions."""
    reader = community(request).public
    if view == "sequence":
        return reader.sequence(cid)
    with reader.selection(cid, lang, territory=selector(request, "territory_id"),
                          release=selector(request, "release_id")) as selection:
        rows = selection.rows()
        if view == "map":
            terms = vocabulary(rows)
            return dict(selection.identity, rows=[map_card(row, selection, terms) for row in rows],
                        categories=terms["needs"], taxonomy=terms, languages=PUBLIC_LANGUAGES,
                        areas=[], categoryTranslations=[])
        return dict(selection.identity, rows=[community_card(row, site)
                                              for row in rows for site in row["places"] or [None]])


class DeliveryIds(RootModel[list[str]]):
    """An explicit CSV selection, distinct from an unfiltered GET."""


def cell(value):
    """Protect spreadsheet cells without treating a leading space as a safe formula prefix."""
    text = "" if value is None else str(value)
    return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) else text


def export(reader, cid, lang, selected, territory):
    """Rebuild the authorized triples and finish validation before emitting any bytes."""
    output = StringIO(newline="")
    writer = csv.writer(output)
    fields = "id service_id location_id name organization place address category description hours access cost".split()
    writer.writerow([*fields, "offers", "latitude", "longitude"])
    with reader.selection(cid, lang, territory=territory) as selection:
        allowed = triples(selection.rows(detail=False))
        if selected is not None:
            if len(set(selected)) != len(selected) or not set(selected).issubset(allowed):
                raise HTTPException(409)
            allowed = {key: allowed[key] for key in selected}
        for item in selection.export(allowed.values()):
            row = community_card(item, item["site"])
            writer.writerow([*(cell(row[key]) for key in fields), cell(" | ".join(row["offers"])),
                             *(row["point"] or ["", ""])])
    return Response("\ufeff" + output.getvalue(), media_type="text/csv", headers={
        "Content-Disposition": 'attachment; filename="service_at_location.csv"'})


@router.get("/community/cataloghi/{cid}/erogazioni.csv")
def download(request: Request, cid: UUID, lang: str = Query("it", max_length=16)):
    """Generate an authorized public export on demand."""
    return export(community(request).public, cid, lang, None, selector(request, "territory_id"))


@router.post("/community/cataloghi/{cid}/erogazioni.csv")
async def selected_download(request: Request, cid: UUID, lang: str = Query("it", max_length=16)):
    """Honor an explicit empty selection and reject stale IDs without partial export."""
    ids = await command(request, DeliveryIds, 2**20, query={"lang", "territory_id"})
    return await run_in_threadpool(export, community(request).public, cid, lang, ids.root,
                                   selector(request, "territory_id"))
