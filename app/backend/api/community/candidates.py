"""Only the current batch can create a pending, separate new-service draft."""
import hashlib
import json
from fastapi import APIRouter, HTTPException
from psycopg.types.json import Jsonb
from .catalogue import RUN, archive
from .local import connect

router = APIRouter()
PREFIX = RUN+'/new-draft/'


@router.get('/api/queue/new-services')
def candidates():
    """Never infer candidates from historical seeds."""
    with connect() as db:
        records = dict(db.execute('SELECT archive,payload FROM editorial.catalogue_archives WHERE archive LIKE %s',(PREFIX+'%',)))
        return [dict(item,draft_record=records.get(PREFIX+item['id']))
                for item in archive(db,RUN).get('new_services',[])]


def accept(db, identifier):
    """Check all cited evidence and comparison targets before recording a unique draft."""
    batch = archive(db,RUN)
    item = next((r for r in batch.get('new_services',[]) if r['id']==identifier),None)
    if not item:
        raise HTTPException(404)
    fields = item['draft']
    if (not item['similar'] or not item['evidence'] or not item['why_new'].strip()
        or not fields['name'].strip() or not fields['organization'].strip()
        or fields['concept_key'] not in {c['key'] for c in archive(db,'metadata')['concepts']}):
        raise HTTPException(422,'Proposta incompleta')
    for match in item['similar']:
        if not match['note'].strip() or not db.execute('SELECT 1 FROM editorial.catalogue_cards WHERE source_key=%s',
                                                       (match['service_id'],)).fetchone():
            raise HTTPException(422,'Confronto mancante')
    for proof in item['evidence']:
        if not proof['quote'].strip() or not db.execute("""SELECT 1 FROM editorial.catalogue_captures
            WHERE archive=%s AND source_key=%s AND strpos(extracted,%s)>0""",
            (RUN,proof['source_id'],proof['quote'])).fetchone():
            raise HTTPException(422,'Citazione non riscontrata')
    digest = hashlib.sha256(json.dumps(item,sort_keys=True).encode()).hexdigest()
    key = PREFIX+identifier
    db.execute("""INSERT INTO editorial.catalogue_archives SELECT %s,%s,
        %s::jsonb || jsonb_build_object('actor',governance.current_actor(),'created_at',now()),now()
        ON CONFLICT DO NOTHING""",(key,digest,Jsonb(dict(item,fields=fields,status='draft'))))
    saved = archive(db,key)
    if any(saved[k]!=v for k,v in item.items()):
        raise HTTPException(409,'Proposta cambiata')
    return saved


@router.post('/api/queue/new-service-draft')
def create(data: dict):
    """Do not publish or add to the imported catalogue."""
    with connect() as db:
        return accept(db,data.get('id'))
