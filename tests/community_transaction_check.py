"""Verify actual 241/g draft, retry and restore on a rolled-back imported copy."""
from uuid import uuid4

from app.backend.api.community.decisions import baseline, save
from app.backend.api.community.local import connect

with connect() as db, db.transaction(force_rollback=True):
    key, finding, row, version = db.execute("""SELECT f.source_key,f.payload,c.original,h.version
        FROM editorial.catalogue_queue f JOIN editorial.catalogue_cards c USING(source_key)
        JOIN editorial.catalogue_heads h USING(source_key) WHERE finding='rtp-schoolcivic'""").fetchone()
    option = finding['options'][0]
    edits = baseline(row)
    data = dict(service_id=key,request_key=str(uuid4()),expected_version=version,review='In lavorazione',
                edits={**edits,**option['changes']},decisions={'rtp-schoolcivic':dict(action='accepted',option_id=option['option_id'])})
    receipt = save(db,data)
    assert receipt==save(db,data)
    job = db.execute("SELECT job FROM editorial.catalogue_jobs WHERE source_key=%s AND stage='pending'",(key,)).fetchall()
    assert len(job)==1
    with db.transaction(force_rollback=True):
        db.execute("SELECT editorial.resolve_catalogue_job(%s,41.9,12.5,'test')",(job[0][0],))
    save(db,dict(data,expected_version=version+1,request_key=str(uuid4()),edits=edits,decisions={}))
    assert not db.execute("SELECT job FROM editorial.catalogue_jobs WHERE source_key=%s AND stage='pending'",(key,)).fetchall()
    print('241/g retry, resolution and restoration OK')
