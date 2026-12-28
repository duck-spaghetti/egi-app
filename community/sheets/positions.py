"""Nonblocking, attributed geographic review and cached transit associations."""

import math, json, os, re
from functools import lru_cache
from collections import Counter
from pathlib import Path
ROOT = Path(os.getenv("COMMUNITY_RESOURCES", Path(__file__).parent))
from .local_geocoder import resolve_local


def distance(a, b):
    """Approximate short WGS84 distances in metres, never walking routes."""
    return round(
        math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * math.cos(math.radians(a[0])))
    )


STOPS = ROOT / "data/stops.json"
LAYER = json.loads(STOPS.read_text()) if STOPS.is_file() else {"stops": [], "metadata": {"version": "unavailable"}}
INDEX = ROOT / "data/anncsu-index.sqlite3"


@lru_cache(maxsize=4000)
def transit(lat, lon):
    """Persist up to three nearby stops with line identifiers and attribution."""
    matches = []
    for x, y, name, sid, codes in LAYER["stops"]:
        if abs(x - lon) > 0.006 or abs(y - lat) > 0.004:
            continue
        metres = distance((lat, lon), (y, x))
        if metres <= 400:
            matches.append(dict(id=sid, name=name, metres=metres, lines=codes))
    return dict(
        layer=LAYER["metadata"]["version"],
        at=[lat, lon],
        stops=sorted(matches, key=lambda s: s["metres"])[:3],
    )


@lru_cache(maxsize=4000)
def civic(street, number, city):
    """Use only the retained Rome adapter. No external fallback."""
    os.environ["EGI_LAB_ANNCSU_INDEX"] = str(INDEX)
    return resolve_local(dict(street=street, number=number, city=city), "lab019")


def key(r):
    """Bind reuse to the complete geographic evidence."""
    return tuple(
        str(r.get(k, ""))
        for k in (
            "street",
            "number",
            "city",
            "sourcePoint",
            "mapPoint",
            "mode",
            "protected",
            "addressConflict",
            "manual",
        )
    )


def assess(r):
    """Require an exact, unique civic observation, or a separately documented decision."""
    out = dict(point=None, geo="", candidates=[], near=None)
    if r["protected"] or r["mode"] != "onsite":
        return out
    if r.get("manual"):
        out.update(point=r["manual"]["point"], geo="Confermata a mano · " + r["manual"]["note"])
    elif r.get("addressConflict"):
        out["geo"] = "Verifica la posizione dopo l’unione." if r.get("merged") else "Comuni discordanti"
    elif r["city"].casefold() != "roma":
        out["geo"] = "Fuori copertura · indice di Roma" if r["city"] else "Manca il comune"
    elif not r["street"] or not re.fullmatch(r"\d+\s*/?[a-zA-Z]?", r["number"]):
        out["geo"] = "Completa via e civico"
    else:
        status, items = civic(r["street"], r["number"], r["city"])
        out["candidates"] = items
        if status.get("outcome") == "failed":
            out["geo"] = "Indice non disponibile"
        elif not items:
            out["geo"] = "Civico non trovato"
        elif len(items) != 1 or items[0]["precision"] != "exact":
            out["geo"] = "Civico non univoco"
        else:
            c = items[0]["point"]
            gaps = [distance(c, p) for p in (r.get("sourcePoint"), r.get("mapPoint")) if p]
            if gaps:
                out["gap"] = max(gaps)
            if gaps and max(gaps) > 35:
                out["geo"] = f"Fonte distante {max(gaps)} m"
            else:
                out.update(point=c, geo="Civico univoco · ANNCSU")
    if out["point"]:
        out["near"] = transit(*out["point"])
    return out


def resolve(rows):
    """Separate registry lookup from the source point and flag repeated map centroids."""
    points = Counter(str(r.get("sourcePoint")) for r in rows if r.get("sourcePoint"))
    repeated = {
        p
        for p, n in points.items()
        if n > 1
        and len({(r["street"], r["number"]) for r in rows if str(r.get("sourcePoint")) == p}) > 1
    }
    for r in rows:
        res = assess(r) if r["name"] else dict(geo="", point=None)
        if str(r.get("sourcePoint")) in repeated and res["point"] and not r.get("manual"):
            res.update(point=None, near=None, geo="Stesse coordinate per indirizzi diversi")
        yield r["key"], key(r), res
