"""Deploy centered selectors and sample exclusion without changing data or SMS policy."""
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request

os.umask(0o077)
bundle = Path(sys.argv[1]).resolve()
assert bundle.parent == Path('/opt/castyar-transfer') and bundle.name.startswith('site-cleanup-')
root = Path('/opt/castyar-all')
manifest = json.loads((bundle / 'manifest.json').read_text())
assert (bundle / 'backend-tests-passed.json').is_file(), 'Backend tests must pass first'
assert not (bundle / 'state.json').exists(), 'Inspect previous release state before retrying'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
for name, digest in manifest['files'].items():
    assert sha(bundle / name) == digest, name
for name, digest in manifest['baseline'].items():
    assert sha(root / name) == digest, 'Production source changed: ' + name


def run(args):
    result = subprocess.run(args, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    print(result.stdout, flush=True)
    assert result.returncode == 0, 'Command failed: ' + args[0]
    return result.stdout.strip()


def quiet(args):
    return subprocess.check_output(args, text=True).strip()


def get(base, path):
    with urllib.request.urlopen(base + path, timeout=20) as response:
        assert response.status == 200
        return response.read()


def ready(base):
    for attempt in range(30):
        try:
            assert json.loads(get(base, '/readyz'))['status'] == 'ready'
            config = json.loads(get(base, '/api/v1/auth/config'))
            assert config['mode'] == 'phone' and config['allowPassword'] is False
            for path in ['/account', '/profile', '/skills', '/groups', '/jobs', '/my-jobs']:
                get(base, path)
            return
        except (OSError, AssertionError):
            if attempt == 29:
                raise
            time.sleep(2)


def compose(*args):
    run(['docker', 'compose', '--project-directory', str(root / 'castyar'), *args])


def sql(query):
    return quiet(['docker', 'exec', 'castyar-postgres-1', 'sh', '-c', 'exec psql -X -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$1"', 'sh', query])


def fingerprints():
    result = {}
    for name in sql("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename").splitlines():
        table = '"' + name.replace('"', '""') + '"'
        records = sql("SELECT COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]')::text FROM public." + table + ' t')
        result[name] = hashlib.sha256(records.encode()).hexdigest()
    return result


ready('https://185.26.32.132')
before = bundle / 'before'
before.mkdir()
state = {'oldImages': {}, 'sources': {}, 'activated': False}
nginx = Path('/etc/nginx/sites-available/identity-web.conf')
shutil.copy2(nginx, before / 'nginx.conf')


def save():
    (bundle / 'state.json').write_text(json.dumps(state, indent=2) + '\n')


def restore_proxy():
    shutil.copy2(before / 'nginx.conf', nginx)
    run(['nginx', '-t'])
    run(['systemctl', 'reload', 'nginx'])


for service, tag in [('api', 'backend'), ('frontend', 'frontend')]:
    state['oldImages'][service] = quiet(['docker', 'inspect', '--format', '{{.Image}}', 'castyar-' + service + '-1'])
    run(['docker', 'tag', state['oldImages'][service], 'castyar-' + tag + ':before-' + bundle.name])
for name in manifest['sourceFiles']:
    original = root / name
    assert original.resolve().is_relative_to(root)
    state['sources'][name] = original.is_file()
    if original.is_file():
        dest = before / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(original, dest)
save()
runtime = bundle / 'frontend'
runtime.mkdir()
with tarfile.open(bundle / 'frontend-runtime.tar.gz') as archive:
    archive.extractall(runtime, filter='data')
recipe = bundle / 'frontend.Dockerfile'
recipe.write_text('FROM castyar-frontend:before-' + bundle.name + '\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nUSER 10001:10001\n')
run(['docker', 'build', '--network', 'none', '-t', 'castyar-frontend:' + bundle.name, '-f', str(recipe), str(runtime)])
recipe = bundle / 'backend.Dockerfile'
recipe.write_text('FROM castyar-backend:before-' + bundle.name + '\nUSER root\nCOPY --from=castyar-cleanup-tests:20261114 --chmod=755 /out/app /usr/local/bin/app\nUSER 10001:10001\n')
run(['docker', 'build', '--network', 'none', '-t', 'castyar-backend:' + bundle.name, '-f', str(recipe), str(bundle)])

# Validate candidate containers on loopback with the existing private runtime settings.
checks = []
try:
    for service, tag, port in [('api', 'backend', 13110), ('frontend', 'frontend', 13111)]:
        container = json.loads(quiet(['docker', 'inspect', 'castyar-' + service + '-1']))[0]
        envfile = bundle / (service + '-check.env')
        envfile.write_text('\n'.join(container['Config']['Env']) + '\n')
        networks = list(container['NetworkSettings']['Networks'])
        name = 'castyar-cleanup-check-' + service
        checks.append(name)
        try:
            run(['docker', 'create', '--name', name, '--network', networks[0], '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '256', '--memory', '384m', '--tmpfs', '/tmp:size=64m', '--env-file', str(envfile), '-p', '127.0.0.1:' + str(port) + ':8080', 'castyar-' + tag + ':' + bundle.name])
            for network in networks[1:]:
                run(['docker', 'network', 'connect', network, name])
            run(['docker', 'start', name])
        finally:
            envfile.unlink(missing_ok=True)
    ready('http://127.0.0.1:13111')
    config = json.loads(get('http://127.0.0.1:13110', '/api/v1/auth/config'))
    assert config['mode'] == 'phone' and config['allowPassword'] is False
    assert json.loads(get('http://127.0.0.1:13110', '/readyz'))['status'] == 'ready'
    state['stagedContainersPassed'] = True
    save()
finally:
    for name in checks:
        subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

try:
    for name, digest in manifest['baseline'].items():
        assert sha(root / name) == digest, name
    state['maintenance'] = True
    save()
    text = nginx.read_text()
    assert 'server {' in text
    nginx.write_text(text.replace('server {', 'server {\n    return 503;', 1))
    run(['nginx', '-t'])
    run(['systemctl', 'reload', 'nginx'])
    compose('stop', 'frontend', 'api')
    state['rowFingerprints'] = fingerprints()
    with (before / 'application.dump').open('wb') as out:
        subprocess.run(['docker', 'exec', 'castyar-postgres-1', 'sh', '-c', 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'], stdout=out, check=True)
    state['activated'] = True
    save()
    for tag in ['backend', 'frontend']:
        run(['docker', 'tag', 'castyar-' + tag + ':' + bundle.name, 'castyar-' + tag + ':dev'])
    with tarfile.open(bundle / 'source.tar.gz') as archive:
        assert set(archive.getnames()) == set(manifest['sourceFiles'])
        archive.extractall(root, filter='data')
    compose('up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '180', 'api', 'frontend')
    ready('http://127.0.0.1:13000')
    assert fingerprints() == state['rowFingerprints'], 'Application records changed during release'
    state['allApplicationRowsPreserved'] = True
    restore_proxy()
    ready('https://185.26.32.132')
    state['complete'] = True
    state['verifiedAt'] = dt.datetime.now(dt.timezone.utc).isoformat()
    state['samplesExcluded'] = int(sql('SELECT count(*) FROM job_calls WHERE is_sample'))
    save()
    print('PASS: centered dropdowns and sample exclusion deployed; all database rows retained; SMS-only login and HTTPS readiness verified.', flush=True)
except BaseException:
    if state['activated']:
        for service, tag in [('api', 'backend'), ('frontend', 'frontend')]:
            run(['docker', 'tag', state['oldImages'][service], 'castyar-' + tag + ':dev'])
        for name, existed in state['sources'].items():
            if existed:
                shutil.copy2(before / name, root / name)
            else:
                (root / name).unlink(missing_ok=True)
    compose('up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '180', 'api', 'frontend')
    restore_proxy()
    state['rolledBack'] = True
    save()
    raise
