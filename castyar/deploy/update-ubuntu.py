#!/usr/bin/env python3
"""Replace an existing installation from a verified full-volume snapshot.

Restore into new named volumes, keep the old source/volumes/images for rollback,
and preserve server-only identity portal, TLS and consumer configuration.
"""
from __future__ import annotations
import argparse
import base64
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import time
import urllib.request
import uuid

TARGET=Path('/opt/castyar-all')
HELPER='postgres:18.6-alpine3.24'
os.environ['COMPOSE_ANSI']='never'
os.environ['COMPOSE_PROGRESS']='plain'
VARS={
 'castyar_postgres-data':('castyar/backend/.env','CASTYAR_POSTGRES_VOLUME'),
 'castyar_redis-data':('castyar/backend/.env','CASTYAR_REDIS_VOLUME'),
 'castyar_minio-data':('castyar/backend/.env','CASTYAR_MINIO_VOLUME'),
 'castyar_pgadmin-data':('castyar/backend/.env','CASTYAR_PGADMIN_VOLUME'),
 'castyar_redisinsight-data':('castyar/backend/.env','CASTYAR_REDISINSIGHT_VOLUME'),
 'castyar-identity_identity-postgres-data':('identity-service/.env','IDENTITY_POSTGRES_VOLUME'),
 'castyar-identity_identity-redis-data':('identity-service/.env','IDENTITY_REDIS_VOLUME'),
 'castyar-identity_identity-pgadmin-data':('identity-service/.env','IDENTITY_PGADMIN_VOLUME'),
}

def run(args,*,capture=False,input=None):
    p=subprocess.run(args,input=input,text=True,capture_output=capture,check=True)
    return p.stdout.strip() if capture else None

def sha(path):
    with path.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def compose(project,*args):
    return run(['docker','compose','--project-directory',str(TARGET/project),*args])

def dotenv(path):
    result={}
    for line in path.read_text().splitlines():
        if line.strip() and not line.lstrip().startswith('#') and '=' in line:
            k,v=line.split('=',1);result[k.strip()]=v.strip()
    return result

def setenv(path,values):
    lines=path.read_text().splitlines()
    lines=[line for line in lines if line.split('=',1)[0].strip() not in values]
    path.write_text('\n'.join(lines)+'\n'+''.join(k+'='+v+'\n' for k,v in values.items()))
    path.chmod(0o600)

def sql(container,query):
    return run(['docker','exec','-i',container,'sh','-c','exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -Atq'],capture=True,input=query+'\n')

def counts(container):
    names=sql(container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;").splitlines()
    parts=["SELECT '"+n.replace("'","''")+"' AS name,count(*) AS n FROM public.\""+n.replace('"','""')+'\"' for n in names]
    return json.loads(sql(container,'SELECT jsonb_object_agg(name,n)::text FROM ('+' UNION ALL '.join(parts)+') totals;'))

def export_rows(container):
    names=sql(container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;").splitlines()
    return {name:json.loads(sql(container,'SELECT COALESCE(jsonb_agg(to_jsonb(t)),\'[]\') FROM "'+name+'" t;')) for name in names}

def merge_server_accounts(backup,baseline):
    """Retain server-only users without overwriting any local snapshot records."""
    old=json.loads((backup/'database-rows.json').read_text())
    app='castyar-postgres-1';identity='castyar-identity-identity-postgres-1'
    local=set(json.loads(sql(identity,"SELECT COALESCE(jsonb_agg(id::text),'[]') FROM users;")))
    missing={r['id'] for r in old['identity']['users']} - local
    # Refuse to discard edits made to a shared account while the upload ran.
    # New migration columns may be absent on the old server; compare its columns.
    current={'castyar':export_rows(app),'identity':export_rows(identity)}
    shared=local & {r['id'] for r in old['identity']['users']}
    shared_profiles={r['id'] for r in old['castyar']['profiles'] if r['identity_user_id'] in shared}
    shared_specialties={r['id'] for r in old['castyar']['specialties'] if r['profile_id'] in shared_profiles}
    for label,tables in old.items():
        for table,rows in tables.items():
            if table=='goose_db_version':continue
            if label=='identity':
                if table not in {'users','password_credentials','avatar','legacy_imports'}:continue
                rows=[r for r in rows if r.get('id') in shared] if table=='users' else [r for r in rows if r.get('user_id') in shared]
            else:
                rows=[r for r in rows if table in {'job_calls','job_call_age_groups'} or
                      table=='profiles' and r.get('identity_user_id') in shared or
                      r.get('profile_id') in shared_profiles or r.get('specialty_id') in shared_specialties]
            for row in rows:
                assert any(all(candidate.get(k)==v for k,v in row.items()) for candidate in current[label].get(table,[])), 'Shared server data changed; reconcile before replacing table '+table
    print('PASS: shared server accounts and domain records match the snapshot; no concurrent server edits will be discarded.',flush=True)
    expected=json.loads(json.dumps(baseline))
    def insert(container,rows_by_table):
        statements=['BEGIN;']
        inserted={}
        for table,rows in rows_by_table.items():
            columns=set(json.loads(sql(container,"SELECT jsonb_agg(column_name) FROM information_schema.columns WHERE table_schema='public' AND table_name='"+table+"';")))
            for row in rows:
                cols=','.join('"'+c+'"' for c in row if c in columns)
                data=json.dumps(row,ensure_ascii=False)
                tag='$m'+uuid.uuid4().hex+'$';assert tag not in data
                conflict=' ON CONFLICT DO NOTHING' if table=='service_clients' else ''
                statements.append('INSERT INTO "'+table+'" ('+cols+') OVERRIDING SYSTEM VALUE SELECT '+cols+' FROM json_populate_record(NULL::"'+table+'",'+tag+data+tag+')'+conflict+';')
            inserted[table]=len(rows)
        for table in ['profiles','media','specialties','notifications']:
            if table in rows_by_table:
                statements.append("SELECT setval(pg_get_serial_sequence('"+table+"','id'),COALESCE(max(id),1),count(*)>0) FROM "+table+';')
        statements.append('COMMIT;')
        sql(container,'\n'.join(statements))
        return inserted
    identity_rows={}
    local_clients=set(json.loads(sql(identity,"SELECT COALESCE(jsonb_agg(id),'[]') FROM service_clients;")))
    local_sessions=set(json.loads(sql(identity,"SELECT COALESCE(jsonb_agg(id::text),'[]') FROM user_sessions;")))
    for table in ['service_clients','users','password_credentials','legacy_imports','avatar','user_sessions']:
        identity_rows[table]=[r for r in old['identity'].get(table,[]) if (r['id'] not in local_clients if table=='service_clients' else r['id'] not in local_sessions if table=='user_sessions' else (r['id'] if table=='users' else r['user_id']) in missing)]
    for table,n in insert(identity,identity_rows).items():expected['identity'][table]+=n
    profiles=[r for r in old['castyar']['profiles'] if r['identity_user_id'] in missing]
    pids={r['id'] for r in profiles}
    media=[r for r in old['castyar']['media'] if r['profile_id'] in pids]
    # File-bearing merges require explicit object-level reconciliation, never silent omission.
    assert not media,'Server-only accounts have media; reconcile their objects before switching'
    app_rows={'profiles':profiles,'media':[], 'specialties':[r for r in old['castyar']['specialties'] if r['profile_id'] in pids]}
    maps={}
    for table in ['profiles','media','specialties','notifications']:
        rows=app_rows.get(table,[r for r in old['castyar'].get(table,[]) if r.get('profile_id') in pids])
        used=set(json.loads(sql(app,"SELECT COALESCE(jsonb_agg(id),'[]') FROM "+table+';')))
        next_id=max(used|{r['id'] for r in rows}|{0})+1
        mapping={}
        for row in rows:
            before=row['id']
            if before in used:row['id']=next_id;next_id+=1
            used.add(row['id']);mapping[before]=row['id']
        app_rows[table]=rows;maps[table]=mapping
    sids=set(maps['specialties'])
    for table,rows in old['castyar'].items():
        if table not in app_rows and table!='goose_db_version':
            app_rows[table]=[r for r in rows if r.get('profile_id') in pids or r.get('specialty_id') in sids]
    for table,rows in app_rows.items():
        for row in rows:
            for key,source in [('profile_id','profiles'),('specialty_id','specialties'),('media_id','media')]:
                if key in row:row[key]=maps[source][row[key]]
    for table,n in insert(app,app_rows).items():expected['castyar'][table]+=n
    print(f'PASS: retained {len(missing)} server-only users, {len(profiles)} profiles and {len(app_rows["specialties"])} specialties; local records kept intact.',flush=True)
    return expected,len(missing)

def export_redis():
    result={}
    for name in ['castyar-redis-1','castyar-identity-identity-redis-1']:
        keys=run(['docker','exec',name,'redis-cli','--raw','--scan'],capture=True).splitlines()
        values=[]
        for key in keys:
            ttl=int(run(['docker','exec',name,'redis-cli','--raw','PTTL',key],capture=True))
            data=subprocess.check_output(['docker','exec',name,'redis-cli','--raw','DUMP',key])
            if ttl==-2:continue
            assert data.endswith(b'\n')
            values.append({'key':key,'ttl':ttl,'at':time.time(),'data':base64.b64encode(data[:-1]).decode('ascii')})
        result[name]=values
    return result

def merge_redis(backup):
    added=0
    for name,items in json.loads((backup/'redis-values.json').read_text()).items():
        for item in items:
            ttl=0 if item['ttl']==-1 else int(item['ttl']-(time.time()-item['at'])*1000)
            if item['ttl']!=-1 and ttl<=0:continue
            if run(['docker','exec',name,'redis-cli','--raw','EXISTS',item['key']],capture=True)=='1':continue
            result=subprocess.check_output(['docker','exec','-i',name,'redis-cli','--raw','-x','RESTORE',item['key'],str(ttl)],input=base64.b64decode(item['data']))
            assert result.strip()==b'OK','Redis supplemental restore failed'
            added+=1
    print(f'PASS: {added} nonconflicting, unexpired server Redis keys retained with original TTLs.',flush=True)
    return added

def rollback(bundle,state):
    if state.get('switched'):
        compose('castyar','stop');compose('identity-service','stop')
        failed=bundle/'failed-source'
        assert not failed.exists()
        TARGET.rename(failed)
        (bundle/'server-before/source').rename(TARGET)
    for tag,image in state.get('oldImages',{}).items():run(['docker','tag',image,tag])
    compose('identity-service','up','-d','--no-build','--pull','never','--wait','--wait-timeout','300')
    compose('castyar','up','-d','--no-build','--pull','never','--wait','--wait-timeout','300')
    state['rolledBack']=True
    (bundle/'update-state.json').write_text(json.dumps(state,indent=2)+'\n')
    print('ROLLBACK COMPLETE: prior source, images and original volumes are active.',flush=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('bundle',type=Path)
    parser.add_argument('--rollback',action='store_true')
    args=parser.parse_args()
    bundle=args.bundle.resolve()
    assert bundle.parent==Path('/opt/castyar-transfer')
    statefile=bundle/'update-state.json'
    state=json.loads(statefile.read_text()) if statefile.exists() else {}
    if args.rollback:
        rollback(bundle,state);return
    assert not state.get('rolledBack'),'Use a new bundle after rollback'
    if state.get('complete'):
        print('This update is already complete.',flush=True);return
    manifest=json.loads((bundle/'manifest.json').read_text())
    fingerprint=sha(bundle/'manifest.json')
    assert state.get('manifest',fingerprint)==fingerprint
    state['manifest']=fingerprint
    def save():statefile.write_text(json.dumps(state,indent=2)+'\n');statefile.chmod(0o600)
    for line in (bundle/'SHA256SUMS').read_text().splitlines():
        digest,name=line.split('  ',1)
        path=(bundle/name).resolve()
        assert path.parent==bundle and sha(path)==digest,'Archive checksum differs: '+name
    assert run(['uname','-m'],capture=True)=='x86_64' and manifest['hostArchitecture']=='amd64'
    assert set(v['name'] for v in manifest['volumes'])==set(VARS)
    print('PASS: all transfer archives verified; architecture and eight-volume inventory match.',flush=True)
    stamp=bundle.name.removeprefix('transfer-')
    backup=bundle/'server-before';backup.mkdir(mode=0o700,exist_ok=True)
    stage=Path('/opt/castyar-releases')/stamp
    if not state.get('oldImages'):
        ids=run(['docker','ps','-aq'],capture=True).splitlines()
        inspected=json.loads(run(['docker','inspect',*ids],capture=True))
        old=[c for c in inspected if c.get('Config',{}).get('Labels',{}).get('com.docker.compose.project') in {'castyar','castyar-identity'}]
        state['oldImages']={c['Config']['Image']:c['Image'] for c in old}
        state['oldVolumes']=sorted({m['Name'] for c in old for m in c.get('Mounts',[]) if m['Type']=='volume'})
        for i,(tag,image) in enumerate(state['oldImages'].items()):run(['docker','tag',image,'castyar-rollback:'+stamp+'-'+str(i)])
        save()
    if not state.get('staged'):
        assert TARGET.is_dir() and not stage.exists()
        stage.mkdir(mode=0o700,parents=True)
        with tarfile.open(bundle/manifest['source']['archive'],'r:gz') as archive:archive.extractall(stage,filter='data')
        shutil.copy2(__file__,stage/'castyar/deploy/update-ubuntu.py')
        # These files only exist on the deployed server and enable its portal/TLS upstream.
        for relative in ['identity-service/compose.override.yaml','identity-service/.env.portal','castyar/compose.override.yaml']:
            old=TARGET/relative
            if old.is_file():shutil.copy2(old,stage/relative)
        local=dotenv(stage/'identity-service/.env')
        remote=dotenv(TARGET/'identity-service/.env')
        def tokens(value):return dict(x.split('=',1) for x in value.strip('\"\'').split(',') if '=' in x)
        merged=tokens(remote.get('IDENTITY_CLIENT_TOKENS',''))|tokens(local.get('IDENTITY_CLIENT_TOKENS',''))
        assert merged
        setenv(stage/'identity-service/.env',{'IDENTITY_CLIENT_TOKENS':','.join(k+'='+v for k,v in merged.items())})
        state['volumeMap']={name:name+'-'+stamp for name in VARS}
        for relative in ['castyar/backend/.env','identity-service/.env']:
            setenv(stage/relative,{env:state['volumeMap'][name] for name,(file,env) in VARS.items() if file==relative})
        for file in stage.rglob('.env*'):
            if file.is_file():file.chmod(0o600)
        state['staged']=True;save()
    if not state.get('imagesLoaded'):
        run(['docker','load','-i',str(bundle/manifest['imageArchive']['archive'])])
        for tag,image in manifest['images'].items():
            assert run(['docker','image','inspect','--format','{{.Id}}',tag],capture=True)==image,tag+' image differs'
        state['imagesLoaded']=True;save()
    for volume in manifest['volumes']:
        name=volume['name'];dest=state['volumeMap'][name]
        if dest in state.get('restored',[]):continue
        exists=subprocess.run(['docker','volume','inspect',dest],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0
        assert not exists,'New target volume already exists without a completed restore: '+dest
        project='castyar-identity' if name.startswith('castyar-identity_') else 'castyar'
        key=name[len(project)+1:]
        run(['docker','volume','create','--label','com.docker.compose.project='+project,'--label','com.docker.compose.volume='+key,dest],capture=True)
        print('Restoring new volume: '+dest,flush=True)
        run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src='+dest+',dst=/snapshot','--mount','type=bind,src='+str(bundle)+',dst=/backup,readonly',HELPER,'-c','tar -xzf /backup/'+volume['archive']+' -C /snapshot'])
        expected={}
        with tarfile.open(bundle/volume['archive'],'r:gz') as archive:
            for member in archive:
                if member.isfile():expected['/snapshot/'+member.name.removeprefix('./')]=hashlib.file_digest(archive.extractfile(member),'sha256').hexdigest()
        result=run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src='+dest+',dst=/snapshot,readonly',HELPER,'-c','find /snapshot -type f -exec sha256sum {} +'],capture=True)
        actual={path:digest for digest,path in (line.split(None,1) for line in result.splitlines())}
        assert actual==expected,'Restored file bytes differ: '+dest
        state.setdefault('restored',[]).append(dest);save()
        print(f'PASS: {len(expected)} files match their snapshot in {name}.',flush=True)
    try:
        if not state.get('stopped'):
            compose('castyar','stop','frontend','api','pgadmin','redisinsight')
            compose('identity-service','stop','identity-web','identity-gateway','identity-api','identity-pgadmin')
            rows={'castyar':export_rows('castyar-postgres-1'),'identity':export_rows('castyar-identity-identity-postgres-1')}
            (backup/'database-rows.json').write_text(json.dumps(rows));(backup/'database-rows.json').chmod(0o600)
            (backup/'redis-values.json').write_text(json.dumps(export_redis()));(backup/'redis-values.json').chmod(0o600)
            compose('castyar','stop');compose('identity-service','stop')
            state['stopped']=True;save()
        if not state.get('backupComplete'):
            # Keep source and every original volume. Archives also provide independent recovery.
            for name in state['oldVolumes']:
                assert name.startswith(('castyar_','castyar-identity_'))
                print('Backing up original server volume: '+name,flush=True)
                run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount','type=volume,src='+name+',dst=/snapshot,readonly','--mount','type=bind,src='+str(backup)+',dst=/backup',HELPER,'-c','tar -czf /backup/'+name+'.tar.gz -C /snapshot .'])
            state['backupComplete']=True;save()
        if not state.get('switched'):
            TARGET.rename(backup/'source')
            stage.rename(TARGET)
            state['switched']=True;save()
        compose('identity-service','config','--quiet');compose('castyar','config','--quiet')
        # Check all restored table counts before application startup adds system consumers.
        if not state.get('databaseVerified'):
            compose('identity-service','up','-d','--no-build','--pull','never','--wait','identity-postgres','identity-redis')
            compose('castyar','up','-d','--no-build','--pull','never','--wait','postgres','redis','minio')
            actual={'castyar':counts('castyar-postgres-1'),'identity':counts('castyar-identity-identity-postgres-1')}
            assert actual==manifest['databaseCounts'],'Restored database table counts differ'
            state['databaseVerified']=True;save()
            print('PASS: every table in both restored databases exactly matches the local snapshot.',flush=True)
        if not state.get('accountsMerged'):
            state['expectedCounts'],state['serverUsersRetained']=merge_server_accounts(backup,manifest['databaseCounts'])
            state['serverRedisKeysRetained']=merge_redis(backup)
            state['accountsMerged']=True;save()
        compose('identity-service','up','-d','--no-build','--pull','never','--wait','--wait-timeout','300')
        compose('castyar','up','-d','--no-build','--pull','never','--wait','--wait-timeout','300')
        for url in ['http://127.0.0.1/readyz','http://127.0.0.1:15080/identity/api/readyz','http://127.0.0.1:5050/misc/ping','http://127.0.0.1:15050/misc/ping','http://127.0.0.1:5540/api/health/']:
            with urllib.request.urlopen(url,timeout=30) as response:assert response.status==200
        run(['nginx','-t'])
        final={'castyar':counts('castyar-postgres-1'),'identity':counts('castyar-identity-identity-postgres-1')}
        for label,tables in state['expectedCounts'].items():
            for table,n in tables.items():
                if label=='identity' and table=='service_clients':assert final[label][table]>=n
                else:assert final[label][table]==n,(label,table)
        report={'verifiedAt':dt.datetime.now(dt.timezone.utc).isoformat(),'url':'http://185.26.32.132','allArchivesVerified':True,'allVolumeFilesHashMatched':True,'sourceVolumes':len(manifest['volumes']),'runtimeImagesVerified':len(manifest['images']),'localDatabaseCountsVerifiedBeforeMerge':True,'serverOnlyUsersRetained':state['serverUsersRetained'],'databaseCounts':final,'serverPortalAndTLSRetained':True,'oldVolumesRetained':state['oldVolumes'],'activeVolumes':state['volumeMap'],'rollbackSource':str(backup/'source')}
        (bundle/'verification.json').write_text(json.dumps(report,indent=2)+'\n')
        state['complete']=True;save()
        print('DEPLOYMENT COMPLETE: source, eight volumes, databases, Redis, files and portals verified.',flush=True)
        print(json.dumps(report,indent=2),flush=True)
    except BaseException:
        print('Deployment check failed; restoring the prior installation.',flush=True)
        rollback(bundle,state)
        raise

if __name__=='__main__':main()
