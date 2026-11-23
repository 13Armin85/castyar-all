"""Activate the verified public Next.js/Go release on the authorized Docker host."""
import datetime,gzip,hashlib,json,os,re,shutil,subprocess,tarfile,time,urllib.request
from pathlib import Path
os.umask(0o077)
b=Path('/opt/castyar-transfer/public-site-20261123');root=Path('/opt/castyar-all')
m=json.loads((b/'manifest.json').read_text());sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for name,digest in m['artifacts'].items():assert sha(b/name)==digest,name
passed=json.loads((b/'public-site-tests-passed.json').read_text());assert passed['passed'] and passed['binary']==m['testBinary']
assert json.loads((b/'projects-tests-passed.json').read_text())['binary']==m['integrationBinary']
assert not (b/'release-state.json').exists(),'Inspect the prior activation journal before retrying'
source=b/'release-source';runtime=b/'frontend-runtime';source.mkdir();runtime.mkdir()
for name,dest in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(b/name) as t:t.extractall(dest,filter='data')
for name,digest in m['sourceFiles'].items():assert sha(source/name)==digest,name
for name,digest in m['expectedBefore'].items():
 target=root/name
 assert (sha(target) if target.is_file() else None)==digest,'Production source changed: '+name
with gzip.open(b/'app.gz','rb') as src,(b/'app').open('wb') as dst:shutil.copyfileobj(src,dst)
assert sha(b/'app')==m['appBinary'];(b/'app').chmod(0o755)
compose=['docker','compose','--project-directory',str(root/'castyar')]
def run(args,**kwargs):return subprocess.check_output(args,text=True,**kwargs).strip()
def sql(query):return run(compose+['exec','-T','postgres','sh','-c','exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'],input=query)
def get(path,frontend=False):
 with urllib.request.urlopen(('http://127.0.0.1:13000' if frontend else 'http://127.0.0.1:18080')+path,timeout=30) as response:return response.status,response.read()
def inspect(name):return json.loads(run(['docker','inspect',name]))[0]
def start(service):run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service])
before=b/'production-before';before.mkdir(mode=0o700)
state={'complete':False,'images':{},'sourceFiles':{},'stopped':False}
def save():(b/'release-state.json').write_text(json.dumps(state,indent=2)+'\n')
def counts():
 names=sql("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").splitlines()
 assert all(re.fullmatch('[a-z_][a-z0-9_]*',n) for n in names)
 return {n:int(sql('SELECT count(*) FROM "'+n+'"')) for n in names if n!='goose_db_version'}
identity={n:inspect(n)['Id'] for n in ['castyar-identity-identity-api-1','castyar-identity-identity-web-1','castyar-identity-identity-gateway-1']}
for service,image in [('api','castyar-backend'),('frontend','castyar-frontend')]:
 old=inspect('castyar-'+service+'-1')['Image'];state['images'][image]=old;run(['docker','tag',old,image+':before-public-site-20261123'])
save()
try:
 backend=b/'backend-runtime';backend.mkdir();shutil.copy2(b/'app',backend/'app');shutil.copy2(source/'castyar/backend/migrations/00015_public_site.sql',backend/'00015_public_site.sql')
 (backend/'Dockerfile').write_text('FROM castyar-backend:before-public-site-20261123\nUSER root\nCOPY --chmod=0755 app /usr/local/bin/app\nCOPY 00015_public_site.sql /app/migrations/00015_public_site.sql\nUSER 10001:10001\n')
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-public-site-20261123\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nCOPY --chown=10001:10001 server.js /app/server.js\nCOPY --chown=10001:10001 public/site /app/public/site\nUSER 10001:10001\n')
 for image,directory in [('castyar-backend',backend),('castyar-frontend',runtime)]:run(['docker','build','--network','none','-t',image+':public-site-20261123',str(directory)])
 for name in m['sourceFiles']:
  original=root/name;state['sourceFiles'][name]=original.is_file()
  if original.is_file():
   backup=before/name;backup.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,backup)
 save()
 run(compose+['stop','api']);state['stopped']=True;save()
 with (before/'application.dump').open('wb') as output:subprocess.run(compose+['exec','-T','postgres','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=output,check=True)
 assert (before/'application.dump').stat().st_size>0
 state['countsBefore']=counts();save()
 for name in m['sourceFiles']:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,target)
 for image in state['images']:run(['docker','tag',image+':public-site-20261123',image+':dev'])
 run(compose+['run','--rm','--no-deps','cli','app','migrate','up'])
 state['countsAfterMigration']=counts();assert all(state['countsAfterMigration'].get(n)==v for n,v in state['countsBefore'].items()),'Pre-existing rows changed'
 assert sql('SELECT max(version_id) FROM goose_db_version WHERE is_applied')=='15'
 assert sql("SELECT has_table_privilege('castyar_runtime','site_content','INSERT'),has_table_privilege('castyar_runtime','site_publication','UPDATE')")=='f|t'
 start('api');start('frontend')
 for path in ['/public/config','/public/home','/public/talents','/public/calls','/public/groups','/public/content/articles','/public/content/workshops','/public/stats']:
  status,data=get('/api/v1'+path);assert status==200;json.loads(data)
 status,data=get('/api/v1/auth/config');auth=json.loads(data);assert auth['mode']=='phone' and auth['allowPassword'] is False
 for path in ['/','/talents','/casting','/art-groups','/academy','/magazine','/membership','/about','/login','/dashboard','/projects','/account']:
  status,data=get(path,True);assert status==200,path
 assert {n:inspect(n)['Id'] for n in identity}==identity,'Identity stack was restarted'
 assert sql('SELECT count(*) FROM site_content')=='0','Unexpected seed content'
 for name in ['castyar-api-1','castyar-frontend-1','castyar-postgres-1','castyar-redis-1','castyar-minio-1']:assert inspect(name)['State']['Health']['Status']=='healthy',name
 state.update(complete=True,smsOnly=True,existingRowsPreserved=True,paymentAvailable=False,finished=datetime.datetime.now(datetime.timezone.utc).isoformat());save()
 (b/'verification.json').write_text(json.dumps({k:state[k] for k in ['complete','smsOnly','existingRowsPreserved','paymentAvailable','finished']},indent=2)+'\n')
 print('PASS: public website deployed; data retained; SMS-only login; no fixture content; payments disabled.',flush=True)
except BaseException:
 for image,old in state['images'].items():run(['docker','tag',old,image+':dev'])
 for name,existed in state['sourceFiles'].items():
  if existed:shutil.copy2(before/name,root/name)
  elif (root/name).is_file():(root/name).unlink()
 if state['stopped']:
  for service in ['api','frontend']:start(service)
 state['rolledBack']=True;save();raise
