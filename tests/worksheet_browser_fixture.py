"""Serve M1 on a disposable PostgreSQL database and unique loopback host for browser review."""
import argparse
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import socket
import subprocess
from threading import Event, Thread
from uuid import uuid4

from fastapi.responses import RedirectResponse
from fastapi.testclient import TestClient
from starlette.middleware.trustedhost import TrustedHostMiddleware
import uvicorn

from app.backend.api.moderation import auth
from app.backend.api.preparations.draft_worker import DevelopmentWorker
from app.backend.api.preview.subjects import StaticSubjectSource
from app.backend.main import create_app
from app.backend.config import Configuration, DirectorySettings, EditorialSettings, profile
from tests.native import Cluster, people


def prepare(app):
    """Use the normal authorized HTTP entry points to create the empty test workspace."""
    with TestClient(app) as client:
        client.cookies.set('egi_moderation', 'mod1', path='/moderazione')
        headers = {'Origin':'http://testserver','X-EGI-Form-Token': auth.form_token('e'*40,auth.token_hash('mod1'))}
        base = '/moderazione/contribuisci/api'
        source = client.post(base+'/fonti', headers=headers, json={'request_key':str(uuid4()),
            'metadata':{'name':'Fonti per la prova M1','source_kind':'directory'}})
        source.raise_for_status()
        workspace = client.post(base+'/preparazioni', headers=headers, json={'request_key':str(uuid4()),
            'source_id':source.json()['source_id'], 'title':'Foglio di prova M1'})
        workspace.raise_for_status()
        return workspace.json()['id']


def main():
    """Start on an available loopback port and run either interactive review or browser assertions."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',nargs='?',const='all',choices=('all','worksheet','visitor'),
                        help='Run the selected Chromium journey, then clean up')
    options = parser.parse_args()
    stopped = Event()
    with ExitStack() as cleanup:
        cluster = Cluster(65442, 'egi_m1_browser')
        cleanup.callback(cluster.close)
        cluster.sql('CREATE ROLE browser_reader LOGIN IN ROLE egi_reader; '
                    'CREATE ROLE browser_intake LOGIN IN ROLE egi_intake; '
                    'CREATE ROLE browser_editor LOGIN IN ROLE egi_editorial; '
                    'CREATE ROLE browser_worker LOGIN IN ROLE egi_preparation_worker')
        people(cluster, 'browser_editor')
        errors = cleanup.enter_context(TemporaryDirectory())
        config = Configuration(profile(), canonical=True, development_drafts=True, error_dir=Path(errors),
            directory=DirectorySettings(database_url=cluster.dsn('browser_reader')),
            editorial=EditorialSettings(database_url=cluster.dsn('browser_editor'),
                                       cookie_secret='e' * 40, secure_cookie=False),
            intake_url=cluster.dsn('browser_intake'))
        app = create_app(config, {'source':StaticSubjectSource([])})
        wid = prepare(app)
        host = 'm1-' + uuid4().hex[:12] + '.localhost'
        for middleware in app.user_middleware:
            if middleware.cls is TrustedHostMiddleware:
                middleware.kwargs['allowed_hosts'] = [host]
        app.middleware_stack = None

        @app.get('/_fixture/access',include_in_schema=False)
        def access():
            """Enter the seeded moderator session on this disposable host only."""
            response = RedirectResponse('/moderazione/contribuisci?id='+wid,status_code=303)
            response.set_cookie('egi_moderation','mod1',path='/moderazione',httponly=True,samesite='strict')
            return response

        def work():
            """Use only the database's scoped lease and the local fixture adapter."""
            engine = DevelopmentWorker(cluster.dsn('browser_worker'))
            while not stopped.wait(.25):
                engine.run_once()

        with socket.socket() as listener:
            listener.bind(('127.0.0.1',0))
            listener.listen(128)
            server = uvicorn.Server(uvicorn.Config(app,log_level='error',access_log=False))
            thread = Thread(target=server.run,kwargs={'sockets':[listener]})
            worker = Thread(target=work)
            thread.start()
            worker.start()
            try:
                for _ in range(200):
                    if server.started: break
                    stopped.wait(.05)
                if not server.started:
                    raise RuntimeError('Fixture startup failed')
                url = f'http://{host}:{listener.getsockname()[1]}'
                print(json.dumps({'moderatore':url+'/_fixture/access','visitatore':url+'/contribuisci'}),flush=True)
                if options.check:
                    subprocess.run(['node','tests/worksheet_browser.cjs',url,options.check],check=True,timeout=160)
                else:
                    while thread.is_alive() and worker.is_alive(): stopped.wait(.5)
            finally:
                stopped.set()
                server.should_exit = True
                worker.join(10)
                thread.join(10)


if __name__ == '__main__':
    main()
