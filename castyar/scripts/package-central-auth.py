"""Package central SMS release without environment files or credentials."""
import datetime as dt,hashlib,json,subprocess,tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
b=root/'castyar/.cache/deployment'/dt.datetime.now(dt.timezone.utc).strftime('central-auth-%Y%m%d-%H%M%S');b.mkdir()
frontend=b/'frontend.tar.gz'
with frontend.open('wb') as out:subprocess.run(['docker','run','--rm','--entrypoint','tar','castyar-frontend:central-auth','-czf','-','-C','/app','.next','server.js','public'],stdout=out,check=True)
with tarfile.open(b/'runtime.tar.gz','w:gz') as out:
 out.add(root/'castyar/.cache/phone-auth/runtime/app-central',arcname='backend/app')
 for path in (root/'castyar/backend/migrations').glob('*.sql'):out.add(path,arcname='backend/migrations/'+path.name)
 with tarfile.open(frontend,'r:gz') as src:
  for entry in src:entry.name='frontend/'+entry.name;out.addfile(entry,src.extractfile(entry) if entry.isfile() else None)
frontend.unlink()
files=['castyar/backend/internal/config/config.go','castyar/backend/cmd/app/server.go','castyar/backend/internal/httpapi/application.go','castyar/backend/internal/httpapi/auth.go','castyar/backend/internal/httpapi/phone_auth.go','castyar/backend/internal/httpapi/central_auth.go','castyar/backend/internal/httpapi/central_auth_test.go','castyar/backend/internal/httpapi/avatar.go','castyar/backend/internal/httpapi/media.go','castyar/backend/migrations/00009_central_auth.sql','castyar/frontend/lib/api.ts','castyar/frontend/components/central-sessions.tsx','castyar/frontend/components/account-phone-access.tsx','castyar/deploy/release-central-auth.py','castyar/deploy/CENTRAL_AUTH.md','castyar/scripts/package-central-auth.py']
files+= ['castyar/deploy/central-auth-acceptance.py','castyar/backend/.env.example','castyar/deploy/SHARED_AUTH_INTEGRATION.md','castyar/deploy/PHONE_AUTH_STATUS.md']
files+= [p.relative_to(root).as_posix() for p in (root/'castyar/backend/internal/sharedauth').glob('*.go')]
with tarfile.open(b/'source.tar.gz','w:gz') as out:
 for name in files:out.add(root/name,arcname=name,recursive=False)
manifest={'sourceFiles':files,'files':{name:hashlib.sha256((b/name).read_bytes()).hexdigest() for name in ['source.tar.gz','runtime.tar.gz']}}
(b/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
(root/'castyar/.cache/deployment/latest-central-auth.txt').write_text(str(b))
print(b);print('Bundle MiB',sum(p.stat().st_size for p in b.iterdir())//1048576)
