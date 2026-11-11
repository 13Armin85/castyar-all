"""Package tested Linux executables/frontend; no environments or private keys."""
import datetime as dt, hashlib, json, subprocess, tarfile
from pathlib import Path

root=Path(__file__).resolve().parents[2]
out=root/'castyar/.cache/deployment'/dt.datetime.now(dt.timezone.utc).strftime('phone-auth-%Y%m%d-%H%M%S')
out.mkdir()
runtime=root/'castyar/.cache/phone-auth/runtime'
with (out/'frontend.tar.gz').open('wb') as f:
    subprocess.run(['docker','run','--rm','--entrypoint','tar','castyar-frontend:phone-auth-qa','-czf','-','-C','/app','.next','server.js','public'],stdout=f,check=True)
with tarfile.open(out/'runtime.tar.gz','w:gz') as archive:
    for folder,names in {'backend':['app','doctor','demo'],'identity':['identity'],'gateway':['gateway']}.items():
        for name in names:archive.add(runtime/name,arcname=folder+'/'+name,recursive=False)
    with tarfile.open(out/'frontend.tar.gz','r:gz') as frontend:
        for entry in frontend:
            entry.name='frontend/'+entry.name
            archive.addfile(entry,frontend.extractfile(entry) if entry.isfile() else None)
(out/'frontend.tar.gz').unlink()
changed=subprocess.run(['git','diff','--name-only','--diff-filter=ACMRT'],cwd=root,check=True,text=True,capture_output=True).stdout.splitlines()
added=subprocess.run(['git','ls-files','--others','--exclude-standard'],cwd=root,check=True,text=True,capture_output=True).stdout.splitlines()
files=sorted(set(changed+added))
assert files and all(name.startswith(('castyar/','identity-service/')) and '/.cache/' not in name and not name.endswith(('.env','.pem','.key')) for name in files)
assert all((root/name).is_file() for name in files)
with tarfile.open(out/'source.tar.gz','w:gz') as archive:
    for name in files:archive.add(root/name,arcname=name,recursive=False)
dependencies=['castyar/frontend/package.json','castyar/frontend/package-lock.json','castyar/backend/go.mod','castyar/backend/go.sum','identity-service/go.mod','identity-service/go.sum']
sha=lambda file:hashlib.sha256(file.read_bytes()).hexdigest()
manifest={'files':{name:sha(out/name) for name in ['runtime.tar.gz','source.tar.gz']},'sourceFiles':files,'dependencies':{name:sha(root/name) for name in dependencies},'activation':'staged; no SMS.ir key or real SMS acceptance available'}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
(root/'castyar/.cache/deployment/latest-phone-auth.txt').write_text(str(out))
print(out);print('Package MiB:',sum(p.stat().st_size for p in out.iterdir())//1048576)
