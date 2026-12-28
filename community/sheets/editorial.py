"""One next action per row and repeatable, reversible editorial decisions."""

import json, re, datetime
from collections import defaultdict, Counter
from copy import deepcopy
from .intake import clean, TERMS, point
from .positions import key

ACTIONS = dict(
    evidence="Verifica l’offerta",
    classify="Associa prestazioni",
    duplicate="Confronta doppioni",
    delivery="Chiarisci come si accede",
    geo="Controlla la posizione",
    later="Riprendi rinviate",
    ready="Pronte",
    source="Righe senza scheda",
    pending="Localizzazione in corso",
)


def now():
    """Timestamp an action independently of the source edition."""
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def canonical(x):
    """Compare context without punctuation or case."""
    return re.sub(r"\W+", "", x.casefold())


def status(r):
    """Keep geographic precision mandatory for physical services only."""
    if r.get("copy"):
        return "source", f"Copia identica della riga {r['copy']}"
    if r.get("linked"):
        return (
            "source",
            "Stesso servizio della scheda " + r["linked"]["label"] + ". Evidenze conservate.",
        )
    if not r["name"]:
        return "source", r["caution"] or "Nessun servizio riconoscibile. Indica il nome e la fonte."
    if r["protected"] or r.get("restrictedSite"):
        return (
            "evidence",
            "Possibile luogo protetto. Posizione esclusa. Serve un punto pubblico distinto.",
        )
    if r.get("later"):
        return "later", "Rinviata, puoi riprenderla in qualsiasi momento."
    if r.get("collision") or r.get("peers"):
        if r.get("sharedWith") and r.get("peers"):
            n = len(r["peers"])
            return "duplicate", ("Resta un confronto aperto." if n == 1 else f"Restano {n} confronti aperti.")
        return "duplicate", "Offerte simili o identità condivisa. Confronta le fonti."
    if r.get("sharedWith"):
        covered = {term for terms in r["sharedWith"].values() for term in terms}
        left = [term for term in r["terms"] if term not in covered]
        if r.get("sharedExcerpt"):
            left.append("«" + r["sharedExcerpt"]["quote"] + "»")
        count = len(r["sharedWith"])
        message = f"Fonte di {count} schede." if count > 1 else "Fonte di una scheda."
        if left:
            return "evidence", message + " Da verificare: " + ", ".join(left) + "."
        if r["caution"] or r.get("unconfirmed"):
            return "evidence", message + " " + (r["caution"] or "Verifica l’offerta.")
        return "source", message + " Le prestazioni sono già collegate."
    if r["caution"] or r.get("unconfirmed"):
        return "evidence", r["caution"] or "Verifica che la fonte documenti questo servizio."
    if not r["terms"]:
        return "classify", "Scegli una prestazione indicata dalla fonte."
    if r["mode"] == "check":
        return "delivery", "Distingui attività in presenza e a distanza."
    if r["mode"] == "remote":
        if not (
            r.get("note")
            and any(
                re.fullmatch(r"[^ @]+@[^ @]+\.[^ @]+|https?://\S+|[+\d][ \d-]{5,}", v)
                for v in r["phone"] + r["email"] + r["site"]
            )
        ):
            return "delivery", "Documenta il canale di accesso a distanza."
    elif r["mode"] == "mobile":
        if not r.get("note") or not r["access"]:
            return "delivery", "Indica fermate o accesso documentato."
    elif r.get("awaiting"):
        return "pending", "Puoi continuare con le altre schede."
    elif not r.get("point"):
        return "geo", r.get("geo") or "Serve una posizione precisa."
    return "ready", r.get("geo") or "Accesso documentato"


def last_check(r):
    """Could the row pass existing gates after just this decision? Never mutate a proposal."""
    if r["state"] == "duplicate":
        return status(r | {"peers": {}, "collision": False})[0] == "ready"
    if r["state"] == "classify":
        return status(r | {"terms": [True]})[0] == "ready"
    return False


def site_keys(r):
    """Match both source and normalized sites without treating them as shared services."""
    out = set()
    if r.get("address"):
        out.add(("original", canonical(r["address"])))
    if all(r.get(k) for k in ("street", "number", "city")):
        out.add(("address", *(canonical(r[k]) for k in ("street", "number", "city"))))
    for k in ("sourcePoint", "mapPoint", "point"):
        if r.get(k):
            out.add(("point", *r[k]))
    return out


def evaluate(preps):
    """Detect possible overlaps without equating a place to a service."""
    restricted = set()
    for p in preps:
        for r in p["rows"]:
            if r["protected"]:
                restricted.update(site_keys(r))
    groups = defaultdict(list)
    for p in preps:
        for r in p["rows"]:
            r.pop("peers", None)
            r["restrictedSite"] = bool(site_keys(r) & restricted)
            if r["restrictedSite"]:
                continue
            if not r["name"] or r.get("copy") or r.get("linked") or r["protected"]:
                continue
            if r.get("identity"):
                groups[("id", p["source"], r["identity"])].append((p, r))
            if r["street"] and r["number"] and r["city"]:
                groups[("address", *(canonical(r[k]) for k in ("street", "number", "city")))].append(
                    (p, r)
                )
    for group in groups.values():
        for p, r in group:
            for other, s in group:
                if r is s or s["key"] in r.get("distinct", []) or r["key"] in s.get("distinct", []):
                    continue
                if s["key"] in r.get("sharedWith", {}) or r["key"] in s.get("sharedWith", {}):
                    continue
                same_id = (
                    p["source"] == other["source"]
                    and r.get("identity")
                    and r["identity"] == s.get("identity")
                )
                common = set(r["terms"]) & set(s["terms"])
                if (
                    same_id
                    or canonical(r["name"]) == canonical(s["name"])
                    or (common and (p is not other or r["kind"] == s["kind"]))
                ):
                    r.setdefault("peers", {})[s["key"]] = dict(
                        source=other["source"],
                        row=s["row"],
                        name=s["name"],
                        organization=s["organization"],
                        address=s["address"],
                        labels=s["labels"],
                        hours=s["hours"],
                    )
    for p in preps:
        for r in p["rows"]:
            r["state"], r["why"] = status(r)
        p["counts"] = dict(Counter(r["state"] for r in p["rows"]))


FIELDS = (
    "name",
    "organization",
    "place",
    "description",
    "hours",
    "access",
    "audience",
    "cost",
    "city",
    "street",
    "number",
    "mode",
    "phone",
    "site",
    "email",
    "scope",
)


def change(p, body, actor):
    """Edit a specific selection atomically, recording previous values for undo."""
    rows = p["rows"]
    action = body["action"]
    prior = []
    if action == "undo":
        if not p["undo"]:
            raise ValueError("Nessuna modifica da annullare.")
        old = p["undo"].pop()
        if isinstance(old, dict):
            if "reading" in old:
                p["reading"] = old["reading"]
            if "mapping" in old:
                p["mapping"] = old["mapping"]
            old = old["rows"]
        for r in old:
            rows[r["row"] - 1] = r
            if r.get("awaiting"):
                p["pending"] = True
        ids = [r["row"] for r in old]
    elif action == "map":
        from .intake import build

        mapping = body["mapping"]
        if (
            p["recipe"] != "flat"
            or not mapping.get("name")
            or not all(
                k in p["configuration"]["fields"] and v in p["columns"] for k, v in mapping.items()
            )
        ):
            raise ValueError("Indica almeno la colonna del nome del servizio.")
        if any(isinstance(op, list) or op.get("pair") for op in p["undo"]):
            raise ValueError("Prima di cambiare le colonne, annulla le correzioni manuali.")
        replacement = build(body["payload"], mapping=mapping)
        p["undo"].append(dict(rows=rows, mapping=p["mapping"]))
        p.update(mapping=mapping, rows=replacement["rows"], pending=True)
        for r in p["rows"]:
            r["awaiting"] = True
        ids = [r["row"] for r in rows]
    else:
        ids = sorted(set(body["ids"]))
        if not ids or not all(type(i) is int and 1 <= i <= len(rows) for i in ids):
            raise ValueError("Seleziona almeno una riga.")
        for i in ids:
            r = rows[i - 1]
            prior.append(deepcopy(r))
            if action == "interpret":
                from .interpret import decide

                for rule in body["choices"]:
                    if i in rule["ids"]:
                        decide(r, rule, actor, now())
            elif action == "anchor" and len(ids) == 1:
                from .interpret import anchor

                anchor(r, body["binding"], body["proof"], actor, now())
            elif action == "link" and len(ids) == 1:
                peer = body["peer"]
                note = clean(body.get("note"))
                if peer not in r.get("peers", {}) or len(note) < 10:
                    raise ValueError("Indica la scheda di riferimento e la prova della corrispondenza.")
                other = r["peers"][peer]
                r["linked"] = dict(
                    key=peer, label=other["source"] + " · " + str(other["row"]), note=note
                )
            elif action == "ask":
                if len(ids) != 1 or r.get("question") or r["state"] in ("pending", "source", "later"):
                    raise ValueError("Scegli una scheda da chiarire.")
                # Separate editorial follow-up from the independent readiness gates.
                reason = clean(body.get("question"))
                if len(reason) > 400:
                    raise ValueError("Riassumi la richiesta in 400 caratteri.")
                if not reason and r["state"] == "ready":
                    raise ValueError("Indica cosa resta da chiarire.")
                r["question"] = dict(reason=reason or r["why"], state=r["state"], at=now(), actor=actor)
            elif action == "resolve":
                if len(ids) != 1 or not r.get("question"):
                    raise ValueError("Nessuna richiesta aperta su questa scheda.")
                del r["question"]
            elif action == "defer":
                r["later"] = True
            elif action == "resume":
                r["later"] = False
            elif action == "update":
                field = body["field"]
                if field not in (
                    "organization",
                    "access",
                    "audience",
                    "cost",
                    "city",
                    "hours",
                ) or not clean(body.get("value")):
                    raise ValueError("Scegli un campo e un valore.")
                r[field] = clean(body["value"])
                if field == "city":
                    for k in ("point", "near", "manual", "candidates", "geo", "gap", "distinct"):
                        r.pop(k, None)
                    r["awaiting"] = True
                    p["pending"] = True
            elif action == "classify":
                term = body["term"]
                if term not in TERMS or not r["name"]:
                    raise ValueError("Scegli una prestazione per una scheda.")
                if term not in r["terms"]:
                    r["terms"].append(term)
                r["later"] = False
            elif action == "edit" and len(ids) == 1:
                before = key(r)
                values = body["values"]
                note = clean(values.get("note"))
                for k in FIELDS:
                    if k in values:
                        val = clean(values[k])
                        if len(val) > 12000:
                            raise ValueError("Testo troppo lungo.")
                        r[k] = (
                            [s.strip() for s in val.split(";") if s.strip()]
                            if k in ("email", "site", "phone")
                            else val
                        )
                if r["mode"] not in ["check", "onsite", "mobile", "remote"]:
                    raise ValueError("Scegli una modalità.")
                if not r["name"]:
                    raise ValueError("Indica cosa offre il servizio.")
                if before != key(r):
                    r.pop("manual", None)
                    r.pop("addressConflict", None)
                    r.pop("distinct", None)
                if "remove" in values:
                    r["terms"] = [term for term in r["terms"] if term != values["remove"]]
                if values.get("operational") and values["operational"] != r.get("operational"):
                    if values["operational"] != "active" or len(note) < 10:
                        raise ValueError("Indica dove è attestata l’attività del servizio.")
                    r["operational"] = "active"
                if values.get("term"):
                    if values["term"] not in TERMS:
                        raise ValueError("Prestazione sconosciuta.")
                    r["terms"] = list(dict.fromkeys(r["terms"] + [values["term"]]))
                if note:
                    r["note"] = note
                if values.get("confirmed") or values.get("distinct") or values.get("precise"):
                    if len(note) < 10:
                        raise ValueError("Descrivi la prova che sostiene la decisione.")
                if values.get("confirmed"):
                    r.update(caution="", unconfirmed=False)
                if values.get("distinct"):
                    r["distinct"] = list(r.get("peers", {}))
                    r["collision"] = False
                if values.get("precise"):
                    pt = point(values.get("lat"), values.get("lon"))
                    if (
                        not pt
                        or not r["city"]
                        or not ((r["street"] and r["number"]) or r["place"])
                        or r["protected"]
                        or r["mode"] != "onsite"
                    ):
                        raise ValueError(
                            "Indica il comune e un civico o un luogo preciso con coordinate valide."
                        )
                    r["manual"] = dict(point=pt, note=note)
                if before != key(r) or not prior[-1]["name"]:
                    for k in ("near", "point", "candidates", "geo", "gap"):
                        r.pop(k, None)
                    r["awaiting"] = True
                    p["pending"] = True
                r["later"] = False
            else:
                raise ValueError("Scelta non disponibile.")
            from .interpret import prune

            prune(r)
            if r.get("sharedWith") or r.get("sharedRefs"):
                pinned = {term for ref in r.get("sharedRefs", {}).values() for term in ref["passages"]}
                pinned.update(t for terms in r.get("sharedWith", {}).values() for t in terms)
                if (not pinned.issubset(r["terms"]) or r.get("linked") or
                        any(prior[-1].get(k) != r.get(k) for k in ("street", "number", "city", "mode"))):
                    raise ValueError("Scollega prima la fonte condivisa per cambiare sede o prestazione.")
        p["undo"].append(prior)
    p["rev"] += 1
    p["history"].append(
        dict(
            at=now(),
            actor=actor,
            rev=p["rev"],
            action=action,
            rows=ids,
            term=body.get("term"),
            **({"choices": body["choices"]} if action == "interpret" else {}),
            **({"field": body["binding"]["target"]} if action == "anchor" else {}),
            note=r["question"]["reason"] if action == "ask" else body.get("values", {}).get("note"),
        )
    )


def snapshot(preps, old, chosen):
    """Merge eligible versions into a private, immutable, comparable catalogue."""
    contents = {x["key"]: x for x in old}
    diff = []
    held = []
    suspended = []
    # Reconsider stale inclusions explicitly, never alter a previous snapshot.
    for p in preps:
        for r in p["rows"]:
            if r["key"] in contents and r["state"] not in ("ready", "pending", "later"):
                suspended.append(dict(card=contents.pop(r["key"]), reason=r["why"]))
    for p in preps:
        if p["id"] not in chosen:
            continue
        for r in p["rows"]:
            if r["state"] == "duplicate":
                held.append([p["source"], r["row"], r["name"]])
            if r["state"] != "ready":
                continue
            fields = [
                "operational",
                "key",
                "row",
                "name",
                "organization",
                "place",
                "street",
                "number",
                "city",
                "postal",
                "province",
                "country",
                "mode",
                "phone",
                "email",
                "site",
                "scope",
                "terms",
                "labels",
                "hours",
                "access",
                "audience",
                "cost",
                "description",
                "near",
                "point",
                "geo",
                "origin",
            ]
            card = {k: r.get(k) for k in fields}
            for extra in ("anchors", "decisions", "guideTerms", "mergedMeanings", "sharedRefs"):
                if r.get(extra):
                    card[extra] = r[extra]
            if r.get("merged"):
                card["merged"] = [{k: m[k] for k in ("key", "source", "row")} for m in r["merged"]]
            card.update(source=p["source"], edition=p["edition"], prep=p["id"])
            if r["mode"] != "onsite":
                for k in ("place", "street", "number", "point", "near", "postal"):
                    card[k] = None
            previous = contents.get(r["key"])
            if previous != card:
                diff.append(dict(previous=previous, card=card))
                contents[r["key"]] = card
    return dict(items=list(contents.values()), diff=diff, held=held, suspended=suspended)
