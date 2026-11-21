"""Prepare, scan and smoke-test patched images, then activate with volume backups.

Only installed OpenSSL/libxml2 packages change. Application and PostgreSQL engine
binaries, credentials, ports, subscription data and named volumes are retained.
"""
import argparse, datetime, hashlib, json, os, re, secrets, shutil, subprocess, tarfile, time, urllib.request
from pathlib import Path

os.umask(0o077)
parser=argparse.ArgumentParser()
parser.add_argument('mode',choices=['prepare','activate'])
parser.add_argument('bundle',type=Path)
args=parser.parse_args();b=args.bundle.resolve()
assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('security-runtime-')
root=Path('/opt/castyar-all');stage=b/'os-packages';stage.mkdir(exist_ok=True)
tool=b/'tools/trivy';cache=b/'tools/cache'
targets=[('castyar','api','castyar-api-1'),('castyar','frontend','castyar-frontend-1'),('castyar','postgres','castyar-postgres-1'),('castyar','minio','castyar-minio-1'),('identity-service','identity-api','castyar-identity-identity-api-1'),('identity-service','identity-gateway','castyar-identity-identity-gateway-1'),('identity-service','identity-web','castyar-identity-identity-web-1'),('identity-service','identity-postgres','castyar-identity-identity-postgres-1')]
def run(command,**kwargs):return subprocess.check_output(command,text=True,**kwargs).strip()
def inspect(name):return json.loads(run(['docker','inspect',name]))[0]
def compose(project,*parts):return run(['docker','compose','--project-directory',str(root/project),*parts])
def sql(container,query):return run(['docker','exec','-i',container,'sh','-c','exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'],input=query)
def fingerprint(container):
    names=sql(container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").splitlines()
    assert all(re.fullmatch('[a-z_][a-z0-9_]*',n) for n in names)
    return sql(container,' UNION ALL '.join("SELECT '"+n+"',count(*),encode(sha256(convert_to(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]')::text,'UTF8')),'hex') FROM public.\""+n+'\" t' for n in names))
def get(path):
    with urllib.request.urlopen('https://185.26.32.132'+path,timeout=30) as response:
        assert response.status==200
        return json.load(response)
def ready():
    assert get('/readyz')['status']=='ready'
    auth=get('/api/v1/auth/config');assert auth['mode']=='phone' and auth['allowPassword'] is False

if args.mode=='prepare':
    assert not (stage/'activation-state.json').exists()
    model={'images':{},'containers':{}}
    for project,service,name in targets:
        current=inspect(name);tag=current['Config']['Image'];base=current['Image']
        model['containers'][name]={'project':project,'service':service,'old':base,'tag':tag,'volumes':sorted(x['Name'] for x in current['Mounts'] if x['Type']=='volume')}
        if tag in model['images']:assert model['images'][tag]['old']==base;continue
        i=len(model['images']);candidate='castyar-os-patched:20261121-'+str(i);base_tag='castyar-os-base:20261121-'+str(i)
        run(['docker','tag',base,base_tag]);context=stage/('build-'+str(i));context.mkdir(exist_ok=True)
        packages=['libcrypto3','libssl3']+(['libxml2'] if service in ['postgres','identity-postgres'] else [])
        user=current['Config'].get('User') or 'root'
        (context/'Dockerfile').write_text('FROM '+base_tag+'\nUSER root\nRUN apk add --no-cache --upgrade '+' '.join(packages)+'\nUSER '+user+'\n')
        run(['docker','build','-t',candidate,str(context)])
        binary={'postgres':'/usr/local/bin/postgres','identity-postgres':'/usr/local/bin/postgres','api':'/usr/local/bin/app','identity-api':'/usr/local/bin/identity'}.get(service)
        if binary:
            digest=lambda image:run(['docker','run','--rm','--entrypoint','sha256sum',image,binary]).split()[0]
            assert digest(base_tag)==digest(candidate),'Application/engine binary changed: '+service
        report=stage/('scan-'+str(i)+'.json')
        with (stage/('scan-'+str(i)+'.log')).open('w') as log:
            subprocess.run([str(tool),'image','--image-src','docker','--scanners','vuln','--skip-db-update','--skip-version-check','--cache-dir',str(cache),'--timeout','3m','--format','json','--output',str(report),candidate],check=True,stdout=log,stderr=subprocess.STDOUT,timeout=200)
        data=json.loads(report.read_text());findings=[v for r in data.get('Results',[]) for v in r.get('Vulnerabilities',[])]
        assert not findings,'Unresolved image advisories: '+candidate
        packagesInstalled=run(['docker','run','--rm','--entrypoint','apk',candidate,'info','-v']).splitlines()
        model['images'][tag]={'old':base,'new':run(['docker','image','inspect','--format','{{.Id}}',candidate]),'candidate':candidate,'packages':sorted(packagesInstalled),'scanSHA256':hashlib.sha256(report.read_bytes()).hexdigest()}
        print('PASS patched image, zero advisory findings:',tag,flush=True)
    # Health-test each service with its real network/settings and read-only secret
    # mounts. PostgreSQL/MinIO get synthetic credentials and ephemeral data only.
    for project,service,name in targets:
        if service=='identity-postgres':continue # Same exact PostgreSQL image tested below.
        current=inspect(name);cfg=current['Config'];candidate=model['images'][cfg['Image']]['candidate']
        temporary='security-os-smoke-'+service+'-'+secrets.token_hex(3)
        env=dict(item.split('=',1) for item in cfg['Env'] if '=' in item)
        if service=='postgres':env.update(POSTGRES_USER='postgres',POSTGRES_DB='security_os_test',POSTGRES_PASSWORD=secrets.token_hex(24))
        if service=='minio':env.update(MINIO_ROOT_USER='security_os_test',MINIO_ROOT_PASSWORD=secrets.token_hex(24))
        envfile=stage/(temporary+'.env');envfile.write_text('\n'.join(k+'='+v for k,v in env.items())+'\n');envfile.chmod(0o600)
        networks=list(current['NetworkSettings']['Networks'])
        command=['docker','create','--name',temporary,'--memory','320m','--pids-limit','256','--security-opt','no-new-privileges:true','--env-file',str(envfile),'--network',networks[0]]
        if current['HostConfig']['ReadonlyRootfs']:command+=['--read-only']
        if cfg.get('User'):command+=['--user',cfg['User']]
        for cap in current['HostConfig'].get('CapDrop') or []:command+=['--cap-drop',cap]
        command+=['--tmpfs','/tmp:rw,size=64m,mode=1777']
        if service=='postgres':command+=['--tmpfs','/var/lib/postgresql:rw,size=128m,mode=1777']
        if service=='minio':command+=['--tmpfs','/data:rw,size=64m,mode=1777,uid=10001,gid=10001']
        for mount in current['Mounts']:
            if mount['Type']=='bind':
                assert not mount['RW'],'Unexpected writable production bind'
                command+=['--mount','type=bind,src='+mount['Source']+',dst='+mount['Destination']+',readonly']
        command+=[candidate]+(cfg.get('Cmd') or [])
        try:
            run(command)
            for network in networks[1:]:run(['docker','network','connect',network,temporary])
            run(['docker','start',temporary])
            health=cfg['Healthcheck']['Test'];check=health[1:] if health[0]=='CMD' else ['sh','-c',health[1]]
            if service=='postgres':check=['pg_isready','-h','127.0.0.1','-U','postgres','-d','security_os_test']
            for attempt in range(30):
                if subprocess.run(['docker','exec',temporary,*check],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
                time.sleep(2)
            else:raise RuntimeError('Patched image failed service health: '+service)
            if service=='postgres':
                assert sql(temporary,"SELECT current_database(), (xpath('/a/text()',xmlparse(document '<a>ok</a>')))[1]::text")=='security_os_test|ok'
            print('PASS patched service health:',service,flush=True)
        finally:
            subprocess.run(['docker','rm','-fv',temporary],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            envfile.unlink(missing_ok=True)
    model['tested']=True;model['prepared']=datetime.datetime.now(datetime.timezone.utc).isoformat()
    (stage/'candidates.json').write_text(json.dumps(model,indent=2)+'\n')
    print('PASS all patched images scanned and service health tested',flush=True)
else:
    model=json.loads((stage/'candidates.json').read_text());assert model['tested']
    statefile=stage/'activation-state.json';assert not statefile.exists(),'Inspect prior activation journal'
    ready()
    for name,item in model['containers'].items():assert inspect(name)['Image']==item['old'],'Live container drift: '+name
    for image in model['images'].values():assert run(['docker','image','inspect','--format','{{.Id}}',image['candidate']])==image['new']
    storage_volume=next(x for x in inspect('castyar-minio-1')['Mounts'] if x['Type']=='volume')
    storage_path=Path(run(['docker','volume','inspect','--format','{{.Mountpoint}}',storage_volume['Name']])).resolve()
    assert storage_path.is_dir() and Path('/var/lib/docker/volumes') in storage_path.parents
    storage_size=int(run(['du','-sb',str(storage_path)]).split()[0])
    assert shutil.disk_usage(stage).free>storage_size*1.2+256*1024*1024,'Insufficient disk space for private backup'
    before=stage/'before';before.mkdir(mode=0o700)
    state={'complete':False,'oldImages':{tag:item['old'] for tag,item in model['images'].items()}}
    def save():statefile.write_text(json.dumps(state,indent=2)+'\n')
    order=[('castyar','postgres'),('identity-service','identity-postgres'),('castyar','minio'),('identity-service','identity-api'),('identity-service','identity-gateway'),('castyar','api'),('castyar','frontend'),('identity-service','identity-web')]
    def start_all():
        for project,service in order:compose(project,'up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service)
    save()
    for i,(tag,image) in enumerate(model['images'].items()):run(['docker','tag',image['old'],'castyar-os-rollback:20261121-'+str(i)])
    try:
        state['stopping']=True;save()
        compose('castyar','stop','frontend','api');compose('identity-service','stop','identity-web','identity-gateway','identity-api')
        dbs=['castyar-postgres-1','castyar-identity-identity-postgres-1']
        state['dataBefore']={name:fingerprint(name) for name in dbs};save()
        for name in dbs:
            for filename,cmd in [(name+'.dump','pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'),(name+'-roles.sql','pg_dumpall -U "$POSTGRES_USER" --roles-only')]:
                with (before/filename).open('wb') as output:subprocess.run(['docker','exec',name,'sh','-c','exec '+cmd],stdout=output,check=True)
            assert (before/(name+'.dump')).stat().st_size>0
        compose('castyar','stop','minio')
        volume=next(x for x in inspect('castyar-minio-1')['Mounts'] if x['Type']=='volume')
        path=Path(run(['docker','volume','inspect','--format','{{.Mountpoint}}',volume['Name']])).resolve()
        assert path.is_dir() and Path('/var/lib/docker/volumes') in path.parents
        with tarfile.open(before/'minio-data.tar.gz','w:gz') as tar:tar.add(path,arcname='data')
        for tag,item in model['images'].items():run(['docker','tag',item['new'],tag])
        # Databases restart on the same major engine and the exact same volumes.
        compose('castyar','up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180','postgres')
        compose('identity-service','up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180','identity-postgres')
        assert {name:fingerprint(name) for name in dbs}==state['dataBefore'],'Database rows changed during package patch'
        start_all();ready()
        for name,item in model['containers'].items():
            current=inspect(name)
            assert current['Image']==model['images'][item['tag']]['new']
            assert sorted(x['Name'] for x in current['Mounts'] if x['Type']=='volume')==item['volumes']
            assert current['State']['Health']['Status']=='healthy'
        state.update(complete=True,existingDataPreserved=True,volumesPreserved=True,smsOnly=True,finished=datetime.datetime.now(datetime.timezone.utc).isoformat());save()
        (stage/'verification.json').write_text(json.dumps({k:state[k] for k in ['complete','existingDataPreserved','volumesPreserved','smsOnly','finished']},indent=2)+'\n')
        print('PASS patched OpenSSL/libxml2 images live; data, roles, volumes and SMS-only login retained',flush=True)
    except BaseException:
        for tag,old in state['oldImages'].items():run(['docker','tag',old,tag])
        if state.get('stopping'):start_all()
        state['rolledBack']=True;save()
        raise
