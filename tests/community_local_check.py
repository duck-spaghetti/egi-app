"""Read-only loopback smoke test against the isolated imported database."""
from fastapi.testclient import TestClient
from app.backend.api.community.local import build

with TestClient(build(),raise_server_exceptions=True) as client:
    for endpoint in ['/map','/community','/community/acquisizioni','/community/storico','/community/storico?section=identita','/community/storico?section=nuove','/api/queue/new-services','/api/public/services','/api/public/categories','/health','/api/queue','/api/catalogue','/community/catalogo']:
        result = client.get(endpoint)
        print(endpoint,result.status_code,len(result.content),flush=True)
        assert result.status_code==200, result.text[:180]
    assert '/community' in client.get('/map').text
    home = client.get('/community').text
    assert 'Su cosa vuoi lavorare?' in home and 'Strumenti di lavoro' not in home
    assert ':433' not in home and 'Dati di esempio' not in home
    # The work tools live in the overview of the preparation bound to the working catalogue.
    working = [c for c in client.get('/api/community/contesti').json()['items'] if c['mode']=='trial' and c.get('preparation_id')]
    assert len(working)==1, working
    overview = client.get('/community/preparazioni/'+working[0]['preparation_id']).text
    assert '1785 schede attive' in overview and 'Strumenti di lavoro' in overview and 'Contributi da moderare · ' in overview
    assert '/community/organizzazioni?preparation=' in overview and 'vista=dedup' in overview and '/community/geocoding?preparation=' in overview
    # Contributions and group entry stay blocked in a verified context: named, never linked.
    assert 'href="/community/contributi' not in overview and 'tipo=gruppo' not in overview
    assert client.post('/api/queue/draft',json={}).status_code==403
    assert client.get('/community/geocoding').status_code==200
    assert len(client.get('/api/queue').json()['findings'])==16
    assert len(client.get('/api/catalogue').json()['rows'])==1785

    assert client.get('/static/community/sheet/helpinet-evidence.mjs').status_code==404
    from unittest.mock import patch
    with patch.dict('os.environ',{'EGI_HELPINET_SOURCE':''}):
        assert client.get('/community/foglio/criteri-helpinet').status_code==404
