"""Run homepage fixtures in a disposable PostgreSQL container, without production access."""
import gzip,hashlib,json,os,secrets,shutil,subprocess,tarfile,time
from pathlib import Path
b=Path('/opt/castyar-transfer/public-site-20261123');os.umask(0o077)
with gzip.open(b/'httpapi.test.gz','rb') as src,(b/'httpapi.test').open('wb') as dst:shutil.copyfileobj(src,dst)
(b/'httpapi.test').chmod(0o700)
source=b/'test-source';source.mkdir(exist_ok=True)
with tarfile.open(b/'tests-source.tar.gz') as t:t.extractall(source,filter='data')
(source/'castyar/backend/internal/httpapi').mkdir(parents=True,exist_ok=True)
name='public-site-test-'+secrets.token_hex(4);password=secrets.token_hex(24)
def run(args,**kwargs):return subprocess.check_output(args,text=True,**kwargs).strip()
try:
 run(['docker','run','--rm','-d','--name',name,'--memory','256m','--pids-limit','128','-p','127.0.0.1::5432','-e','POSTGRES_PASSWORD','-e','POSTGRES_DB=public_site_test','castyar-postgres:18.6-secure'],env=dict(os.environ,POSTGRES_PASSWORD=password))
 for i in range(45):
  if subprocess.run(['docker','exec',name,'pg_isready','-h','127.0.0.1','-U','postgres','-d','public_site_test'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
  time.sleep(1)
 port=json.loads(run(['docker','inspect',name]))[0]['NetworkSettings']['Ports']['5432/tcp'][0]['HostPort']
 env=dict(os.environ,PUBLIC_SITE_TEST_DATABASE_URL='postgres://postgres:'+password+'@127.0.0.1:'+port+'/public_site_test?sslmode=disable')
 with (b/'public-site-tests.log').open('w') as log:
  result=subprocess.run([str(b/'httpapi.test'),'-test.v','-test.run','^TestPublicSite','-test.timeout','3m'],cwd=source/'castyar/backend/internal/httpapi',env=env,stdout=log,stderr=subprocess.STDOUT)
 output=(b/'public-site-tests.log').read_text();print(output[-12000:],flush=True)
 assert result.returncode==0 and '--- SKIP' not in output,'Required public site database tests failed'
 import hashlib
 (b/'public-site-tests-passed.json').write_text(json.dumps({'binary':hashlib.sha256((b/'httpapi.test').read_bytes()).hexdigest(),'passed':True}))
finally:subprocess.run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
with gzip.open(b/'integration.test.gz','rb') as src,(b/'integration.test').open('wb') as dst:shutil.copyfileobj(src,dst)
(b/'integration.test').chmod(0o700)
env=dict(os.environ,TESTCONTAINERS_RYUK_DISABLED='true',IDENTITY_TEST_IMAGE='castyar-identity:dev')
with (b/'projects-tests.log').open('w') as log:
 result=subprocess.run([str(b/'integration.test'),'-test.v','-test.run','^TestProjectsNotificationsEndToEnd$','-test.timeout','8m'],cwd=source/'castyar/backend/tests/integration',env=env,stdout=log,stderr=subprocess.STDOUT)
output=(b/'projects-tests.log').read_text();print(output[-8000:],flush=True)
assert result.returncode==0 and '--- SKIP' not in output,'Required dashboard integration test failed'
(b/'projects-tests-passed.json').write_text(json.dumps({'binary':hashlib.sha256((b/'integration.test').read_bytes()).hexdigest(),'passed':True}))
