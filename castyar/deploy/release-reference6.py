"""Activate already built/tested Docker images, retaining production data and SMS.

Run on Ubuntu after the isolated integration container exits successfully.
No environment values or credentials are printed or packaged.
"""
import datetime,hashlib,json,os,re,shutil,subprocess,sys,urllib.request
from pathlib import Path
os.umask(0o077)
bundle=Path(sys.argv[1]).resolve()
assert bundle.parent==Path('/opt/castyar-transfer') and bundle.name.startswith('reference6-')
root=Path('/opt/castyar-all');source=bundle/'source'
manifest=json.loads((bundle/'manifest.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for name,digest in manifest['files'].items():assert sha(source/name)==digest,name
for name in ['castyar/frontend/package.json','castyar/frontend/package-lock.json','castyar/backend/go.mod','castyar/backend/go.sum']:
 assert sha(root/name)==manifest['files'][name],f'Production dependency drift: {name}'
assert (bundle/'integration-passed').is_file(),'Isolated integration verification required'
assert not (bundle/'state.json').exists(),'Inspect existing activation before retrying'
compose=['docker','compose','--project-directory',str(root/'castyar')]
def run(args,capture=False):
 p=subprocess.run(args,check=True,text=True,stdout=subprocess.PIPE if capture else None)
 return p.stdout.strip() if capture else None
def get(path):
 with urllib.request.urlopen('https://185.26.32.132'+path,timeout=30) as r:return json.load(r)
def auth_check():
 d=get('/api/v1/auth/config');assert d.get('mode')=='phone' and d.get('allowPassword') is False
auth_check()
before=bundle/'before';before.mkdir(mode=0o700)
state={'images':{},'sourceFiles':{},'dataPolicy':manifest['dataPolicy']}
def save(): (bundle/'state.json').write_text(json.dumps(state,indent=2)+'\n')
def start(service):run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service])
def database_dump():
 with (before/'application.dump').open('wb') as out:
  subprocess.run(compose+['exec','-T','postgres','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=out,check=True)
 assert (before/'application.dump').stat().st_size>0
def sql(statement):
 return subprocess.run(compose+['exec','-T','postgres','sh','-c','exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At'],input=statement,text=True,stdout=subprocess.PIPE,check=True).stdout.strip()
def counts():
 names=sql("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name").splitlines()
 assert all(re.fullmatch(r'[a-z_][a-z0-9_]*',n) for n in names)
 return {name:int(sql('SELECT count(*) FROM "'+name+'"')) for name in names if name!='goose_db_version'}
try:
 for service,image in [('api','castyar-backend'),('frontend','castyar-frontend')]:
  old=run(['docker','inspect','--format','{{.Image}}','castyar-'+service+'-1'],True)
  state['images'][image]=old;run(['docker','tag',old,image+':before-'+bundle.name])
  run(['docker','image','inspect',image+':reference6'],True)
 for name in manifest['deployFiles']:
  original=root/name;state['sourceFiles'][name]=original.is_file()
  if original.is_file():
   target=before/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,target)
 save()
 # Quiesce application writers only; independent identity/SMS and data services stay up.
 run(compose+['stop','api'])
 database_dump();state['databaseBackup']='before/application.dump';save()
 state['tableCountsBefore']=counts();save()
 for image in state['images']:run(['docker','tag',image+':reference6',image+':dev'])
 for name in manifest['deployFiles']:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,target)
 run(compose+['run','--rm','--no-deps','api','app','migrate','up'])
 after=counts();assert all(after.get(name)==count for name,count in state['tableCountsBefore'].items()),'Existing table counts changed during migration'
 state['existingTableCountsRetained']=True;state['tableCountsAfterMigration']=after;save()
 start('api');start('frontend')
 assert get('/readyz')['status']=='ready'
 auth_check()
 plans=get('/api/v1/plans');assert not next(p for p in plans if p['id']=='silver')['canManageProjects'];assert next(p for p in plans if p['id']=='gold')['canManageProjects']
 for path in ['/','/plans','/history','/groups','/skills','/account','/profile','/jobs','/my-jobs','/projects']:
  with urllib.request.urlopen('https://185.26.32.132'+path,timeout=30) as r:assert r.status==200,path
 for service in ['api','frontend','postgres','redis','minio']:
  assert run(['docker','inspect','--format','{{.State.Health.Status}}','castyar-'+service+'-1'],True)=='healthy',service
 state.update(complete=True,finished=datetime.datetime.now(datetime.timezone.utc).isoformat());save()
 print('PASS: Reference 6 active; HTTPS routes and readiness healthy; SMS-only configuration preserved.',flush=True)
except BaseException:
 for image,old in state['images'].items():run(['docker','tag',old,image+':dev'])
 for name,existed in state['sourceFiles'].items():
  if existed:shutil.copy2(before/name,root/name)
  elif (root/name).is_file():(root/name).unlink()
 for service,image in [('api','castyar-backend'),('frontend','castyar-frontend')]:
  if image in state['images']:start(service)
 state['rolledBack']=True;save()
 raise
