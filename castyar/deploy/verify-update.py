#!/usr/bin/env python3
"""Verify a completed full-volume update without exposing private records."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import runpy
import socket
import ssl
import tarfile
import urllib.request
import uuid

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('bundle',type=Path)
parser.add_argument('--cleanup-fixture',type=Path)
args=parser.parse_args()
bundle=args.bundle.resolve()
assert bundle.parent==Path('/opt/castyar-transfer')
h=runpy.run_path(str(bundle/'update-ubuntu.py'))
sql,run=h['sql'],h['run']
app,identity='castyar-postgres-1','castyar-identity-identity-postgres-1'
if args.cleanup_fixture:
    fixture=json.loads(args.cleanup_fixture.read_text())
    email=fixture['email'];user=str(uuid.UUID(fixture['userID']))
    assert re.fullmatch(r'job-modal-\d+@example\.test',email)
    matches=sql(identity,f"SELECT count(*) FROM users WHERE id='{user}' AND email='{email}';")
    assert matches in {'0','1'}
    if matches=='0':assert sql(identity,f"SELECT count(*) FROM users WHERE id='{user}';")=='0'
    assert sql(app,f"SELECT count(*) FROM media WHERE profile_id=(SELECT id FROM profiles WHERE identity_user_id='{user}');")=='0'
    sql(app,f"DELETE FROM profiles WHERE identity_user_id='{user}';")
    sql(identity,f"DELETE FROM users WHERE id='{user}' AND email='{email}';")
    print('PASS: only the explicitly identified synthetic browser account and its application were removed.',flush=True)

manifest=json.loads((bundle/'manifest.json').read_text())
report=json.loads((bundle/'verification.json').read_text())
state=json.loads((bundle/'update-state.json').read_text())
assert state.get('complete') and not state.get('rolledBack')
actual={'castyar':h['counts'](app),'identity':h['counts'](identity)}
assert actual==report['databaseCounts'],'Final table counts changed; inspect before declaring success'
print('PASS: every table in both databases matches the verified transfer and merge.',flush=True)

before=json.loads((bundle/'server-before/database-rows.json').read_text())
current=json.loads(sql(identity,"SELECT jsonb_object_agg(user_id::text,password_hash) FROM password_credentials;"))
assert all(current.get(r['user_id'])==r['password_hash'] for r in before['identity']['password_credentials'])
original_users={r['id'] for r in before['identity']['users']}
current_users=set(json.loads(sql(identity,"SELECT jsonb_agg(id::text) FROM users;")))
assert original_users<=current_users
print('PASS: all previous server users and their original password hashes were retained.',flush=True)

for container in ['castyar-redis-1','castyar-identity-identity-redis-1']:
    assert run(['docker','exec',container,'redis-cli','PING'],capture=True)=='PONG'
    assert run(['docker','exec',container,'redis-cli','CONFIG','GET','appendonly'],capture=True).splitlines()==['appendonly','yes']
print('PASS: both Redis instances respond and have AOF persistence enabled.',flush=True)

for line in sql(identity,"SELECT sha256 || '|' || encode(data,'hex') FROM avatar;").splitlines():
    digest,data=line.split('|',1)
    assert hashlib.sha256(bytes.fromhex(data)).hexdigest()==digest

volume=next(v for v in manifest['volumes'] if v['name']=='castyar_minio-data')
expected={}
with tarfile.open(bundle/volume['archive'],'r:gz') as archive:
    for member in archive:
        if member.isfile() and '/profiles/' in member.name and '.minio.sys/' not in member.name:
            expected['/snapshot/'+member.name.removeprefix('./')]=hashlib.file_digest(archive.extractfile(member),'sha256').hexdigest()
assert expected,'No source media found for verification'
active=state['volumeMap']['castyar_minio-data']
lines=run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src='+active+',dst=/snapshot,readonly',h['HELPER'],'-c','find /snapshot -type f -exec sha256sum {} +'],capture=True)
files={p:d for d,p in (line.split(None,1) for line in lines.splitlines())}
assert all(files.get(p)==digest for p,digest in expected.items())
print(f'PASS: all {len(expected)} original MinIO media files and every identity avatar match their hashes.',flush=True)

ids=run(['docker','ps','-aq'],capture=True).splitlines()
containers=json.loads(run(['docker','inspect',*ids],capture=True))
ours=[c for c in containers if c['Config'].get('Labels',{}).get('com.docker.compose.project') in {'castyar','castyar-identity'}]
runtime=[c for c in ours if c['Config']['Labels'].get('com.docker.compose.service')!='init']
assert len(runtime)==13
for c in runtime:
    assert c['State']['Running'] and c['State'].get('Health',{}).get('Status')=='healthy',c['Name']
    assert c['HostConfig']['RestartPolicy']['Name']=='unless-stopped',c['Name']+' restart policy'
for c in ours:
    if c['Config']['Labels'].get('com.docker.compose.service')=='init':assert c['State']['ExitCode']==0
for tag,digest in manifest['images'].items():
    assert run(['docker','image','inspect','--format','{{.Id}}',tag],capture=True)==digest
for url in ['http://127.0.0.1/readyz','http://127.0.0.1:15080/identity/api/readyz','http://127.0.0.1:5050/misc/ping','http://127.0.0.1:15050/misc/ping','http://127.0.0.1:5540/api/health/','http://127.0.0.1:19001']:
    with urllib.request.urlopen(url,timeout=30) as response:assert response.status==200
assert run(['systemctl','is-enabled','docker','nginx'],capture=True).splitlines()==['enabled','enabled']
context=ssl.create_default_context(cafile='/opt/castyar-handover/partner-app/identity-grpc-client/ca.crt')
with socket.create_connection(('127.0.0.1',15051),timeout=15) as sock:
    with context.wrap_socket(sock,server_hostname='185.26.32.132') as tls:assert tls.version()
for relative in ['castyar/backend/.env','identity-service/.env','identity-service/.env.portal']:
    assert Path('/opt/castyar-all',relative).stat().st_mode & 0o777==0o600

report.update({'finalVerifiedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'healthyRuntimeContainers':len(runtime),'bothRedisHealthyAndPersistent':True,'allPriorServerUsersAndPasswordHashesPreserved':True,'originalMinioFilesHashMatched':len(expected),'identityAvatarHashesVerified':True,'gRPCTLSVerified':True,'restartPoliciesVerified':True,'syntheticBrowserFixtureRemoved':bool(args.cleanup_fixture),'finalDatabaseCounts':actual})
(bundle/'final-verification.json').write_text(json.dumps(report,indent=2)+'\n')
(bundle/'final-verification.json').chmod(0o600)
print('PASS: 13 runtime containers, pinned images, public proxy, management panels, TLS and boot settings are healthy.',flush=True)
print(json.dumps({k:v for k,v in report.items() if k not in {'databaseCounts','finalDatabaseCounts','oldVolumesRetained','activeVolumes'}},indent=2),flush=True)
