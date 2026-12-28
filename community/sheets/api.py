"""Private sheet endpoints, mounted only in the moderator application."""
from ..moderation import inboxes
import base64,csv,json,re,uuid
from pathlib import Path
from fastapi import APIRouter,Request
from fastapi.responses import Response
from ..store import connection
from .repository import load, save, catalogs, compose, dump, revision
from .intake import build, records, RULES, TERMS, digest
from .operator_pairs import transact,conflicts,FIELDS_TO_COMPARE
from .editorial import now,ACTIONS,last_check
from .interpret import suggestions,plan
from .provenance import evidence
from . import budget, reading

router=APIRouter(prefix='/api/worksheet')


@router.get("")
def state(original: str = "", moderation: bool = False):
    """Hide internals, history snapshots and original bytes from the grid."""
    with connection() as db:
        preps = load(db)
        lookup = {r["key"]: r for t in preps for r in t["rows"]}
        original_rows = None
        for p in preps:
            if p["id"] == original:
                original_rows = records(
                    db.execute("select bytes from originals where sha=%s", (original,)).fetchone()[0]
                )
            for r in p["rows"]:
                r["lastCheck"] = last_check(r)
                for k, peer in r.get("peers", {}).items():
                    peer["conflicts"] = conflicts(r, lookup[k])
            if moderation or original == p["id"]:
                reading.decorate(db, p)
            p["proposals"] = suggestions(p, preps)
            p["canUndo"] = bool(p.pop("undo"))
            p.pop("configuration")
        return dict(
            inboxes=inboxes(db),
            originalRows=original_rows,
            mergeFields=FIELDS_TO_COMPARE,
            budget=budget.summary(db),
            preps=preps,
            catalogs=catalogs(db),
            terms=TERMS,
            actions=ACTIONS,
            fields=RULES["fields"],
            revision=revision(),
        )

@router.post("/manage")
def manage(body: dict, request: Request):
    """Version library metadata without rewriting source identity or catalogue snapshots."""
    with connection(True) as db:
        row = db.execute("select body from preparations where id=%s", (body.get("id"),)).fetchone()
        if not row:
            raise ValueError("Preparazione non disponibile.")
        p = json.loads(row[0])
        action = body.get("action")
        if p["rev"] != body.get("rev") or bool(p.get("trashed")) != (action == "restore"):
            raise ValueError("La preparazione è cambiata. Ricarica la pagina.")
        if p["pending"]:
            raise ValueError("Attendi il completamento dell’analisi.")
        if action == "rename":
            name = body.get("name")
            if not isinstance(name, str) or not 1 <= len(name.strip()) <= 120:
                raise ValueError("Inserisci un nome da 1 a 120 caratteri.")
            p["displayName"] = name.strip()
        elif action in ("trash", "restore"):
            p["trashed"] = action == "trash"
        else:
            raise ValueError("Operazione non disponibile.")
        p["rev"] += 1
        p["history"].append(dict(action=action, actor=request.state.actor, at=now(),
                                 rev=p["rev"], rows=[], note=p.get("displayName", p["source"])))
        save(db, p, library=True)
        return dict(id=p["id"], rev=p["rev"])


@router.post("/import")
def upload(body: dict, request: Request):
    """Preserve both files byte for byte and deduplicate re-uploads."""
    try:
        files = [
            (Path(x["name"]).name, base64.b64decode(x["data"], validate=True)) for x in body["files"]
        ]
        if not 1 <= len(files) <= 2:
            raise ValueError("Scegli un file e, se serve, una mappa.")
        if len(files) == 2 and files[0][1].lstrip().startswith(b"{"):
            files.reverse()
        name, data = files[0]
        p = build(data, files[1][1] if len(files) > 1 else b"")
    except (
        json.JSONDecodeError,
        UnicodeError,
        csv.Error,
        TypeError,
        KeyError,
        AttributeError,
        IndexError,
    ):
        raise ValueError(
            "File non leggibile. Controlla le colonne o scegli un altro CSV o JSON."
        ) from None
    with connection(True) as db:
        existing = db.execute("select body from preparations where id=%s", (p["id"],)).fetchone()
        if existing:
            if json.loads(existing[0]).get("trashed"):
                raise ValueError("File già presente nel cestino. Ripristina la preparazione.")
            if len(files) == 2 and json.loads(existing[0]).get("extra") != digest(files[1][1]):
                raise ValueError(
                    "Preparazione già presente senza questa mappa. Le correzioni sono conservate."
                )
            return dict(id=p["id"], existing=True)
        if p["recipe"] == "flat":
            previous = next(
                (
                    x
                    for x in load(db)
                    if x["recipe"] == "flat"
                    and x["columns"] == p["columns"]
                    and any(op["action"] == "map" for op in x["history"])
                ),
                None,
            )
            if previous:
                p = build(data, mapping=previous["mapping"])
        for filename, raw in files:
            db.execute("insert into originals values(%s,%s,%s) on conflict do nothing", (digest(raw), filename, raw))
        p.update(
            filename=name,
            extra=digest(files[1][1]) if len(files) > 1 else "",
            source=p["source"] or Path(name).stem,
            history=[dict(action="import", actor=request.state.actor, at=now(), rev=1, rows=[])],
        )
        for r in p["rows"]:
            r["awaiting"] = True
        save(db, p)
    return dict(id=p["id"])

@router.post("/interpret")
def interpret(body: dict, request: Request):
    apply = "token" in body
    with connection(apply) as db:
        preps = load(db)
        p = next(x for x in preps if x["id"] == body["id"])
        if p["rev"] != body["rev"]:
            raise ValueError("Il foglio è cambiato. Ricarica le proposte.")
        versions = [(x["id"], x["rev"], x["pending"]) for x in preps]
        source_rows = records(db.execute("select bytes from originals where sha=%s",(p["id"],)).fetchone()[0]) if p["recipe"] == "guide" else None
        impact = plan(preps, p, body, request.state.actor, source_rows)
        token = digest(dump([versions, body["choices"], impact]).encode())
        if apply:
            if body["token"] != token:
                raise ValueError("Le schede sono cambiate. Ricontrolla l’effetto.")
            save(db, p)
        return dict(**impact, token=token)

@router.post("/reading")
def read_entries(body: dict, request: Request):
    apply = "token" in body
    with connection(apply) as db:
        preps = load(db)
        p = next((x for x in preps if x["id"] == body.get("id")), None)
        if not p:
            raise ValueError(reading.STALE)
        versions = [(x["id"], x["rev"], x["pending"]) for x in preps]
        impact = reading.review(db, preps, p, body, request.state.actor)
        token = digest(dump([versions, p["id"], body.get("notes"), body["selected"], impact]).encode())
        if apply:
            if body["token"] != token:
                raise ValueError(reading.STALE)
            save(db, p)
        return dict(**impact, token=token)

@router.post("/edit")
def edit(body: dict, request: Request):
    """Reject stale decisions without losing the concurrent work."""
    with connection(True) as db:
        preps = load(db)
        p = next(x for x in preps if x["id"] == body["id"])
        if p["rev"] != body["rev"]:
            raise ValueError("Qualcuno ha aggiornato il foglio. Ricarica prima di salvare.")
        if body["action"] == "interpret":
            raise ValueError("Controlla prima le proposte.")
        if body["action"] == "anchor":
            if len(body["ids"]) != 1:
                raise ValueError("Seleziona un solo campo.")
            row = p["rows"][body["ids"][0] - 1]
            body["proof"] = evidence(db, row["key"], p["rev"])
        if body["action"] == "map":
            body["payload"] = db.execute(
                "select bytes from originals where sha=%s", (p["id"],)
            ).fetchone()[0]
        for affected in transact(preps, p, body, request.state.actor):
            save(db, affected)
    return dict(id=p["id"])

@router.post("/share")
def share(body: dict, request: Request):
    """Recheck the exact selected rows, their passages and any concurrent edits."""
    from .shared_source import change_links

    apply = "token" in body
    with connection(apply) as db:
        preps = load(db)
        versions = [(p["id"], p["rev"], p["pending"]) for p in preps]
        effects, affected = change_links(db, preps, body, request.state.actor)
        proposal = {k: v for k, v in body.items() if k != "token"}
        token = digest(dump([versions, proposal, effects]).encode())
        if apply:
            if body["token"] != token:
                raise ValueError("Le schede sono cambiate. Ricontrolla il collegamento.")
            for prep in affected:
                save(db, prep)
        return dict(effects=effects, token=token)

@router.post("/compare")
def compare(body: dict):
    """Preview a cumulative catalogue with no activation."""
    with connection() as db:
        return compose(db, body)

@router.post("/activate")
def activate(body: dict, request: Request):
    """Require a matching diff and append an immutable local version."""
    with connection(True) as db:
        comp = compose(db, body)
        if not (comp["diff"] or comp["suspended"]) or body.get("token") != comp["token"]:
            raise ValueError("Le schede sono cambiate. Riapri il confronto.")
        uid = comp["id"] or uuid.uuid4().hex
        db.execute(
            "insert into releases values(%s,%s,%s,%s,%s,%s)",
            (uid, comp["version"], comp["name"], dump(comp["items"]), now(), request.state.actor),
        )
        db.execute(
            "insert into pins select %s,%s,max(ordinal) from history",
            (uid, comp["version"]),
        )
        db.execute("INSERT INTO catalogues(id,name) VALUES(%s,%s) ON CONFLICT DO NOTHING",(uid,comp["name"]))
        return dict(id=uid)

@router.get("/evidence")
def passages(key: str, rev: int = 0, catalog: str = "", version: int = 0):
    """Read only the passages behind this specific card."""
    if not re.fullmatch(r"[a-f0-9]{64}:[1-9][0-9]{0,5}", key):
        raise ValueError("Scheda non disponibile.")
    with connection() as db:
        return evidence(db, key, rev, catalog, version)

@router.get("/file/{sha}")
def original(sha: str, rows: bool = False):
    """Return the retained original, never a reconstructed source."""
    with connection() as db:
        item = db.execute("select filename,bytes from originals where sha=%s", (sha,)).fetchone()
        if not item:
            return Response(status_code=404)
        if rows:
            return records(item[1])
        return Response(
            item[1],
            media_type="application/octet-stream",
            headers={
                "Content-Disposition": 'attachment; filename="'
                + re.sub(r"[^A-Za-z0-9_.-]", "_", item[0])
                + '"'
            },
        )
