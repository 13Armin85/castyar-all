"""Deploy database-backed profile details and bounded SQL lists without reimporting users."""
import gzip,hashlib,json,os,shutil,subprocess,tarfile,urllib.parse,urllib.request
from pathlib import Path
os.umask(0o077)
b=Path('/opt/castyar-transfer/server-data-20261126');root=Path('/opt/castyar-all');revision=b.name
m=json.loads((b/'manifest.json').read_text());sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
tests=json.loads((b/'import-tests-passed.json').read_text())
assert tests['passed'] and tests['sourceCellsVerified'] and tests['testBinary']==m['testBinary'] and tests['payloadSha256']==m['payload']
assert not (b/'release-state.json').exists(),'Inspect the existing deployment journal before retrying'
for name,digest in m['artifacts'].items():assert sha(b/name)==digest,name
for name,digest in m['expectedBefore'].items():assert (sha(root/name) if (root/name).exists() else None)==digest,name
for name,digest in m['dependencies'].items():assert sha(root/name)==digest,name
def run(args,**kwargs):return subprocess.check_output(args,text=True,**kwargs).strip()
def sql(query):return run(['docker','exec','-i','castyar-postgres-1','sh','-c','exec psql -X -q -At -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],input=query)
def inspect(name):return json.loads(run(['docker','inspect',name]))[0]
def get(path,frontend=False):
 with urllib.request.urlopen('http://127.0.0.1:'+('13000' if frontend else '18080')+path,timeout=45) as response:
  assert response.status==200,path
  return None if frontend else json.load(response)
def snapshot():return json.loads(sql("""SELECT jsonb_build_object(
 'profiles',(SELECT md5(jsonb_agg(jsonb_build_array(id,identity_user_id,owner_profile_id,handle,plan,plan_expires_at) ORDER BY id)::text) FROM profiles),
 'accounts',(SELECT md5(jsonb_agg(to_jsonb(a) ORDER BY profile_id)::text) FROM profile_accounts a),
 'archive',(SELECT md5(jsonb_agg(to_jsonb(i) ORDER BY source_profile_id)::text) FROM profile_import_records i),
 'sourceRecords',(SELECT count(*) FROM profile_import_records),
 'identityLinks',(SELECT md5(jsonb_agg(to_jsonb(l) ORDER BY central_user_id)::text) FROM central_identity_links l))"""))
compose=['docker','compose','--project-directory',str(root/'castyar')]
def start(service):run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service])
source=b/'source';runtime=b/'runtime';before=b/'before';backend=b/'backend'
for path in [source,runtime,before,backend]:path.mkdir()
for name,target in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(b/name) as archive:archive.extractall(target,filter='data')
for name,digest in m['sourceFiles'].items():
 assert name.startswith(('castyar/backend/','castyar/frontend/','castyar/scripts/','castyar/deploy/')) and sha(source/name)==digest,name
 if (root/name).exists():target=before/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
with gzip.open(b/'app.gz','rb') as stream:(backend/'app').write_bytes(stream.read())
assert sha(backend/'app')==m['appBinary'];(backend/'app').chmod(0o755)
images={image:inspect(container)['Image'] for image,container in [('castyar-backend','castyar-api-1'),('castyar-frontend','castyar-frontend-1')]}
preserved={name:inspect(name)['Id'] for name in run(['docker','ps','--format','{{.Names}}']).splitlines() if name not in ['castyar-api-1','castyar-frontend-1']}
state={'complete':False,'sourceOverlaid':False,'migrated':False,'apiStarted':False,'oldImages':images}
def save():(b/'release-state.json').write_text(json.dumps(state,indent=2)+'\n')
for image,digest in images.items():run(['docker','tag',digest,image+':before-'+revision])
save()
try:
 migration='00018_server_data_and_paging.sql';shutil.copy2(source/('castyar/backend/migrations/'+migration),backend/migration)
 (backend/'Dockerfile').write_text('FROM castyar-backend:before-'+revision+'\nUSER root\nCOPY --chmod=0755 app /usr/local/bin/app\nCOPY '+migration+' /app/migrations/'+migration+'\nUSER 10001:10001\n')
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-'+revision+'\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nCOPY --chown=10001:10001 server.js /app/server.js\nUSER 10001:10001\n')
 for image,directory in [('castyar-backend',backend),('castyar-frontend',runtime)]:run(['docker','build','--network','none','-t',image+':'+revision,str(directory)])
 for name in m['sourceFiles']:target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,target)
 state['sourceOverlaid']=True;save()
 run(compose+['stop','-t','30','api'])
 baseline=snapshot();assert baseline['sourceRecords']==2966
 (before/'preserved-data-fingerprints.json').write_text(json.dumps(baseline,indent=2)+'\n')
 with (before/'application-before-server-data.dump').open('wb') as stream:subprocess.run(['docker','exec','castyar-postgres-1','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=stream,check=True)
 for image in images:run(['docker','tag',image+':'+revision,image+':dev'])
 run(compose+['run','--rm','--no-deps','-T','--pull','never','init']);state['migrated']=True;save()
 assert snapshot()==baseline,'Existing account, plan, login mapping or source cell changed'
 assert int(sql('SELECT count(*) FROM site_settings'))==2
 start('api');state['apiStarted']=True;save();start('frontend')
 directory=get('/api/v1/public/talents?limit=12&page=1');assert directory['pageSize']==12 and len(directory['items'])<=12
 if directory['items']:
  detail=get('/api/v1/public/talents/'+urllib.parse.quote(directory['items'][0]['id']));assert 'publicDetails' in detail and isinstance(detail['profile']['credits'],list)
 search=get('/api/v1/public/search?limit=12&page=1&q='+urllib.parse.quote('رضا'));assert search['pageSize']==12 and len(search['results'])<=12
 auth=get('/api/v1/auth/config');assert auth['mode']=='phone' and auth['allowPassword'] is False
 for path in ['/readyz','/','/talents?page=2','/search?q='+urllib.parse.quote('رضا'),' /saved','/profile','/projects','/calls','/casting','/art-groups','/academy','/magazine','/membership']:
  get(path.strip(),frontend=True)
 assert {name:inspect(name)['Id'] for name in preserved}==preserved
 state.update(complete=True,sourceRecords=2966,existingAccountsPlansAndSourceCellsPreserved=True,smsOnly=True,publicTotal=directory['total']);save()
 print('PASS: database migration and SQL pagination deployed; all existing accounts, plans, identity mappings and every original source cell preserved; SMS-only login healthy')
except BaseException:
 # The additive schema remains compatible with the previous application.
 # Keep user writes and source data; never reset or rerun the user import.
 for image,digest in images.items():run(['docker','tag',digest,image+':dev'])
 if state['sourceOverlaid']:
  for name in m['sourceFiles']:
   if (before/name).exists():shutil.copy2(before/name,root/name)
   elif (root/name).exists():(root/name).unlink()
 for service in ['api','frontend']:start(service)
 state['applicationRolledBack']=True;save();raise
