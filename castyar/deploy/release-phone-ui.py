#!/usr/bin/env python3
"""Show phone entry while preserving the existing working password login.

No SMS provider, identity password policy, database or migration is changed.
"""
import datetime as dt, json, os, runpy, shutil, sys, tarfile, traceback, urllib.request
from pathlib import Path
os.umask(0o077)
b=Path(sys.argv[1]).resolve();assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('phone-ui-')
root=Path('/opt/castyar-all');h=runpy.run_path(str(root/'castyar/deploy/update-ubuntu.py'));run=h['run']
m=json.loads((b/'manifest.json').read_text());assert not (b/'state.json').exists()
for name,digest in m['files'].items():assert h['sha'](b/name)==digest
for name,digest in m['dependencies'].items():assert h['sha'](root/name)==digest
env=root/'castyar/backend/.env';values=h['dotenv'](env)
assert values.get('AUTH_PHONE_ONLY','false').lower()!='true','Do not replace an already activated phone-only policy'
before=b/'before';before.mkdir(mode=0o700);shutil.copy2(env,before/'backend.env')
runtime=b/'runtime';runtime.mkdir()
with tarfile.open(b/'runtime.tar.gz','r:gz') as archive:archive.extractall(runtime,filter='data')
tags={'castyar-backend:dev':'backend','castyar-frontend:dev':'frontend'}
state={'passwordFallbackPreserved':True,'identityPolicyChanged':False,'SMSConfigured':False,'backups':{},'oldImages':{tag:run(['docker','image','inspect','--format','{{.Id}}',tag],capture=True) for tag in tags}}
def save():(b/'state.json').write_text(json.dumps(state,indent=2)+'\n')
def start(service):run(['docker','compose','--project-directory',str(root/'castyar'),'up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150',service])
save()
try:
    for tag,folder in tags.items():
        base=tag.replace(':dev',':before-'+b.name);run(['docker','tag',state['oldImages'][tag],base])
        text='ARG BASE_IMAGE\nFROM ${BASE_IMAGE}\nUSER root\n'
        if folder=='frontend':text+='RUN rm -rf /app/.next /app/public\nCOPY --chown=10001:10001 . /app/\nUSER castyar\n'
        else:text+='COPY --chmod=755 app /usr/local/bin/app\nUSER 10001:10001\n'
        recipe=b/(folder+'.Dockerfile');recipe.write_text(text)
        run(['docker','build','--network','none','--build-arg','BASE_IMAGE='+base,'-t',tag,'-f',str(recipe),str(runtime/folder)])
    for name in m['sourceFiles']:
        original=root/name;state['backups'][name]=original.is_file()
        if original.is_file():p=before/'source'/name;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,p)
    save()
    with tarfile.open(b/'source.tar.gz','r:gz') as archive:
        assert set(archive.getnames())==set(m['sourceFiles']);archive.extractall(root,filter='data')
    # Deploy the frontend capable of displaying the fallback before switching
    # the API's display preference. Neither password route is disabled.
    start('frontend')
    h['setenv'](env,{'AUTH_PHONE_UI':'true'})
    assert h['dotenv'](env).get('AUTH_PHONE_ONLY','false').lower()!='true'
    start('api')
    with urllib.request.urlopen('https://185.26.32.132/api/v1/auth/config',timeout=15) as r:assert json.load(r)=={'mode':'phone','allowPassword':True}
    with urllib.request.urlopen('https://185.26.32.132/readyz',timeout=15) as r:assert json.load(r)['status']=='ready'
    state.update({'complete':True,'phoneUIEnabled':True,'finished':dt.datetime.now(dt.timezone.utc).isoformat(),'SMSConfigured':Path('/opt/castyar-secrets/identity-phone/smsir-api-key').is_file()});save()
    print('PASS: phone UI default; working password fallback retained; no identity/database/SMS policy changed.',flush=True)
except BaseException:
    traceback.print_exc();shutil.copy2(before/'backend.env',env)
    for tag,image in state['oldImages'].items():run(['docker','tag',image,tag])
    for name,existed in state['backups'].items():
        if existed:shutil.copy2(before/'source'/name,root/name)
        elif (root/name).is_file():(root/name).unlink()
    start('api');start('frontend');state['rolledBack']=True;save();raise
