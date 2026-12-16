"""Read-only loopback smoke test against the isolated imported database."""
from fastapi.testclient import TestClient
from app.backend.api.community.local import build

with TestClient(build(),raise_server_exceptions=True) as client:
    for endpoint in ['/map','/community','/community/acquisizioni','/api/public/services','/api/public/categories','/health','/api/queue','/api/catalogue','/community/catalogo']:
        result = client.get(endpoint)
        print(endpoint,result.status_code,len(result.content),flush=True)
        assert result.status_code==200, result.text[:180]
    assert '/community' in client.get('/map').text
    assert client.post('/api/queue/draft',json={}).status_code==403
