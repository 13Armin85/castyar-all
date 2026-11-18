"""Activate the verified personal and artistic-group ownership release, retaining all production data.

Uses only local images, an additive migration, a pre-migration DB dump and
previous image/source backups. Identity, SMS settings and volumes stay in place.
"""
import datetime,hashlib,json,os,re,shutil,subprocess,tarfile,time,urllib.request
from pathlib import Path
os.umask(0o077)
bundle=Path('/opt/castyar-transfer/project-owners-20261118')
root=Path('/opt/castyar-all')
manifest=json.loads((bundle/'manifest.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
canonical=lambda p:hashlib.sha256(p.read_bytes().replace(b'\r\n',b'\n')).hexdigest()
for name in ['source.tar.gz','runtime.tar.gz','app']:
 assert sha(bundle/name)==manifest['artifacts'][name],name
passed=json.loads((bundle/'unit-passed.json').read_text())
assert passed==manifest['tests'],'Unit test result must match the packaged source and test binary'
assert passed['app']==sha(bundle/'app'),'Application binary differs from tested release'
assert passed['backendSourceHash']==manifest['backendSourceHash'],'Backend source differs from tested release'
assert json.loads((bundle/'integration-passed.json').read_text()) == manifest['testArtifacts'], 'Isolated integration tests must pass for this bundle'
for name,digest in manifest['testArtifacts'].items():
 assert sha(bundle/name)==digest, 'Test artifact changed: '+name
for name,digest in manifest['dependencies'].items():
 assert sha(root/name)==digest,'Dependency drift: '+name
attempt=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S')
if (bundle/'release-state.json').exists():
 previous=json.loads((bundle/'release-state.json').read_text())
 assert previous.get('rolledBack') and not previous.get('writersStopped'),'Prior activation needs operator inspection'
 (bundle/'release-state.json').rename(bundle/('release-state.failed-'+attempt+'.json'))
source=bundle/('source-'+manifest['artifacts']['source.tar.gz'][:12]);runtime=bundle/('runtime-'+manifest['artifacts']['runtime.tar.gz'][:12])
source.mkdir(exist_ok=True);runtime.mkdir(exist_ok=True)
for archive,dest in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(bundle/archive) as tar:tar.extractall(dest,filter='data')
for name,digest in manifest['sourceFiles'].items():
 assert sha(source/name)==digest,name
for name,digest in manifest['expectedBefore'].items():
 assert (root/name).is_file() and canonical(root/name)==digest,'Production source drift: '+name
for name in manifest['newFiles']:
 assert not (root/name).exists(),'Unexpected existing file: '+name
compose=['docker','compose','--project-directory',str(root/'castyar')]
def run(args,capture=False):
 p=subprocess.run(args,check=True,text=True,stdout=subprocess.PIPE if capture else None)
 return p.stdout.strip() if capture else ''
def get(path):
 with urllib.request.urlopen('https://185.26.32.132'+path,timeout=30) as response:return json.load(response)
def start(service):run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service])
def sql(statement):
 return subprocess.run(compose+['exec','-T','postgres','sh','-c','exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'],input=statement,text=True,stdout=subprocess.PIPE,check=True).stdout.strip()
def counts():
 tables=sql("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name").splitlines()
 assert all(re.fullmatch('[a-z_][a-z0-9_]*',name) for name in tables)
 return {name:int(sql('SELECT count(*) FROM "'+name+'"')) for name in tables if name!='goose_db_version'}
assert get('/readyz')['status']=='ready'
auth=get('/api/v1/auth/config');assert auth['mode']=='phone' and auth['allowPassword'] is False
before=bundle/('before-'+attempt);before.mkdir(mode=0o700)
state={'images':{},'sourceFiles':{},'complete':False,'dataPolicy':manifest['dataPolicy']}
def save():(bundle/'release-state.json').write_text(json.dumps(state,indent=2)+'\n')
def readiness():
 for attempt in range(30):
  try:
   assert get('/readyz')['status']=='ready'
   auth=get('/api/v1/auth/config');assert auth['mode']=='phone' and auth['allowPassword'] is False
   for path in ['/projects','/projects/new','/calls','/calls/new','/notifications','/account','/jobs','/my-jobs']:
    with urllib.request.urlopen('https://185.26.32.132'+path,timeout=20) as response:assert response.status==200
   return
  except (OSError,AssertionError):
   if attempt==29:raise
   time.sleep(2)
try:
 for service,image in [('api','castyar-backend'),('frontend','castyar-frontend')]:
  old=run(['docker','inspect','--format','{{.Image}}','castyar-'+service+'-1'],True)
  state['images'][image]=old
  run(['docker','tag',old,image+':before-project-owners-20261118'])
 save()
 # Build candidate images from the installed runtime without registry access.
 backend=bundle/('backend-runtime-'+attempt);backend.mkdir()
 shutil.copy2(bundle/'app',backend/'app');os.chmod(backend/'app',0o755)
 shutil.copytree(source/'castyar/backend/migrations',backend/'migrations')
 (backend/'Dockerfile').write_text('FROM castyar-backend:before-project-owners-20261118\nUSER root\nCOPY --chmod=0755 app /usr/local/bin/app\nCOPY migrations /app/migrations\nUSER 10001:10001\n')
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-project-owners-20261118\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nUSER 10001:10001\n')
 run(['docker','build','--network','none','-t','castyar-backend:project-owners-20261118',str(backend)])
 run(['docker','build','--network','none','-t','castyar-frontend:project-owners-20261118',str(runtime)])
 for name in manifest['sourceFiles']:
  original=root/name;state['sourceFiles'][name]=original.is_file()
  if original.is_file():
   backup=before/name;backup.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,backup)
 save()
 run(compose+['stop','api'])
 state['writersStopped']=True;save()
 with (before/'application.dump').open('wb') as output:
  subprocess.run(compose+['exec','-T','postgres','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=output,check=True)
 assert (before/'application.dump').stat().st_size>0
 state['countsBefore']=counts();save()
 for image in state['images']:run(['docker','tag',image+':project-owners-20261118',image+':dev'])
 for name in manifest['sourceFiles']:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,target)
 run(compose+['run','--rm','--no-deps','api','app','migrate','up'])
 state['countsAfter']=counts()
 assert all(state['countsAfter'].get(name)==count for name,count in state['countsBefore'].items()),'Pre-existing rows changed during additive migration'
 assert sql('SELECT max(version_id) FROM goose_db_version WHERE is_applied')=='14'
 save();start('api');start('frontend');readiness()
 for service in ['api','frontend','postgres','redis','minio']:
  assert run(['docker','inspect','--format','{{.State.Health.Status}}','castyar-'+service+'-1'],True)=='healthy',service
 state.update(complete=True,finished=datetime.datetime.now(datetime.timezone.utc).isoformat(),url='https://185.26.32.132',existingRowsPreserved=True,smsSettingsPreserved=True)
 save()
 (bundle/'verification.json').write_text(json.dumps({key:state[key] for key in ['complete','finished','url','existingRowsPreserved','smsSettingsPreserved','countsBefore','countsAfter']},indent=2)+'\n')
 print('PASS: personal and artistic-group ownership deployed; HTTPS healthy; existing data and SMS configuration retained.',flush=True)
except BaseException:
 for image,old in state['images'].items():run(['docker','tag',old,image+':dev'])
 for name,existed in state['sourceFiles'].items():
  if existed:shutil.copy2(before/name,root/name)
  elif (root/name).is_file():(root/name).unlink()
 if state.get('writersStopped'):
  for service in ['api','frontend']:start(service)
 state['rolledBack']=True;save()
 raise
