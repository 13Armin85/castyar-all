"""Package the tested API-driven specialty runtime and additive migration."""
import datetime as dt, hashlib, json, subprocess, tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
out=root/'castyar/.cache/deployment'/dt.datetime.now(dt.timezone.utc).strftime('specialty-api-%Y%m%d-%H%M%S')
out.mkdir()
for image,name,folder,files in [('castyar-frontend:dev','frontend-runtime.tar.gz','/app',['.next','server.js','public']),('castyar-backend:dev','backend-base.tar.gz','/usr/local/bin',['app'])]:
    with (out/name).open('wb') as f:
        subprocess.run(['docker','run','--rm','--entrypoint','tar',image,'-czf','-','-C',folder,*files],stdout=f,check=True)
with tarfile.open(out/'backend-runtime.tar.gz','w:gz') as archive:
    with tarfile.open(out/'backend-base.tar.gz','r:gz') as binary:
        for entry in binary: archive.addfile(entry,binary.extractfile(entry) if entry.isfile() else None)
    archive.add(root/'castyar/backend/migrations/00010_specialty_catalog.sql',arcname='migrations/00010_specialty_catalog.sql')
(out/'backend-base.tar.gz').unlink()
files=['castyar/frontend/'+name for name in ['components/skills-page.tsx','components/specialty-wizard.tsx','components/catalog-fields.tsx','lib/catalog.ts','lib/types.ts','lib/membership.ts']]
files+=['castyar/backend/'+name for name in ['internal/catalog/catalog.go','internal/catalog/catalog_test.go','internal/catalog/data/profile-types.json','internal/catalog/data/specialty-groups.json','internal/httpapi/models.go','internal/httpapi/application.go','internal/httpapi/store.go','internal/httpapi/media.go','internal/httpapi/jobs.go','internal/httpapi/specialty_catalog_test.go','internal/membership/plans.go','internal/membership/plans.json','internal/membership/plans_test.go','migrations/00010_specialty_catalog.sql','tests/integration/opportunities_test.go','tests/integration/migration_test.go']]
files+=['castyar/'+name for name in ['scripts/specialty-api-browser-smoke.cjs','scripts/plans-browser-smoke.cjs','scripts/profile-flow-smoke.cjs','scripts/next-smoke.cjs','scripts/package-specialty-api.py','deploy/release-specialty-api.py','deploy/SPECIALTY_API.md','deploy/PLAN_ENTITLEMENTS.md']]
with tarfile.open(out/'source.tar.gz','w:gz') as archive:
    for name in files: archive.add(root/name,arcname=name,recursive=False)
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
dependencies=['castyar/frontend/package.json','castyar/frontend/package-lock.json','castyar/backend/go.mod','castyar/backend/go.sum']
manifest={'files':{name:sha(out/name) for name in ['frontend-runtime.tar.gz','backend-runtime.tar.gz','source.tar.gz']},'sourceFiles':files,'dependencies':{name:sha(root/name) for name in dependencies},'dataPolicy':'retain all customer data and plans; additive migration 10; no identity/SMS changes'}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
(root/'castyar/.cache/deployment/latest-specialty-api.txt').write_text(str(out))
print(out)
print('Package MiB:',sum(p.stat().st_size for p in out.iterdir())//1048576)
