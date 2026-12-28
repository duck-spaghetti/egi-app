"""Public projections and per-location exports, separate from worksheet storage."""
import io
import csv
import json
from uuid import uuid5,NAMESPACE_URL
from fastapi import HTTPException, Response

from .moderation import archive,current,readable
from .sheets.intake import TERMS
from .store import connection


def versions(db,desk):
    source="releases" if desk else "visible_releases"
    return db.execute(f"""SELECT DISTINCT ON(id) id,name,version,items FROM {source}
        ORDER BY id,version DESC""").fetchall()


def listing(desk):
    with connection() as db:
        rows=[dict(id=k,name=n,version=v,count=len(json.loads(data))) for k,n,v,data in versions(db,desk)]
        for k,n in db.execute("SELECT id,name FROM catalogues WHERE active AND public_version IS NULL"):
            if not any(r["id"]==k for r in rows):
                rows.append(dict(id=k,name=n))
    if desk and archive()[0]:
        rows.insert(0,dict(id="prova",name="Catalogo di prova",count=len(archive()[0]),version="Roma"))
    return rows


def identifier(*parts):
    return str(uuid5(NAMESPACE_URL,"egi:"+json.dumps(parts,ensure_ascii=False)))


def project(row):
    address=", ".join(filter(None,[row["street"],row["number"],row["city"]]))
    loc=address or row["place"]
    if row["mode"] in ("remote","online","phone"):
        loc=""
    category=next((TERMS[t][0][0] for t in row["terms"] if TERMS.get(t)),"Altri servizi")
    return dict(name=row["name"],organization=row["organization"],place=row["place"] if loc else "",
        address=address if loc else "",point=row["point"] if loc else None,category=category,
        offers=row["terms"],service_id=identifier("service",row.get("origin") or row["key"]),
        location_id=identifier("location",loc.casefold(),row["place"].casefold()) if loc else None,
        **{k:readable(row.get(k)) for k in ("description","hours","access","audience","cost","source")})


def sample(db):
    edits=dict(db.execute("SELECT service,changes FROM corrections"))
    for k,(summary,orig,draft) in archive()[0].items():
        c=current(k,edits)
        for loc in summary["places"] or [{}]:
            point=[loc.get("latitude"),loc.get("longitude")]
            yield dict(name=c["name"],organization=c.get("organization") or "",place=loc.get("name") or "",
                address=(c.get("address") if len(summary["places"])==1 else None) or loc.get("address") or "",
                category=c["category"],point=point if None not in point else None,
                offers=[readable(t) for t in (edits.get(k,{}).get("prestations") or summary["offers"])],
                service_id=identifier("service",k),location_id=identifier("location",loc["key"]) if loc.get("key") else None,
                description=readable(c.get("description")),hours=readable(c.get("schedules")),
                access=readable(c.get("conditions")),cost=readable(c.get("costs")),
                contacts=readable(c.get("contacts")),source=readable(summary.get("sources")))


def catalogue(cid,desk):
    with connection() as db:
        if cid=="prova" and desk and archive()[0]:
            name="Catalogo di prova"
            rows=list(sample(db))
        else:
            match=next((v for v in versions(db,desk) if v[0]==cid),None)
            if not match:
                raise HTTPException(404,"Catalogo non disponibile")
            name=match[1]
            rows=[project(r) for r in json.loads(match[3]) if not r.get("protected") and not r.get("restrictedSite")]
    for r in rows:
        r["id"]=identifier("service_at_location",r["service_id"],r["location_id"]) if r["location_id"] else None
    return dict(name=name,rows=rows)


def safe(value):
    text=str(value or "")
    return "'"+text if text.lstrip().startswith(("=","+","-","@")) else text


def export(cid,desk,ids=None):
    stream=io.StringIO()
    writer=csv.writer(stream)
    keys="id service_id location_id name organization place address category description hours access cost".split()
    writer.writerow([*keys,"offers","latitude","longitude"])
    for row in catalogue(cid,desk)["rows"]:
        if row["id"] and (ids is None or row["id"] in ids):
            writer.writerow([*(safe(row.get(k)) for k in keys),safe(" | ".join(row["offers"])),*(row["point"] or ["",""])])
    return Response("\ufeff"+stream.getvalue(),media_type="text/csv",headers={
        "Content-Disposition":'attachment; filename="service_at_location.csv"'})
