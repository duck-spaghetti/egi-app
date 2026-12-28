"""Small, review-only suggestions grounded in single retained entries."""
import re
from copy import deepcopy

from .editorial import evaluate, last_check, now
from .intake import TERMS
from .interpret import anchor, guide_passage
from .provenance import evidence, original

# These expressions never classify a row on import or create a dictionary rule.
PATTERNS = [
    (r"Medicina generale(?= e pediatria)", "Visita di medicina generale"),
    (r"(?<=Medicina generale e )pediatria", "Visita pediatrica"),
    (r"Sportello di consulenza e orientamento socio-sanitario", "Orientamento sanitario"),
    (r"Servizi: ascolto, orientamento e accoglienza ai migranti", "Ascolto e primo contatto"),
    (r"Sportello (?:GAP \(Gioco d['’]Azzardo Patologico\)|del Progetto [^.,]{1,60}Gioco d['’]Azzardo, Gioco Bugiardo)", "Informazioni e primo contatto"),
    (r"Commissione Territoriale per il Riconoscimento della Protezione Internazionale", "Permessi di soggiorno e protezione internazionale"),
    (r"Ufficio Matrimoni e Unioni Civili", "Documenti e pratiche amministrative"),
]
EXCERPTS = [
    (r"sportello CAAF", "CAF e patronato"),
    (r"sostegno psicologico", "Supporto psicologico"),
    (r"Distribuzione vestiti(?= e viveri)", "Abbigliamento e scarpe"),
    (r"Distribuzione vestiti e viveri", "Generi alimentari"),
]
STALE = "La selezione è cambiata. Ricarica la pagina e ricontrolla le voci."


def matches(text, rules):
    if re.search(r"\b(non|senza|sospes[oaie]|chius[oaie]|cessat[oaie])\b", text, re.I):
        return []
    found = []
    for pattern, term in rules:
        match = re.search(r"(?<!\w)(?:" + pattern + r")(?!\w)", text, re.I)
        if match and term in TERMS:
            found.append(dict(quote=match.group(), term=term))
    return found


def propose(p, r, raw):
    if (r["state"] != "classify" or not last_check(r) or r.get("merged")
            or p["pending"] or r.get("awaiting")):
        return []
    if p["recipe"] == "service_directory" and raw.get("tipologia") == "Centro di accoglienza":
        return [dict(quote=raw["tipologia"], term="Accoglienza", path="Tipologia")]
    if p["recipe"] != "guide":
        return []
    path, text = guide_passage(raw)
    if path == "nome":
        return []
    return [dict(**m, path=path) for m in matches(text, PATTERNS)]


def pending_notes(r):
    excerpt = r.get("sharedExcerpt")
    if (not excerpt or not r.get("sharedWith") or r["state"] != "evidence"
            or r.get("restrictedSite") or r.get("protected") or r.get("awaiting")):
        return []
    return [dict(**m, path=excerpt["path"]) for m in matches(excerpt["quote"], EXCERPTS)
            if m["term"] not in r["terms"] and m["term"] not in excerpt.get("review", {})]


def decorate(db, p):
    if p["pending"]:
        return
    raw = None
    for r in p["rows"]:
        if p["recipe"] in ("guide", "service_directory") and r["state"] == "classify" and r["lastCheck"]:
            if raw is None:
                raw = original(db, p["id"])
            r["reading"] = propose(p, r, raw[r["row"]-1])
        elif r.get("sharedExcerpt"):
            r["reading"] = pending_notes(r)


def review(db, preps, p, body, actor):
    """Run on a transient preparation both for the preview and the checked commit."""
    selected = body.get("selected")
    notes = body.get("notes") is True
    if (p["pending"] or p["rev"] != body.get("rev") or not isinstance(selected, list)
            or not selected or len(selected) > 500 or (notes and len(selected) != 1)):
        raise ValueError(STALE)
    before = {r["key"] for x in preps for r in x["rows"] if r["state"] == "ready"}
    raw = original(db, p["id"])
    prior, seen = [], set()
    at = now()
    for item in selected:
        i = item.get("row") if isinstance(item, dict) else None
        if type(i) is not int or not 1 <= i <= len(p["rows"]) or i in seen:
            raise ValueError(STALE)
        seen.add(i)
        r = p["rows"][i-1]
        options = pending_notes(r) if notes else propose(p, r, raw[i-1])
        picks = item.get("picks")
        if (not options or not isinstance(picks, list) or not picks or
                picks != [o for o in options if o in picks] or (not notes and picks != options)):
            raise ValueError(STALE)
        proof = evidence(db, r["key"], p["rev"])
        prior.append(deepcopy(r))
        for pick in picks:
            term = pick["term"]
            if notes:
                excerpt = r["sharedExcerpt"]
                if not any(x["source"] == 1 and not x["compare"] and not x.get("editorial")
                           and x["path"] == excerpt["path"] and isinstance(x["quote"], str)
                           and excerpt["quote"] in x["quote"]
                           for field in ("description", "name", "access")
                           for x in proof["fields"].get(field, [])):
                    raise ValueError(STALE)
                excerpt.setdefault("review", {})[term] = dict(**pick, actor=actor, at=at)
            else:
                r["terms"].append(term)
                anchor(r, dict(**pick, target="term:"+str(len(r["terms"])-1), source=1,
                               reason="Prestazione confermata sul testo della singola voce"),
                       proof, actor, at)
    evaluate(preps)
    p["undo"].append(prior)
    p["rev"] += 1
    p["history"].append(dict(at=at, actor=actor, rev=p["rev"], action="excerpt" if notes else "reading",
                             rows=sorted(seen), choices=selected))
    changes = {True: [], False: []}
    for x in preps:
        for r in x["rows"]:
            ready = r["state"] == "ready"
            if ready != (r["key"] in before):
                changes[ready].append(f'{x["source"]} · {r["row"]} · {r["name"]}')
    outcomes = []
    for item in selected:
        r = p["rows"][item["row"]-1]
        peers = [f'{x["source"]} · {x["row"]} · {x["name"]}' for x in r.get("peers", {}).values()]
        outcomes.append(dict(row=r["row"], state=r["state"], why=r["why"], peers=peers))
    return dict(gains=changes[True], losses=changes[False], outcomes=outcomes)
