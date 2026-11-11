"""Package the tested profile/signup runtime without settings or user data."""
import datetime as dt, hashlib, json, subprocess, tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
out=root/'castyar/.cache/deployment'/dt.datetime.now(dt.timezone.utc).strftime('profile-flow-%Y%m%d-%H%M%S')
out.mkdir()
artifacts=[('castyar-frontend:dev','frontend-runtime.tar.gz','/app',['.next','server.js','public']),('castyar-backend:dev','backend-runtime.tar.gz','/usr/local/bin',['app','doctor','demo']),('castyar-identity:dev','identity-runtime.tar.gz','/usr/local/bin',['identity'])]
for image,name,folder,files in artifacts:
    with (out/name).open('wb') as f:
        subprocess.run(['docker','run','--rm','--entrypoint','tar',image,'-czf','-','-C',folder,*files],stdout=f,check=True)
files=['castyar/frontend/components/'+name+'.tsx' for name in ['app-provider','auth-screen','phone-login','profile-page','catalog-fields']]
files+=['castyar/backend/internal/'+name for name in ['catalog/catalog.go','catalog/catalog_test.go','httpapi/application.go','httpapi/auth.go','sharedauth/client.go','sharedauth/client_test.go']]
files+=['identity-service/internal/service/'+name for name in ['phone.go','service.go']]
files+=['castyar/scripts/profile-flow-smoke.cjs','castyar/scripts/package-profile-flow.py','castyar/deploy/release-profile-flow.py']
with tarfile.open(out/'source.tar.gz','w:gz') as archive:
    for name in files: archive.add(root/name,arcname=name,recursive=False)
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
dependencies=['castyar/frontend/package.json','castyar/frontend/package-lock.json','castyar/backend/go.mod','castyar/backend/go.sum','identity-service/go.mod','identity-service/go.sum']
manifest={'files':{name:sha(out/name) for name in [a[1] for a in artifacts]+['source.tar.gz']},'sourceFiles':files,'dependencies':{name:sha(root/name) for name in dependencies},'dataPolicy':'code only; retain all production data and private settings'}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
(root/'castyar/.cache/deployment/latest-profile-flow.txt').write_text(str(out))
print(out)
print('Package MiB:',sum(p.stat().st_size for p in out.iterdir())//1048576)
