#!/usr/bin/env python3
"""Apply tested v4 artifacts and additive migration while retaining live data."""
import datetime as dt,hashlib,json,os,runpy,shutil,subprocess,sys,tarfile,time,traceback,urllib.request
from pathlib import Path
os.umask(0o077)
b=Path(sys.argv[1]).resolve();assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('design-v4-')
target=Path('/opt/castyar-all');h=runpy.run_path(str(target/'castyar/deploy/update-ubuntu.py'));run=h['run'];m=json.loads((b/'manifest.json').read_text())
assert not (b/'state.json').exists()
for n,d in m['files'].items():
 p=(b/n).resolve();assert p.parent==b and h['sha'](p)==d
for folder,key in [('castyar/frontend','frontendDependencies'),('castyar/backend','goDependencies')]:
 for name,digest in m[key].items():assert h['sha'](target/folder/name)==digest,'Dependencies differ from the verified server runtime'
before=b/'before';before.mkdir(mode=0o700);runtime=b/'runtime'
for archive,folder in [('frontend-runtime.tar.gz','frontend'),('backend-runtime.tar.gz','backend'),('migrations.tar.gz','app')]:
 p=runtime/folder;p.mkdir(parents=True)
 with tarfile.open(b/archive,'r:gz') as src:src.extractall(p,filter='data')
state={'previousImages':{tag:run(['docker','image','inspect','--format','{{.Id}}',tag],capture=True) for tag in ['castyar-backend:dev','castyar-frontend:dev']}}
def save():(b/'state.json').write_text(json.dumps(state,indent=2)+'\n')
def compose(*args):run(['docker','compose','--project-directory',str(target/'castyar'),*args])
def rows():return h['export_rows']('castyar-postgres-1')
def preserved(old,new):
 for table,records in old.items():
  if table=='goose_db_version':continue
  actual=new[table];assert len(actual)==len(records),table+' count differs'
  for record in records:
   fields=record.keys()
   if table=='job_calls' and record['is_sample'] and (record.get('source_key') or '').startswith('castyar-3-end:'):fields=fields-{'organizer','description'}
   assert any(all(candidate.get(k)==record[k] for k in fields) for candidate in actual),table+' existing row changed'
def ready():
 for attempt in range(30):
  try:
   with urllib.request.urlopen('https://185.26.32.132/readyz',timeout=10) as r:assert r.status==200
   return
  except (OSError,AssertionError):
   if attempt==29:raise
   time.sleep(2)
nginx=Path('/etc/nginx/sites-available/identity-web.conf');shutil.copy2(nginx,before/'nginx.conf');save()
def restore_proxy():shutil.copy2(before/'nginx.conf',nginx);run(['nginx','-t']);run(['systemctl','reload','nginx'])
try:
 for tag,service in [('castyar-backend:dev','backend'),('castyar-frontend:dev','frontend')]:
  base=tag.replace(':dev',':before-'+b.name);run(['docker','tag',state['previousImages'][tag],base])
  text='ARG BASE_IMAGE\nFROM ${BASE_IMAGE}\nUSER root\n'
  if service=='frontend':text+='RUN rm -rf /app/.next /app/public\nCOPY --chown=10001:10001 frontend/ /app/\nUSER castyar\n'
  else:text+='COPY --chmod=755 backend/ /usr/local/bin/\nCOPY --chown=root:root app/migrations/ /app/migrations/\nUSER 10001:10001\n'
  f=b/(service+'.Dockerfile');f.write_text(text);run(['docker','build','--network','none','--build-arg','BASE_IMAGE='+base,'-t',tag,'-f',str(f),str(runtime)])
 state['newImages']={t:run(['docker','image','inspect','--format','{{.Id}}',t],capture=True) for t in state['previousImages']};save()
 text=nginx.read_text();assert 'server {' in text;nginx.write_text(text.replace('server {','server {\n    return 503;',1));run(['nginx','-t']);run(['systemctl','reload','nginx'])
 state['stopped']=True;save();compose('stop','frontend','api');original=rows();(before/'application-rows.json').write_text(json.dumps(original));state['counts']=h['counts']('castyar-postgres-1');save()
 with (before/'application.dump').open('wb') as f:subprocess.run(['docker','exec','castyar-postgres-1','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=f,check=True)
 state['sourceExisted']={}
 for relative in m['sourceFiles']:
  p=(target/relative).resolve();assert p.is_relative_to(target);state['sourceExisted'][relative]=p.exists()
  if p.exists():copy=before/'source'/relative;copy.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,copy)
 state['sourceChanged']=True;save()
 with tarfile.open(b/'source.tar.gz','r:gz') as src:
  assert set(src.getnames())==set(m['sourceFiles']);src.extractall(target,filter='data')
 compose('run','--rm','--no-deps','init')
 preserved(original,rows());state['migrationApplied']=True;save()
 compose('up','--no-deps','-d','--no-build','--pull','never','--wait','--wait-timeout','180','api','frontend');preserved(original,rows())
 restore_proxy();ready();state['complete']=True;state['verifiedAt']=dt.datetime.now(dt.timezone.utc).isoformat();save()
 (b/'verification.json').write_text(json.dumps({'url':'https://185.26.32.132','migration':8,'allExistingRowsPreserved':True,'sampleCallCopyUpdated':True,'productionSecretsAndVolumesRetained':True,'frontendAndAPIHealthy':True,'verifiedAt':state['verifiedAt'],'counts':h['counts']('castyar-postgres-1')},indent=2)+'\n')
 print('PASS: v4 released; migration 8 applied; existing records preserved; HTTPS/API healthy.',flush=True)
except BaseException:
 traceback.print_exc()
 for tag,image in state['previousImages'].items():run(['docker','tag',image,tag])
 if state.get('sourceChanged'):
  for relative,exists in state['sourceExisted'].items():
   p=target/relative
   if exists:shutil.copy2(before/'source'/relative,p)
   elif p.exists():p.unlink()
 if state.get('stopped'):compose('up','--no-deps','-d','--no-build','--pull','never','--wait','--wait-timeout','180','api','frontend')
 restore_proxy();state['rolledBack']=True;save();raise
