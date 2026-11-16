"""Run only isolated Reference 7 tests. No production configuration is read."""
import hashlib,json,os,subprocess,tarfile
from pathlib import Path
os.umask(0o077)
bundle=Path('/opt/castyar-transfer/reference7-20261116')
manifest=json.loads((bundle/'test-manifest.json').read_text())
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
for name in ['tests-source.tar.gz','integration.test']:
 assert sha(bundle/name)==manifest[name],name
source=bundle/'tests-source'
source.mkdir(exist_ok=True)
with tarfile.open(bundle/'tests-source.tar.gz') as archive:
 archive.extractall(source,filter='data')
os.chmod(bundle/'integration.test',0o700)
env=dict(os.environ,TESTCONTAINERS_RYUK_DISABLED='true',IDENTITY_TEST_IMAGE='castyar-identity:dev')
result=subprocess.run([str(bundle/'integration.test'),'-test.v','-test.run','^TestProjectsNotificationsEndToEnd$','-test.timeout','8m'],cwd=source/'castyar/backend/tests/integration',env=env)
if result.returncode:raise SystemExit(result.returncode)
(bundle/'integration-passed.json').write_text(json.dumps(manifest,indent=2)+'\n')
print('PASS: isolated real PostgreSQL/Redis/identity/storage project and notification workflow',flush=True)
