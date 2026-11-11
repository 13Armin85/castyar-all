"""Package a code-only security release; production data is never replaced locally."""
import datetime as dt,gzip,hashlib,json,runpy,subprocess,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
h=runpy.run_path(str(ROOT/'castyar/scripts/migrate-ubuntu.py'))
out=ROOT/'castyar/.cache/deployment'/dt.datetime.now(dt.timezone.utc).strftime('security-%Y%m%d-%H%M%S')
out.mkdir(parents=True,exist_ok=False)
tags=['castyar-backend:dev','castyar-frontend:dev','castyar-identity:dev','castyar-identity-gateway:dev','castyar-identity-web:dev','castyar-storage:20261109-go1.27.4']
images={tag:subprocess.check_output(['docker','image','inspect','--format','{{.Id}}',tag],text=True).strip() for tag in tags}
with (out/'gosu').open('wb') as f:subprocess.run(['docker','run','--rm','--entrypoint','cat','castyar-postgres:18.6-secure','/usr/local/bin/gosu'],stdout=f,check=True)
print('Release:',out,flush=True)
h['source_archive'](out/'source.tar.gz')
process=subprocess.Popen(['docker','image','save',*tags],stdout=subprocess.PIPE)
processed=0;last=time.monotonic()
try:
 with gzip.open(out/'images.tar.gz','wb',compresslevel=1) as f:
  while chunk:=process.stdout.read(1024*1024):
   f.write(chunk);processed+=len(chunk)
   if time.monotonic()-last>15:print('Image export:',processed//1048576,'MiB',flush=True);last=time.monotonic()
 assert process.wait()==0
finally:
 if process.poll() is None:process.terminate()
files={name:h['digest'](out/name) for name in ['gosu','source.tar.gz','images.tar.gz']}
(out/'release.json').write_text(json.dumps({'createdAt':dt.datetime.now(dt.timezone.utc).isoformat(),'images':images,'files':files,'storageImage':'castyar-storage:20261109-go1.27.4','sourceDataPolicy':'retain production databases and Redis; clone production storage before upgrade'},indent=2)+'\n')
(ROOT/'castyar/.cache/deployment/latest-security-release.txt').write_text(str(out))
print('Ready:',sum(p.stat().st_size for p in out.iterdir())//1048576,'MiB',flush=True)
