"""Review one exact source expression with optional context and explicit scope."""

from .intake import LOOKUP, TERMS, clean


# The only implicit mappings stay in intake. These are review suggestions.
SUGGEST = {
    "Colloquio di primo contatto": "Ascolto e primo contatto",
    "Supporto richiesta documenti": "Documenti e pratiche amministrative",
    "Supporto Permesso di Soggiorno": "Permessi di soggiorno e protezione internazionale",
    "Supporto domanda Protezione Internazionale": "Permessi di soggiorno e protezione internazionale",
    "Supporto dipendenze": "Dipendenze",
    "Prescrizioni mediche": "Prescrizione medica",
    "Consegna farmaci a domicilio": "Consegna di farmaci a domicilio",
    "Distribuzione siringhe": "Distribuzione di materiale sterile",
    "Corsi Formazione Lavoro": "Formazione professionale",
    "Accoglienza notturna": "Accoglienza",
    "Accoglienza h24": "Accoglienza",
    "Farmaci": "Dispensazione di farmaci",
}
CONTEXT = {
    "Bassa soglia",
    "Servizio gestito da volontari",
    "Portare via",
    "Minori",
    "Circuito SOS",
    "LGBTQIA+",
    "Circuito SAI",
}
BY_KIND = {
    "Medicina generale": "Visita di medicina generale",
    "Consulenza e tutela legale": "Consulenza e assistenza legale",
    "Sostegno scolastico": "Sostegno allo studio",
}


def label_meanings(row, label):
    """Keep unknown (None), source-only ("") and mapped terms distinct after a merge."""
    if label in row.get("mergedMeanings", {}):
        return row["mergedMeanings"][label]
    decision = row.get("decisions", {}).get(label)
    if decision:
        return [decision["term"]]
    if "guideTerms" in row:
        return [row["guideTerms"].get(label)]
    return [LOOKUP.get(label.strip().casefold())]


def remaining(r):
    """A shared phrase stays unresolved if either source still needs review."""
    for text in dict.fromkeys(r["labels"]):
        if any(term != "" and term not in r["terms"] for term in label_meanings(r, text)):
            yield text


def suggestions(p, library=()):
    # Carry over a decision only as a suggestion for exactly the same source, field and service type.
    known = {}
    for source in library:
        if (p["source"], p["recipe"]) != (source["source"], source["recipe"]):
            continue
        for row in source["rows"]:
            if row.get("merged") or row.get("linked"):
                continue
            for label, d in row.get("decisions", {}).items():
                known.setdefault((d["field"], label, d["kind"]), set()).add(d["term"])
    groups = {}
    for r in p["rows"]:
        if (
            r["state"] == "source"
            or r.get("protected")
            or r.get("restrictedSite")
            or r.get("merged")
            or r.get("linked")
        ):
            continue
        labels = [("labels", x) for x in remaining(r)]
        if not r["terms"] and r.get("kind") and not r.get("decisions", {}).get(r["kind"]):
            labels.append(("kind", r["kind"]))
        for key, text in labels:
            kind = r["kind"]
            hint = ""
            contextual = False
            if p["recipe"] == "service_directory":
                if key == "kind":
                    hint = BY_KIND.get(text, "")
                else:
                    hint = SUGGEST.get(text, "")
                    contextual = text in CONTEXT
                    if text.startswith("Accoglienza ") and kind not in (
                        "Centro di accoglienza",
                        "Circuito di accoglienza informale",
                    ):
                        hint = ""
                    if text == "Distribuzione" and kind == "Distribuzione generi alimentari":
                        hint = "Generi alimentari"
                    if text == "Farmaci" and (
                        kind != "Farmacia sociale" or "Distribuzione" not in r["labels"]
                    ):
                        hint = ""
            token = (key, text, kind)
            g = groups.setdefault(
                token,
                dict(
                    field=key, label=text, kind=kind, term=hint, contextual=contextual, ids=[], empty=0
                ),
            )
            g["ids"].append(r["row"])
            if not r["terms"] and r.get("point") and r["state"] == "classify":
                g["empty"] += 1
    for key, g in groups.items():
        terms = known.get(key, set())
        if p["recipe"] == "guide" and g["field"] == "kind":
            # Chapter headings often contain unrelated services.
            continue
        if len(terms) == 1:
            t = next(iter(terms))
            if t in TERMS or (not t and all(p["rows"][i - 1]["terms"] for i in g["ids"])):
                g.update(term=t, contextual=not t, reused=True)
        elif terms:
            g.update(term="", contextual=False)
    return sorted(
        groups.values(),
        key=lambda g: (
            -bool(g["term"] and g["empty"]),
            -g["empty"] if g["term"] else 0,
            not g["term"],
            not g["contextual"],
            -len(g["ids"]),
            g["label"],
        ),
    )


def decide(r, rule, actor, at):
    label = rule["label"]
    field = rule["field"]
    term = rule["term"]
    if (
        r.get("protected")
        or r.get("restrictedSite")
        or r.get("merged")
        or r.get("linked")
        or not r["name"]
        or r["kind"] != rule["kind"]
    ):
        raise ValueError("La selezione è cambiata. Riapri le proposte.")
    if not (
        (field == "kind" and label == r["kind"] and label and not r["terms"])
        or (field == "labels" and label in list(remaining(r)))
    ):
        raise ValueError("Controlla la dicitura su ogni riga selezionata.")
    if term:
        if term not in TERMS:
            raise ValueError("Scegli una prestazione esistente.")
        if term not in r["terms"]:
            r["terms"].append(term)
    elif not r["terms"] or field == "kind":
        raise ValueError("Prima indica cosa offre il servizio.")
    r.setdefault("decisions", {})[label] = dict(
        field=field, term=term, actor=actor, at=at, kind=r["kind"]
    )


def guide_passage(raw):
    """Use only the retained row text displayed at selection, never a chapter heading."""
    description = ((raw.get("i18n") or {}).get("descrizione") or {}).get("it")
    if isinstance(description, str) and description.strip():
        return "i18n › descrizione › it", description.strip()
    return "nome", (raw.get("nome") or "").strip()


def plan(preps, p, body, actor, source_rows=None):
    """Preview and apply the same rows against the same immutable originals."""
    from .editorial import evaluate, change

    before = {r["key"]: r["state"] for prep in preps for r in prep["rows"]}
    choices = body["choices"]
    if not choices or len(choices) > 500:
        raise ValueError("Scegli almeno una proposta.")
    ids = sorted({n for g in choices for n in g["ids"]})
    if any(not g["ids"] or type(g["ids"]) != list for g in choices) or not ids:
        raise ValueError("Seleziona le righe.")
    citations = []
    for g in choices:
        if p["recipe"] != "guide" or g["field"] != "kind":
            continue
        passages = g.get("passages") or {}
        if source_rows is None or set(passages) != {str(i) for i in g["ids"]}:
            raise ValueError("Controlla il testo originale per ogni riga selezionata.")
        for i in g["ids"]:
            if type(i) is not int or not 1 <= i <= len(source_rows):
                raise ValueError("Seleziona una riga del foglio.")
            path, quote = guide_passage(source_rows[i - 1])
            if not quote or quote != passages[str(i)]:
                raise ValueError("Il testo originale non corrisponde. Riapri le proposte.")
            citations.append((i, g["label"], path, quote))
    history = [{k: v for k, v in g.items() if k != "passages"} for g in choices]
    change(p, dict(action="interpret", ids=ids, choices=history), actor)
    for i, label, path, quote in citations:
        p["rows"][i - 1]["decisions"][label]["passage"] = dict(path=path, quote=quote)
    evaluate(preps)
    gains = []
    losses = []
    for prep in preps:
        for r in prep["rows"]:
            old = before[r["key"]] == "ready"
            ready = r["state"] == "ready"
            if old != ready:
                (gains if ready else losses).append(f"{prep['source']} · {r['row']} · {r['name']}")
    outcomes = [
        dict(row=i, state=p["rows"][i - 1]["state"], why=p["rows"][i - 1]["why"])
        for i in ids
    ]
    return dict(outcomes=outcomes, gains=gains, losses=losses, count=len(ids),
                ready=p["counts"].get("ready", 0))


def target_fields(row):
    return {
        **{
            k: row.get(k)
            for k in (
                "name",
                "organization",
                "hours",
                "access",
                "audience",
                "description",
                "cost",
                "mode",
            )
        },
        **{
            f"{k}:{i}": v
            for k, field in [("term", "terms"), ("phone", "phone"), ("site", "site"), ("email", "email")]
            for i, v in enumerate(row.get(field, []))
        },
    }


def anchor(row, request, proof, actor, at):
    """Accept an exact contiguous selection from a verified field, never an arbitrary quote."""
    key = request["target"]
    target = target_fields(row).get(key)
    if not target or row.get("protected") or row.get("restrictedSite") or row.get("linked"):
        raise ValueError("Scegli un valore salvato e una fonte accessibile.")
    if request.get("clear"):
        row.setdefault("anchors", {}).pop(key, None)
        return
    quote = request["quote"].strip()
    reason = clean(request.get("reason"))
    if not 1 <= len(quote) <= 1200 or not 3 <= len(reason) <= 500:
        raise ValueError("Seleziona un passaggio e indica brevemente perché lo hai scelto.")
    for refs in proof["fields"].values():
        for ref in refs:
            if (
                ref.get("editorial")
                or ref["path"] != request["path"]
                or ref["source"] != request["source"]
            ):
                continue
            val = ref["quote"]
            if isinstance(val, str) and quote in val:
                row.setdefault("anchors", {})[key] = dict(
                    target=target,
                    path=ref["path"],
                    source=proof["sources"][ref["source"] - 1],
                    quote=quote,
                    reason=reason,
                    actor=actor,
                    at=at,
                )
                return
    raise ValueError("Il passaggio deve riprodurre le parole originali. Selezionalo di nuovo.")


def prune(row):
    targets = target_fields(row)
    for k, data in list(row.get("anchors", {}).items()):
        if targets.get(k) != data["target"]:
            del row["anchors"][k]
    for k, data in list(row.get("decisions", {}).items()):
        if data["term"] and data["term"] not in row["terms"]:
            del row["decisions"][k]
