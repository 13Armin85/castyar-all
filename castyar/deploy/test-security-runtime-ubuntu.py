"""Exercise candidate security changes only in disposable Docker infrastructure."""
import argparse, gzip, hashlib, json, os, secrets, shutil, subprocess, tarfile, time
from pathlib import Path

os.umask(0o077)
parser = argparse.ArgumentParser()
parser.add_argument('bundle', type=Path)
b = parser.parse_args().bundle.resolve()
assert b.parent == Path('/opt/castyar-transfer') and b.name.startswith('security-runtime-')
m = json.loads((b/'manifest.json').read_text())
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
for name, digest in m['artifacts'].items():
    assert sha(b/name) == digest, name
for name, digest in m['binaries'].items():
    with gzip.open(b/(name+'.gz'),'rb') as src, (b/name).open('wb') as dst:
        shutil.copyfileobj(src,dst)
    assert sha(b/name) == digest, name
    os.chmod(b/name,0o700)
source=b/'test-source'
source.mkdir(exist_ok=True)
with tarfile.open(b/'tests-source.tar.gz') as tar:
    tar.extractall(source,filter='data')

def run(args, **kwargs):
    return subprocess.check_output(args, text=True, **kwargs).strip()

base=run(['docker','inspect','--format','{{.Image}}','castyar-identity-identity-api-1'])
base_tag='castyar-identity:security-test-base-20261121'
run(['docker','tag',base,base_tag])
candidate='castyar-identity:security-candidate-20261121'
image=b/'identity-candidate'
image.mkdir(exist_ok=True)
shutil.copy2(b/'identity',image/'identity')
(image/'Dockerfile').write_text('FROM '+base_tag+'\nUSER root\nCOPY --chmod=0755 identity /usr/local/bin/identity\nUSER 10001:10001\n')
run(['docker','build','--network','none','-t',candidate,str(image)])
env=dict(os.environ,TESTCONTAINERS_RYUK_DISABLED='true',IDENTITY_TEST_IMAGE=candidate)
def test(binary, pattern, cwd, env, logname):
    with (b/logname).open('w') as log:
        result=subprocess.run([str(b/binary),'-test.v','-test.run',pattern,'-test.timeout','8m'],cwd=cwd,env=env,stdout=log,stderr=subprocess.STDOUT)
    log=(b/logname).read_text()
    print(log[-6000:],flush=True)
    assert result.returncode == 0 and '--- SKIP' not in log, 'Required database tests failed or skipped: '+logname

test('integration.test','^TestProjectsNotificationsEndToEnd$',source/'castyar/backend/tests/integration',env,'projects-integration.log')
print('PASS: project privacy, rate limiting and restricted API DB role',flush=True)
suffix=secrets.token_hex(4)
pg='security-test-pg-'+suffix
redis='security-test-redis-'+suffix
password=secrets.token_hex(24)
try:
    run(['docker','run','--rm','-d','--name',pg,'--memory','256m','--pids-limit','128','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=phone_auth_test','castyar-postgres:18.6-secure'],env=dict(os.environ,POSTGRES_PASSWORD=password))
    run(['docker','run','--rm','-d','--name',redis,'--memory','64m','--pids-limit','128','-p','127.0.0.1::6379','castyar-redis:8.8.4-secure','redis-server','--save','','--appendonly','no'])
    for attempt in range(60):
        if subprocess.run(['docker','exec',pg,'pg_isready','-h','127.0.0.1','-U','postgres','-d','phone_auth_test'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode == 0: break
        time.sleep(1)
    else: raise RuntimeError('Disposable PostgreSQL did not start')
    port=lambda name,p: json.loads(run(['docker','inspect',name]))[0]['NetworkSettings']['Ports'][p][0]['HostPort']
    testenv=dict(os.environ,PHONE_TEST_DATABASE_URL='postgres://postgres:'+password+'@127.0.0.1:'+port(pg,'5432/tcp')+'/phone_auth_test?sslmode=disable',PHONE_TEST_REDIS_ADDR='127.0.0.1:'+port(redis,'6379/tcp'))
    test('identity.test','^(TestRestrictedDatabaseLifecycle|TestPhoneDatabaseLifecycle|TestPhoneOperatorAcceptance)$',source/'identity-service/internal/service',testenv,'identity-integration.log')
    print('PASS: restricted identity DB role, SMS challenge lifecycle and pending-schema rejection',flush=True)
finally:
    for name in [pg,redis]:
        subprocess.run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
receipt={'artifacts':m['artifacts'],'binaries':m['binaries'],'identityBase':base,'identityCandidate':run(['docker','image','inspect','--format','{{.Id}}',candidate])}
(b/'integration-passed.json').write_text(json.dumps(receipt,indent=2)+'\n')
