#!/usr/bin/env python3
"""Restore a verified Castyar migration bundle onto a fresh Ubuntu Docker host.
Run as root: python3 restore-ubuntu.py /opt/castyar-transfer/<bundle-directory>
Refuses to overwrite unrelated source trees or existing nonempty Docker volumes.
"""
from __future__ import annotations
import hashlib
import os
import time
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import urllib.request

os.environ['COMPOSE_ANSI']='never'
os.environ['COMPOSE_PROGRESS']='plain'
TARGET=Path('/opt/castyar-all')
HELPER='postgres:18.6-alpine3.24'

def run(args,*,capture=False,input=None):
    result=subprocess.run(args,input=input,text=True,capture_output=capture,check=True)
    return result.stdout.strip() if capture else None

def sha(file):
    with file.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def sql(container,query):
    return run(['docker','exec','-i',container,'sh','-c','exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -Atq'],capture=True,input=query+'\n')

def database_counts(container):
    names=sql(container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;").splitlines()
    parts=["SELECT '"+name.replace("'","''")+"' AS name,count(*) AS n FROM public.\""+name.replace('"','""')+'\"' for name in names]
    return json.loads(sql(container,'SELECT jsonb_object_agg(name,n)::text FROM ('+' UNION ALL '.join(parts)+') AS totals;'))

def main():
    bundle=Path(sys.argv[1]).resolve()
    assert bundle.is_relative_to('/opt/castyar-transfer'), 'Unexpected migration bundle path'
    manifest_file=bundle/'manifest.json'
    manifest=json.loads(manifest_file.read_text())
    journal_file=bundle/'restore-state.json'
    fingerprint=sha(manifest_file)
    state=json.loads(journal_file.read_text()) if journal_file.exists() else {'manifest':fingerprint,'volumes':[]}
    assert state['manifest']==fingerprint,'Restore state does not match this bundle'
    def save():journal_file.write_text(json.dumps(state,indent=2)+'\n')
    for line in (bundle/'SHA256SUMS').read_text().splitlines():
        expected,name=line.split('  ',1)
        path=(bundle/name).resolve()
        assert path.parent==bundle and path.is_file(),'Invalid checksum entry'
        assert sha(path)==expected,'Checksum mismatch: '+name
    print('PASS: every transfer archive matches its SHA-256 checksum',flush=True)
    assert run(['uname','-m'],capture=True)=='x86_64' and manifest['hostArchitecture']=='amd64','Host architectures differ'
    if not state.get('sourceStarted'):
        assert not TARGET.exists() or not any(TARGET.iterdir()),'Existing application directory is not empty; refusing overwrite'
        state['sourceStarted']=True;save()
    TARGET.mkdir(mode=0o700,exist_ok=True)
    if not state.get('sourceRestored'):
        with tarfile.open(bundle/manifest['source']['archive'],'r:gz') as archive:archive.extractall(TARGET,filter='data')
        for file in [TARGET/'castyar/backend/.env',TARGET/'identity-service/.env']:file.chmod(0o600)
        state['sourceRestored']=True;save()
    if not state.get('imagesLoaded'):
        run(['docker','image','load','-i',str(bundle/manifest['imageArchive']['archive'])])
        state['imagesLoaded']=True;save()
    for tag,expected in manifest['images'].items():
        actual=run(['docker','image','inspect','--format','{{.Id}}',tag],capture=True)
        assert actual==expected,'Docker image differs: '+tag
    print('PASS: all '+str(len(manifest['images']))+' Docker images match the local project exactly',flush=True)
    for volume in manifest['volumes']:
        name=volume['name']
        if name in state['volumes']:continue
        assert name.startswith(('castyar_','castyar-identity_')),'Unexpected volume name'
        project='castyar-identity' if name.startswith('castyar-identity_') else 'castyar'
        exists=subprocess.run(['docker','volume','inspect',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
        if exists:
            empty=run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount',f'type=volume,src={name},dst=/snapshot,readonly',HELPER,'-c','if [ -n "$(ls -A /snapshot)" ]; then exit 1; fi'],capture=True)
        else:
            run(['docker','volume','create','--label',f'com.docker.compose.project={project}','--label',f'com.docker.compose.volume={name[len(project)+1:]}',name])
        print('Restoring '+name,flush=True)
        run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount',f'type=volume,src={name},dst=/snapshot','--mount',f'type=bind,src={bundle},dst=/backup,readonly',HELPER,'-c',f'tar -xzf /backup/{volume["archive"]} -C /snapshot'])
        state['volumes'].append(name);save()
    identity=['docker','compose','-f',str(TARGET/'identity-service/compose.yaml')]
    app=['docker','compose','-f',str(TARGET/'castyar/compose.yaml')]
    run(identity+['config','--quiet']);run(app+['config','--quiet'])
    run(identity+['up','-d','--no-build','--pull','never','--wait','--wait-timeout','300'])
    run(app+['up','-d','--no-build','--pull','never','--wait','--wait-timeout','300'])
    actual={'castyar':database_counts('castyar-postgres-1'),'identity':database_counts('castyar-identity-identity-postgres-1')}
    assert actual==manifest['databaseCounts'],'Restored database table counts differ'
    print('PASS: every database table has the same number of records as the source',flush=True)
    nginx='''server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name _;
    server_tokens off;
    client_max_body_size 55m;
    location / {
        proxy_pass http://127.0.0.1:13000;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
'''
    config=Path('/etc/nginx/sites-available/castyar.conf')
    config.write_text(nginx)
    default=Path('/etc/nginx/sites-enabled/default')
    if default.is_symlink():default.unlink()
    enabled=Path('/etc/nginx/sites-enabled/castyar.conf')
    if not enabled.exists():enabled.symlink_to(config)
    run(['nginx','-t']);run(['systemctl','enable','--now','nginx']);run(['systemctl','reload','nginx'])
    # nginx reload returns before its replacement workers accept connections.
    for attempt in range(15):
        try:
            with urllib.request.urlopen('http://127.0.0.1/readyz',timeout=15) as response:assert response.status==200
            with urllib.request.urlopen('http://127.0.0.1',timeout=15) as response:assert b'/_next/static/' in response.read()
            break
        except Exception:
            if attempt==14:raise
            time.sleep(1)
    shutil.copy2(__file__,TARGET/'castyar/deploy/restore-ubuntu.py')
    state['complete']=True;save()
    report={'verifiedAt':__import__('datetime').datetime.now(__import__('datetime').timezone.utc).isoformat(),'url':'http://185.26.32.132','projects':['castyar','castyar-identity'],'volumesRestored':state['volumes'],'imageCount':len(manifest['images']),'databaseCounts':actual,'allArchivesVerified':True,'allImagesIdentical':True,'frontendReady':True}
    (bundle/'verification.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2),flush=True)
    run(app+['ps','--all']);run(identity+['ps','--all'])
if __name__=='__main__':main()
