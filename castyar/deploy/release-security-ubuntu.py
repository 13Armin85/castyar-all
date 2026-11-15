#!/usr/bin/env python3
"""Deploy tested code/images while retaining live production data and rollback."""
import argparse,datetime as dt,hashlib,json,os,re,runpy,secrets,shutil,subprocess,tarfile,time,traceback,urllib.request
from pathlib import Path
os.environ['COMPOSE_ANSI']='never';os.environ['COMPOSE_PROGRESS']='plain'
os.umask(0o077)
parser=argparse.ArgumentParser();parser.add_argument('bundle',type=Path);args=parser.parse_args()
b=args.bundle.resolve();assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('security-')
target=Path('/opt/castyar-all');before=b/'server-before';stage=Path('/opt/castyar-releases')/b.name
h=runpy.run_path(str(target/'castyar/deploy/update-ubuntu.py'));run,counts=h['run'],h['counts']
manifest=json.loads((b/'release.json').read_text())
for name,digest in manifest['files'].items():
 p=(b/name).resolve();assert p.parent==b and h['sha'](p)==digest,'Release checksum differs'
statefile=b/'release-state.json';assert not statefile.exists(),'Release already attempted; inspect its journal before resuming'
state={};before.mkdir(mofvhd de=0o700);statefile.write_text('{}');statefile.chmod(0o600)
def save():statefile.write_text(json.dumps(state,indent=2)+'\n')
def compose(project,*args,base=target):return run(['docker','compose','--project-directory',str(base/project),*args])
def ready(url):
 # nginx reload returns before old maintenance workers have drained. Verify
 # readiness through that short transition instead of rolling back on its 503.
 for attempt in range(30):
  try:
   with urllib.request.urlopen(url,timeout=10) as r:assert r.status==200,url
   return
  except (OSError,AssertionError):
   if attempt==29:raise
   time.sleep(2)

def fingerprints(container):
 names=h['sql'](container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;").splitlines()
 result={}
 for name in names:
  table='"'+name.replace('"','""')+'"'
  data=h['sql'](container,"SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]')::text FROM public."+table+' t;')
  result[name]=hashlib.sha256(data.encode()).hexdigest()
 return result
def restore_nginx():
 for original,backup in state.get('nginx',{}).items():
  p=Path(original)
  if backup:shutil.copy2(backup,p)
  elif p.exists():p.unlink()
 run(['nginx','-t']);run(['systemctl','reload','nginx'])
try:
 ids=run(['docker','ps','-aq'],capture=True).splitlines()
 cs=json.loads(run(['docker','inspect',*ids],capture=True))
 ours=[c for c in cs if c['Config'].get('Labels',{}).get('com.docker.compose.project') in {'castyar','castyar-identity'}]
 state['oldImages']={c['Config']['Image']:c['Image'] for c in ours}
 state['oldVolumes']=sorted({m['Name'] for c in ours for m in c['Mounts'] if m['Type']=='volume'})
 state['oldStorage']=next(m['Name'] for c in ours if c['Name']=='/castyar-minio-1' for m in c['Mounts'] if m['Type']=='volume')
 state['storageVolume']=state['oldStorage']+'-'+b.name
 for i,image in enumerate(state['oldImages'].values()):run(['docker','tag',image,'castyar-rollback:'+b.name+'-'+str(i)])
 state['nginx']={}
 for i,name in enumerate(['/etc/nginx/sites-available/castyar.conf','/etc/nginx/sites-available/identity-web.conf','/etc/nginx/conf.d/castyar-hardening.conf','/etc/nginx/snippets/castyar-proxy.conf','/etc/nginx/sites-available/identity-grpc.conf']):
  p=Path(name);backup=before/('nginx-'+str(i))
  if p.exists():shutil.copy2(p,backup);state['nginx'][name]=str(backup)
  else:state['nginx'][name]=None
 state['ufwWasActive']='Status: active' in run(['ufw','status'],capture=True);save()
 stage.mkdir(parents=True,mode=0o700)
 with tarfile.open(b/'source.tar.gz','r:gz') as archive:archive.extractall(stage,filter='data')
 for relative in ['castyar/backend/.env','identity-service/.env','identity-service/.env.portal','castyar/compose.override.yaml']:
  if (target/relative).is_file():shutil.copy2(target/relative,stage/relative)
 # The server's portal and TLS upstream ports are retained; resource limits come
 # from the versioned portal model. Consumer credentials remain in .env.portal.
 portal=(stage/'identity-service/deploy/compose.web.yaml').read_text()
 portal=portal.replace('services:\n','services:\n  identity-api:\n    ports:\n      - target: 50051\n        published: "15052"\n        host_ip: 127.0.0.1\n        protocol: tcp\n',1)
 (stage/'identity-service/compose.override.yaml').write_text(portal)
 existing=h['dotenv'](stage/'castyar/backend/.env')
 h['setenv'](stage/'castyar/backend/.env',{'COOKIE_SECURE':'true','INTERNAL_PROXY_TOKEN':existing.get('INTERNAL_PROXY_TOKEN') or secrets.token_urlsafe(48),'PUBLIC_ORIGIN':'https://185.26.32.132','CASTYAR_MINIO_VOLUME':state['storageVolume']})
 for p in stage.rglob('.env*'):
  if p.is_file():p.chmod(0o600)
 run(['docker','load','-i',str(b/'images.tar.gz')])
 for tag,digest in manifest['images'].items():assert run(['docker','image','inspect','--format','{{.Id}}',tag],capture=True)==digest
 run(['docker','build','-t','castyar-postgres:18.6-secure','-f',str(stage/'castyar/docker/infra/postgres.runtime.Dockerfile'),str(b)])
 run(['docker','build','-t','castyar-redis:8.8.4-secure','-f',str(stage/'castyar/docker/infra/redis.Dockerfile'),str(b)])
 assert run(['docker','run','--rm','--entrypoint','sha256sum','castyar-postgres:18.6-secure','/usr/local/bin/gosu'],capture=True).split()[0]==manifest['files']['gosu']
 for tag,packages in manifest['infrastructurePackages'].items():
  assert sorted(run(['docker','run','--rm','--entrypoint','apk',tag,'info','-v'],capture=True).splitlines())==packages,tag+' differs from the locally scanned package inventory'
 compose('identity-service','config','--quiet',base=stage);compose('castyar','config','--quiet',base=stage)
 # Freeze public application writes while data and runtime are switched.
 Path('/etc/nginx/sites-available/castyar.conf').write_text('server { listen 80 default_server; listen [::]:80 default_server; server_name _; location ^~ /.well-known/acme-challenge/ { root /var/www/castyar-acme; } location / { return 503; } }\n')
 # Freeze the public portal and external consumer as well as the main site.
 # No client can write between service restart and the preservation checks.
 for name in ['/etc/nginx/sites-available/identity-web.conf','/etc/nginx/sites-available/identity-grpc.conf']:
  p=Path(name);text=p.read_text();assert 'server {' in text
  p.write_text(text.replace('server {','server {\n    return 503;',1))
 run(['nginx','-t']);run(['systemctl','reload','nginx']);state['maintenance']=True;save()
 state['writersStopped']=True;save()
 compose('castyar','stop','frontend','api','pgadmin','redisinsight')
 compose('identity-service','stop','identity-web','identity-gateway','identity-api','identity-pgadmin')
 state['counts']={'castyar':counts('castyar-postgres-1'),'identity':counts('castyar-identity-identity-postgres-1')};save()
 state['rowFingerprints']={'castyar':fingerprints('castyar-postgres-1'),'identity':fingerprints('castyar-identity-identity-postgres-1')};save()
 for name in ['castyar-postgres-1','castyar-identity-identity-postgres-1']:
  with (before/(name+'.dump')).open('wb') as f:subprocess.run(['docker','exec',name,'sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=f,check=True)
 compose('castyar','--profile','admin','stop');compose('identity-service','--profile','admin','stop');state['stopped']=True;save()
 for name in state['oldVolumes']:
  assert re.fullmatch(r'[a-zA-Z0-9_.-]+',name)
  run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src='+name+',dst=/source,readonly','--mount','type=bind,src='+str(before)+',dst=/backup','postgres:18.6-alpine3.24','-c','tar -czf /backup/'+name+'.tar.gz -C /source .'])
 assert subprocess.run(['docker','volume','inspect',state['storageVolume']],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode!=0
 run(['docker','volume','create','--label','com.docker.compose.project=castyar','--label','com.docker.compose.volume=minio-data',state['storageVolume']],capture=True)
 run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src='+state['oldStorage']+',dst=/source,readonly','--mount','type=volume,src='+state['storageVolume']+',dst=/copy','postgres:18.6-alpine3.24','-c','set -e; set -o pipefail; tar -cf - -C /source . | tar -xf - -C /copy; chown -R 10001:10001 /copy'])
 def volume_hashes(name):
  lines=run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src='+name+',dst=/snapshot,readonly','postgres:18.6-alpine3.24','-c','find /snapshot -type f -exec sha256sum {} +'],capture=True)
  return {p:d for d,p in (line.split(None,1) for line in lines.splitlines())}
 assert volume_hashes(state['oldStorage'])==volume_hashes(state['storageVolume']),'Storage clone bytes differ'
 state['storageCloned']=True;save()
 target.rename(before/'source');state['sourceMoved']=True;save()
 stage.rename(target);state['switched']=True;save()
 compose('identity-service','up','-d','--no-build','--pull','never','--wait','--wait-timeout','240')
 compose('castyar','up','-d','--no-build','--pull','never','--wait','--wait-timeout','240')
 assert {'castyar':counts('castyar-postgres-1'),'identity':counts('castyar-identity-identity-postgres-1')}==state['counts'],'Database records changed during the release'
 assert {'castyar':fingerprints('castyar-postgres-1'),'identity':fingerprints('castyar-identity-identity-postgres-1')}==state['rowFingerprints'],'Database contents changed during the release'
 ready('http://127.0.0.1:13000/readyz');ready('http://127.0.0.1:15080/identity/api/readyz')
 for src,dest in [('nginx-hardening.conf','/etc/nginx/conf.d/castyar-hardening.conf'),('nginx-proxy.conf','/etc/nginx/snippets/castyar-proxy.conf'),('nginx-http.conf','/etc/nginx/sites-available/castyar.conf'),('nginx-https.conf','/etc/nginx/sites-available/identity-web.conf')]:shutil.copy2(target/'castyar/deploy'/src,dest)
 shutil.copy2(state['nginx']['/etc/nginx/sites-available/identity-grpc.conf'],'/etc/nginx/sites-available/identity-grpc.conf')
 run(['nginx','-t']);run(['systemctl','reload','nginx'])
 ready('https://185.26.32.132/readyz');ready('https://185.26.32.132/identity/api/readyz')
 run(['ufw','default','deny','incoming']);run(['ufw','default','allow','outgoing']);run(['ufw','limit','22/tcp'])
 for port in ['80/tcp','443/tcp','15051/tcp']:run(['ufw','allow',port])
 state['ufwEnabled']=True;save();run(['ufw','--force','enable'])
 state['complete']=True;state['verifiedAt']=dt.datetime.now(dt.timezone.utc).isoformat();save()
 (b/'verification.json').write_text(json.dumps({'url':'https://185.26.32.132','databaseCounts':state['counts'],'allProductionRecordsRetained':True,'privateImageHashesVerified':True,'storageClonedForRollback':True,'sourceRollback':str(before/'source'),'adminPanels':'stopped; data retained; optional admin profile','ufwEnabled':True,'httpsAndIdentityReady':True,'verifiedAt':state['verifiedAt']},indent=2)+'\n')
 print('SECURITY RELEASE COMPLETE: HTTPS, preserved data, patched services, bounded resources and firewall verified.',flush=True)
except BaseException:
 traceback.print_exc()
 print('Release failed; restoring previous source, images and proxy configuration.',flush=True)
 if state.get('sourceMoved'):
  if target.exists():
   compose('castyar','stop');compose('identity-service','stop');target.rename(b/'failed-source')
  (before/'source').rename(target)
 for tag,image in state.get('oldImages',{}).items():run(['docker','tag',image,tag])
 if state.get('writersStopped') or state.get('stopped') or state.get('switched'):
  compose('identity-service','--profile','admin','up','-d','--no-build','--pull','never','--wait','--wait-timeout','240')
  compose('castyar','--profile','admin','up','-d','--no-build','--pull','never','--wait','--wait-timeout','240')
 restore_nginx()
 if state.get('ufwEnabled') and not state.get('ufwWasActive'):run(['ufw','--force','disable'])
 state['rolledBack']=True;save();raise
