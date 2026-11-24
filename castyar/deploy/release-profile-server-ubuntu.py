"""Deploy the complete server-controlled artist profile, retaining all existing data and SMS configuration."""
import gzip,hashlib,json,os,shutil,subprocess,tarfile,urllib.request
from pathlib import Path
os.umask(0o077)
b=Path(os.environ.get('CASTYAR_PARITY_BUNDLE','/opt/castyar-transfer/profile-server-20261124-r2'));root=Path('/opt/castyar-all');m=json.loads((b/'manifest.json').read_text());sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for n,h in m['artifacts'].items():assert sha(b/n)==h,n
assert json.loads((b/'public-site-tests-passed.json').read_text())['binary']==m['testBinary']
assert not (b/'state.json').exists(),'Inspect the existing activation journal'
for n,h in m['expectedBefore'].items():assert (sha(root/n) if (root/n).is_file() else None)==h,'Source drift: '+n
source=b/'source';runtime=b/'runtime';source.mkdir();runtime.mkdir()
for n,dest in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(b/n) as t:t.extractall(dest,filter='data')
for n,h in m['sourceFiles'].items():
 if h is None:assert n in ['castyar/frontend/lib/reference-portfolio.ts','castyar/frontend/lib/reference-groups.ts'],n
 else:assert sha(source/n)==h,n
with gzip.open(b/'app.gz','rb') as src,(b/'app').open('wb') as dst:shutil.copyfileobj(src,dst)
assert sha(b/'app')==m['appBinary'];(b/'app').chmod(0o755)
def run(args,**kw):return subprocess.check_output(args,text=True,**kw).strip()
def inspect(n):return json.loads(run(['docker','inspect',n]))[0]
compose=['docker','compose','--project-directory',str(root/'castyar')]
def start(s):run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',s])
before=b/'before';before.mkdir();state={'complete':False,'images':{},'source':{}}
def save():(b/'state.json').write_text(json.dumps(state,indent=2)+'\n')
preserved={n:inspect(n)['Id'] for n in run(['docker','ps','--format','{{.Names}}']).splitlines() if n not in ['castyar-api-1','castyar-frontend-1']}
for service,image in [('api','castyar-backend'),('frontend','castyar-frontend')]:
 old=inspect('castyar-'+service+'-1')['Image'];state['images'][image]=old;run(['docker','tag',old,image+':before-profile-server-20261124-r2'])
save()
try:
 backend=b/'backend';backend.mkdir();shutil.copy2(b/'app',backend/'app')
 (backend/'Dockerfile').write_text('FROM castyar-backend:before-profile-server-20261124-r2\nUSER root\nCOPY --chmod=0755 app /usr/local/bin/app\nUSER 10001:10001\n')
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-profile-server-20261124-r2\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nCOPY --chown=10001:10001 server.js /app/server.js\nUSER 10001:10001\n')
 for image,directory in [('castyar-backend',backend),('castyar-frontend',runtime)]:run(['docker','build','--network','none','-t',image+':profile-server-20261124-r2',str(directory)])
 with (before/'application.dump').open('wb') as out:subprocess.run(compose+['exec','-T','postgres','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=out,check=True)
 for n in m['sourceFiles']:
  target=root/n;state['source'][n]=target.is_file()
  if target.is_file():backup=before/n;backup.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(target,backup)
 save()
 for n,h in m['sourceFiles'].items():
  target=root/n
  if h is None:
   if target.is_file():target.unlink()
  else:target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/n,target)
 for image in state['images']:run(['docker','tag',image+':profile-server-20261124-r2',image+':dev'])
 run(['python3',str(root/'castyar/deploy/import-profile-presentation-ubuntu.py')],env=dict(os.environ,CASTYAR_PROFILE_PRESENTATION=str(b/'presentation.json')))
 start('api')
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/public/talents/farhad-amini?group=acting',timeout=30) as response:profile=json.load(response)['profile']
 assert len(profile['galleries'])==3 and len(profile['specifications'])==8 and len(profile['memberOf'])==2 and len(profile['credits'])==4 and len(profile['awards'])==2,'Complete profile preflight failed'
 start('frontend')
 for path in ['/','/talents','/talent/mock_artist_1','/talent/farhad-amini','/art-group/shahnameh','/casting','/art-group/ayeneh','/academy','/magazine','/membership','/about','/login','/dashboard']:
  with urllib.request.urlopen('http://127.0.0.1:13000'+path,timeout=30) as r:assert r.status==200,path
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/auth/config') as r:auth=json.load(r);assert auth['mode']=='phone' and auth['allowPassword'] is False
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/public/talents/mock_artist_1') as r:talent=json.load(r);assert talent['gallery'] and talent['profile']['specifications'] and talent['profile']['galleries'] and talent['profile']['similar']
 assert {n:inspect(n)['Id'] for n in preserved}==preserved
 state.update(complete=True,smsOnly=True,dataServicesPreserved=True);save();print('PASS: reference parity release healthy; SMS and data services preserved')
except BaseException:
 for image,old in state['images'].items():run(['docker','tag',old,image+':dev'])
 for n,existed in state['source'].items():
  if existed:shutil.copy2(before/n,root/n)
  elif (root/n).is_file():(root/n).unlink()
 for service in ['api','frontend']:start(service)
 state['rolledBack']=True;save();raise
