"""Deploy and apply the reviewed real-user workbook on the authorized Docker host."""
import gzip,hashlib,importlib.util,json,os,shutil,subprocess,tarfile,urllib.request
from pathlib import Path
os.umask(0o077)
b=Path('/opt/castyar-transfer/user-import-20261126');root=Path('/opt/castyar-all');revision=b.name
m=json.loads((b/'manifest.json').read_text());sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
tests=json.loads((b/'import-tests-passed.json').read_text())
assert tests['passed'] and tests['sourceCellsVerified'] and tests['sourceRecords']==2966
assert tests['payloadSha256']==m['payload'] and tests['testBinary']==m['testBinary'],'Tested artifacts changed'
assert not (b/'release-state.json').exists(),'Review the existing activation journal'
for name,digest in m['artifacts'].items():assert sha(b/name)==digest,name
assert sha(b/'profiles-private.json')==m['payload']
for name,digest in m['expectedBefore'].items():assert (sha(root/name) if (root/name).exists() else None)==digest,name
for name,digest in m['dependencies'].items():assert sha(root/name)==digest,name
source=b/'source';runtime=b/'runtime';before=b/'before';backend=b/'backend'
for p in [source,runtime,before,backend]:p.mkdir()
for name,target in [('source.tar.gz',source),('runtime.tar.gz',runtime)]:
 with tarfile.open(b/name) as archive:archive.extractall(target,filter='data')
for name,digest in m['sourceFiles'].items():
 assert name.startswith(('castyar/backend/','castyar/frontend/','castyar/scripts/','castyar/deploy/')),name
 assert sha(source/name)==digest,name
 if (root/name).exists():
  target=before/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/name,target)
with gzip.open(b/'app.gz','rb') as stream:(backend/'app').write_bytes(stream.read())
assert sha(backend/'app')==m['appBinary'];(backend/'app').chmod(0o755)
def run(args,**kwargs):return subprocess.check_output(args,text=True,**kwargs).strip()
def inspect(name):return json.loads(run(['docker','inspect',name]))[0]
compose=['docker','compose','--project-directory',str(root/'castyar')]
preserved={name:inspect(name)['Id'] for name in run(['docker','ps','--format','{{.Names}}']).splitlines() if name not in ['castyar-api-1','castyar-frontend-1']}
images={image:inspect(container)['Image'] for image,container in [('castyar-backend','castyar-api-1'),('castyar-frontend','castyar-frontend-1')]}
state={'complete':False,'oldImages':images,'preserved':preserved,'sourceOverlaid':False,'apiStopped':False,'dataImported':False,'storageCleared':False}
def save():(b/'release-state.json').write_text(json.dumps(state,indent=2)+'\n')
def start(service):run(compose+['up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service])
for image,digest in images.items():run(['docker','tag',digest,image+':before-'+revision])
save()
objects=[];storage_client=None;bucket=None
try:
 migration='00017_imported_user_profiles.sql';shutil.copy2(source/('castyar/backend/migrations/'+migration),backend/migration)
 (backend/'Dockerfile').write_text('FROM castyar-backend:before-'+revision+'\nUSER root\nCOPY --chmod=0755 app /usr/local/bin/app\nCOPY '+migration+' /app/migrations/'+migration+'\nUSER 10001:10001\n')
 (runtime/'Dockerfile').write_text('FROM castyar-frontend:before-'+revision+'\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nCOPY --chown=10001:10001 server.js /app/server.js\nUSER 10001:10001\n')
 for image,directory in [('castyar-backend',backend),('castyar-frontend',runtime)]:run(['docker','build','--network','none','-t',image+':'+revision,str(directory)])
 for name in m['sourceFiles']:
  target=root/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source/name,target)
 state['sourceOverlaid']=True;save()
 for image in images:run(['docker','tag',image+':'+revision,image+':dev'])
 run(compose+['run','--rm','--no-deps','-T','--pull','never','init'])
 run(compose+['stop','-t','30','api']);state['apiStopped']=True;save()
 print('API paused for the checked content replacement; identity services remain running',flush=True)
 run(['python3',str(b/'import.py'),'--plan']);print(run(['python3',str(b/'import.py'),'--check']),flush=True)
 # Retain account avatars; remove only other content in this app's own bucket.
 spec=importlib.util.spec_from_file_location('storage_helper',root/'castyar/deploy/cleanup-demo-data-ubuntu.py');helper=importlib.util.module_from_spec(spec);spec.loader.exec_module(helper)
 storage_client,bucket=helper.storage();assert storage_client.get_bucket_versioning(Bucket=bucket).get('Status')!='Enabled','Versioned storage needs a version-aware backup first'
 avatar_keys=set(helper.sql("SELECT m.object_key FROM media m JOIN central_profile_avatars av ON av.media_id=m.id").splitlines())
 storage_backup=before/'storage';storage_backup.mkdir()
 for page in storage_client.get_paginator('list_objects_v2').paginate(Bucket=bucket):
  for obj in page.get('Contents',[]):
   if obj['Key'] in avatar_keys:continue
   filename=hashlib.sha256(obj['Key'].encode()).hexdigest();target=storage_backup/filename
   with storage_client.get_object(Bucket=bucket,Key=obj['Key'])['Body'] as stream:target.write_bytes(stream.read())
   objects.append({'key':obj['Key'],'file':filename,'sha256':sha(target),'size':obj['Size']})
 (before/'storage-manifest.json').write_text(json.dumps(objects,indent=2)+'\n')
 print(run(['python3',str(b/'import.py'),'--apply']),flush=True);state['dataImported']=True;save()
 for obj in objects:storage_client.delete_object(Bucket=bucket,Key=obj['key'])
 remaining={obj['Key'] for page in storage_client.get_paginator('list_objects_v2').paginate(Bucket=bucket) for obj in page.get('Contents',[])}
 assert remaining<=avatar_keys,'Old content objects remain'
 state['storageCleared']=True;state['removedContentObjects']=len(objects);save()
 start('api');state['apiStopped']=False;save();start('frontend')
 for path in ['/readyz','/','/talents','/casting','/art-groups','/academy','/magazine','/membership','/about','/login','/dashboard']:
  with urllib.request.urlopen('http://127.0.0.1:13000'+path,timeout=45) as response:assert response.status==200,path
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/public/talents?limit=1',timeout=30) as response:directory=json.load(response)
 assert directory['total']==2921 and len(directory['items'])==1
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/public/home',timeout=30) as response:home=json.load(response)
 assert home['stats']['talents']==2921 and not home['calls'] and not home['groups'] and not home['articles'] and not home['events'] and not home['testimonials']
 with urllib.request.urlopen('http://127.0.0.1:18080/api/v1/auth/config',timeout=30) as response:auth=json.load(response)
 assert auth['mode']=='phone' and auth['allowPassword'] is False
 assert {name:inspect(name)['Id'] for name in preserved}==preserved
 state.update(complete=True,sourceRecords=2966,publicProfiles=2921,privateProfiles=45,originalUsersPreserved=True,smsOnly=True);save()
 print('PASS: all 2966 actual source records imported; 2921 approved profiles public; 45 unapproved profiles private; original users and SMS-only login preserved')
except BaseException:
 if state['dataImported']:
  run(compose+['stop','-t','30','api'])
  with (b/'application-before-user-import.dump').open('rb') as stream:subprocess.run(['docker','exec','-i','castyar-postgres-1','sh','-c','exec pg_restore --clean --if-exists --no-owner --exit-on-error -U "$POSTGRES_USER" -d "$POSTGRES_DB"'],stdin=stream,check=True)
  for obj in objects:
   target=before/'storage'/obj['file'];assert sha(target)==obj['sha256'];storage_client.put_object(Bucket=bucket,Key=obj['key'],Body=target.read_bytes())
 for image,digest in images.items():run(['docker','tag',digest,image+':dev'])
 if state['sourceOverlaid']:
  for name in m['sourceFiles']:
   if (before/name).exists():shutil.copy2(before/name,root/name)
   elif (root/name).exists():(root/name).unlink()
 for service in ['api','frontend']:start(service)
 state['rolledBack']=True;save();raise
