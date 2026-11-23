"""Update only the tested public UI, retaining the running Go/identity/database services."""
import hashlib,json,os,shutil,subprocess,tarfile,urllib.request
from pathlib import Path
os.umask(0o077)
b=Path('/opt/castyar-transfer/public-site-ui-20261123');root=Path('/opt/castyar-all');m=json.loads((b/'manifest.json').read_text());sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for n,h in m['artifacts'].items():assert sha(b/n)==h,n
assert not (b/'release-state.json').exists(),'Inspect the previous UI activation journal'
for n,h in m['expectedBefore'].items():assert sha(root/n)==h,n
def run(args):return subprocess.check_output(args,text=True).strip()
def inspect(n):return json.loads(run(['docker','inspect',n]))[0]
preserved={n:inspect(n)['Id'] for n in ['castyar-api-1','castyar-postgres-1','castyar-redis-1','castyar-minio-1','castyar-identity-identity-api-1']}
old=inspect('castyar-frontend-1')['Image'];run(['docker','tag',old,'castyar-frontend:before-public-site-ui-20261123'])
source=b/'source';runtime=b/'runtime';source.mkdir();runtime.mkdir();before=b/'before';before.mkdir()
for n,dest in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(b/n) as t:t.extractall(dest,filter='data')
for n,h in m['sourceFiles'].items():
 assert n.startswith('castyar/frontend/') or n=='castyar/scripts/public-site-browser-smoke.cjs',n
 assert sha(source/n)==h,n
 target=before/n;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,target)
state={'complete':False,'oldImage':old};save=lambda:(b/'release-state.json').write_text(json.dumps(state,indent=2)+'\n');save()
compose=['docker','compose','--project-directory',str(root/'castyar')]
try:
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-public-site-ui-20261123\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nCOPY --chown=10001:10001 server.js /app/server.js\nUSER 10001:10001\n')
 run(['docker','build','--network','none','-t','castyar-frontend:public-site-ui-20261123',str(runtime)])
 for n in m['sourceFiles']:shutil.copy2(source/n,root/n)
 run(['docker','tag','castyar-frontend:public-site-ui-20261123','castyar-frontend:dev'])
 run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180','frontend'])
 for path in ['/','/talents','/membership','/dashboard']:
  with urllib.request.urlopen('http://127.0.0.1:13000'+path,timeout=30) as response:assert response.status==200
 assert {n:inspect(n)['Id'] for n in preserved}==preserved
 state.update(complete=True,preservedServices=True);save();print('PASS: UI updated; API, database, identity and data services retained.')
except BaseException:
 run(['docker','tag',old,'castyar-frontend:dev'])
 for n in m['sourceFiles']:shutil.copy2(before/n,root/n)
 run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180','frontend'])
 state['rolledBack']=True;save();raise
