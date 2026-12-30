"""Offer only public catalogue data to visitors and logged-in users alike."""

from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse

from ...config import ROOT
from .unified import community


router = APIRouter()
STATIC = ROOT / "community/static"
VENDORS = {"leaflet": "leaflet-1.9.4", "maplibre": "maplibre-gl-6.19.0", "pmtiles": "pmtiles-4.3.0"}
MODULES = frozenset("""
    alphabet categories community egi-map evidence filters moderation-diff operator operator-card
    operator-evidence operator-grid operator-inspector operator-pair-ui operator-plans operator-reading
    operator-review operator-share operator-terms operator-values service-card unified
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
                     for key in ("lang", "catalogue_id") if key in request.query_params)
    return RedirectResponse("/community/cataloghi" + ("?" + query if query else ""), status_code=303)


@router.get("/community/cataloghi")
def listing(request: Request):
    """An empty publication list still provides the Community login."""
    module = community(request)
    choices = [dict(id=row["catalogue_id"], name=row["title"], version=row["public_sequence"], count=row["count"])
               for row in module.public.summaries()]
    return module.page(request, "cataloghi", catalogues=choices)
