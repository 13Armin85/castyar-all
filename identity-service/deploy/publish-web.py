#!/usr/bin/env python3
"""Deploy the independent identity explorer, TLS and authenticated SDK downloads."""
from pathlib import Path
import datetime as dt
import hashlib
import json
import os
import subprocess
import zipfile

APP=Path(__file__).resolve().parents[1]
HOST="185.26.32.132"
BASE=f"https://{HOST}/identity"
OUT=Path("/opt/castyar-handover/partner-app")
CERT=Path("/etc/castyar/identity-grpc")
CERTBOT="certbot/certbot:v5.4.0"
os.environ.update(COMPOSE_ANSI="never",COMPOSE_PROGRESS="plain")

def run(args,**kw):return subprocess.run(args,check=True,text=True,**kw)
def main():
    assert APP==Path("/opt/castyar-all/identity-service"),"Run only from the deployed identity service"
    token=json.loads((CERT/"consumer-partner-app.json").read_text())["token"]
    assert len(token)>=32
    stamp=dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%S")
    backup=CERT/("web-before-"+stamp)
    backup.mkdir(mode=0o700)
    override=APP/"compose.override.yaml"
    old=override.read_text()
    expected=(APP/"deploy/compose.grpc-external.yaml").read_text()
    web=(APP/"deploy/compose.web.yaml").read_text().split("services:\n",1)[1]
    combined=expected.rstrip()+"\n"+web
    assert old.strip() in (expected.strip(),combined.strip()),"Refusing to replace an unrelated Compose override"
    (backup/"compose.override.yaml").write_text(old)
    env=APP/".env.portal"
    env.write_text(f"IDENTITY_UPSTREAM=identity-api:50051\nIDENTITY_WEB_SERVICE_ID=partner-app\nIDENTITY_WEB_HEALTH_TOKEN={token}\nIDENTITY_WEB_ORIGIN=https://{HOST}\n")
    env.chmod(0o600)
    # Only this file is mounted; the parent directory and other handover files stay private.
    archive=OUT/"identity-grpc-partner-app.zip"
    sdk=OUT/"identity-grpc-client"
    (sdk/"README.fa.md").write_bytes((APP/"deploy/HANDOVER.fa.md").read_bytes())
    with zipfile.ZipFile(archive,"w",compression=zipfile.ZIP_DEFLATED) as output:
        for p in sorted(sdk.rglob("*")):
            if p.is_file():output.write(p,arcname="identity-grpc-client/"+str(p.relative_to(sdk)))
    os.chown(archive,0,10001);archive.chmod(0o640)
    override.write_text(combined)
    compose=["docker","compose","-f",str(APP/"compose.yaml"),"-f",str(override)]
    run(compose+["config","--quiet"])
    try:
        run(compose+["up","-d","--no-build","--pull","never","--no-deps","--wait","--wait-timeout","180","identity-gateway","identity-web"])
    except Exception:
        override.write_text(old)
        raise
    acme=Path("/var/www/castyar-acme");acme.mkdir(exist_ok=True,parents=True)
    nginx=Path("/etc/nginx/sites-available/castyar.conf")
    original=nginx.read_text();(backup/"castyar.conf").write_text(original)
    if "location ^~ /.well-known/acme-challenge/" not in original:
        original=original.replace("    location / {","    location ^~ /.well-known/acme-challenge/ { root /var/www/castyar-acme; }\n    location / {",1)
        nginx.write_text(original);run(["nginx","-t"]);run(["systemctl","reload","nginx"])
    certpath=Path(f"/etc/letsencrypt/live/{HOST}")
    certbot=["docker","run","--rm","--network","host","-v","/etc/letsencrypt:/etc/letsencrypt","-v","/var/lib/letsencrypt:/var/lib/letsencrypt","-v","/var/log/letsencrypt:/var/log/letsencrypt","-v",str(acme)+":/webroot",CERTBOT]
    issue=["certonly","--non-interactive","--agree-tos","--register-unsafely-without-email","--preferred-profile","shortlived","--webroot","--webroot-path","/webroot","--ip-address",HOST]
    if not (certpath/"fullchain.pem").exists():
        run(certbot+issue+["--staging","--cert-name",HOST+"-staging"])
        run(certbot+issue+["--cert-name",HOST])
    if "location = /identity " not in original:
        nginx.write_text(original.replace("    location / {",f"    location = /identity {{ return 308 {BASE}; }}\n    location ^~ /identity/ {{ return 308 https://{HOST}$request_uri; }}\n    location / {{",1))
    proxy="""        proxy_pass http://127.0.0.1:15080;
        proxy_http_version 1.1;
        proxy_set_header Host $http_host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto https;
        proxy_set_header Connection "";
        proxy_read_timeout 30s;
        proxy_send_timeout 30s;
        proxy_buffering off;
"""
    conf=Path("/etc/nginx/sites-available/identity-web.conf")
    conf.write_text(f"""limit_req_zone $binary_remote_addr zone=identity_web_rpc:10m rate=10r/s;
server {{
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name {HOST};
    server_tokens off;
    ssl_certificate {certpath}/fullchain.pem;
    ssl_certificate_key {certpath}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    client_max_body_size 3m;
    location = /identity {{
{proxy}    }}
    location ^~ /identity/api/rpc/ {{
        limit_req zone=identity_web_rpc burst=20 nodelay;
        limit_req_status 429;
{proxy}    }}
    location ^~ /identity/ {{
{proxy}    }}
    location / {{ return 302 http://{HOST}; }}
}}
""")
    enabled=Path("/etc/nginx/sites-enabled/identity-web.conf")
    if not enabled.exists():enabled.symlink_to(conf)
    grpc=Path("/etc/nginx/sites-available/identity-grpc.conf")
    oldgrpc=grpc.read_text();(backup/"identity-grpc.conf").write_text(oldgrpc)
    if "error_page 497" not in oldgrpc:
        grpc.write_text(oldgrpc.replace("    location / {",f"    error_page 497 =302 {BASE};\n    location = / {{ return 302 {BASE}; }}\n    location / {{",1))
    run(["nginx","-t"]);run(["systemctl","reload","nginx"])
    renew=Path("/usr/local/sbin/castyar-identity-web-renew")
    renew.write_text("#!/bin/sh\nset -eu\n"+ " ".join(certbot)+" renew --quiet\nnginx -t\nsystemctl reload nginx\n")
    renew.chmod(0o700)
    Path("/etc/systemd/system/castyar-identity-web-renew.service").write_text("[Unit]\nDescription=Renew publicly trusted identity portal TLS certificate\nAfter=docker.service nginx.service network-online.target\n\n[Service]\nType=oneshot\nExecStart="+str(renew)+"\n")
    Path("/etc/systemd/system/castyar-identity-web-renew.timer").write_text("[Unit]\nDescription=Check short-lived identity web certificate twice daily\n\n[Timer]\nOnCalendar=*-*-* 03,15:20:00 UTC\nRandomizedDelaySec=1200\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n")
    run(["systemctl","daemon-reload"]);run(["systemctl","enable","--now","castyar-identity-web-renew.timer"])
    report={"url":BASE,"httpRedirect":f"http://{HOST}/identity","grpcAddress":HOST+":15051","webTLS":"publicly trusted IP certificate","grpcTLS":"existing private CA retained","webImages":["castyar-identity-web:dev","castyar-identity-gateway:dev"],"anonymousUserAccess":False,"sdkDownloadRequiresServiceToken":True,"archiveSHA256":hashlib.sha256(archive.read_bytes()).hexdigest()}
    (OUT/"web-connection-info.json").write_text(json.dumps(report,indent=2)+"\n")
    oldreport=OUT/"connection-info.json"
    data=json.loads(oldreport.read_text());data.update(webURL=BASE,archiveSHA256=report["archiveSHA256"]);oldreport.write_text(json.dumps(data,indent=2)+"\n")
    print(json.dumps(report,indent=2))
if __name__=="__main__":main()
