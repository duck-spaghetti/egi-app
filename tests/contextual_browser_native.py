"""Run the actual Map and moderation browser flow on an owned PostgreSQL fixture."""
import os
from pathlib import Path
import socket
import subprocess
import threading
import time
import uvicorn
from app.backend.config import Configuration,DirectorySettings,profile
from app.backend.main import create_app
from app.backend.api.community.catalogue_mount import mount_catalogue
from app.backend.api.community.preparations import mount
from app.backend.api.community.preparation_history import mount_history
from app.backend.api.community.report_management import mount_report_management
from app.backend.api.community.session import LocalSessions
from checks.fixture_app import Reader

ROOT=Path(__file__).resolve().parents[1]
PID='99000000-0000-0000-0000-000000000001'


def exercise_contextual_browser(test,connections):
    """Use production handlers and shell, then prove no card/publication writer ran."""
    with connections() as db:
        name,tcp=db.execute('SELECT current_database(),inet_server_addr()').fetchone()
        test.assertTrue(name.startswith('egi_lane_b_preview'));test.assertIsNone(tcp)
        before=db.execute('SELECT (SELECT count(*) FROM governance.entity_revisions),(SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.preparation_work_versions),(SELECT count(*) FROM editorial.private_item_reports)').fetchone()
    app=create_app(Configuration(profile(),canonical=True,local_layers=False,directory=DirectorySettings(database_url='synthetic-never-opened')),{'reader':Reader()})
    sessions=LocalSessions(connections,'10000000-0000-0000-0000-000000000001',testing=True)
    mount(app,sessions);mount_catalogue(app,sessions,PID);mount_history(app,sessions);mount_report_management(app,sessions)
    sock=socket.socket();sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
    server=uvicorn.Server(uvicorn.Config(app,host='127.0.0.1',port=port,log_level='warning',access_log=False))
    thread=threading.Thread(target=server.run,kwargs={'sockets':[sock]},daemon=True)
    thread.start()
    try:
        for _ in range(100):
            if server.started:break
            if not thread.is_alive():raise AssertionError('owned HTTP server failed')
            time.sleep(.02)
        test.assertTrue(server.started)
        result=subprocess.run([ROOT/'node_modules/.bin/playwright','test','--config','checks/contextual-reports-native.playwright.cjs'],cwd=ROOT,env={**os.environ,'EGI_MAP_NATIVE_URL':f'http://127.0.0.1:{port}'},text=True,capture_output=True,timeout=100)
        print(result.stdout);print(result.stderr)
        test.assertEqual(result.returncode,0,result.stdout+result.stderr)
        with connections() as db:
            after=db.execute('SELECT (SELECT count(*) FROM governance.entity_revisions),(SELECT count(*) FROM governance.publications),(SELECT count(*) FROM editorial.preparation_work_versions),(SELECT count(*) FROM editorial.private_item_reports)').fetchone()
            rows=db.execute("SELECT e.entry_index,e.outcome FROM editorial.private_report_entry_events e JOIN editorial.private_report_bundles b USING(report_id) ORDER BY e.entry_index").fetchall()
        test.assertEqual(before[:3],after[:3]);test.assertEqual(after[3],before[3]+1);test.assertEqual(rows,[(0,'accepted'),(1,'rejected')])
    finally:
        server.should_exit=True;thread.join(timeout=10);sock.close();test.assertFalse(thread.is_alive())
