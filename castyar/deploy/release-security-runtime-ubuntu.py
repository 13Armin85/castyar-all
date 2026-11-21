"""Activate tested privacy/rate-limit fixes and separate serving/admin DB roles.

Run as root on the explicitly authorized Docker host. Secrets stay in private
server files, not arguments or reports. No PostgreSQL/Redis/storage volumes move.
"""
import argparse, datetime, hashlib, json, os, re, secrets, shutil, subprocess, tarfile, urllib.request
from pathlib import Path

os.umask(0o077)
parser=argparse.ArgumentParser()
parser.add_argument('bundle',type=Path)
b=parser.parse_args().bundle.resolve()
assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('security-runtime-')
root=Path('/opt/castyar-all')
m=json.loads((b/'manifest.json').read_text())
receipt=json.loads((b/'integration-passed.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
canonical=lambda p:hashlib.sha256(p.read_bytes().replace(b'\r\n',b'\n')).hexdigest()
assert receipt['artifacts']==m['artifacts'] and receipt['binaries']==m['binaries']
for name,digest in m['artifacts'].items():assert sha(b/name)==digest,name
for name,digest in m['binaries'].items():assert sha(b/name)==digest,name
for name,digest in m['expectedBefore'].items():assert canonical(root/name)==digest,'Source drift: '+name
for name in m['newFiles']:assert not (root/name).exists(),'Unexpected file: '+name
statefile=b/'release-state.json'
assert not statefile.exists(),'Inspect the previous activation journal before retrying'
before=b/'production-before'
before.mkdir(mode=0o700)
source=b/'release-source'
source.mkdir()
with tarfile.open(b/'source.tar.gz') as tar:tar.extractall(source,filter='data')
for name,digest in m['sourceFiles'].items():assert sha(source/name)==digest,name

def run(args,**kwargs):
    return subprocess.check_output(args,text=True,**kwargs).strip()

def inspect(name):return json.loads(run(['docker','inspect',name]))[0]
def environment(name):return dict(item.split('=',1) for item in inspect(name)['Config']['Env'] if '=' in item)
def compose(project,*args):return run(['docker','compose','--project-directory',str(root/project),*args])
def sql(container,query,user=None,password=None):
    args=['docker','exec','-i']
    env=None
    if user:
        args+=['-e','PGPASSWORD']
        env=dict(os.environ,PGPASSWORD=password)
        args+=[container,'sh','-c','exec psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U '+user+' -d "$POSTGRES_DB" -At']
    else:args+=[container,'sh','-c','exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At']
    return run(args,input=query,env=env)

def fingerprint(container):
    tables=sql(container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").splitlines()
    assert all(re.fullmatch('[a-z_][a-z0-9_]*',name) for name in tables)
    statements=["SELECT '"+name+"', count(*),encode(sha256(convert_to(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]')::text,'UTF8')),'hex') FROM public.\""+name+'\" t' for name in tables]
    return sql(container,' UNION ALL '.join(statements))

def setenv(path,updates):
    lines=path.read_text().splitlines()
    result=[]
    for line in lines:
        key=line.split('=',1)[0].strip()
        if key in updates:
            result.append(key+'='+updates.pop(key))
        else:result.append(line)
    result.extend(key+'='+value for key,value in updates.items())
    path.write_text('\n'.join(result)+'\n');path.chmod(0o600)

def get(path):
    with urllib.request.urlopen('https://185.26.32.132'+path,timeout=30) as response:
        assert response.status==200
        return json.load(response)

def ready():
    assert get('/readyz')['status']=='ready'
    cfg=get('/api/v1/auth/config')
    assert cfg['mode']=='phone' and cfg['allowPassword'] is False

ready()
old={name:inspect(name)['Image'] for name in ['castyar-api-1','castyar-identity-identity-api-1']}
assert old['castyar-identity-identity-api-1']==receipt['identityBase'],'Identity runtime drift since tests'
frontend=inspect('castyar-frontend-1')['Id']
volumes={name:sorted(mount['Name'] for mount in inspect(name)['Mounts'] if mount['Type']=='volume') for name in ['castyar-postgres-1','castyar-identity-identity-postgres-1','castyar-redis-1','castyar-identity-identity-redis-1','castyar-minio-1']}
targets=[{'container':'castyar-postgres-1','role':'castyar_runtime','application':True,'env':root/'castyar/backend/.env'}, {'container':'castyar-identity-identity-postgres-1','role':'identity_runtime','application':False,'env':root/'identity-service/.env'}]
state={'complete':False,'oldImages':old,'frontendContainer':frontend,'volumes':volumes,'sourceFiles':{},'runtimeRoles':[]}
def save():statefile.write_text(json.dumps(state,indent=2)+'\n')
for item in targets:
    e=environment(item['container'])
    item.update(database=e['POSTGRES_DB'],owner=e['POSTGRES_USER'],adminPassword=e['POSTGRES_PASSWORD'],password=secrets.token_hex(32))
    assert all(re.fullmatch('[a-z_][a-z0-9_]*',item[key]) for key in ['database','owner','role'])
    assert sql(item['container'],"SELECT count(*) FROM pg_roles WHERE rolname='"+item['role']+"'")=='0','Unexpected existing runtime role'
    backup=before/item['env'].relative_to(root)
    backup.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(item['env'],backup);backup.chmod(0o600)
for name in m['sourceFiles']:
    state['sourceFiles'][name]=(root/name).is_file()
    if state['sourceFiles'][name]:
        dst=before/name;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,dst)
save()
for name,image in old.items():run(['docker','tag',image,('castyar-backend' if name=='castyar-api-1' else 'castyar-identity')+':before-security-runtime-20261121'])
backend=b/'api-image';backend.mkdir();shutil.copy2(b/'app',backend/'app')
(backend/'Dockerfile').write_text('FROM castyar-backend:before-security-runtime-20261121\nUSER root\nCOPY --chmod=0755 app /usr/local/bin/app\nUSER 10001:10001\n')
run(['docker','build','--network','none','-t','castyar-backend:security-runtime-20261121',str(backend)])
try:
    state['stopping']=True;save()
    compose('castyar','stop','api');compose('identity-service','stop','identity-api')
    state['dataBefore']={item['container']:fingerprint(item['container']) for item in targets};save()
    for item in targets:
        with (before/(item['role']+'.dump')).open('wb') as output:
            subprocess.run(['docker','exec',item['container'],'sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],check=True,stdout=output)
        with (before/(item['role']+'-roles.sql')).open('wb') as output:
            subprocess.run(['docker','exec',item['container'],'sh','-c','exec pg_dumpall -U "$POSTGRES_USER" --roles-only'],check=True,stdout=output)
        assert (before/(item['role']+'.dump')).stat().st_size>0
        query='CREATE ROLE "'+item['role']+'" LOGIN PASSWORD \''+item['password']+'\' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;\n'
        policy=(source/'castyar/deploy/runtime-db-grants.sql').read_text()
        if item['application']:policy+='\n'+(source/'castyar/deploy/runtime-profile-grants.sql').read_text()
        for key,value in [('__DATABASE__',item['database']),('__OWNER__',item['owner']),('__RUNTIME__',item['role'])]:policy=policy.replace(key,value)
        sql(item['container'],'BEGIN;\n'+query+policy+'\nCOMMIT;')
        state['runtimeRoles'].append(item['role']);save()
        if item['application']:updates={'DB_RUNTIME_USER':item['role'],'DB_RUNTIME_PASSWORD':item['password']}
        else:updates={'IDENTITY_DB_RUNTIME_USER':item['role'],'IDENTITY_DB_RUNTIME_PASSWORD':item['password'],'IDENTITY_DB_SKIP_MIGRATIONS':'true'}
        setenv(item['env'],updates)
    for name in m['sourceFiles']:
        dst=root/name;dst.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,dst)
    for project,service,item in [('castyar','api',targets[0]),('identity-service','identity-api',targets[1])]:
        model=json.loads(compose(project,'config','--format','json'))
        e=model['services'][service]['environment']
        prefix='DB_' if item['application'] else 'IDENTITY_DB_'
        assert e[prefix+'USER']==item['role'] and e[prefix+'PASSWORD']==item['password']
        assert item['adminPassword'] not in e.values(),'Administrative DB credential still present in serving environment'
        assert not e.get('DATABASE_URL'),'Unexpected alternative DB configuration'
    assert {item['container']:fingerprint(item['container']) for item in targets}==state['dataBefore'],'Existing application rows changed'
    run(['docker','tag','castyar-backend:security-runtime-20261121','castyar-backend:dev'])
    run(['docker','tag',receipt['identityCandidate'],'castyar-identity:dev'])
    for project,service in [('identity-service','identity-api'),('castyar','api')]:compose(project,'up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service)
    for item,container in [(targets[0],'castyar-api-1'),(targets[1],'castyar-identity-identity-api-1')]:
        prefix='DB_' if item['application'] else 'IDENTITY_DB_'
        e=environment(container)
        assert e[prefix+'USER']==item['role'] and item['adminPassword'] not in e.values()
        result=sql(item['container'],"SELECT current_user,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls,has_schema_privilege(current_user,'public','CREATE'),has_database_privilege(current_user,current_database(),'TEMP'),has_table_privilege(current_user,'public.goose_db_version','UPDATE') FROM pg_roles WHERE rolname=current_user",item['role'],item['password'])
        assert result==item['role']+'|f|f|f|f|f|f|f|f',result
        if item['application']:
            assert sql(item['container'],"SELECT has_column_privilege(current_user,'public.profiles','plan','UPDATE'),has_column_privilege(current_user,'public.profiles','plan_expires_at','UPDATE'),has_column_privilege(current_user,'public.profiles','handle','UPDATE')",item['role'],item['password'])=='f|f|t'
    ready()
    assert inspect('castyar-frontend-1')['Id']==frontend
    for name,oldVolumes in volumes.items():
        assert sorted(mount['Name'] for mount in inspect(name)['Mounts'] if mount['Type']=='volume')==oldVolumes
        assert inspect(name)['State']['Health']['Status']=='healthy'
    for name in ['castyar-api-1','castyar-identity-identity-api-1']:assert inspect(name)['State']['Health']['Status']=='healthy'
    state.update(complete=True,existingDataPreserved=True,smsOnly=True,finished=datetime.datetime.now(datetime.timezone.utc).isoformat());save()
    (b/'verification.json').write_text(json.dumps({key:state[key] for key in ['complete','existingDataPreserved','smsOnly','finished','runtimeRoles']},indent=2)+'\n')
    print('PASS: private media and enumeration fixes live; API and identity use non-admin DB roles; SMS-only login; data and volumes retained.',flush=True)
except BaseException:
    for item in targets:shutil.copy2(before/item['env'].relative_to(root),item['env'])
    for name,existed in state['sourceFiles'].items():
        if existed:shutil.copy2(before/name,root/name)
        elif (root/name).is_file():(root/name).unlink()
    for name,image in old.items():run(['docker','tag',image,('castyar-backend' if name=='castyar-api-1' else 'castyar-identity')+':dev'])
    if state.get('stopping'):
        for project,service in [('identity-service','identity-api'),('castyar','api')]:compose(project,'up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service)
    for item in targets:
        if item['role'] in state['runtimeRoles']:sql(item['container'],'ALTER ROLE "'+item['role']+'" NOLOGIN')
    state.update(rolledBack=True,runtimeRolesDisabled=True);save()
    raise
