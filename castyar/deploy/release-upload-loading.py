"""Deploy frontend upload feedback with a staged container and image/source rollback."""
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
assert bundle.parent == Path('/opt/castyar-transfer') and bundle.name.startswith('upload-loading-')
root = Path('/opt/castyar-all')
manifest = json.loads((bundle / 'manifest.json').read_text())
sha = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
for name, digest in manifest['files'].items():
    assert sha(bundle / name) == digest, name
for name, digest in manifest['dependencies'].items():
    assert sha(root / 'castyar/frontend' / name) == digest, 'Production changed: ' + name
for name in manifest['sourceFiles']:
    if name.startswith('castyar/frontend/') and name.removeprefix('castyar/frontend/') not in manifest['dependencies']:
        assert not (root / name).exists(), 'New file already exists: ' + name
assert not (bundle / 'state.json').exists(), 'Inspect existing release before retrying'

def run(args):
    return subprocess.check_output(args, text=True).strip()

def get(base, path):
    with urllib.request.urlopen(base + path, timeout=25) as response:
        assert response.status == 200, path
        return response.read()

def auth_check(base):
    config = json.loads(get(base, '/api/v1/auth/config'))
    assert config['mode'] == 'phone' and config['allowPassword'] is False

def ready(base):
    for attempt in range(30):
        try:
            assert json.loads(get(base, '/readyz'))['status'] == 'ready'
            auth_check(base)
            for path in ['/profile', '/skills', '/groups', '/jobs']:
                get(base, path)
            return
        except (OSError, AssertionError):
            if attempt == 29:
                raise
            time.sleep(2)

def start():
    print(run(['docker', 'compose', '--project-directory', str(root / 'castyar'), 'up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '150', 'frontend']), flush=True)

auth_check('https://185.26.32.132')
before = bundle / 'before'
before.mkdir()
old = run(['docker', 'inspect', 'castyar-frontend-1'])
container = json.loads(old)[0]
state = {'oldImage': container['Image'], 'sourceFiles': {}, 'activated': False}
def save():
    (bundle / 'state.json').write_text(json.dumps(state, indent=2))

save()
backup = 'castyar-frontend:before-' + bundle.name
candidate = 'castyar-frontend:' + bundle.name
check_name = 'castyar-' + bundle.name + '-check'
run(['docker', 'tag', container['Image'], backup])
for name in manifest['sourceFiles']:
    original = root / name
    state['sourceFiles'][name] = original.is_file()
    if original.is_file():
        target = before / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(original, target)
save()
runtime = bundle / 'runtime'
runtime.mkdir()
with tarfile.open(bundle / 'runtime.tar.gz') as archive:
    archive.extractall(runtime, filter='data')
recipe = bundle / 'Dockerfile'
recipe.write_text('FROM ' + backup + '\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nUSER 10001:10001\n')
try:
    print(run(['docker', 'build', '--network', 'none', '-t', candidate, '-f', str(recipe), str(runtime)]), flush=True)
    # Use the existing runtime configuration without printing or changing secrets.
    envfile = bundle / 'check.env'
    envfile.write_text('\n'.join(container['Config']['Env']) + '\n')
    envfile.chmod(0o600)
    network = next(iter(container['NetworkSettings']['Networks']))
    try:
        run(['docker', 'run', '-d', '--name', check_name, '--network', network, '--env-file', str(envfile), '-p', '127.0.0.1:13108:8080', candidate])
        ready('http://127.0.0.1:13108')
        state['stagedContainerPassed'] = True
        save()
    finally:
        subprocess.run(['docker', 'rm', '-f', check_name], check=False, stdout=subprocess.DEVNULL)
        envfile.unlink(missing_ok=True)
    # Recheck source before activation to prevent overwriting a concurrent release.
    for name, digest in manifest['dependencies'].items():
        assert sha(root / 'castyar/frontend' / name) == digest, name
    state['activated'] = True
    save()
    run(['docker', 'tag', candidate, 'castyar-frontend:dev'])
    with tarfile.open(bundle / 'source.tar.gz') as archive:
        assert set(archive.getnames()) == set(manifest['sourceFiles'])
        archive.extractall(root, filter='data')
    start()
    ready('https://185.26.32.132')
    state['complete'] = True
    save()
    print('PASS: upload loading deployed; Docker healthy; SMS-only login retained.', flush=True)
except BaseException:
    if state['activated']:
        run(['docker', 'tag', state['oldImage'], 'castyar-frontend:dev'])
        for name, existed in state['sourceFiles'].items():
            if existed:
                shutil.copy2(before / name, root / name)
            else:
                (root / name).unlink(missing_ok=True)
        start()
        state['rolledBack'] = True
    save()
    raise
