"""Run submission and recovery on the imported local cluster without retaining test data."""
from fastapi.testclient import TestClient
from fastapi import HTTPException
from app.backend.api.community.inbox import receive, OPEN, moderate, LOCAL
from app.backend.api.community.local import connect, build
import json

one = dict(key='singolo/test',fields=dict(name='Test',address='Via Roma 1',cat='Cibo',description='Prova'))
single = dict(mode='singolo',origin='http://localhost:4332',rows=[one])
group = dict(mode='gruppo',origin='http://localhost:4331',rows=[dict(one,key='foo/'+str(i),ready=True) for i in range(3)])
legacy = dict(mode='storico',origin='http://127.0.0.1:4410',rows=[dict(key='egi-moderation-prototype-v1',document={'id':1})])
with connect() as db, db.transaction(force_rollback=True):
    before = db.execute('SELECT count(*) '+OPEN).fetchone()[0]
    for packet in [single,group,legacy]:
        assert receive(db,packet)['added']==len(packet['rows'])
        assert receive(db,packet)['added']==0
    assert db.execute('SELECT count(*) '+OPEN).fetchone()[0]==before+4
    row = dict(one,key='unready',ready=False,confirmedForReview=True)
    assert receive(db,dict(group,origin=LOCAL,rows=[row]))['added']==1
    assert db.execute("SELECT source_metadata->'ready' FROM editorial.community_snapshots WHERE source_metadata->>'external_key'='unready'").fetchone()==(False,)
    try:
        receive(db,dict(group,rows=[row]))
        raise AssertionError('unready group passed')
    except HTTPException as error:
        assert error.status_code==422
with TestClient(build()) as client:
    for packet in [single,group,legacy]:
        response=client.post('/community/anteprima',headers={'origin':packet['origin']},data={'packet':json.dumps(packet)})
        assert response.status_code==200,response.text[:150]
        assert client.post('/api/queue/community',headers={'origin':packet['origin']},json=packet).status_code==403
    for origin in (LOCAL,'http://localhost:4420'):
        assert client.post('/community/anteprima',headers={'origin':origin},data={'packet':json.dumps(group)}).status_code==200
    assert client.post('/community/anteprima',headers={'origin':'https://example.org'}).status_code==403
    for url in ['/community','/community/contributi','/community/contributi?storico=true']:
        assert client.get(url).status_code==200
print('single, group, legacy, replay, origin and preview OK')

with connect() as db, db.transaction(force_rollback=True):
    receive(db,dict(group,origin=LOCAL))
    ids = db.execute('SELECT contribution_id '+OPEN+" AND source_metadata->>'external_key' LIKE 'foo/%'").fetchall()
    assert len(ids)==3
    moderate(db,ids[0][0],'new','defer')
    moderate(db,ids[0][0],'waiting','draft')
    moderate(db,ids[1][0],'new','reject')
    try:
        moderate(db,ids[1][0],'new','draft')
        raise AssertionError('stale decision accepted')
    except HTTPException as error:
        assert error.status_code==409
with TestClient(build()) as client:
    for url in ['/community/inserimento','/community/inserimento?tipo=gruppo','/community/organizzazioni',
                '/community/foglio','/community/catalogo','/community/contributi?valutati=true']:
        page=client.get(url)
        assert page.status_code==200,url
        assert 'egi-wordmark.svg' in page.text and 'localhost:433' not in page.text,url
print('local workspace, decisions and conflict handling OK')
