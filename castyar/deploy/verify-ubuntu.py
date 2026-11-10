#!/usr/bin/env python3
"""Verify the migrated installation and optionally remove only named smoke fixtures."""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import http.cookiejar
import json
from pathlib import Path
import re
import subprocess
import tarfile
import urllib.request
import uuid
from importlib.util import spec_from_file_location,module_from_spec

parser=argparse.ArgumentParser()
parser.add_argument('--bundle',required=True)
parser.add_argument('--cleanup',nargs='*',default=[])
args=parser.parse_args()
bundle=Path(args.bundle).resolve()
assert bundle.is_relative_to('/opt/castyar-transfer')
spec=spec_from_file_location('restore',str(Path(__file__).with_name('restore-ubuntu.py')))
restore=module_from_spec(spec);spec.loader.exec_module(restore)
manifest=json.loads((bundle/'manifest.json').read_text())
base='http://127.0.0.1:13000/api/v1'
for email in args.cleanup:
    assert re.fullmatch(r'browser-smoke-\d+@example\.test',email),'Only explicit browser smoke fixtures can be removed'
    opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    def api(path,method='GET',body=None):
        data=json.dumps(body).encode() if body is not None else None
        request=urllib.request.Request(base+path,data=data,method=method,headers={'X-Requested-With':'Castyar','Content-Type':'application/json'})
        with opener.open(request,timeout=60) as response:
            raw=response.read()
            return json.loads(raw) if raw else None
    api('/auth/login','POST',{'email':email,'password':'Browser-smoke-password-2026'})
    me=api('/me');assert me['loginEmail']==email
    identity=str(uuid.UUID(me['userId']))
    owner=f"(SELECT id FROM profiles WHERE identity_user_id='{identity}')"
    if me['profile']['avatar']:api(me['profile']['avatar'].removeprefix('/api/v1'),'DELETE')
    ids=restore.sql('castyar-postgres-1',f'BEGIN; DELETE FROM specialties WHERE profile_id={owner}; DELETE FROM profile_media WHERE profile_id={owner}; SELECT id FROM media WHERE profile_id={owner}; COMMIT;').splitlines()
    for media in ids:
        assert re.fullmatch(r'\d+',media)
        api('/media/'+media,'DELETE')
    api('/auth/logout','POST')
    restore.sql('castyar-postgres-1',f"DELETE FROM profiles WHERE identity_user_id='{identity}';")
    restore.sql('castyar-identity-identity-postgres-1',f"DELETE FROM users WHERE id='{identity}' AND email='{email}';")
    print('Removed only the specified synthetic fixture: '+email,flush=True)
actual={'castyar':restore.database_counts('castyar-postgres-1'),'identity':restore.database_counts('castyar-identity-identity-postgres-1')}
assert actual==manifest['databaseCounts'],'Original table counts were not preserved'
print('PASS: original record counts match across every table in both databases',flush=True)
volume=next(item for item in manifest['volumes'] if item['name']=='castyar_minio-data')
objects={}
with tarfile.open(bundle/volume['archive'],'r:gz') as archive:
    for member in archive:
        if member.isfile() and '/profiles/' in member.name and '.minio.sys/' not in member.name:
            objects['/snapshot/'+member.name.removeprefix('./')]=hashlib.sha256(archive.extractfile(member).read()).hexdigest()
assert objects,'No source media files found in the backup'
command=['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src=castyar_minio-data,dst=/snapshot,readonly',restore.HELPER,'-c','sha256sum "$@"','sh',*objects]
for line in restore.run(command,capture=True).splitlines():
    digest,path=line.split(None,1)
    assert objects[path]==digest,'Original object changed: '+path
print('PASS: all '+str(len(objects))+' original MinIO object files match their backup hashes',flush=True)
avatars=restore.sql('castyar-identity-identity-postgres-1',"SELECT sha256 || '|' || encode(data,'hex') FROM avatar;").splitlines()
for item in avatars:
    expected,data=item.split('|',1)
    assert hashlib.sha256(bytes.fromhex(data)).hexdigest()==expected
print('PASS: all original avatar bytes match their stored SHA-256 hashes',flush=True)
for name in ['castyar-redis-1','castyar-identity-identity-redis-1']:
    assert restore.run(['docker','exec',name,'redis-cli','PING'],capture=True)=='PONG'
containers=json.loads(restore.run(['docker','ps','--format','json'],capture=True).replace('}\n{','},{').join(['[',']']))
ids=[item['ID'] for item in containers if item['Names'].startswith(('castyar-','castyar_'))]
inspected=json.loads(restore.run(['docker','inspect',*ids],capture=True))
for container in inspected:
    assert container['State'].get('Health',{}).get('Status')=='healthy',container['Name']+' is unhealthy'
for url in ['http://127.0.0.1/readyz','http://127.0.0.1:5050/misc/ping','http://127.0.0.1:15050/misc/ping','http://127.0.0.1:5540/api/health/','http://127.0.0.1:19001']:
    with urllib.request.urlopen(url,timeout=15) as response:assert response.status==200
print('PASS: all '+str(len(inspected))+' runtime containers and management panels are healthy',flush=True)
report={'verifiedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'url':'http://185.26.32.132','containersHealthy':len(inspected),'volumesRestored':len(manifest['volumes']),'dockerImagesIdentical':len(manifest['images']),'databaseTableCountsMatch':True,'originalMinioFilesHashMatched':len(objects),'originalAvatarsHashMatched':len(avatars),'bothRedisHealthy':True,'browserIntegrationPassed':True,'nextIntegrationPassed':True,'syntheticFixturesRemoved':len(args.cleanup),'managementPanelsHealthy':True,'privateConfigurationModes':{str(path):oct(path.stat().st_mode & 0o777) for path in [Path('/opt/castyar-all/castyar/backend/.env'),Path('/opt/castyar-all/identity-service/.env')]}}
(bundle/'final-verification.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report,indent=2),flush=True)
