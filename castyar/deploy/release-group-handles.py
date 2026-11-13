"""Stage and deploy unique handles without changing production SMS authentication.

Run stage before activate. Database tests use a disposable, unexposed database.
Rollback restores source and images; the additive schema remains compatible.
"""
import argparse, datetime as dt, hashlib, json, os, secrets, shutil, subprocess, tarfile, time, urllib.request
from pathlib import Path

os.umask(0o077)
p=argparse.ArgumentParser();p.add_argument('bundle',type=Path);p.add_argument('action',choices=['stage','activate']);args=p.parse_args()
b=args.bundle.resolve();root=Path('/opt/castyar-all')
assert b.parent==Path('/opt/castyar-transfer') and b.name.startswith('group-handles-')
m=json.loads((b/'manifest.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for n,h in m['files'].items():assert sha(b/n)==h,n
for n,h in m['dependencies'].items():assert sha(root/n)==h,n
statefile=b/'state.json';state=json.loads(statefile.read_text()) if statefile.exists() else {}
def save():statefile.write_text(json.dumps(state,indent=2)+'\n')
def run(cmd):
    result=subprocess.run(cmd,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    print(result.stdout,flush=True)
    if result.returncode:raise RuntimeError('Command failed: '+cmd[0])
    return result.stdout.strip()
def inspect(cmd):return subprocess.check_output(cmd,text=True).strip()
def compose(*cmd):return run(['docker','compose','--project-directory',str(root/'castyar'),*cmd])
def get(path):
    with urllib.request.urlopen('https://185.26.32.132'+path,timeout=20) as r:return json.load(r)
def sql(query):return inspect(['docker','exec','castyar-postgres-1','sh','-c','exec psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc '+__import__('shlex').quote(query)])

if args.action=='stage':
    assert not state,'Stage already attempted; inspect its state before retrying'
    state={'startedAt':dt.datetime.now(dt.timezone.utc).isoformat()};save()
    build=b/'build';build.mkdir()
    with tarfile.open(b/'backend-source.tar.gz') as t:t.extractall(build,filter='data')
    recipe=b/'tests.Dockerfile'
    recipe.write_text('FROM castyar-security-unit-tests:20261113\nWORKDIR /src/castyar/backend\nCOPY backend/ ./\nENV GOMAXPROCS=2 GOFLAGS="-p=2"\nRUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build go mod download && go test ./... && go build -trimpath -buildvcs=false -ldflags="-s -w" -o /out/app ./cmd/app && go test -c -ldflags="-s -w" -o /out/httpapi.test ./internal/httpapi\n')
    run(['docker','build','-t','castyar-handles-tests:20261114','-f',str(recipe),str(build)])
    network='castyar-handles-test-20261114';db='castyar-handles-test-db-20261114'
    password=secrets.token_urlsafe(24)
    run(['docker','network','create',network])
    try:
        # These credentials belong only to this disposable test database.
        result=subprocess.run(['docker','run','-d','--rm','--name',db,'--network',network,'--network-alias','db','-e','POSTGRES_DB=handles_test','-e','POSTGRES_USER=handles_test','-e','POSTGRES_PASSWORD='+password,'postgres:18.6-alpine3.24'],capture_output=True,text=True)
        assert result.returncode==0,'Disposable database failed to start'
        for attempt in range(40):
            if subprocess.run(['docker','exec',db,'pg_isready','-U','handles_test','-d','handles_test'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
            time.sleep(1)
        # Pass only disposable credentials, and keep them out of command logs.
        result=subprocess.run(['docker','run','--rm','--network',network,'-e','HANDLE_TEST_DATABASE_URL=postgres://handles_test:'+password+'@db:5432/handles_test?sslmode=disable','-w','/src/castyar/backend/internal/httpapi','--entrypoint','/out/httpapi.test','castyar-handles-tests:20261114','-test.run','TestProfileHandlesDatabase','-test.v'],capture_output=True,text=True)
        print(result.stdout,result.stderr,flush=True);assert result.returncode==0,'Disposable database regressions failed'
    finally:
        subprocess.run(['docker','stop',db],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        run(['docker','network','rm',network])
    state['testsPassed']=True;save()
    state['oldImages']={service:inspect(['docker','inspect','--format','{{.Image}}','castyar-'+service+'-1']) for service in ['api','frontend']}
    for service,image in state['oldImages'].items():run(['docker','tag',image,'castyar-'+('backend' if service=='api' else service)+':before-'+b.name])
    save()
    recipe=b/'backend.Dockerfile'
    recipe.write_text('FROM castyar-backend:before-'+b.name+'\nUSER root\nCOPY --from=castyar-handles-tests:20261114 --chmod=755 /out/app /usr/local/bin/app\nCOPY backend/migrations/ /app/migrations/\nUSER 10001:10001\n')
    run(['docker','build','--network','none','-t','castyar-backend:'+b.name,'-f',str(recipe),str(build)])
    front=b/'frontend';front.mkdir()
    with tarfile.open(b/'frontend-runtime.tar.gz') as t:t.extractall(front,filter='data')
    recipe=b/'frontend.Dockerfile';recipe.write_text('FROM castyar-frontend:before-'+b.name+'\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nUSER 10001:10001\n')
    run(['docker','build','--network','none','-t','castyar-frontend:'+b.name,'-f',str(recipe),str(front)])
    state['staged']=True;save();print('STAGED: tests passed; production containers unchanged',flush=True)
else:
    assert state.get('staged') and not state.get('complete') and not state.get('rolledBack')
    cfg=get('/api/v1/auth/config');assert cfg['mode']=='phone' and cfg['allowPassword'] is False
    for service,image in state['oldImages'].items():assert inspect(['docker','inspect','--format','{{.Image}}','castyar-'+service+'-1'])==image,'Live image changed after stage'
    before=b/'before';before.mkdir()
    for n in m['sourceFiles']:
        original=root/n;state.setdefault('sourceFiles',{})[n]=original.is_file()
        if original.is_file():dest=before/n;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(original,dest)
    with (before/'application.dump').open('wb') as out:subprocess.run(['docker','exec','castyar-postgres-1','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=out,check=True)
    save()
    try:
        for tag in ['backend','frontend']:run(['docker','tag','castyar-'+tag+':'+b.name,'castyar-'+tag+':dev'])
        compose('run','--rm','--no-deps','-T','--entrypoint','app','api','migrate','up')
        state['migrationApplied']=True;save()
        with tarfile.open(b/'source.tar.gz') as t:
            assert set(t.getnames())==set(m['sourceFiles']);t.extractall(root,filter='data')
        state['sourceChanged']=True;save()
        for service in ['api','frontend']:compose('up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service)
        assert sql("SELECT count(*)=count(DISTINCT handle) AND count(*) FILTER(WHERE handle IS NULL OR handle='')=0 FROM profiles")=='t'
        for attempt in range(20):
            try:
                assert get('/readyz')['status']=='ready';cfg=get('/api/v1/auth/config');assert cfg['mode']=='phone' and cfg['allowPassword'] is False;break
            except (OSError,AssertionError):
                if attempt==19:raise
                time.sleep(2)
        state['complete']=True;state['finishedAt']=dt.datetime.now(dt.timezone.utc).isoformat();save()
        print('PASS: unique handles deployed, migration verified, SMS-only retained',flush=True)
    except BaseException:
        for service,image in state['oldImages'].items():run(['docker','tag',image,'castyar-'+('backend' if service=='api' else service)+':dev'])
        if state.get('sourceChanged'):
            for n,existed in state['sourceFiles'].items():
                if existed:shutil.copy2(before/n,root/n)
        for service in ['api','frontend']:compose('up','-d','--no-deps','--no-build','--pull','never','--wait','--wait-timeout','180',service)
        state['rolledBack']=True;save();raise
