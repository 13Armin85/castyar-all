"""Package source only; configuration, credentials and user data stay on server."""
import datetime,hashlib,json,subprocess,tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
out=root/'castyar/.cache/deployment/reference6-20261113'
out.mkdir(parents=True,exist_ok=True)
names=subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard'],cwd=root,text=True).splitlines()
names=sorted(n for n in names if (root/n).is_file() and not any(p in n.split('/') for p in ['.git','.cache','node_modules','.next']) and not Path(n).name.startswith('.env'))
changed=set(subprocess.check_output(['git','diff','--name-only','--','castyar'],cwd=root,text=True,stderr=subprocess.DEVNULL).splitlines())
changed.update(subprocess.check_output(['git','ls-files','--others','--exclude-standard','--','castyar'],cwd=root,text=True).splitlines())
deployFiles=sorted(n for n in names if n in changed and n not in ['castyar/frontend/next-env.d.ts','castyar/frontend/AGENTS.md'])
with tarfile.open(out/'source.tar.gz','w:gz') as archive:
 for name in names:archive.add(root/name,arcname=name,recursive=False)
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
manifest={'createdAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'archiveSha256':sha(out/'source.tar.gz'),'files':{n:sha(root/n) for n in names},'deployFiles':deployFiles,'dataPolicy':'Code only. Additive migration 11. Preserve production users, media, sessions, SMS credentials and volumes.'}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print(out)
print('Source archive bytes:',(out/'source.tar.gz').stat().st_size)
