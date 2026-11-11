"""Package tested plan access code only; no environment or customer records."""
import datetime as dt, hashlib, json, subprocess, tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
out=root/'castyar/.cache/deployment'/dt.datetime.now(dt.timezone.utc).strftime('plan-access-%Y%m%d-%H%M%S')
out.mkdir()
artifacts=[('castyar-frontend:dev','frontend-runtime.tar.gz','/app',['.next','server.js','public']),('castyar-backend:dev','backend-runtime.tar.gz','/usr/local/bin',['app'])]
for image,name,folder,files in artifacts:
    with (out/name).open('wb') as f:
        subprocess.run(['docker','run','--rm','--entrypoint','tar',image,'-czf','-','-C',folder,*files],stdout=f,check=True)
files=['castyar/frontend/components/'+name+'.tsx' for name in ['app-provider','app-shell','profile-page','project-page','skills-page']]
files+=['castyar/frontend/'+name for name in ['lib/types.ts','lib/membership.ts','app/[section]/page.tsx']]
files+=['castyar/backend/internal/'+name for name in ['membership/plans.go','membership/plans.json','membership/plans_test.go','httpapi/application.go','httpapi/models.go','httpapi/models_test.go','httpapi/job_workflow.go','httpapi/jobs.go','httpapi/job_details.go']]
files+=['castyar/backend/'+name for name in ['cmd/app/main.go','cmd/app/plan.go','cmd/app/plan_test.go','tests/integration/opportunities_test.go']]
files+=['castyar/'+name for name in ['scripts/plans-browser-smoke.cjs','scripts/plans-operator-smoke.cjs','scripts/package-plan-access.py','deploy/release-plan-access.py','deploy/PLAN_ENTITLEMENTS.md']]
with tarfile.open(out/'source.tar.gz','w:gz') as archive:
    for name in files: archive.add(root/name,arcname=name,recursive=False)
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
dependencies=['castyar/frontend/package.json','castyar/frontend/package-lock.json','castyar/backend/go.mod','castyar/backend/go.sum']
manifest={'files':{name:sha(out/name) for name in [a[1] for a in artifacts]+['source.tar.gz']},'sourceFiles':files,'dependencies':{name:sha(root/name) for name in dependencies},'dataPolicy':'code only; retain all production data, plan assignments and private settings'}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
(root/'castyar/.cache/deployment/latest-plan-access.txt').write_text(str(out))
print(out)
print('Package MiB:',sum(p.stat().st_size for p in out.iterdir())//1048576)
