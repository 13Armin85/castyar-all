"""Create a consistent, portable migration bundle for both Castyar Docker projects.
Uses only the Python standard library and the existing Docker CLI. No credentials
are embedded, logged, or written to the manifest. Private .env files are copied
inside the source archive; keep the resulting bundle private.
"""
from __future__ import annotations
import argparse
import datetime as dt
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tarfile
import time

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'castyar'/'.cache'/'deployment'/dt.datetime.now(dt.timezone.utc).strftime('transfer-%Y%m%d-%H%M%S')
APP=['docker','compose','-f',str(ROOT/'castyar'/'compose.yaml')]
IDENTITY=['docker','compose','-f',str(ROOT/'identity-service'/'compose.yaml')]
HELPER='postgres:18.6-alpine3.24'
PROJECTS={'castyar','castyar-identity'}

def run(args,*,capture=False,input=None):
    result=subprocess.run(args,cwd=ROOT,input=input,text=isinstance(input,str) or input is None,capture_output=capture,check=True,encoding='utf-8' if isinstance(input,str) or input is None else None)
    return result.stdout.strip() if capture else None

def sql(container,query):
    return run(['docker','exec','-i',container,'sh','-c','exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1 -Atq'],capture=True,input=query+'\n')

def counts(container):
    tables=sql(container,"SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename;").splitlines()
    parts=["SELECT '"+name.replace("'","''")+"' AS name,count(*) AS n FROM public.\""+name.replace('"','""')+'\"' for name in tables]
    return json.loads(sql(container,'SELECT jsonb_object_agg(name,n)::text FROM ('+' UNION ALL '.join(parts)+') AS totals;'))

def digest(path):
    with path.open('rb') as stream:return hashlib.file_digest(stream,'sha256').hexdigest()

def source_archive(target):
    ignored={'.cache','node_modules','.next','artifacts','__pycache__','.venv','bin','dist'}
    files=0
    with tarfile.open(target,'w:gz',compresslevel=1) as archive:
        for directory,dirs,names in __import__('os').walk(ROOT):
            dirs[:]=sorted(name for name in dirs if name not in ignored)
            for name in sorted(names):
                path=Path(directory)/name
                if path.suffix in {'.exe','.test','.tsbuildinfo'}:continue
                archive.add(path,arcname=path.relative_to(ROOT).as_posix(),recursive=False)
                files+=1
    return files

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--remote-inventory',type=Path,help='Verified remote image IDs; export only differing images')
    args=parser.parse_args()
    OUT.mkdir(parents=True,exist_ok=False)
    ids=run(['docker','ps','-a','--format','{{.ID}}'],capture=True).splitlines()
    inspected=json.loads(run(['docker','inspect',*ids],capture=True))
    containers=[item for item in inspected if item.get('Config',{}).get('Labels',{}).get('com.docker.compose.project') in PROJECTS]
    volumes=sorted({mount['Name'] for item in containers for mount in item.get('Mounts',[]) if mount['Type']=='volume'})
    expected={'castyar_postgres-data','castyar_redis-data','castyar_minio-data','castyar_pgadmin-data','castyar_redisinsight-data','castyar-identity_identity-postgres-data','castyar-identity_identity-redis-data','castyar-identity_identity-pgadmin-data'}
    assert set(volumes)==expected,f'Unexpected project volume set: {volumes}'
    tags=sorted(set(run(APP+['config','--images'],capture=True).splitlines()+run(IDENTITY+['config','--images'],capture=True).splitlines()))
    images={tag:json.loads(run(['docker','image','inspect',tag],capture=True))[0]['Id'] for tag in tags}
    manifest={'createdAt':dt.datetime.now(dt.timezone.utc).isoformat(),'hostArchitecture':run(['docker','version','--format','{{.Server.Arch}}'],capture=True),'images':images,'volumes':[]}
    print('Migration directory: '+str(OUT),flush=True)
    print('Projects: castyar and castyar-identity; persistent volumes: '+str(len(volumes)),flush=True)
    stopped=False
    try:
        stopped=True
        print('Stopping project writers briefly for a consistent snapshot...',flush=True)
        run(APP+['stop','frontend','api','pgadmin','redisinsight'])
        run(IDENTITY+['stop','identity-api','identity-pgadmin'])
        manifest['databaseCounts']={'castyar':counts('castyar-postgres-1'),'identity':counts('castyar-identity-identity-postgres-1')}
        manifest['redisKeyCounts']={name:int(run(['docker','exec',name,'redis-cli','DBSIZE'],capture=True)) for name in ['castyar-redis-1','castyar-identity-identity-redis-1']}
        run(APP+['stop'])
        run(IDENTITY+['stop'])
        for volume in volumes:
            filename=volume+'.tar.gz'
            print('Backing up '+volume,flush=True)
            run(['docker','run','--rm','--user','0','--entrypoint','sh','--mount',f'type=volume,src={volume},dst=/snapshot,readonly','--mount',f'type=bind,src={OUT},dst=/backup',HELPER,'-c',f'tar -czf /backup/{filename} -C /snapshot .'])
            archive=OUT/filename
            manifest['volumes'].append({'name':volume,'archive':filename,'bytes':archive.stat().st_size,'sha256':digest(archive)})
    finally:
        if stopped:
            print('Restoring the local Docker projects...',flush=True)
            run(IDENTITY+['up','-d','--no-build','--pull','never','--wait','--wait-timeout','240'])
            run(APP+['up','-d','--no-build','--pull','never','--wait','--wait-timeout','240'])
    source=OUT/'source.tar.gz'
    print('Packing the complete source tree, Git history and private configuration...',flush=True)
    manifest['source']={'archive':source.name,'files':source_archive(source),'bytes':source.stat().st_size,'sha256':digest(source)}
    image_file=OUT/'images.tar.gz'
    remote=json.loads(args.remote_inventory.read_text(encoding='utf-8')) if args.remote_inventory else {}
    export_tags=[tag for tag in tags if remote.get('images',{}).get(tag)!=images[tag]]
    assert export_tags,'No image changes; use a source-only deployment instead of an empty Docker image archive'
    manifest['unchangedImagesVerified']=sorted(set(tags)-set(export_tags))
    print('Exporting '+str(len(export_tags))+' changed runtime images; '+str(len(tags)-len(export_tags))+' identical images remain on the server...',flush=True)
    process=subprocess.Popen(['docker','image','save',*export_tags],cwd=ROOT,stdout=subprocess.PIPE)
    total=0;last=time.monotonic()
    try:
        with gzip.open(image_file,'wb',compresslevel=1) as output:
            while chunk:=process.stdout.read(1024*1024):
                output.write(chunk);total+=len(chunk)
                if time.monotonic()-last>10:
                    print(f'Image export: {total//(1024*1024)} MiB processed',flush=True);last=time.monotonic()
        assert process.wait()==0,'Docker image export failed'
    finally:
        if process.poll() is None:process.terminate()
    manifest['imageArchive']={'archive':image_file.name,'bytes':image_file.stat().st_size,'sha256':digest(image_file)}
    (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
    (OUT/'SHA256SUMS').write_text(''.join(f'{digest(file)}  {file.name}\n' for file in sorted(OUT.iterdir()) if file.is_file() and file.name!='SHA256SUMS'),encoding='ascii')
    latest=ROOT/'castyar'/'.cache'/'deployment'/'latest-transfer.txt'
    latest.write_text(str(OUT),encoding='utf-8')
    print('Bundle ready: '+str(OUT),flush=True)
    print('Database table counts: '+json.dumps(manifest['databaseCounts'],sort_keys=True),flush=True)
    print('Total transfer size: '+str(sum(file.stat().st_size for file in OUT.iterdir())//(1024*1024))+' MiB',flush=True)
if __name__=='__main__':main()
