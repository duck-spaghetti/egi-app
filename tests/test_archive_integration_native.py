"""Synthetic PostgreSQL → immutable objects → HTTP/cache → encrypted backup/restore."""
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import getpass
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import uuid4

from botocore.exceptions import ClientError
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
import psycopg

from egi_archive.backups import Restic
from egi_archive.objects import S3Objects, RecoveredObjects
from sync.archive import ArchiveSync
from sync.archive_backup import BackupSync, reopen_restored, verify_restored
from sync.archive_registry import RegistryChannel, RegistrySync
from app.backend.api.community.archive_cache import ArchiveCache
from app.backend.api.community.archive_reader import ArchiveReader
from app.backend.api.community.catalogue import router, RUN
from app.backend.api.community.operation import install
from app.backend.api.community.session import LocalSessions
from tests.native import Cluster, REPOSITORY, PG

PID='b0000000-0000-0000-0000-000000000001'
ACTOR='a0000000-0000-0000-0000-000000000001'


class SyntheticS3:
    """Keep generated object bytes in memory; no endpoint or credential exists."""

    def __init__(self):
        """Start an isolated synthetic object namespace."""
        self.data={}

    def put_object(self, **kw):
        """Enforce immutable put semantics on the bytes exercised by the real module."""
        key=(kw['Bucket'],kw['Key'])
        if key in self.data and kw.get('IfNoneMatch')=='*':
            raise ClientError({'Error':{'Code':'PreconditionFailed'}},'PutObject')
        if 'IfMatch' in kw and kw['IfMatch']!=hashlib.sha256(self.data[key]).hexdigest():
            raise ClientError({'Error':{'Code':'PreconditionFailed'}},'PutObject')
        self.data[key]=kw['Body'].read()

    def get_object(self, **kw):
        """Produce a fresh bounded stream for the selected generated object."""
        key=(kw['Bucket'],kw['Key'])
        if key not in self.data:
            raise ClientError({'Error':{'Code':'NoSuchKey'}},'GetObject')
        data=self.data[key]
        return {'ContentLength':len(data),'Body':io.BytesIO(data),'ETag':hashlib.sha256(data).hexdigest()}


@unittest.skipUnless(REPOSITORY and os.getenv('EGI_ARCHIVE_RESTIC'),
                     'requires explicitly selected archive schema and isolated Restic')
class ArchiveIntegrationTests(unittest.TestCase):
    """Use actual SQL, SDK orchestration, HTTP routes, cache and local Restic."""

    @classmethod
    def setUpClass(cls):
        """Create only a new socket-only database and generated synthetic evidence."""
        cls.cluster=Cluster(55272,'egi_archive_integration')
        cls.addClassCleanup(cls.cluster.close)
        cls.cluster.sql(f"""CREATE ROLE archive_http LOGIN; GRANT egi_library_operator,egi_archive_writer TO archive_http;
          INSERT INTO governance.actors(actor_id,database_role,display_name) VALUES('{ACTOR}','archive_http','Synthetic archive');
          INSERT INTO editorial.catalogue_archives VALUES('{RUN}','synthetic','{{"evidence_sources":{{"one":{{"final_url":"https://invalid.example"}}}}}}',DEFAULT);
          INSERT INTO editorial.preparation_library(preparation_id,owner_actor_id,title,state,binding_kind,binding_ref,active_archive,active_run)
          VALUES('{PID}','{ACTOR}','Synthetic archive','working','cm_catalogue','synthetic','{RUN}','reviewer-tools-pilot');""")
        cls.cluster.sql('GRANT SELECT ON editorial.catalogue_cards,editorial.preparation_members,editorial.catalogue_archives TO archive_http')
        cls.cluster.sql(f"""CREATE ROLE archive_reviewer LOGIN;
          INSERT INTO governance.actors(actor_id,database_role,display_name)
          VALUES('a0000000-0000-0000-0000-000000000002','archive_reviewer','Synthetic reviewer');
          INSERT INTO editorial.preparation_library_grants(preparation_id,actor_id,capability,granted_by)
          VALUES('{PID}','a0000000-0000-0000-0000-000000000002','read','{ACTOR}');""")
        cls.connections=staticmethod(lambda:psycopg.connect(cls.cluster.dsn('archive_http')))
        cls.client_store=SyntheticS3()
        cls.originals=S3Objects(cls.client_store,'synthetic-originals','local-test')
        cls.extractions=S3Objects(cls.client_store,'synthetic-extractions','local-test')
        cls.sync=ArchiveSync(cls.connections,cls.originals,cls.extractions)
        cls.body=dict(domain='synthetic',resource='https://invalid.example',acquired_at='2026-12-18T10:00:00Z',
                      method='synthetic-extractor',version='1',archive=RUN,source_key='one',media_type='text/plain')
        cls.request=uuid4()
        cls.receipt=cls.sync.ingest(PID,cls.request,cls.body,b'original bytes','è\r\nprova',
                                 [dict(start=3,end=8,quote='prova')])
        cls.temp=tempfile.TemporaryDirectory(prefix='egi-archive-integration-')
        cls.addClassCleanup(cls.temp.cleanup)
        cls.root=Path(cls.temp.name)
        cls.reader=ArchiveReader({(s.region,s.bucket):s for s in (cls.originals,cls.extractions)},
                                ArchiveCache(cls.root/'cache'))
        cls.http=cls.make_http(cls.connections,cls.reader)
        cls.addClassCleanup(cls.http.close)

    @staticmethod
    def make_http(connections,reader):
        """Mount the same real routes and a fresh session on either database."""
        sessions=LocalSessions(connections,ACTOR,testing=True)
        app=FastAPI();app.state.object_archive=reader
        app.state.resources=SimpleNamespace(templates=SimpleNamespace(context_processors=[]))
        app.include_router(router)
        @app.get('/session')
        def bootstrap(request:Request):
            """Use the real local-session bootstrap with a synthetic browser."""
            sessions.bootstrap(request)
            from fastapi.responses import JSONResponse
            response=JSONResponse({'ready':True});sessions.cookie(request,response);return response
        install(app,sessions,PID)
        http=TestClient(app)
        http.get('/session')
        return http

    def test_00_community_reads_without_producer(self):
        """Guard only application reads, keeping fixture creation and recovery independent."""
        with patch.dict('sys.modules', {'importers': None, 'sync.cli': None, 'egi_archive.jobs': None}), \
                patch('subprocess.Popen', side_effect=AssertionError('unexpected command')) as spawn, \
                patch.object(ArchiveSync, 'ingest', side_effect=AssertionError('unexpected ingest')) as ingest:
            response = self.http.get('/api/source-original', params={'id': 'one'})
            self.assertEqual((response.status_code, response.content), (200, b'original bytes'))
            response = self.http.get('/api/source', params={'id': 'one', 'start': 3, 'end': 8})
            self.assertEqual(response.json()['text'], 'prova')
            spawn.assert_not_called()
            ingest.assert_not_called()

    def test_01_ingest_replay_and_legacy_http(self):
        """Actual mounted routes preserve original bytes, Unicode excerpts and replay."""
        again=self.sync.ingest(PID,self.request,self.body,b'original bytes','è\r\nprova',
                               [dict(start=3,end=8,quote='prova')])
        self.assertEqual(self.receipt,again)
        response=self.http.get('/api/source-original',params={'id':'one'})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.content,b'original bytes')
        self.assertEqual(response.headers['cache-control'],'no-store')
        response=self.http.get('/api/source',params={'id':'one','start':3,'end':8})
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['text'],'prova')
        original,text=io.BytesIO(),io.BytesIO()
        self.sync.rehydrate(PID,self.receipt['acquisition_id'],self.receipt['extraction_id'],original,text)
        self.assertEqual((original.getvalue(),text.getvalue().decode()),(b'original bytes','è\r\nprova'))
        revised=self.sync.reextract(PID,self.receipt['acquisition_id'],uuid4(),'nuovo testo',
                                    method='synthetic-extractor',version='2')
        self.assertEqual(revised['acquisition_id'],self.receipt['acquisition_id'])
        self.assertNotEqual(revised['extraction_id'],self.receipt['extraction_id'])
        self.assertEqual(self.http.get('/api/source',params={'id':'one','start':3,'end':8}).json()['text'],'prova')

    def test_02_coherent_backup_and_verified_restore(self):
        """Export a real PostgreSQL snapshot and restore encrypted synthetic files."""
        key=self.root/'key';key.write_text('synthetic-password');key.chmod(0o600)
        restic=Restic(os.environ['EGI_ARCHIVE_RESTIC'],self.root/'repo',key,
                      environment={'TMPDIR':str(self.root)})
        restic.init()
        channel=RegistryChannel(self.client_store,'synthetic-backups',restic,self.root)
        registry_sync=RegistrySync(self.connections,channel)
        # Snapshot exporter may be the operator; dump is an explicit trusted owner read.
        backup=BackupSync(self.connections,self.reader.stores,restic,PG/'pg_dump',
                          self.cluster.environment,self.root,registry_sync)
        result=backup.backup()
        def revoke(db):
            """Use the real grant writer after establishing the secondary-first fence."""
            return db.execute('SELECT editorial.set_preparation_grants(%s,%s,%s,%s,%s)',
                (PID,'a0000000-0000-0000-0000-000000000002',[],1,uuid4())).fetchone()[0]
        with self.assertRaises(psycopg.Error):
            with self.connections() as db:
                revoke(db)
        registry_sync.mutate(revoke)
        restic.restore(result['snapshot_id'],self.root/'restored')
        root,manifest=verify_restored(self.root/'restored')
        self.assertEqual(manifest['backup_id'],result['backup_id'])
        self.assertGreater((root/'database.dump').stat().st_size,0)
        # Restore the actual dump into a second empty database in the owned cluster.
        self.cluster.sql('CREATE DATABASE egi_archive_recovery')
        env=dict(self.cluster.environment,PGDATABASE='egi_archive_recovery')
        restored=subprocess.run([PG/'pg_restore','--exit-on-error','--dbname=egi_archive_recovery',root/'database.dump'],
                                 env=env,capture_output=True,timeout=60)
        self.assertEqual(restored.returncode,0,restored.stderr.decode()[-1500:])
        recovery=lambda:psycopg.connect(host=str(self.cluster.base),port=self.cluster.port,
                         dbname='egi_archive_recovery',user=getpass.getuser())
        recovered=RecoveredObjects(root,manifest)
        # A restore lease prevents a permission writer from racing the opening commit.
        with channel.recovery() as lease:
            channel.latest_verified(lease)
            with self.assertRaises(ValueError): channel.fence()
        reopen_restored(recovery,channel,recovered)
        with recovery() as db:
            self.assertTrue(db.execute('SELECT opened FROM evidence_archive.restore_gate').fetchone()[0])
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.local_sessions').fetchone()[0],0)
            self.assertEqual(db.execute('SELECT count(*) FROM editorial.preparation_library_grants').fetchone()[0],0)
        recovery_reader=ArchiveReader({(recovered.region,recovered.bucket):recovered},
                                     ArchiveCache(self.root/'recovery-cache'))
        reader_connections=lambda:psycopg.connect(host=str(self.cluster.base),port=self.cluster.port,
                         dbname='egi_archive_recovery',user='archive_http')
        # No primary object store is configured and the cache starts empty.
        with self.make_http(reader_connections,recovery_reader) as http:
            response=http.get('/api/source-original',params={'id':'one'})
            self.assertEqual(response.status_code,200,response.text)
            self.assertEqual(response.content,b'original bytes')
            response=http.get('/api/source',params={'id':'one','start':3,'end':8})
            self.assertEqual(response.status_code,200,response.text)
            self.assertEqual(response.json()['text'],'prova')
        channel.fence()
        with self.assertRaises(ValueError): reopen_restored(recovery,channel,recovered)
        with recovery() as db:
            self.assertFalse(db.execute('SELECT opened FROM evidence_archive.restore_gate').fetchone()[0])
