#!/usr/bin/env python3
"""Stage tested SMS software with rollback and preserved business/identity rows.

Does not activate phone-only login or configure a nonexistent SMS.ir account.
"""
import datetime as dt, hashlib, json, os, runpy, shutil, subprocess, sys, tarfile, traceback, urllib.request
from pathlib import Path

os.umask(0o077)
b=Path(sys.argv[1]).resolve()
assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('phone-auth-')
target=Path('/opt/castyar-all');h=runpy.run_path(str(target/'castyar/deploy/update-ubuntu.py'));run=h['run']
m=json.loads((b/'manifest.json').read_text());assert not (b/'state.json').exists()
for n,digest in m['files'].items():assert h['sha'](b/n)==digest
for n,digest in m['dependencies'].items():assert h['sha'](target/n)==digest,'Dependency versions changed; review runtime replacement'
before=b/'before';before.mkdir(mode=0o700);runtime=b/'runtime';runtime.mkdir()
with tarfile.open(b/'runtime.tar.gz','r:gz') as src:src.extractall(runtime,filter='data')
state={'started':dt.datetime.now(dt.timezone.utc).isoformat(),'sourceBackups':{},'oldImages':{},'phoneOnlyActivated':False,'realSMSTested':False}
def save():(b/'state.json').write_text(json.dumps(state,indent=2)+'\n')
def compose(project,*args):run(['docker','compose','--project-directory',str(target/project),*args])
def fingerprint(container):
    result={}
    for name in h['sql'](container,"SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename NOT IN ('goose_db_version','phone_challenges') ORDER BY tablename;").splitlines():
        table='"'+name.replace('"','""')+'"';expression="to_jsonb(t)-'phone'" if container=='castyar-identity-identity-postgres-1' and name=='users' else 'to_jsonb(t)'
        data=h['sql'](container,"SELECT COALESCE(jsonb_agg("+expression+" ORDER BY ("+expression+")::text),'[]')::text FROM public."+table+' t;')
        result[name]=hashlib.sha256(data.encode()).hexdigest()
    return result
nginx=[Path('/etc/nginx/sites-available/identity-web.conf'),Path('/etc/nginx/sites-available/identity-grpc.conf')]
for i,p in enumerate(nginx):shutil.copy2(p,before/('nginx-'+str(i)))
for relative in ['identity-service/.env','identity-service/compose.override.yaml','castyar/backend/.env']:
    p=before/relative;p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(target/relative,p)
def restore_proxy():
    for i,p in enumerate(nginx):shutil.copy2(before/('nginx-'+str(i)),p)
    run(['nginx','-t']);run(['systemctl','reload','nginx'])
tags={'castyar-backend:dev':('backend',['app','doctor','demo'],'10001:10001'),'castyar-frontend:dev':('frontend',None,'castyar'),'castyar-identity:dev':('identity',['identity'],'10001:10001'),'castyar-identity-gateway:dev':('gateway',['gateway'],'10001:10001')}
for tag in tags:
    image=run(['docker','image','inspect','--format','{{.Id}}',tag],capture=True);state['oldImages'][tag]=image
    run(['docker','tag',image,tag.replace(':dev',':before-'+b.name)])
save()
try:
    for tag,(folder,binaries,user) in tags.items():
        text='ARG BASE_IMAGE\nFROM ${BASE_IMAGE}\nUSER root\n'
        if binaries:
            for binary in binaries:text+='COPY --chmod=755 '+binary+' /usr/local/bin/'+binary+'\n'
        else:text+='RUN rm -rf /app/.next /app/public\nCOPY --chown=10001:10001 . /app/\n'
        text+='USER '+user+'\n';f=b/(folder+'.Dockerfile');f.write_text(text)
        run(['docker','build','--network','none','--build-arg','BASE_IMAGE='+tag.replace(':dev',':before-'+b.name),'-t',tag,'-f',str(f),str(runtime/folder)])
    # Prevent writes through both HTTPS and the external gRPC edge during backup
    # and row-preservation checks. Existing Docker consumers are stopped below.
    for p in nginx:p.write_text(p.read_text().replace('server {','server {\n    return 503;',1))
    run(['nginx','-t']);run(['systemctl','reload','nginx']);state['maintenance']=True;save()
    compose('castyar','stop','frontend','api')
    compose('identity-service','stop','identity-gateway','identity-api')
    state['stopped']=True;state['rows']={name:fingerprint(name) for name in ['castyar-postgres-1','castyar-identity-identity-postgres-1']};save()
    for container,name in [('castyar-postgres-1','application.dump'),('castyar-identity-identity-postgres-1','identity.dump')]:
        with (before/name).open('wb') as out:subprocess.run(['docker','exec',container,'sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=out,check=True)
    for relative in m['sourceFiles']:
        original=target/relative;copy=before/'source'/relative
        state['sourceBackups'][relative]=original.is_file()
        if original.is_file():copy.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,copy)
    save();state['sourceChanged']=True;save()
    with tarfile.open(b/'source.tar.gz','r:gz') as src:
        assert set(src.getnames())==set(m['sourceFiles']);src.extractall(target,filter='data')
    configuration=run(['python3',str(target/'castyar/deploy/configure-phone-auth.py'),'--no-restart'],capture=True)
    print(configuration,flush=True);state['SMSConfigured']='SMS_CONFIGURED=true' in configuration;save()
    compose('identity-service','up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','identity-api','identity-gateway')
    compose('castyar','up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','api','frontend')
    for name,rows in state['rows'].items():assert fingerprint(name)==rows,'Existing rows changed during SMS staging: '+name
    assert h['sql']('castyar-identity-identity-postgres-1','SELECT count(*) FROM phone_challenges;')=='0'
    assert h['sql']('castyar-identity-identity-postgres-1',"SELECT count(*) FROM information_schema.columns WHERE table_name='users' AND column_name='phone';")=='1'
    restore_proxy();state['maintenance']=False
    # Add phone start/verify to the existing edge authentication rate limit.
    p=nginx[0];text=p.read_text();old='location ~ ^/api/v1/auth/(login|register)$ {';assert old in text
    p.write_text(text.replace(old,'location ~ ^/api/v1/auth/(login|register|phone/(start|verify|link/start))$ {'))
    run(['nginx','-t']);run(['systemctl','reload','nginx'])
    with urllib.request.urlopen('https://185.26.32.132/readyz',timeout=10) as r:assert r.status==200
    with urllib.request.urlopen('https://185.26.32.132/api/v1/auth/config',timeout=10) as r:assert json.load(r)['mode']=='password'
    state.update({'complete':True,'finished':dt.datetime.now(dt.timezone.utc).isoformat(),'dataPreserved':True,'phoneOnlyActivated':False,'newImages':{t:run(['docker','image','inspect','--format','{{.Id}}',t],capture=True) for t in tags}});save()
    print('PASS: SMS capability staged; existing rows and HTTPS preserved; activation awaits owner SMS.ir credentials and real SMS acceptance.',flush=True)
except BaseException:
    traceback.print_exc()
    for tag,image in state['oldImages'].items():run(['docker','tag',image,tag])
    if state.get('sourceChanged'):
        for relative,existed in state['sourceBackups'].items():
            if existed:shutil.copy2(before/'source'/relative,target/relative)
            elif (target/relative).is_file():(target/relative).unlink()
    for relative in ['identity-service/.env','identity-service/compose.override.yaml','castyar/backend/.env']:shutil.copy2(before/relative,target/relative)
    if state.get('stopped'):
        compose('identity-service','up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','identity-api','identity-gateway')
        compose('castyar','up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','150','api','frontend')
    restore_proxy();state['rolledBack']=True;save();raise
