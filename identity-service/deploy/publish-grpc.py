#!/usr/bin/env python3
"""Publish identity gRPC over TLS and produce an isolated consumer handover.
Private keys and the service's existing credentials never enter the handover.
"""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import zipfile

APP=Path(__file__).resolve().parents[1]
CERT=Path('/etc/castyar/identity-grpc')
HOST='185.26.32.132'
CLIENT='partner-app'
OUT=Path('/opt/castyar-handover')/CLIENT
os.environ['COMPOSE_ANSI']='never'
os.environ['COMPOSE_PROGRESS']='plain'

def run(args,**kwargs):
    return subprocess.run(args,check=True,text=True,**kwargs)

def leaf():
    extension=CERT/'server.ext'
    extension.write_text(f'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:{HOST}\n')
    run(['openssl','req','-new','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout',str(CERT/'server.key'),'-out',str(CERT/'server.csr'),'-subj',f'/CN={HOST}'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    run(['openssl','x509','-req','-in',str(CERT/'server.csr'),'-CA',str(CERT/'ca.crt'),'-CAkey',str(CERT/'ca.key'),'-CAcreateserial','-out',str(CERT/'server.crt'),'-days','365','-sha256','-extfile',str(extension)],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    (CERT/'server.key').chmod(0o600)

def renew():
    assert (CERT/'ca.key').is_file(),'The gRPC CA has not been provisioned'
    result=subprocess.run(['openssl','x509','-checkend','2592000','-noout','-in',str(CERT/'server.crt')],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    if result.returncode==0:return
    leaf();run(['nginx','-t']);run(['systemctl','reload','nginx'])
    print('Renewed the gRPC server certificate; the client CA is unchanged.')

def publish():
    assert APP==Path('/opt/castyar-all/identity-service'),'Run this from the deployed identity service'
    stamp=dt.datetime.now(dt.timezone.utc).strftime('%Y%m%d-%H%M%S')
    CERT.mkdir(parents=True,mode=0o700,exist_ok=True);CERT.chmod(0o700)
    if not (CERT/'ca.crt').exists():
        assert not (CERT/'ca.key').exists(),'Incomplete existing CA; refusing overwrite'
        run(['openssl','req','-x509','-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes','-keyout',str(CERT/'ca.key'),'-out',str(CERT/'ca.crt'),'-sha256','-days','3650','-subj','/CN=Castyar Identity gRPC CA','-addext','basicConstraints=critical,CA:TRUE,pathlen:0','-addext','keyUsage=critical,keyCertSign,cRLSign'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        (CERT/'ca.key').chmod(0o600)
    if not (CERT/'server.crt').exists():leaf()
    env=APP/'.env';original_env=env.read_text()
    lines=original_env.splitlines()
    index=next(i for i,line in enumerate(lines) if line.startswith('IDENTITY_CLIENT_TOKENS='))
    raw=lines[index].split('=',1)[1].strip().strip('\"').strip("'")
    clients=dict(item.split('=',1) for item in raw.split(','))
    record=CERT/f'consumer-{CLIENT}.json'
    if record.exists():
        token=json.loads(record.read_text())['token']
        assert clients.get(CLIENT)==token,'Existing consumer credential changed; refusing to export an obsolete token'
    else:
        assert CLIENT not in clients,'The consumer ID is already in use'
        token=secrets.token_urlsafe(48)
        record.write_text(json.dumps({'id':CLIENT,'token':token}));record.chmod(0o600)
    backup=CERT/f'identity-env-before-{stamp}'
    backup.write_text(original_env);backup.chmod(0o600)
    if CLIENT not in clients:lines[index]='IDENTITY_CLIENT_TOKENS='+raw+','+CLIENT+'='+token
    override=APP/'compose.override.yaml'
    original_override=override.read_text() if override.exists() else None
    template=(APP/'deploy/compose.grpc-external.yaml').read_text()
    web_template=APP/'deploy/compose.web.yaml'
    combined=template.rstrip()+'\n'+web_template.read_text().split('services:\n',1)[1] if web_template.exists() else template
    assert original_override is None or original_override.strip() in (template.strip(),combined.strip()),'An unrelated Compose override already exists'
    if original_override and original_override.strip()==combined.strip():template=original_override
    prefix=['docker','compose','-f',str(APP/'compose.yaml')]
    new_prefix=prefix+['-f',str(override)]
    try:
        env.write_text('\n'.join(lines)+'\n');env.chmod(0o600)
        override.write_text(template)
        run(new_prefix+['config','--quiet'])
        run(new_prefix+['up','-d','--no-build','--pull','never','--no-deps','--wait','--wait-timeout','180','identity-api'])
    except Exception:
        env.write_text(original_env);env.chmod(0o600)
        if original_override is None:override.unlink(missing_ok=True)
        else:override.write_text(original_override)
        run((prefix if original_override is None else new_prefix)+['up','-d','--no-build','--pull','never','--no-deps','--wait','identity-api'])
        raise
    config=Path('/etc/nginx/sites-available/identity-grpc.conf')
    config.write_text(f'''server {{
    listen 15051 ssl;
    listen [::]:15051 ssl;
    http2 on;
    server_name {HOST};
    server_tokens off;
    ssl_certificate {CERT}/server.crt;
    ssl_certificate_key {CERT}/server.key;
    ssl_protocols TLSv1.3;
    ssl_session_cache shared:identity_grpc_tls:5m;
    client_max_body_size 3m;
    error_page 497 =302 https://{HOST}/identity;
    location = / {{ return 302 https://{HOST}/identity; }}
    location / {{
        if ($http_x_service_id != "{CLIENT}") {{ return 403; }}
        grpc_pass grpc://127.0.0.1:15052;
        grpc_set_header Host $host;
        grpc_connect_timeout 5s;
        grpc_read_timeout 95s;
        grpc_send_timeout 95s;
    }}
}}
''')
    enabled=Path('/etc/nginx/sites-enabled/identity-grpc.conf')
    if not enabled.exists():enabled.symlink_to(config)
    run(['nginx','-t']);run(['systemctl','reload','nginx'])
    service=Path('/etc/systemd/system/castyar-identity-grpc-renew.service')
    service.write_text(f'[Unit]\nDescription=Renew Castyar identity gRPC TLS certificate\nAfter=nginx.service\n\n[Service]\nType=oneshot\nExecStart=/usr/bin/python3 {__file__} --renew-certificate\n')
    timer=Path('/etc/systemd/system/castyar-identity-grpc-renew.timer')
    timer.write_text('[Unit]\nDescription=Check Castyar gRPC certificate expiry daily\n\n[Timer]\nOnCalendar=*-*-* 03:15:00 UTC\nRandomizedDelaySec=3600\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n')
    run(['systemctl','daemon-reload']);run(['systemctl','enable','--now',timer.name])
    OUT.mkdir(parents=True,mode=0o700,exist_ok=True);OUT.chmod(0o700)
    sdk=OUT/'identity-grpc-client';sdk.mkdir(mode=0o700,exist_ok=True)
    for path in ['api/identity/v1','examples/client']:
        shutil.copytree(APP/path,sdk/path,dirs_exist_ok=True)
    for path in ['go.mod','go.sum']:shutil.copy2(APP/path,sdk/path)
    shutil.copy2(CERT/'ca.crt',sdk/'ca.crt')
    (sdk/'client.env').write_text(f'IDENTITY_ADDR={HOST}:15051\nIDENTITY_SERVICE_ID={CLIENT}\nIDENTITY_SERVICE_TOKEN={token}\nIDENTITY_TLS=true\nIDENTITY_TLS_CA_FILE=./ca.crt\n')
    (sdk/'client.env').chmod(0o600)
    (sdk/'check.ps1').write_text('Set-Location -LiteralPath $PSScriptRoot\nGet-Content -LiteralPath ./client.env | ForEach-Object { if ($_ -match "^([^#=]+)=(.*)$") { [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2], "Process") } }\ngo run ./examples/client -health\n')
    (sdk/'check.sh').write_text('#!/bin/sh\nset -eu\ncd "$(dirname "$0")"\nset -a\n. ./client.env\nset +a\ngo run ./examples/client -health\n');(sdk/'check.sh').chmod(0o700)
    shutil.copy2(APP/'deploy/HANDOVER.fa.md',sdk/'README.fa.md')
    (sdk/'.gitignore').write_text('client.env\n*.exe\n*.out\n')
    archive=OUT/'identity-grpc-partner-app.zip'
    with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED) as output:
        for path in sorted(sdk.rglob('*')):
            if path.is_file():output.write(path,arcname='identity-grpc-client/'+str(path.relative_to(sdk)))
    os.chown(archive,0,10001);archive.chmod(0o640)
    fingerprint=run(['openssl','x509','-in',str(CERT/'ca.crt'),'-noout','-fingerprint','-sha256'],capture_output=True).stdout.strip()
    report={'createdAt':dt.datetime.now(dt.timezone.utc).isoformat(),'address':HOST+':15051','tls':True,'privateCA':True,'consumer':CLIENT,'internalUpstream':'127.0.0.1:15052','caFingerprint':fingerprint,'archive':str(archive),'archiveSHA256':hashlib.sha256(archive.read_bytes()).hexdigest(),'certificateRenewalTimer':timer.name,'existingConsumerCredentialsRetained':True,'databaseOrServerCredentialsIncluded':False}
    (OUT/'connection-info.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2),flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--renew-certificate',action='store_true');options=parser.parse_args()
    renew() if options.renew_certificate else publish()
