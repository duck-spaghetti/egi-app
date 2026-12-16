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
    from app.backend.api.community.publication import registry_position
    lookup = registry_position(db,data['edits']['address'],'IT',str(job[0][0]))
    assert lookup.address.civic=='241G' and lookup.input_revision==str(job[0][0])
    assert db.execute('SELECT stage FROM editorial.catalogue_jobs WHERE job=%s',job[0]).fetchone()==('pending',)
    with db.transaction(force_rollback=True):
        db.execute("SELECT editorial.resolve_catalogue_job(%s,41.9,12.5,'test')",(job[0][0],))
    save(db,dict(data,expected_version=version+1,request_key=str(uuid4()),edits=edits,decisions={}))
    assert not db.execute("SELECT job FROM editorial.catalogue_jobs WHERE source_key=%s AND stage='pending'",(key,)).fetchall()
    print('241/g retry, resolution and restoration OK')

from app.backend.api.community.publication import dependencies, publish
from app.backend.api.community.local import public_card

with connect() as db, db.transaction(force_rollback=True):
    key,rev,version = db.execute("""SELECT source_key,revision_id,version FROM editorial.catalogue_heads h
       JOIN editorial.catalogue_cards USING(source_key) WHERE version=0 AND collection='working'
       AND summary->>'description_missing'='false' AND EXISTS(SELECT FROM data.service_places WHERE revision_id=h.revision_id)
       AND NOT EXISTS(SELECT FROM editorial.catalogue_queue q WHERE q.source_key=h.source_key)
       ORDER BY source_key LIMIT 1""").fetchone()
    linked = dependencies(db,rev)
    assert linked
    from fastapi import HTTPException
    for wrong in [dict(dependencies=[]),dict(version=version+1)]:
        with db.transaction(force_rollback=True):
            try:
                publish(db,{**dict(service_id=key,revision=str(rev),version=version,public_revision=None,dependencies=linked),**wrong})
                raise AssertionError('stale or incomplete publication')
            except HTTPException as error:
                assert error.status_code==409
            assert not db.execute('SELECT 1 FROM api.published_catalogue_versions WHERE revision_id=%s',(rev,)).fetchone()
    result = publish(db,dict(service_id=key,revision=str(rev),version=version,public_revision=None,dependencies=linked))
    assert result['publication']
    assert db.execute('SELECT count(*) FROM api.published_catalogue_versions WHERE revision_id=%s',(rev,)).fetchone()[0]==1
    print('Exact dependency approval and publication OK')
    from unittest.mock import patch
    from contextlib import nullcontext
    from app.backend.api.community.local import build
    from fastapi.testclient import TestClient
    with patch('app.backend.api.community.local.connect',return_value=nullcontext(db)):
        with TestClient(build()) as client:
            response = client.get('/api/public/services')
            assert response.status_code==200 and len(response.json())==1, response.text[:200]
            card = response.json()[0]
            print('Published list',card['name'],card['place'])
            assert client.get('/api/public/services/'+card['id']).json()==card

from app.backend.api.community.candidates import accept
from app.backend.api.community.catalogue import archive, RUN
from fastapi import HTTPException
with connect() as db, db.transaction(force_rollback=True):
    source,quote = db.execute("""SELECT source_key,left(trim(extracted),80) FROM editorial.catalogue_captures
        WHERE archive=%s AND length(trim(extracted))>100 LIMIT 1""",(RUN,)).fetchone()
    seed = archive(db,'metadata')['seeds'][0]
    seed['evidence'] = [dict(source_id=source,quote=quote)]
    seed['similar'] = [dict(service_id=key,note='Confronto di prova')]
    seed['draft']['concept_key'] = archive(db,'metadata')['concepts'][0]['key']
    batch = dict(archive(db,RUN),new_services=[seed])
    def fixtures(conn,name):
        """Inject a test candidate only into the read projection."""
        return batch if name==RUN else archive(conn,name)
    with patch('app.backend.api.community.candidates.archive',fixtures):
        first = accept(db,seed['id'])
        assert first==accept(db,seed['id'])
        seed['evidence'][0]['quote']='NON PRESENTE 34234324'
        try:
            accept(db,seed['id'])
        except HTTPException as error:
            assert error.status_code==422
        else:
            raise AssertionError('missing quote')
    print('New draft, replay and missing evidence OK')

from app.backend.api.community.identity import decide, plan
with connect() as db, db.transaction(force_rollback=True):
    members = db.execute("""SELECT c.source_key,c.original,h.draft FROM editorial.catalogue_cards c
        JOIN editorial.catalogue_heads h USING(source_key) WHERE h.version=0 AND NOT EXISTS
        (SELECT FROM editorial.catalogue_queue q WHERE q.source_key=c.source_key) LIMIT 2""").fetchall()
    ids = [r[0] for r in members]
    bases = [dict(service_id=k,fields=baseline(row)) for k,row,_ in members]
    probe = dict(service_ids=ids,bases=bases,kind='service',action='keep_separate',result=dict(fields={}))
    with patch('app.backend.api.community.identity.archive',return_value=dict(identity_proposals={'test':probe})):
        body = dict(proposal_id='test',action='approved_plan',note='Distinti',request_key=str(uuid4()))
        body['preview_token'] = plan(db,body)['preview_token']
        assert decide(db,body)==decide(db,body)
        assert db.execute('SELECT count(DISTINCT service_id) FROM editorial.catalogue_cards WHERE source_key=ANY(%s)',(ids,)).fetchone()[0]==2
    print('Independent identity decision without merging OK')

with connect() as db, db.transaction(force_rollback=True):
    key, finding, row, version = db.execute("""SELECT f.source_key,f.payload,c.original,h.version
        FROM editorial.catalogue_queue f JOIN editorial.catalogue_cards c USING(source_key)
        JOIN editorial.catalogue_heads h USING(source_key) WHERE finding='rtp-schoolcivic'""").fetchone()
    option = finding['options'][0]
    edits = baseline(row)
    decisions = {fid:dict(action='rejected') for fid, in db.execute(
        'SELECT finding FROM editorial.catalogue_queue WHERE source_key=%s',(key,))}
    decisions['rtp-schoolcivic']=dict(action='accepted',option_id=option['option_id'])
    edits.update(option['changes'])
    edits['description']='Scheda di collaudo'
    save(db,dict(service_id=key,request_key=str(uuid4()),expected_version=version,review='In lavorazione',
                 edits=edits,decisions=decisions))
    revision = str(db.execute('SELECT revision_id FROM editorial.catalogue_heads WHERE source_key=%s',(key,)).fetchone()[0])
    args = dict(service_id=key,revision=revision,version=version+1,public_revision=None,dependencies=dependencies(db,revision))
    publish(db,args)
    def visible_point():
        """Look up only the currently published location."""
        return db.execute("""SELECT l.latitude FROM data.service_places sp JOIN governance.published_heads h
            ON h.entity_id=sp.location_id JOIN data.location_revisions l ON l.revision_id=h.revision_id
            WHERE sp.revision_id=%s""",(revision,)).fetchone()[0]
    assert visible_point() is None
    db.execute("""SELECT editorial.resolve_catalogue_job(job,41.9,12.5,'test')
        FROM editorial.catalogue_jobs WHERE source_key=%s AND stage='pending'""",(key,))
    assert visible_point() is None
    publish(db,dict(args,public_revision=revision,dependencies=dependencies(db,revision)))
    assert visible_point()==41.9
    print('Geocoding after publication requires explicit confirmation OK')

for action in ('amended','rejected','deferred'):
    with connect() as db, db.transaction(force_rollback=True):
        key,finding,row,version = db.execute("""SELECT f.source_key,f.payload,c.original,h.version
            FROM editorial.catalogue_queue f JOIN editorial.catalogue_cards c USING(source_key)
            JOIN editorial.catalogue_heads h USING(source_key) WHERE finding='rtp-schoolcivic'""").fetchone()
        edits=baseline(row)
        if action=='amended':
            edits['address']='Via Giovanni Giolitti, 241 G'
        payload=dict(service_id=key,request_key=str(uuid4()),expected_version=version,review='In lavorazione',
                     edits=edits,decisions={'rtp-schoolcivic':dict(action=action,note='Test',option_id=finding['options'][0]['option_id'])})
        save(db,payload)
        assert db.execute('SELECT decision->>\'action\' FROM editorial.catalogue_events WHERE source_key=%s',(key,)).fetchone()[0]==action
        assert bool(db.execute("SELECT 1 FROM editorial.catalogue_queue WHERE finding='rtp-schoolcivic'").fetchone())==(action=='deferred')
        try:
            save(db,dict(payload,request_key=str(uuid4())))
        except ValueError as exc:
            assert str(exc)=='draft_version_conflict'
        else:
            raise AssertionError('stale write')
        print(action,'and stale draft OK')
