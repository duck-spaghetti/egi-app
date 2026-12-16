"""Reconcile private moderation drafts on untouched cards of the isolated pilot only."""
from uuid import uuid5, NAMESPACE_URL
import sys
from app.backend.api.community.decisions import baseline, save
from app.backend.api.community.inbox import connect, digest


def restore(db):
    """Refuse concurrent, ambiguous or structurally different saves."""
    if db.execute('SELECT current_database()').fetchone()[0]!='cm_final':
        raise ValueError('isolated pilot required')
    archives = db.execute("""SELECT archive,digest,payload FROM editorial.catalogue_archives
        WHERE archive LIKE 'browser/%' AND payload->>'key'='egi-moderation-prototype-v1'
        AND payload->>'origin'='http://127.0.0.1:4410'""").fetchall()
    [(archive,fingerprint,packet)] = archives
    if fingerprint!=digest([packet.pop('origin'),'storico',packet]):
        raise ValueError('archive mismatch')
    for key,local in sorted(packet['document'].items()):
        row,version,draft = db.execute("""SELECT original,version,draft FROM editorial.catalogue_cards
            JOIN editorial.catalogue_heads USING(source_key) WHERE source_key=%s FOR UPDATE OF catalogue_cards""",
            (key,)).fetchone()
        token = uuid5(NAMESPACE_URL,archive+'/'+key)
        if db.execute('SELECT 1 FROM editorial.catalogue_versions WHERE receipt=%s',(token,)).fetchone():
            print('previously restored')
            continue
        if version or draft or set(local['edits'])!={'name','description','address','operational_status'}:
            raise ValueError('manual reconciliation needed')
        original = baseline(row)
        changes = [k for k,v in local['edits'].items() if v!=original[k]]
        if set(changes)-{'description'}:
            raise ValueError('unverified change')
        data = dict(service_id=key,request_key=str(token),expected_version=0,review='In lavorazione',
                    edits={**original,**local['edits']},decisions={})
        save(db,data,recovered=dict(archive=archive,history=local['history']))
        print('restored',len(local['history']),changes)


if __name__=='__main__':
    with connect() as db, db.transaction(force_rollback=sys.argv[1:]!=['--apply']):
        restore(db)
