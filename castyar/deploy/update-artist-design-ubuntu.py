"""Apply the tested artist UI without changing API, database or identity services."""
import hashlib,json,os,shutil,subprocess,tarfile,urllib.request
from pathlib import Path
os.umask(0o077)
bundle=Path(os.environ.get('CASTYAR_ARTIST_BUNDLE','/opt/castyar-transfer/artist-design-20261124'))
assert bundle.parent==Path('/opt/castyar-transfer') and bundle.name in ['artist-design-20261124','artist-design-20261124-r2']
revision=bundle.name
root=Path('/opt/castyar-all')
manifest=json.loads((bundle/'manifest.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for name,digest in manifest['artifacts'].items():assert sha(bundle/name)==digest,name
assert not (bundle/'release-state.json').exists(),'Inspect the existing activation journal'
for name,digest in manifest['expectedBefore'].items():
 assert (sha(root/name) if (root/name).exists() else None)==digest,name
for name,digest in manifest['dependencies'].items():assert sha(root/name)==digest,name
def run(args):return subprocess.check_output(args,text=True).strip()
def inspect(name):return json.loads(run(['docker','inspect',name]))[0]
names=run(['docker','ps','--format','{{.Names}}']).splitlines()
preserved={name:inspect(name)['Id'] for name in names if name!='castyar-frontend-1'}
old=inspect('castyar-frontend-1')['Image']
run(['docker','tag',old,'castyar-frontend:before-'+revision])
source=bundle/'source';runtime=bundle/'runtime';before=bundle/'before'
for directory in [source,runtime,before]:directory.mkdir()
for name,destination in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(bundle/name) as archive:archive.extractall(destination,filter='data')
for name,digest in manifest['sourceFiles'].items():
 assert name.startswith(('castyar/frontend/','castyar/scripts/')) or name=='castyar/deploy/update-artist-design-ubuntu.py',name
 assert sha(source/name)==digest,name
 if (root/name).exists():
  target=before/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
state={'complete':False,'oldImage':old,'preserved':preserved}
def save():(bundle/'release-state.json').write_text(json.dumps(state,indent=2)+'\n')
save()
compose=['docker','compose','--project-directory',str(root/'castyar')]
def start():run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180','frontend'])
try:
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-'+revision+'\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nCOPY --chown=10001:10001 server.js /app/server.js\nUSER 10001:10001\n')
 print('Building frontend from current runtime',flush=True)
 run(['docker','build','--network','none','-t','castyar-frontend:'+revision,str(runtime)])
 for name in manifest['sourceFiles']:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,target)
 run(['docker','tag','castyar-frontend:'+revision,'castyar-frontend:dev'])
 print('Activating frontend only',flush=True);start()
 for path in ['/readyz','/talents','/talent/mock_artist_1','/talent/mock_artist_25','/dashboard']:
  with urllib.request.urlopen('http://127.0.0.1:13000'+path,timeout=30) as response:assert response.status==200,path
 assert {name:inspect(name)['Id'] for name in preserved}==preserved
 with urllib.request.urlopen('https://185.26.32.132/api/v1/auth/config',timeout=30) as response:auth=json.load(response)
 assert auth['mode']=='phone' and auth['allowPassword'] is False
 state.update(complete=True,preservedServices=True,smsOnly=True);save()
 print('PASS: artist UI deployed; all other services retained; SMS-only login retained',flush=True)
except BaseException:
 run(['docker','tag',old,'castyar-frontend:dev'])
 for name in manifest['sourceFiles']:
  if (before/name).exists():shutil.copy2(before/name,root/name)
  elif (root/name).exists():(root/name).unlink()
 start();state['rolledBack']=True;save();raise
