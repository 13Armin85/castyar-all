"""Activate the empty-site UI and seed-removal migration on existing runtimes."""
import hashlib,json,os,shutil,subprocess,tarfile,urllib.request
from pathlib import Path
os.umask(0o077)
b=Path('/opt/castyar-transfer/raw-site-20261124');root=Path('/opt/castyar-all');revision=b.name
m=json.loads((b/'manifest.json').read_text());sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
assert json.loads((b/'migration-tests-passed.json').read_text())['passed']
assert json.loads((b/'cleanup-complete.json').read_text())['complete']
assert not (b/'release-state.json').exists(),'Inspect the existing activation journal'
for name,digest in m['artifacts'].items():assert sha(b/name)==digest,name
for name,digest in m['expectedBefore'].items():assert (sha(root/name) if (root/name).exists() else None)==digest,name
for name,digest in m['dependencies'].items():assert sha(root/name)==digest,name
source=b/'source';runtime=b/'runtime';before=b/'before';backend=b/'backend'
for p in [source,runtime,before,backend]:p.mkdir()
for name,target in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(b/name) as archive:archive.extractall(target,filter='data')
for name,digest in m['sourceFiles'].items():
 assert name.startswith(('castyar/frontend/','castyar/backend/','castyar/deploy/')),name
 assert sha(source/name)==digest,name
 if (root/name).exists():
  target=before/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
def run(args):return subprocess.check_output(args,text=True).strip()
def inspect(name):return json.loads(run(['docker','inspect',name]))[0]
compose=['docker','compose','--project-directory',str(root/'castyar')]
preserved={name:inspect(name)['Id'] for name in run(['docker','ps','--format','{{.Names}}']).splitlines() if name not in ['castyar-api-1','castyar-frontend-1']}
old={image:inspect(container)['Image'] for image,container in [('castyar-backend','castyar-api-1'),('castyar-frontend','castyar-frontend-1')]}
for image,digest in old.items():run(['docker','tag',digest,image+':before-'+revision])
state={'complete':False,'oldImages':old,'preserved':preserved}
def save():(b/'release-state.json').write_text(json.dumps(state,indent=2)+'\n')
def start(service):run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service])
save()
try:
 migration=source/'castyar/backend/migrations/00016_remove_sample_calls.sql'
 shutil.copy2(migration,backend/migration.name)
 (backend/'Dockerfile').write_text('FROM castyar-backend:before-'+revision+'\nUSER root\nCOPY '+migration.name+' /app/migrations/'+migration.name+'\nUSER 10001:10001\n')
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-'+revision+'\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nCOPY --chown=10001:10001 server.js /app/server.js\nUSER 10001:10001\n')
 for image,directory in [('castyar-backend',backend),('castyar-frontend',runtime)]:
  run(['docker','build','--network','none','-t',image+':'+revision,str(directory)])
 for name in m['sourceFiles']:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,target)
 for image in old:run(['docker','tag',image+':'+revision,image+':dev'])
 run(compose+['run','--rm','--no-deps','-T','--pull','never','init'])
 start('api');start('frontend')
 for path in ['/readyz','/','/talents','/casting','/art-groups','/academy','/magazine','/producers','/membership','/about','/login','/dashboard']:
  with urllib.request.urlopen('http://127.0.0.1:13000'+path,timeout=30) as response:assert response.status==200,path
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/public/home',timeout=30) as response:home=json.load(response)
 assert all(not home[k] for k in ['talents','groups','articles','events','testimonials'])
 # A real account's manually created call remains unless separately approved
 # for deletion. Imported mock records must never return during activation.
 assert all(not str(c['id']).startswith('mock') for c in home['calls'])
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/auth/config',timeout=30) as response:auth=json.load(response)
 assert auth['mode']=='phone' and auth['allowPassword'] is False
 assert {name:inspect(name)['Id'] for name in preserved}==preserved
 state.update(complete=True,emptyPublicSite=all(not home[k] for k in ['talents','calls','groups','articles','events','testimonials']),smsOnly=True,preservedServices=True);save()
 print('PASS: production demo data removed; reference templates, real data and SMS login preserved')
except BaseException:
 for image,digest in old.items():run(['docker','tag',digest,image+':dev'])
 for name in m['sourceFiles']:
  if (before/name).exists():shutil.copy2(before/name,root/name)
  elif (root/name).exists():(root/name).unlink()
 for service in ['api','frontend']:start(service)
 # Data cleanup was separately authorized and verified; a UI rollback must
 # never restore the removed fictional records.
 state['rolledBack']=True;save();raise
