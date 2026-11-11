"""Deploy tested membership access code, with source/image rollback."""
import datetime as dt, hashlib, json, os, shutil, subprocess, sys, tarfile, urllib.request
from pathlib import Path
os.umask(0o077)
bundle=Path(sys.argv[1]).resolve()
assert bundle.parent==Path('/opt/castyar-transfer') and bundle.name.startswith('plan-access-')
root=Path('/opt/castyar-all')
manifest=json.loads((bundle/'manifest.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for name,digest in manifest['files'].items(): assert sha(bundle/name)==digest,name
for name,digest in manifest['dependencies'].items(): assert sha(root/name)==digest,name
assert not (bundle/'state.json').exists(), 'Release already attempted; inspect state before resuming'
def run(args,capture=False):
    result=subprocess.run(args,check=True,text=True,stdout=subprocess.PIPE if capture else None)
    return result.stdout.strip() if capture else None
before=bundle/'before';before.mkdir(mode=0o700)
state={'images':{},'sourceFiles':{},'dataPolicy':manifest['dataPolicy']}
def save(): (bundle/'state.json').write_text(json.dumps(state,indent=2)+'\n')
services=[('castyar','api','castyar-backend:dev','backend'),('castyar','frontend','castyar-frontend:dev','frontend')]
def start(project,service):
    run(['docker','compose','--project-directory',str(root/project),'up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150',service])
try:
    for project,service,image,folder in services:
        old=run(['docker','inspect','--format','{{.Image}}',('castyar-identity' if project=='identity-service' else 'castyar')+'-'+service+'-1'],True)
        state['images'][image]=old
        backup=image.replace(':dev',':before-'+bundle.name)
        run(['docker','tag',old,backup]);save()
        runtime=bundle/folder;runtime.mkdir()
        with tarfile.open(bundle/(folder+'-runtime.tar.gz'),'r:gz') as archive: archive.extractall(runtime,filter='data')
        recipe='ARG BASE_IMAGE\nFROM ${BASE_IMAGE}\nUSER root\n'
        if folder=='frontend': recipe+='RUN rm -rf /app/.next /app/public\nCOPY --chown=10001:10001 . /app/\n'
        else: recipe+='COPY --chmod=755 . /usr/local/bin/\n'
        recipe+='USER 10001:10001\n'
        dockerfile=bundle/(folder+'.Dockerfile');dockerfile.write_text(recipe)
        run(['docker','build','--network','none','--build-arg','BASE_IMAGE='+backup,'-t',image,'-f',str(dockerfile),str(runtime)])
    for name in manifest['sourceFiles']:
        original=root/name
        state['sourceFiles'][name]=original.is_file()
        if original.is_file():
            target=before/name;target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,target)
    save()
    with tarfile.open(bundle/'source.tar.gz','r:gz') as archive:
        assert set(archive.getnames())==set(manifest['sourceFiles'])
        archive.extractall(root,filter='data')
    for project,service,_,_ in services: start(project,service)
    for path in ['/readyz','/profile','/skills']:
        with urllib.request.urlopen('https://185.26.32.132'+path,timeout=30) as response: assert response.status==200
    with urllib.request.urlopen('https://185.26.32.132/api/v1/plans',timeout=30) as response:
        assert json.load(response)==json.loads((root/'castyar/backend/internal/membership/plans.json').read_text())
    state.update(complete=True,finished=dt.datetime.now(dt.timezone.utc).isoformat());save()
    print('PASS: membership release healthy; production settings and data retained.',flush=True)
except BaseException:
    for image,old in state['images'].items(): run(['docker','tag',old,image])
    for name,existed in state['sourceFiles'].items():
        if existed: shutil.copy2(before/name,root/name)
        elif (root/name).is_file(): (root/name).unlink()
    for project,service,image,_ in services:
        if image in state['images']: start(project,service)
    state['rolledBack']=True;save()
    raise
