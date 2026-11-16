"""Package reviewed code and Next.js output without credentials or user data."""
import hashlib,json,subprocess,tarfile
from pathlib import Path
root=Path(__file__).resolve().parents[2]
out=root/'.cache/reference7-release'
baseline='a2252cd'
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
def git(*args):return subprocess.check_output(['git',*args],cwd=root)
changed=set(git('diff',baseline,'--name-only','--','castyar').decode().splitlines())
changed.update(git('ls-files','--others','--exclude-standard','--','castyar').decode().splitlines())
changed.update(p.relative_to(root).as_posix() for p in (root/'castyar/backend/migrations').glob('*.sql'))
sources=sorted(n for n in changed if (root/n).is_file() and not any(x in Path(n).parts for x in ['.cache','node_modules','.next','artifacts']) and not Path(n).name.startswith('.env') and n not in ['castyar/frontend/next-env.d.ts','castyar/frontend/AGENTS.md'])
expected={};new=[]
for name in sources:
 p=subprocess.run(['git','cat-file','blob',baseline+':'+name],cwd=root,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
 if p.returncode==0:expected[name]=hashlib.sha256(p.stdout.replace(b'\r\n',b'\n')).hexdigest()
 else:new.append(name)
with tarfile.open(out/'source.tar.gz','w:gz') as archive:
 for name in sources:archive.add(root/name,arcname=name,recursive=False)
with tarfile.open(out/'runtime.tar.gz','w:gz') as archive:
 for p in (root/'castyar/frontend/.next').rglob('*'):
  relative=p.relative_to(root/'castyar/frontend')
  if p.is_file() and not any(part in relative.parts for part in ['cache','standalone','dev','diagnostics','types']):archive.add(p,arcname=relative.as_posix(),recursive=False)
tests=json.loads((out/'test-manifest.json').read_text())
assert sha(out/'app')==tests['app'],'Repackage tests for this application binary'
manifest={'artifacts':{name:sha(out/name) for name in ['source.tar.gz','runtime.tar.gz','app']},'sourceFiles':{n:sha(root/n) for n in sources},'expectedBefore':expected,'newFiles':new,'dependencies':{n:sha(root/n) for n in ['castyar/frontend/package.json','castyar/frontend/package-lock.json','castyar/backend/go.mod','castyar/backend/go.sum']},'tests':tests,'backendSourceHash':tests['backendSourceHash'],'dataPolicy':'Code-only release. Additive migration 13. Retain production accounts, uploaded files, SMS configuration, identity services, database and Redis volumes.'}
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
print('Packaged',len(sources),'source files; runtime bytes:',(out/'runtime.tar.gz').stat().st_size)
