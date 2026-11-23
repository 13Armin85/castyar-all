"""Package reviewed homepage source and the already built Linux/Next runtimes."""
from pathlib import Path
import hashlib,json,tarfile
root=Path(__file__).resolve().parents[2];b=root/'castyar/.cache/homepage-reference-20261123'
files=set()
def add(path):
 p=root/path
 if p.is_dir():files.update(x for x in p.rglob('*') if x.is_file())
 else:assert p.is_file(),p;files.add(p)
for path in ['castyar/frontend/components/public','castyar/frontend/public/site']:
 add(path)
for path in ['castyar/frontend/app/'+p for p in ['about','academy','art-group','art-groups','article','casting','login','magazine','membership','producers','saved','search','talent','talents']]:add(path)
for path in ['castyar/frontend/'+p for p in ['app/page.tsx','app/layout.tsx','app/not-found.tsx','app/robots.ts','app/sitemap.ts','components/plans-page.tsx','components/icon.tsx','components/site-or-panel.tsx','components/app-provider.tsx','components/app-shell.tsx','components/profile-page.tsx','components/notifications-page.tsx','components/upload-progress.tsx','lib/public-site.ts','lib/public-site-server.ts','proxy.ts','next.config.ts','public-site-reference.css','public-site-overrides.css']]:add(path)
for path in ['castyar/backend/'+p for p in ['cmd/app/main.go','cmd/app/site.go','internal/httpapi/application.go','internal/httpapi/media.go','internal/httpapi/public-site.json','migrations/00015_public_site.sql']]:add(path)
files.update((root/'castyar/backend/internal/httpapi').glob('public_site*.go'))
for path in ['castyar/deploy/'+p for p in ['runtime-profile-grants.sql','PUBLIC_SITE.md','test-public-site-ubuntu.py','release-public-site-ubuntu.py']]+['castyar/scripts/package-public-site.py','castyar/scripts/public-site-browser-smoke.cjs']:add(path)
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
source={p.relative_to(root).as_posix():sha(p) for p in sorted(files)}
with tarfile.open(b/'source.tar.gz','w:gz') as t:
 for p in sorted(files):t.add(p,arcname=p.relative_to(root).as_posix())
frontend=root/'castyar/frontend'
with tarfile.open(b/'runtime.tar.gz','w:gz') as t:
 for p in (frontend/'.next').rglob('*'):
  if p.is_file() and not any(k in p.relative_to(frontend/'.next').parts for k in ['cache','standalone','dev']):t.add(p,arcname=p.relative_to(frontend).as_posix())
 for p in (frontend/'public/site').rglob('*'):
  if p.is_file():t.add(p,arcname=p.relative_to(frontend).as_posix())
 t.add(frontend/'.next/standalone/server.js',arcname='server.js')
m={'sourceFiles':source,'artifacts':{n:sha(b/n) for n in ['source.tar.gz','runtime.tar.gz','app.gz']},'appBinary':sha(b/'app'),'testBinary':sha(b/'httpapi.test'),'integrationBinary':sha(b/'integration.test')}
(b/'manifest.local.json').write_text(json.dumps(m,indent=2)+'\n')
print(json.dumps({'files':len(files),'artifacts':{n:(b/n).stat().st_size for n in m['artifacts']}},indent=2))
