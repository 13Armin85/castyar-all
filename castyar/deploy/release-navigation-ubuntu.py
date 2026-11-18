"""Frontend-only navigation correction. Database, backend and plan stay in place."""
import hashlib,json,os,shutil,subprocess,tarfile,time,urllib.request
from pathlib import Path
os.umask(0o077)
bundle=Path('/opt/castyar-transfer/navigation-free-20261116');root=Path('/opt/castyar-all')
manifest=json.loads((bundle/'manifest.json').read_text());sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for n,d in manifest['files'].items():assert sha(bundle/n)==d,n
for n,d in manifest['dependencies'].items():assert sha(root/n)==d,n
name=manifest['sourceFile'];assert name=='castyar/frontend/components/app-shell.tsx';assert sha(root/name)==manifest['before'],'Navigation source changed before release'
statefile=bundle/'navigation-state.json';assert not statefile.exists(),'Inspect previous activation'
source=bundle/'source';runtime=bundle/'runtime';source.mkdir();runtime.mkdir()
for n,dest in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(bundle/n) as archive:archive.extractall(dest,filter='data')
assert sha(source/name)==manifest['after']
def run(args):return subprocess.check_output(args,text=True).strip()
def get(path):
 with urllib.request.urlopen('https://185.26.32.132'+path,timeout=20) as response:assert response.status==200;return response.read()
def ready():
 assert json.loads(get('/readyz'))['status']=='ready'
 for path in ['/','/skills','/groups','/projects','/calls']:get(path)
 config=json.loads(get('/api/v1/auth/config'));assert config['mode']=='phone' and config['allowPassword'] is False
compose=['docker','compose','--project-directory',str(root/'castyar')]
old=run(['docker','inspect','--format','{{.Image}}','castyar-frontend-1']);api=run(['docker','inspect','--format','{{.Id}}','castyar-api-1'])
run(['docker','tag',old,'castyar-frontend:before-navigation-20261116'])
before=bundle/'before-app-shell.tsx';shutil.copy2(root/name,before)
state={'oldImage':old,'complete':False,'apiContainer':api};statefile.write_text(json.dumps(state,indent=2)+'\n')
def start():print(run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','frontend']),flush=True)
try:
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-navigation-20261116\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nUSER 10001:10001\n')
 print(run(['docker','build','--network','none','-t','castyar-frontend:navigation-20261116',str(runtime)]),flush=True)
 assert sha(root/name)==manifest['before']
 shutil.copy2(source/name,root/name);run(['docker','tag','castyar-frontend:navigation-20261116','castyar-frontend:dev']);start();ready()
 assert run(['docker','inspect','--format','{{.Id}}','castyar-api-1'])==api,'Backend changed'
 state.update(complete=True,sourceHash=manifest['after']);statefile.write_text(json.dumps(state,indent=2)+'\n')
 print('PASS: artistic groups moved directly below specialties; HTTPS healthy; backend retained.',flush=True)
except BaseException:
 run(['docker','tag',old,'castyar-frontend:dev']);shutil.copy2(before,root/name);start();state['rolledBack']=True;statefile.write_text(json.dumps(state,indent=2)+'\n');raise
