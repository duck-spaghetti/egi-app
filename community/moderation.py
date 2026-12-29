"""One private review queue. Never update a published snapshot."""
from functools import lru_cache
import json
import os
from pathlib import Path
from uuid import UUID
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .store import connection
from .sheets.intake import build
from .sheets.repository import save, dump, now

router = APIRouter()


class Report(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    receipt: UUID
    name: str = Field(min_length=2, max_length=180)
    address: str = Field(min_length=3, max_length=350)
    description: str = Field(min_length=3, max_length=3000)
    access: str = Field(default="", max_length=300)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)

    @model_validator(mode="after")
    def pair(self):
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Indica entrambe le coordinate.")
        return self


def submit(report: Report):
    body = report.model_dump(exclude={"receipt"}, exclude_none=True)
    with connection(True) as db:
        old = db.execute("SELECT body FROM reports WHERE receipt=%s",(report.receipt,)).fetchone()
        if old and old[0] != body:
            raise HTTPException(409, "Ricevuta già utilizzata.")
        if not old:
            db.execute("""INSERT INTO reports(receipt,body,point)
                VALUES(%s,%s,public.ST_SetSRID(public.ST_MakePoint(%s::float8,%s::float8),4326))""",
                (report.receipt,Jsonb(body),report.lng,report.lat))
    return {"receipt":report.receipt}


@lru_cache(maxsize=1)
def archive():
    path = os.getenv("COMMUNITY_REFERENCE")
    if not path:
        return {},{}
    data = json.loads(Path(path).read_bytes())
    return ({k:(s,o,d.get("edits",{})) for k,s,o,d in data["cards"]},
            {fid:(k,q) for k,fid,q in data["queue"]})


def readable(value):
    if isinstance(value,list):
        return " · ".join(filter(None,map(readable,value)))
    if isinstance(value,dict):
        for k in ("text","label","display","value","name","number","address"):
            if value.get(k):
                return readable(value[k])
        return " ".join(readable(v) for k,v in value.items() if isinstance(v,str) and k not in ("id","scope","type","key"))
    return str(value if value is not None else "")


def review_value(field, value):
    """Keep row boundaries even when a label itself contains a middle dot."""
    if field in ("prestations", "schedules"):
        rows = value if isinstance(value, list) else [value]
        return list(filter(None, map(readable, rows)))
    return readable(value)


def current(service, edits):
    summary,orig,draft = archive()[0][service]
    return {**orig["r2_detail"], **{k:summary.get(k) for k in ("name","address","organization")},
            "category":readable(summary["category"]), **draft, **edits.get(service,{})}


def inboxes(db):
    return [dict(id=k,label=l,count=n) for k,l,n in db.execute("""
        SELECT i.id,i.label,count(r.id) FROM inboxes i LEFT JOIN assignments a ON a.inbox=i.id
        LEFT JOIN reports r ON r.id=a.report AND r.state='pending' GROUP BY i.id ORDER BY i.label""")]


@router.get("/api/coda")
def queue(inbox: str = ""):
    groups = {}
    with connection() as db:
        pending_later={r[0] for r in db.execute("SELECT finding FROM deferrals")}
        if inbox in ("","prova"):
            closed = {r[0] for r in db.execute("SELECT finding FROM decisions")}
            edits = dict(db.execute("SELECT service,changes FROM corrections"))
            for fid,(k,q) in archive()[1].items():
                if fid in closed:
                    continue
                group = groups.setdefault(k,dict(fields=current(k,edits),items=[],kind="agent"))
                changes = q["options"][0]["changes"]
                before = q["dependencies"]
                stale = any(f in edits.get(k,{}) and edits[k][f]!=v for f,v in before.items())
                group["items"].append(dict(id=fid,title=q["title"],author="Astra 6.3" if q.get("run_id")=="reviewer-tools-pilot" else q.get("producer") or "Revisore",
                    deferred=fid in pending_later,
                    evidence=[{k:e.get(k) for k in ("selected_quote","text","source","artifact","acquired_at","locator")}
                              for e in q.get("evidence",[])],
                    date=q["created_at"][:10],
                    priority=q["priority"],why=q["explanation"],stale=stale,
                    changes={f: [review_value(f, group["fields"].get(f) if stale else before.get(f, group["fields"].get(f))),
                                 review_value(f, v)] for f, v in changes.items()}))
        for rid,body,date,labels,revision,lat,lng in db.execute("""
            SELECT r.id,r.body,r.created,array_agg(i.label ORDER BY i.label),r.revision,public.ST_Y(r.point),public.ST_X(r.point)
            FROM reports r JOIN assignments a ON a.report=r.id JOIN inboxes i ON i.id=a.inbox
            WHERE state='pending' GROUP BY r.id HAVING %s='' OR %s=ANY(array_agg(i.id)) ORDER BY r.created""",(inbox,inbox)):
            if lat is not None:
                body.update(lat=lat,lng=lng)
            groups[str(rid)] = dict(fields=body,kind="report",items=[dict(id=str(rid),revision=revision,title="Nuovo servizio",
                author="Segnalazione individuale",deferred=str(rid) in pending_later,date=date.isoformat()[:10],why=" · ".join(labels),
                changes={k:["",v] for k,v in body.items()})])
    for g in groups.values():
        g["fields"]={k:readable(v) for k,v in g["fields"].items() if k in
            "name organization address description conditions schedules costs contacts prestations phones category lat lng access".split()}
    return sorted(groups.values(),key=lambda g:g["fields"]["name"].casefold())


def prepare(db, rid, body, actor):
    raw=dump([{**body,"report_id":rid}]).encode()
    p=build(raw,mapping={k:k for k in ("name","address","description","access")})
    filename=f"segnalazione-{rid}.json"
    p.update(filename=filename,extra="",source="Segnalazione · "+body["name"],
             history=[dict(action="import",actor=actor,at=now(),rev=1,rows=[])])
    for r in p["rows"]:
        r["awaiting"]=True
    db.execute("INSERT INTO originals VALUES(%s,%s,%s)",(p["id"],filename,raw))
    save(db,p)
    return p["id"]


class Position(BaseModel):
    lat: float = Field(ge=-90,le=90)
    lng: float = Field(ge=-180,le=180)
    revision: int = Field(ge=1)


@router.post("/api/coda/{rid}/posizione")
def locate(rid:UUID, position:Position):
    """Update assignment geometry while retaining the original submission unchanged."""
    with connection(True) as db:
        moved=db.execute("""UPDATE reports SET point=public.ST_SetSRID(public.ST_MakePoint(%s,%s),4326),
            revision=revision+1 WHERE id=%s AND revision=%s AND state='pending' RETURNING revision""",
            (position.lng,position.lat,rid,position.revision)).fetchone()
        if not moved:
            raise HTTPException(409,"Segnalazione già modificata.")
        return {"revision":moved[0]}


class Deferral(BaseModel):
    deferred: bool


@router.post("/api/coda/{fid}/rinvio")
def postpone(fid:str, choice:Deferral, request:Request):
    with connection(True) as db:
        if fid not in archive()[1] and not db.execute(
            "SELECT 1 FROM reports WHERE id::text=%s AND state='pending'",(fid,)
        ).fetchone():
            raise HTTPException(404,"Segnalazione non disponibile")
        if db.execute("SELECT 1 FROM decisions WHERE finding=%s",(fid,)).fetchone():
            raise HTTPException(409,"Proposta già valutata")
        if choice.deferred:
            db.execute("INSERT INTO deferrals(finding,actor) VALUES(%s,%s) ON CONFLICT DO NOTHING",
                       (fid,request.state.actor))
        else:
            db.execute("DELETE FROM deferrals WHERE finding=%s",(fid,))
    return {"deferred":choice.deferred}


class Decision(BaseModel):
    revision: int | None = None
    outcome: Literal["accepted","rejected"]


@router.post("/api/coda/{fid}")
def decide(fid:str, choice:Decision, request:Request):
    actor=request.state.actor
    prep=None
    with connection(True) as db:
        if db.execute("SELECT 1 FROM decisions WHERE finding=%s",(fid,)).fetchone():
            raise HTTPException(409,"Proposta già valutata. Ricarica la coda.")
        if fid in archive()[1]:
            service,q=archive()[1][fid]
            changes=q["options"][0]["changes"]
            edits=dict(db.execute("SELECT service,changes FROM corrections WHERE service=%s",(service,)))
            before=q["dependencies"]
            if choice.outcome=="accepted":
                if any(k in edits.get(service,{}) and edits[service][k]!=v for k,v in before.items()):
                    raise HTTPException(409,"Scheda modificata. Riesamina i valori.")
                db.execute("""INSERT INTO corrections VALUES(%s,%s) ON CONFLICT(service)
                    DO UPDATE SET changes=corrections.changes||excluded.changes""",(service,Jsonb(changes)))
        else:
            try:
                uid=UUID(fid)
            except ValueError:
                raise HTTPException(404)
            row=db.execute("SELECT body,revision,public.ST_Y(point),public.ST_X(point) FROM reports WHERE id=%s AND state='pending'",(uid,)).fetchone()
            if not row:
                raise HTTPException(404)
            if choice.revision!=row[1]:
                raise HTTPException(409,"Posizione cambiata. Ricarica la coda.")
            service,before,changes=fid,{},dict(row[0])
            if row[2] is not None:
                changes.update(lat=row[2],lng=row[3])
            if choice.outcome=="accepted":
                prep=prepare(db,fid,changes,actor)
            db.execute("UPDATE reports SET state=%s,preparation=%s,revision=revision+1 WHERE id=%s",(choice.outcome,prep,uid))
        db.execute("DELETE FROM deferrals WHERE finding=%s",(fid,))
        db.execute("""INSERT INTO decisions(finding,service,outcome,actor,previous,changes)
            VALUES(%s,%s,%s,%s,%s,%s)""",(fid,service,choice.outcome,actor,Jsonb(before),Jsonb(changes)))
    return {"preparation":prep}
