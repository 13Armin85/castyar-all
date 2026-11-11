#!/usr/bin/env python3
"""Stage/cut over a verified central-auth bundle on the existing Castyar host.

Credentials must already be installed privately in backend/.env. No secrets
are accepted on the command line or printed. Existing databases are retained.
"""
import argparse,datetime as dt,hashlib,json,os,shutil,subprocess,tarfile,urllib.request
from pathlib import Path

def main():
 p=argparse.ArgumentParser();p.add_argument('bundle',type=Path);p.add_argument('action',choices=['stage','activate','rollback']);args=p.parse_args()
 os.umask(0o077);b=args.bundle.resolve();root=Path('/opt/castyar-all')
 assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('central-auth-')
 statefile=b/'state.json';state=json.loads(statefile.read_text()) if statefile.exists() else {}
 def save():statefile.write_text(json.dumps(state,indent=2)+'\n')
 def run(cmd):
  r=subprocess.run(cmd,capture_output=True,text=True)
  if r.returncode:raise RuntimeError('Deployment command failed: '+cmd[0]+'; raw output withheld to protect environment secrets')
  return r.stdout.strip()
 def compose(*cmd):return run(['docker','compose','--project-directory',str(root/'castyar'),*cmd])
 def config(url):
  with urllib.request.urlopen(url,timeout=15) as response:return json.load(response)
 if args.action=='stage':
  assert not state,'Bundle was already staged'
  m=json.loads((b/'manifest.json').read_text())
  for name,digest in m['files'].items():assert hashlib.sha256((b/name).read_bytes()).hexdigest()==digest
  before=b/'before';before.mkdir(mode=0o700,exist_ok=True)
  # This original environment backup is captured before secret installation.
  assert (before/'backend.env.original').is_file(),'Upload original environment backup first'
  state['oldImages']={tag:run(['docker','image','inspect','--format','{{.Id}}',tag]) for tag in ['castyar-backend:dev','castyar-frontend:dev']}
  state['sourceFiles']={};state['started']=dt.datetime.now(dt.timezone.utc).isoformat();save()
  for relative in m['sourceFiles']:
   src=root/relative;state['sourceFiles'][relative]=src.is_file()
   if src.is_file():dest=before/'source'/relative;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(src,dest)
  save()
  with (before/'application.dump').open('wb') as out:
   subprocess.run(['docker','exec','castyar-postgres-1','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=out,check=True)
  runtime=b/'runtime';runtime.mkdir()
  with tarfile.open(b/'runtime.tar.gz','r:gz') as archive:archive.extractall(runtime,filter='data')
  for tag,folder in [('castyar-backend:dev','backend'),('castyar-frontend:dev','frontend')]:
   base=tag.replace(':dev',':before-'+b.name);run(['docker','tag',state['oldImages'][tag],base])
   recipe='ARG BASE_IMAGE\nFROM ${BASE_IMAGE}\nUSER root\n'
   if folder=='backend':recipe+='COPY --chmod=755 app /usr/local/bin/app\nCOPY migrations/ /app/migrations/\nUSER 10001:10001\n'
   else:recipe+='RUN rm -rf /app/.next /app/public\nCOPY --chown=10001:10001 . /app/\nUSER castyar\n'
   dockerfile=b/(folder+'.Dockerfile');dockerfile.write_text(recipe)
   run(['docker','build','--network','none','--build-arg','BASE_IMAGE='+base,'-t',tag,'-f',str(dockerfile),str(runtime/folder)])
  state['imagesBuilt']=True;save()
  with tarfile.open(b/'source.tar.gz','r:gz') as archive:
   assert set(archive.getnames())==set(m['sourceFiles']);archive.extractall(root,filter='data')
  compose('config','--quiet')
  compose('run','--rm','--no-deps','-T','--entrypoint','app','api','migrate','up')
  state['migrationApplied']=True;save()
  compose('run','-d','--no-deps','--name','castyar-central-auth-stage','-p','127.0.0.1:18081:8080','api')
  state['staged']=True;save();print('STAGED: private API 127.0.0.1:18081; production containers not restarted.')
 elif args.action=='activate':
  assert state.get('staged') and not state.get('rolledBack')
  assert config('http://127.0.0.1:18081/api/v1/auth/config')['allowPassword'] is False
  compose('up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','frontend')
  compose('up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','api')
  assert config('https://185.26.32.132/api/v1/auth/config')['allowPassword'] is False
  assert config('https://185.26.32.132/readyz')['status']=='ready'
  state['active']=True;state['finished']=dt.datetime.now(dt.timezone.utc).isoformat();save()
  run(['docker','stop','castyar-central-auth-stage']);print('ACTIVE: central identity; SMS-only; original business data retained.')
 elif args.action=='rollback':
  assert state.get('oldImages')
  shutil.copy2(b/'before/backend.env.original',root/'castyar/backend/.env')
  for tag,image in state['oldImages'].items():run(['docker','tag',image,tag])
  for relative,exists in state['sourceFiles'].items():
   if exists:shutil.copy2(b/'before/source'/relative,root/relative)
   # New additive migration/source files remain available for operator review.
  compose('up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','api','frontend')
  state['rolledBack']=True;save();print('ROLLED BACK: previous images/environment; additive schema retained.')

if __name__=='__main__':main()
