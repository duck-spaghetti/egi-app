"""Credit one original on independent services without inheriting its other fields."""

from copy import deepcopy
from uuid import uuid4

from .editorial import evaluate, now
from .provenance import evidence

STALE = "Il confronto è cambiato. Ricarica il foglio e ricontrolla le schede."


def sources_for(row, proof, term):
    """Only direct passages of the source row can support its own term."""
    refs = proof["fields"].get("term:" + str(row["terms"].index(term)), [])
    return [
        dict(path=ref["path"], quote=ref["quote"])
        for ref in refs
        if not ref["compare"] and ref["source"] == 1
    ]


def change_links(db, preps, body, actor):
    """Build the preview on transient rows. The caller commits only a matching preview."""
    lookup = {r["key"]: (p, r) for p in preps for r in p["rows"]}
    drop = body.get("remove") is True
    targets = body.get("targets")
    if not isinstance(targets, list) or not targets:
        raise ValueError("Scegli almeno una scheda da collegare.")
    origin = body.get("origin")
    if not isinstance(origin, str) or origin not in lookup:
        raise ValueError(STALE)
    source, row = lookup[origin]
    if source["rev"] != body.get("originRev"):
        raise ValueError(STALE)
    touched = {origin: (source, row)}
    proof = None if drop else evidence(db, origin, source["rev"])
    op, at = uuid4().hex, now()
    for item in targets:
        key = item.get("key") if isinstance(item, dict) else None
        if not isinstance(key, str) or key not in lookup or key in touched:
            raise ValueError(STALE)
        prep, target = lookup[key]
        if prep is source or prep["rev"] != item.get("rev"):
            raise ValueError(STALE)
        touched[key] = (prep, target)
    if body.get("id") not in {p["id"] for p, r in touched.values()}:
        raise ValueError(STALE)
    affected = {p["id"]: p for p, r in touched.values()}
    before = {pid: [] for pid in affected}
    for p, r in touched.values():
        before[p["id"]].append(deepcopy(r))
        if p.get("pending") or r.get("awaiting"):
            raise ValueError(STALE)
        if not drop and any(r.get(k) for k in (
            "protected", "restrictedSite", "linked", "merged", "later", "collision", "copy"
        )):
            raise ValueError(STALE)
    note = body.get("excerpt", "")
    if not isinstance(note, str) or len(note) > 160:
        raise ValueError("Scegli un passaggio breve del testo originale.")
    if note.strip():
        if drop or row.get("sharedExcerpt"):
            raise ValueError(STALE)
        for field in ("description", "access", "name"):
            for ref in proof["fields"].get(field, []):
                if (ref["source"] == 1 and not ref["compare"] and not ref.get("editorial")
                        and isinstance(ref["quote"], str) and note.strip() in ref["quote"]):
                    row["sharedExcerpt"] = dict(path=ref["path"], quote=note.strip(), actor=actor, at=at)
                    break
            if row.get("sharedExcerpt"):
                break
        if not row.get("sharedExcerpt"):
            raise ValueError("Riporta le parole esatte della fonte, oppure lascia vuoto il campo.")
    for item in targets:
        key = item["key"]
        prep, target = touched[key]
        if drop:
            if key not in row.get("sharedWith", {}) or origin not in target.get("sharedRefs", {}):
                raise ValueError(STALE)
            for record, field, ref in [(row, "sharedWith", key), (target, "sharedRefs", origin)]:
                del record[field][ref]
                if not record[field]:
                    del record[field]
            if not row.get("sharedWith"):
                row.pop("sharedExcerpt", None)
            continue
        if (key not in row.get("peers", {}) or row.get("sharedRefs") or target.get("sharedWith")
                or len(row["terms"]) < 2 or key in row.get("sharedWith", {})):
            raise ValueError(STALE)
        common = [t for t in target["terms"] if t in row["terms"]]
        if not common or item.get("terms") != common:
            raise ValueError(STALE)
        passages = {t: sources_for(row, proof, t) for t in common}
        if not all(passages.values()):
            raise ValueError("Manca un passaggio originale per una prestazione. Rivedi la fonte.")
        row.setdefault("sharedWith", {})[key] = common
        target.setdefault("sharedRefs", {})[origin] = dict(
            source=source["source"], edition=source["edition"], row=row["row"],
            passages=passages, actor=actor, at=at, operation=op,
        )
    evaluate(preps)
    result = []
    for key, (p, r) in touched.items():
        result.append(dict(key=key, source=p["source"], row=r["row"], name=r["name"],
                           state=r["state"], why=r["why"]))
    for pid, p in affected.items():
        saved = before[pid]
        p["undo"].append(dict(pair=op, participants=list(affected), rows=saved))
        p["rev"] += 1
        p["history"].append(dict(
            at=at, actor=actor, rev=p["rev"], action="unshare" if drop else "share",
            rows=[r["row"] for r in saved], pair=op, keys=list(touched),
            note=" ↔ ".join(f'{x["source"]} · {x["row"]}' for x in result),
        ))
    return result, list(affected.values())
