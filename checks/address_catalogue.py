"""Measure the installed HTTP catalogue on a fully loaded, owned Rome database.

run validates explicit source/artifact identities, deploys a disposable schema,
loads through the installed importer CLI and measures complete loopback responses.
No external provider is invoked; no retained database is opened.
"""
import argparse
import asyncio
import getpass
import hashlib
import io
import importlib.metadata
import tarfile
import json
import os
from pathlib import Path
import platform
import socket
import subprocess
import sys
import time
import zipfile

import httpx
import psycopg

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from devchecks.resources import ResourceRun, OwnedCluster


def percentile(values, proportion):
    """Return the nearest-rank percentile in milliseconds."""
    return sorted(values)[max(0, __import__('math').ceil(len(values)*proportion)-1)] * 1000


async def measure(url, corpus, count):
    """Measure ten concurrent complete responses, preserving per-category observations."""
    samples = {}
    failures = []
    semaphore = asyncio.Semaphore(10)
    async with httpx.AsyncClient(base_url=url, trust_env=False, timeout=15,
                                  limits=httpx.Limits(max_connections=10)) as client:
        async def send(index, collect=True):
            """Start timing after the concurrency gate and include response body decoding."""
            category, endpoint, body = corpus[index % len(corpus)]
            async with semaphore:
                start = time.perf_counter()
                response = await client.post('/api/address-catalog/v1/' + endpoint, json=body)
                value = response.json()
                elapsed = time.perf_counter()-start
                if response.status_code != 200 or 'schema_version' not in value:
                    failures.append({'category': category, 'status': response.status_code})
                if collect:
                    samples.setdefault(category, []).append(elapsed)
                return {'category':category,'milliseconds':elapsed*1000,'status':response.status_code}
        cold = [await send(index, False) for index in range(len(corpus))]
        await asyncio.gather(*(send(index, False) for index in range(100)))
        start = time.perf_counter()
        await asyncio.gather(*(send(index) for index in range(count)))
        seconds = time.perf_counter()-start
    all_samples = [value for values in samples.values() for value in values]
    return {'measured_requests': len(all_samples), 'concurrency': 10, 'warmup_requests':100,
            'seconds':seconds, 'requests_per_second':len(all_samples)/seconds,
            'p50_ms':percentile(all_samples,.5), 'p95_ms':percentile(all_samples,.95), 'cold_first_per_category':cold,
            'categories':{name:{'count':len(values),'p50_ms':percentile(values,.5),
                                'p95_ms':percentile(values,.95)} for name,values in samples.items()},
            'errors':failures}


def identity(path):
    """Require a clean exact source and return its immutable commit identifier."""
    if subprocess.check_output(['git','-C',str(path),'status','--porcelain'],text=True).strip():
        raise ValueError('Provider source must be clean')
    return subprocess.check_output(['git','-C',str(path),'rev-parse','HEAD'],text=True).strip()


def baseline_measure(args, environment, corpus, output):
    """Measure the unchanged provider/importer/API stack on the same source release and corpus."""
    manifests = [json.loads((package / 'run.json').read_text()) for package in (args.package, args.baseline_package)]
    source_identities = [{'release_date': value['release_date'],
                         'source_hashes': {kind: value['receipts'][kind]['sha256'] for kind in ('streets', 'accesses')}}
                         for value in manifests]
    if source_identities[0] != source_identities[1]:
        raise ValueError('Baseline and candidate source releases differ')
    if identity(args.baseline_database_repo) != '31e60f1d0c266d43b8ebc3245cccc1cca473e627':
        raise ValueError('Baseline database identity mismatch')
    baseline_importer = ROOT.parent / 'egi-importer-rome-anncsu-autocomplete'
    if identity(baseline_importer) != '50376f9cd9a758901f92673fa91624e25369337c':
        raise ValueError('Baseline importer source identity mismatch')
    for path in baseline_importer.rglob('*.py'):
        relative = path.relative_to(baseline_importer)
        if relative.parts[0] in ('importers', 'sync') and (args.baseline_importer_installed / relative).read_bytes() != path.read_bytes():
            raise ValueError('Baseline installed importer differs from source')
    with psycopg.connect(host=environment['PGHOST'], port=environment['PGPORT'],
                         dbname='egi_anncsu_http', user=getpass.getuser(), autocommit=True) as owner:
        owner.execute('CREATE DATABASE egi_anncsu_baseline')
    baseline_env = {**environment, 'PGDATABASE': 'egi_anncsu_baseline'}
    with (output / 'baseline-deploy.log').open('w') as log:
        subprocess.run([os.environ['EGI_SQITCH'], 'deploy', '--db-client',
                        str(Path(os.environ.get('EGI_PG_BIN', '/Library/PostgreSQL/18/bin')) / 'psql'),
                        'db:pg:egi_anncsu_baseline'], cwd=args.baseline_database_repo,
                       env=baseline_env, stdout=log, stderr=subprocess.STDOUT, check=True, timeout=180)
    loaded = subprocess.run([str(args.importer_python), '-m', 'sync.cli', 'catalogue',
        '--package', str(args.baseline_package), '--root', str(output / 'baseline-loader-runtime'),
        '--database', 'egi_anncsu_baseline', '--user', 'anncsu_loader'], cwd=output,
        env={**baseline_env, 'PYTHONPATH': str(args.baseline_importer_installed)},
        capture_output=True, text=True, check=True, timeout=300)
    receipt = json.loads(loaded.stdout)
    (output / 'baseline-loader.json').write_text(json.dumps(receipt, indent=2))
    assert (receipt['active']['street_count'], receipt['active']['access_count']) == (16216, 516536)
    corpus = [(category, endpoint, {**body, **({'snapshot_id': receipt['active']['snapshot_id']}
               if 'snapshot_id' in body else {})}) for category, endpoint, body in corpus]
    with psycopg.connect(host=environment['PGHOST'], port=environment['PGPORT'],
                         dbname='egi_anncsu_baseline', user=getpass.getuser(), autocommit=True) as owner:
        owner.execute('ANALYZE address_catalog.streets; ANALYZE address_catalog.accesses')
    source = subprocess.check_output(['git', '-C', str(ROOT), 'archive', args.baseline_revision,
                                      'app', 'translations'])
    baseline = output / 'baseline-source'
    baseline.mkdir()
    with tarfile.open(fileobj=io.BytesIO(source)) as archive:
        archive.extractall(baseline, filter='data')
    with socket.socket() as listener:
        listener.bind(('127.0.0.1', 0)); listener.listen()
        url = 'http://127.0.0.1:' + str(listener.getsockname()[1])
        env = {**baseline_env, 'PYTHONPATH': str(baseline),
               'EGI_ADDRESS_CATALOG_DATABASE_URL': environment['EGI_ADDRESS_CATALOG_DATABASE_URL'].replace(
                   'dbname=egi_anncsu_http', 'dbname=egi_anncsu_baseline')}
        with (output / 'baseline-server.log').open('w') as log:
            server = subprocess.Popen([sys.executable, '-m', 'uvicorn', 'app.backend.main:app',
                '--fd', str(listener.fileno()), '--no-access-log'], cwd=output, env=env,
                pass_fds=(listener.fileno(),), stdout=log, stderr=subprocess.STDOUT)
            try:
                with httpx.Client(base_url=url, trust_env=False, timeout=1) as client:
                    deadline = time.monotonic() + 15
                    while True:
                        if server.poll() is not None or time.monotonic() > deadline:
                            raise RuntimeError('Baseline did not start')
                        try:
                            if client.post('/api/address-catalog/v1/suggest', json={'query': 'via'}).status_code == 200:
                                break
                        except httpx.HTTPError:
                            pass
                        time.sleep(.05)
                measured = {name: asyncio.run(measure(url, [row for row in corpus if row[1] == name], args.requests))
                            for name in ('suggest', 'address')}
                return {**measured, 'identity': {**source_identities[0], 'app_revision': args.baseline_revision,
                        'database_revision': identity(args.baseline_database_repo), 'importer_revision': identity(baseline_importer)}}
            finally:
                if server.poll() is None:
                    server.terminate()
                    try:
                        server.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        server.kill(); server.wait(timeout=5)


def run(args):
    """Load full Rome, verify real contracts and benchmark the installed application."""
    output = args.output.resolve()
    output.mkdir(parents=True,exist_ok=True)
    providers = {'database':identity(args.database_repo), 'importer':identity(args.importer_repo)}
    app_revision=subprocess.check_output(['git','-C',str(ROOT),'rev-parse','HEAD'],text=True).strip()
    if providers['database'] != args.database_revision or providers['importer'] != args.importer_revision:
        raise ValueError('Provider identity mismatch')
    for name in subprocess.check_output(['git','-C',str(args.importer_repo),'ls-files','--','importers','sync'],text=True).splitlines():
        if name.endswith(('.py','.json')) and (args.importer_installed/name).is_file():
            if (args.importer_installed/name).read_bytes()!=(args.importer_repo/name).read_bytes():
                raise ValueError('Installed importer differs from selected source')
        elif name.endswith('.py') and (name.startswith('sync/') or name.startswith('importers/anncsu/') or name.startswith('importers/common/')):
            raise ValueError('Installed importer omits required runtime source')
    wheel_hash = hashlib.sha256(args.app_wheel.read_bytes()).hexdigest()
    source_archive=subprocess.check_output(['git','-C',str(ROOT),'archive',app_revision,'app','translations'])
    with tarfile.open(fileobj=io.BytesIO(source_archive)) as archive:
        source_files={member.name:archive.extractfile(member).read() for member in archive.getmembers() if member.isfile()}
    with zipfile.ZipFile(args.app_wheel) as archive:
        for name in archive.namelist():
            if name.startswith(('app/', 'translations/')) and not name.endswith('/'):
                data=archive.read(name)
                if source_files.get(name)!=data or (ROOT/name).read_bytes()!=data:
                    raise ValueError('App wheel differs from declared source revision/runtime')
                if (args.app_installed/name).read_bytes()!=data:
                    raise ValueError('Installed app differs from selected wheel')
        if any(name.endswith('.py') and name not in archive.namelist() for name in source_files):
            raise ValueError('App wheel omits tracked runtime Python')
    if args.app_installed.resolve() == ROOT:
        raise ValueError('Select an installed artifact outside the source tree')
    pg = Path(os.environ.get('EGI_PG_BIN','/Library/PostgreSQL/18/bin'))
    with ResourceRun(ROOT).activate(), OwnedCluster(ROOT,pg,database='egi_anncsu_http') as cluster:
        env = dict(cluster.environment)
        with (output/'deploy.log').open('w') as log:
            subprocess.run([os.environ['EGI_SQITCH'],'deploy','--db-client',str(pg/'psql'),'db:pg:egi_anncsu_http'],
                cwd=args.database_repo,env=env,stdout=log,stderr=subprocess.STDOUT,check=True,timeout=180)
        dsn = f"host={cluster.path} port={env['PGPORT']} dbname=egi_anncsu_http"
        with psycopg.connect(dsn + ' user='+getpass.getuser(),autocommit=True) as owner:
            owner.execute('CREATE ROLE anncsu_loader LOGIN IN ROLE egi_catalog_writer')
            owner.execute('CREATE ROLE anncsu_reader LOGIN IN ROLE egi_catalog_reader')
        with psycopg.connect(dsn+' user=anncsu_reader',autocommit=True) as reader:
            assert not reader.execute("SELECT has_table_privilege(current_user,'address_catalog.accesses','SELECT')").fetchone()[0]
            assert not reader.execute("SELECT has_function_privilege(current_user,'address_catalog.activate(uuid,uuid)','EXECUTE')").fetchone()[0]
            assert not reader.execute("SELECT EXISTS(SELECT FROM information_schema.role_table_grants WHERE grantee=current_user AND table_schema IN ('editorial','access'))").fetchone()[0]
        loader_env = {**env,'PYTHONPATH':str(args.importer_installed)}
        command = [str(args.importer_python),'-m','sync.cli','catalogue','--package',str(args.package),
                   '--root',str(output/'loader-runtime'),'--database','egi_anncsu_http','--user','anncsu_loader']
        start = time.perf_counter()
        loaded = subprocess.run(command,cwd=output,env=loader_env,capture_output=True,text=True,check=True,timeout=300)
        load_seconds = time.perf_counter()-start
        receipt = json.loads(loaded.stdout)
        (output/'loader.json').write_text(json.dumps(receipt,indent=2))
        assert (receipt['active']['street_count'],receipt['active']['access_count']) == (16216,516536)
        snapshot = receipt['active']['snapshot_id']
        print(json.dumps({'stage':'full_rome_loaded','seconds':load_seconds}),flush=True)
        with psycopg.connect(dsn+' user='+getpass.getuser(),autocommit=True,options='-c statement_timeout=180000') as owner:
            software={'python':sys.version,'postgres':owner.execute('SHOW server_version').fetchone()[0],
                      'postgis':owner.execute('SELECT public.postgis_full_version()').fetchone()[0],
                      **{name:importlib.metadata.version(name) for name in ('fastapi','uvicorn','psycopg','httpx')}}
            road = owner.execute("SELECT street_id FROM address_catalog.streets WHERE name='VIA OSTIENSE'").fetchone()[0]
            civic = owner.execute("SELECT civic FROM address_catalog.accesses WHERE street_id=%s AND point_m IS NOT NULL AND exponent='' AND specificity='' AND metric='' AND snc='' ORDER BY civic_number LIMIT 1",(road,)).fetchone()[0]
            owner.execute('ANALYZE address_catalog.streets; ANALYZE address_catalog.accesses')
            gaps=owner.execute('''WITH anchors AS (
              SELECT street_id,civic_number,lead(civic_number) OVER(PARTITION BY street_id,civic_number%%2 ORDER BY civic_number) AS upper
              FROM address_catalog.accesses WHERE snapshot_id=%s AND point_m IS NOT NULL AND civic_number IS NOT NULL
            ) SELECT street_id,(civic_number+2)::text FROM anchors WHERE upper>civic_number+2 ORDER BY street_id,civic_number LIMIT 1000''',(snapshot,)).fetchall()
            free_estimate=None
            for street,number in gaps:
                value=owner.execute('SELECT address_catalog.address(%s,%s,%s,true)',(street,number,snapshot)).fetchone()[0]
                if value['membership']=='free' and value['point_kind']=='interpolated_civic':
                    free_estimate={'street_id':street,'snapshot_id':snapshot,'civic':number,'allow_approximate_coordinates':True}
                    break
            assert free_estimate,'Real corpus must demonstrate a free numeric estimate'
        with psycopg.connect(dsn+' user='+getpass.getuser(),autocommit=True) as owner:
            timings={}
            for setting in ('on','off'):
                owner.execute('SET jit = '+setting)
                observations=[]
                for _ in range(10):
                    started=time.perf_counter()
                    owner.execute('SELECT address_catalog.suggest(%s)',('Via Ostiense '+civic,)).fetchone()
                    observations.append((time.perf_counter()-started)*1000)
                timings[setting]=observations
            (output/'sql-jit-comparison.json').write_text(json.dumps(timings,indent=2))
        corpus = [('type','suggest',{'query':'via'}), ('exact','suggest',{'query':'ostiense'}),
                  ('prefix','suggest',{'query':'marco'}), ('fuzzy','suggest',{'query':'ostiensse'}),
                  ('abbreviation','suggest',{'query':'v.le marconi'}),
                  ('full','suggest',{'query':'Via Ostiense '+civic}),
                  ('civic','suggest',{'query':'1','street_id':road,'snapshot_id':snapshot}),
                  ('no_match','suggest',{'query':'zzzzqxzy'}),
                  ('source','address',{'street_id':road,'snapshot_id':snapshot,'civic':civic}),
                  ('free','address',{'street_id':road,'snapshot_id':snapshot,'civic':'99999 Z'}),
                  ('representative','address',{'street_id':road,'snapshot_id':snapshot,'allow_approximate_coordinates':True})]
        corpus.append(('free_estimate','address',free_estimate))
        corpus.extend([('map_source','map-point',{'street_id':road,'snapshot_id':snapshot,'civic':civic}),
                       ('map_free','map-point',{'street_id':road,'snapshot_id':snapshot,'civic':'99999 Z'}),
                       ('map_street','map-point',{'street_id':road,'snapshot_id':snapshot,'allow_approximate_coordinates':True})])
        with socket.socket() as listener:
            listener.bind(('127.0.0.1',0));listener.listen()
            url = 'http://127.0.0.1:'+str(listener.getsockname()[1])
            web_env = {k:v for k,v in env.items() if not k.startswith(('EGI_EDITORIAL_','EGI_INTAKE_','OPENAI_'))}
            web_env.update(PYTHONPATH=str(args.app_installed),EGI_DATA_MODE='preview',
                           EGI_ADDRESS_CATALOG_DATABASE_URL=dsn+' user=anncsu_reader',EGI_ERROR_DIR=str(output/'errors'))
            with (output/'server.log').open('w') as log:
                web = subprocess.Popen([sys.executable,'-m','uvicorn','app.backend.main:app','--fd',str(listener.fileno()),'--no-access-log'],
                    cwd=output,env=web_env,pass_fds=(listener.fileno(),),stdout=log,stderr=subprocess.STDOUT)
                try:
                    deadline=time.monotonic()+15
                    with httpx.Client(base_url=url,trust_env=False,timeout=.5) as client:
                        while True:
                            if web.poll() is not None or time.monotonic()>deadline:
                                raise RuntimeError('Installed app did not start')
                            try:
                                if client.post('/api/address-catalog/v1/suggest',json={'query':'vi'}).status_code==200:
                                    break
                            except httpx.HTTPError:
                                pass
                            time.sleep(.05)
                        baseline=baseline_measure(args,web_env,corpus,output)
                        operations={name:asyncio.run(measure(url,[row for row in corpus if row[1]==name],args.requests))
                                    for name in ('suggest','address','map-point')}
                        measured={'operations':operations,'baseline_revision':args.baseline_revision,'baseline':baseline,
                                  'p95_ms':max(value['p95_ms'] for value in operations.values()),
                                  'errors':[error for value in operations.values() for error in value['errors']]}
                        print(json.dumps({'stage':'measured','p95_ms':measured['p95_ms']}),flush=True)
                        evidence = []
                        for category,endpoint,body in corpus:
                            response=client.post('/api/address-catalog/v1/'+endpoint,json=body)
                            assert response.status_code==200,(category,response.text)
                            result=response.json()
                            if category in ('exact','fuzzy'):
                                assert any(item['label'].startswith('VIA OSTIENSE') for item in result['suggestions'])
                            if category=='source': assert result['point_kind']=='source_civic'
                            if category=='free': assert result['membership']=='free' and result['point_kind']=='absent'
                            if category=='free_estimate': assert result['membership']=='free' and result['point_kind']=='interpolated_civic'
                            if category=='representative': assert result['point_kind']=='street_representative'
                            if category=='map_source':
                                assert result['point']['crs']=='EPSG:6706' and result['map_point']['crs']=='EPSG:4326'
                                assert result['display_address']['street'] and result['catalogue']['normalization_version']=='italian/1'
                            if category=='map_free': assert result['map_point'] is None
                            if category=='map_street': assert result['point_kind']=='street_representative' and result['map_point']
                            assert response.headers['cache-control']=='no-store'
                            evidence.append({'category':category,'response':result})
                        assert client.post('/api/address-catalog/v1/address',json={'street_id':road,'snapshot_id':'00000000-0000-0000-0000-000000000000'}).status_code==409
                        (output/'contracts.json').write_text(json.dumps(evidence,indent=2))
                    print(json.dumps({'stage':'holdouts_started'}),flush=True)
                    from address_holdouts import verify
                    with httpx.Client(base_url=url,trust_env=False,timeout=30) as client, psycopg.connect(dsn+' user='+getpass.getuser(),autocommit=True) as owner:
                        holdouts=verify(client,owner,snapshot,output)
                    hardware={'platform':platform.platform(),'machine':platform.machine(),'cpus':os.cpu_count()}
                    if sys.platform=='darwin':
                        details=subprocess.check_output(['/usr/sbin/sysctl','-n','hw.model','hw.memsize','machdep.cpu.brand_string'],text=True).splitlines()
                        hardware.update(model=details[0],memory_bytes=int(details[1]),cpu=details[2])
                    report={'schema_version':1,'providers':providers,'app_revision':app_revision,'app_wheel_sha256':wheel_hash,
                            'runtime_matches_source':True,'harness_sha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
                            'package':str(args.package),'active':receipt['active'],'load_seconds':load_seconds,
                            'corpus':[{'category':c,'endpoint':e,'body':b} for c,e,b in corpus],
                            'conditions':'First category HTTP request after startup/readiness vi and native SQL preflight; warmup100; measured corpus before assertions/holdouts. OS/database caches not flushed. No other verification suite runs concurrently.',
                            'hardware':hardware,'software':software,
                            'database':'PostgreSQL18; analyzed full Rome; connection per request; 3s query/connect timeout; transaction-local jit off',
                            'http':'installed wheel; uvicorn single worker; loopback; no access log; no result cache',
                            'holdouts':{key:value for key,value in holdouts.items() if key!='cases'},**measured}
                    (output/'benchmark.json').write_text(json.dumps(report,indent=2))
                    print(json.dumps({'p95_ms':report['p95_ms'],'errors':len(report['errors']),'requests':args.requests}),flush=True)
                    return 0 if not report['errors'] and report['p95_ms']<=150 else 1
                finally:
                    if web.poll() is None:
                        web.terminate()
                        try: web.wait(timeout=10)
                        except subprocess.TimeoutExpired:
                            web.kill();web.wait(timeout=5)


def main():
    """Require explicit clean providers, installed artifacts and the retained Rome package."""
    parser=argparse.ArgumentParser(description=__doc__)
    for name in ('database-repo','importer-repo','importer-installed','importer-python','app-installed','app-wheel','package','output'):
        parser.add_argument('--'+name,type=Path,required=True)
    for name in ('database-revision','importer-revision'):
        parser.add_argument('--'+name,required=True)
    parser.add_argument('--requests',type=int,default=1100)
    parser.add_argument('--baseline-revision',default='d3f5be6446da9fdcdf20df1c84ee3d9ad02eadc0')
    parser.add_argument('--baseline-database-repo',type=Path,default=ROOT.parent/'egi_database-rome-anncsu-autocomplete')
    parser.add_argument('--baseline-importer-installed',type=Path,default=ROOT.parent/'egi-importer-rome-anncsu-autocomplete/.local/anncsu-installed-r2')
    parser.add_argument('--baseline-package',type=Path,default=ROOT.parents[2]/'.scratch/datasets/anncsu-block2-runtime/catalogues/anncsu/104f0fd75db34fd7ad695430ca320a08')
    args=parser.parse_args()
    if args.requests<1000: parser.error('At least 1000 measured requests are required')
    return run(args)


if __name__=='__main__':
    raise SystemExit(main())
