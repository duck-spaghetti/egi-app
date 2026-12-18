"""Exercise contextual report transport on an explicitly owned native fixture."""
import re
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
from fastapi import FastAPI
from fastapi.templating import Jinja2Templates
from fastapi.testclient import TestClient
from app.backend.api.community.preparations import mount
from app.backend.api.community.preparation_history import mount_history
from app.backend.api.community.session import LocalSessions
from app.backend.api.community.report_management import mount_report_management

PID='99000000-0000-0000-0000-000000000001'
ITEM='99100000-0000-0000-0000-000000000001'
ROOT=Path(__file__).resolve().parents[1]


def exercise_contextual_reports(test,connections):
    """Use actual scoped HTTP writes, queue/detail rendering and independent decisions."""
    with connections() as db:
        name,tcp=db.execute('SELECT current_database(),inet_server_addr()').fetchone()
        test.assertTrue(name.startswith('egi_lane_b_preview'));test.assertIsNone(tcp)
        before=db.execute('SELECT (SELECT count(*) FROM governance.entity_revisions),(SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.private_item_reports)').fetchone()
    app=FastAPI();app.state.resources=SimpleNamespace(templates=Jinja2Templates(directory=ROOT/'app/frontend/templates'))
    sessions=LocalSessions(connections,'10000000-0000-0000-0000-000000000001',testing=True)
    mount(app,sessions);mount_history(app,sessions);mount_report_management(app,sessions)
    base=f'/api/community/preparazioni/{PID}/segnalazioni'
    with TestClient(app) as client:
        page=client.get(f'/community/preparazioni/{PID}?item={ITEM}')
        test.assertEqual(page.status_code,200,page.text)
        token=re.search(r'name="egi-local-token" content="([a-f0-9]+)"',page.text).group(1)
        headers={'origin':'http://testserver','x-egi-local-token':token}
        with connections() as db:
            viewed=db.execute('SELECT editorial.read_preparation_sites(%s,%s)',(PID,ITEM)).fetchone()[0]
        version=viewed['item_version_id'];binding=viewed['sites'][0]['binding_id']
        targets=client.get(base+'/campi-mappa',params={'item':ITEM,'version':version,'binding':binding})
        test.assertEqual(targets.status_code,200,targets.text);test.assertTrue(targets.json()['can_submit'])
        fields=list(targets.json()['fields'])[:2]
        body={'item_id':ITEM,'viewed_version_id':version,'request_key':str(uuid4()),'payload':{'kind':'card_error','binding_id':binding,'entries':[
            {'field_key':key,'displayed_value':'<script>original</script>','explanation':'Synthetic error','correction':'Suggested value'} for key in fields]}}
        test.assertEqual(client.post(base+'/contestuali',json=body).status_code,403)
        created=client.post(base+'/contestuali',json=body,headers=headers)
        test.assertEqual(created.status_code,200,created.text);receipt=created.json()
        test.assertEqual(client.post(base+'/contestuali',json=body,headers=headers).json(),receipt)
        test.assertEqual(client.post(base+'/contestuali',json={**body,'actor_id':str(uuid4())},headers=headers).status_code,422)
        rid=receipt['report_id'];path=base+'/'+rid
        detail=client.get(path);test.assertEqual(detail.status_code,200,detail.text)
        test.assertEqual(len(detail.json()['contextual']['entries']),2)
        page=client.get(receipt['management_href']);test.assertEqual(page.status_code,200,page.text)
        test.assertIn('&lt;script&gt;original&lt;/script&gt;',page.text);test.assertNotIn('<script>original</script>',page.text)
        test.assertEqual(page.text.count('data-report-entry-form'),2)
        event={'expected_event_seq':0,'outcome':'accepted','reason':'Explicit first proposal decision','request_key':str(uuid4())}
        outcome=client.post(path+'/voci/0/eventi',json=event,headers=headers)
        test.assertEqual(outcome.status_code,200,outcome.text)
        test.assertEqual(client.post(path+'/voci/0/eventi',json=event,headers=headers).json(),outcome.json())
        test.assertEqual(client.post(path+'/voci/0/eventi',json={**event,'request_key':str(uuid4())},headers=headers).status_code,409)
        test.assertEqual(client.post(path+'/voci/1/eventi',json={**event,'outcome':[]},headers=headers).status_code,422)
        other=client.post(path+'/voci/1/eventi',json={**event,'outcome':'rejected','request_key':str(uuid4())},headers=headers)
        test.assertEqual(other.status_code,200,other.text)
        final=client.get(path).json();test.assertEqual([x['current']['outcome'] for x in final['contextual']['entries']],['accepted','rejected'])
        test.assertEqual(final['current']['state'],'open')
        history=client.get(path+'/voci/0/eventi?limit=1');test.assertEqual(history.status_code,200,history.text);test.assertEqual(history.json()['total'],1)
        queue=client.get(f'/community/preparazioni/{PID}/segnalazioni');test.assertEqual(queue.status_code,200,queue.text);test.assertIn(rid,queue.text)
        legacy={'item_id':ITEM,'viewed_version_id':version,'message':'Legacy HTTP original','classification':{'field_key':'item','binding_id':None,'kind':'data','priority':'normal'},'request_key':str(uuid4())}
        old=client.post(base+'/classificate',json=legacy,headers=headers);test.assertEqual(old.status_code,200,old.text)
        test.assertIsNone(client.get(base+'/'+old.json()['report_id']).json()['contextual'])
        test.assertEqual(client.get(old.json()['management_href']).status_code,200)
        with connections() as db:
            after=db.execute('SELECT (SELECT count(*) FROM governance.entity_revisions),(SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.private_item_reports)').fetchone()
        test.assertEqual(before[:2],after[:2]);test.assertEqual(after[2],before[2]+2)
        with connections() as db:db.execute('SELECT editorial.revoke_local_sessions()')
        test.assertEqual(client.get(path).status_code,401)
