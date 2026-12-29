"""PostgreSQL worksheet revisions and immutable catalogue snapshots."""
import json
from .intake import ROOT, clean, digest
from .editorial import evaluate, now, snapshot
from .positions import resolve, key
from ..store import connection


def dump(x):
    """Serialize a frozen revision."""
    return json.dumps(x, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def revision():
    """Identify the exact active application, including UI and mapping rules."""
    files = sorted(
        [
            *ROOT.glob("*.py"),
            *ROOT.glob("*.json"),

        ]
    )
    return digest(b"".join(p.read_bytes() for p in files))[:12]


def load(db):
    """Apply contextual duplicate checks across all preparations."""
    preps = [json.loads(r[0]) for r in db.execute("select body from preparations order by ordinal")]
    evaluate(preps)
    return preps


def save(db, p, *, library=False):
    """Persist the current state and preserve every revision."""
    if p.get("trashed") and not library:
        raise ValueError("Ripristina prima la preparazione dal cestino.")
    data = dump(p)
    db.execute(
        "insert into preparations values(%s,%s) on conflict(id) do update set body=excluded.body",
        (p["id"], data),
    )
    db.execute("insert into history values(%s,%s,%s,%s)", (p["id"], p["rev"], now(), data))


def catalogs(db):
    """Return only the active version per catalogue."""
    return [
        dict(id=k, version=v, name=n, items=json.loads(items))
        for k, v, n, items in db.execute(
            "select id,version,name,items from releases c where version=(select max(version) from releases where id=c.id)"
        )
    ]


def process():
    """Resolve pending geographic work outside write transactions, then recheck inputs."""
    with connection() as db:
        item = db.execute(
            "select body from preparations where body::jsonb->>'pending'='true' limit 1"
        ).fetchone()
    if not item:
        return
    p = json.loads(item[0])
    decisions = {uid: (k, res) for uid, k, res in resolve(p["rows"])}
    with connection(True) as db:
        p = json.loads(db.execute("select body from preparations where id=%s", (p["id"],)).fetchone()[0])
        p["pending"] = False
        for r in p["rows"]:
            k, res = decisions[r["key"]]
            if k != key(r):
                p["pending"] = True
                continue
            r.update(res)
            r["awaiting"] = False
        save(db, p)


def compose(db, body):
    """Compute an exact, expiring-on-change preview for confirmation."""
    known = catalogs(db)
    old = next((x for x in known if x["id"] == body.get("id")), None)
    if body.get("id") and not old:
        raise ValueError("Catalogo non disponibile.")
    name = old["name"] if old else clean(body.get("name"))
    if not name or (not old and any(c["name"].casefold() == name.casefold() for c in known)):
        raise ValueError("Usa un nuovo nome o scegli il catalogo esistente.")
    selected = body["selected"]
    preps = load(db)
    if any(p["pending"] for p in preps):
        raise ValueError("Stiamo ancora confrontando le posizioni. Riprova tra pochi secondi.")
    if any(p.get("trashed") and p["id"] in selected for p in preps):
        raise ValueError("Una preparazione è nel cestino. Rivedi la selezione.")
    comp = snapshot([p for p in preps if not p.get("trashed")], old["items"] if old else [], selected)
    comp.update(name=name, id=old["id"] if old else "", version=old["version"] + 1 if old else 1)
    comp["token"] = digest(dump(comp).encode())
    return comp
