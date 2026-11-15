"""Stage and activate the subscription clock frontend with image/source rollback."""
import argparse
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

os.umask(0o077)
parser = argparse.ArgumentParser()
parser.add_argument('action', choices=['stage', 'activate', 'rollback'])
parser.add_argument('bundle', type=Path)
args = parser.parse_args()
bundle = args.bundle.resolve()
assert bundle.parent == Path('/opt/castyar-transfer') and bundle.name.startswith('plan-countdown-')
root = Path('/opt/castyar-all')
manifest = json.loads((bundle / 'manifest.json').read_text())
statefile = bundle / 'state.json'
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
candidate = 'castyar-frontend:' + bundle.name
check_name = 'castyar-' + bundle.name + '-check'
base = 'https://185.26.32.132'
check_base = 'http://127.0.0.1:13112'


def run(command):
    return subprocess.check_output(command, text=True).strip()


def get(url):
    with urllib.request.urlopen(url, timeout=20) as response:
        assert response.status == 200
        return response.read()


def auth(url):
    value = json.loads(get(url + '/api/v1/auth/config'))
    assert value['mode'] == 'phone' and value['allowPassword'] is False
    return {key: value.get(key) for key in ['mode', 'allowPassword', 'provider']}


def ready(url):
    for attempt in range(25):
        try:
            assert json.loads(get(url + '/readyz'))['status'] == 'ready'
            assert auth(url) == state['auth']
            for path in ['/', '/account', '/plans', '/profile', '/skills', '/groups', '/jobs']:
                get(url + path)
            return
        except (OSError, AssertionError):
            if attempt == 24:
                raise
            time.sleep(2)


def save():
    statefile.write_text(json.dumps(state, indent=2) + '\n')


def sources_unchanged():
    for name, digest in manifest['baseline'].items():
        assert sha(root / 'castyar/frontend' / name) == digest, 'Live source changed: ' + name


def containers():
    ids = run(['docker', 'ps', '-aq']).splitlines()
    records = json.loads(run(['docker', 'inspect', *ids]))
    return {c['Name']: c for c in records if c['Config'].get('Labels', {}).get('com.docker.compose.project') in ['castyar', 'castyar-identity']}


def unaffected():
    current = containers()
    assert set(current) == set(state['containers']), 'Compose services changed'
    for name, previous in state['containers'].items():
        container = current[name]
        if name != '/castyar-frontend-1':
            assert container['Id'] == previous['id'], 'Unrelated service changed: ' + name
        mounts = sorted(m['Name'] for m in container['Mounts'] if m['Type'] == 'volume')
        assert mounts == previous['volumes'], 'Volumes changed: ' + name
    for name, digest in state['privateConfiguration'].items():
        assert sha(root / name) == digest, 'Private configuration changed'


def start():
    print(run(['docker', 'compose', '--project-directory', str(root / 'castyar'), 'up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '150', 'frontend']), flush=True)


def remove_check():
    subprocess.run(['docker', 'rm', '-f', check_name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def rollback():
    run(['docker', 'tag', state['oldImage'], 'castyar-frontend:dev'])
    for name, existed in state['sourceFiles'].items():
        destination = root / name
        if existed:
            shutil.copy2(bundle / 'before' / name, destination)
        else:
            destination.unlink(missing_ok=True)
    start()
    ready(base)
    state['rolledBack'] = True
    save()
    remove_check()


for name, digest in manifest['files'].items():
    assert sha(bundle / name) == digest, 'Bundle checksum mismatch: ' + name

if args.action == 'stage':
    assert not statefile.exists(), 'Inspect existing release before retrying'
    sources_unchanged()
    deployed = containers()
    frontend = deployed['/castyar-frontend-1']
    state = {
        'oldImage': frontend['Image'], 'auth': auth(base), 'activated': False,
        'startedAt': dt.datetime.now(dt.timezone.utc).isoformat(),
        'containers': {name: {'id': c['Id'], 'volumes': sorted(m['Name'] for m in c['Mounts'] if m['Type'] == 'volume')} for name, c in deployed.items()},
        'privateConfiguration': {name: sha(root / name) for name in ['castyar/backend/.env', 'identity-service/.env', 'castyar/compose.yaml', 'identity-service/compose.yaml']},
        'sourceFiles': {},
    }
    before = bundle / 'before'
    before.mkdir()
    backup = 'castyar-frontend:before-' + bundle.name
    run(['docker', 'tag', frontend['Image'], backup])
    for name in manifest['sourceFiles']:
        original = root / name
        assert original.resolve().is_relative_to(root)
        state['sourceFiles'][name] = original.is_file()
        if original.is_file():
            destination = before / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(original, destination)
    save()
    runtime = bundle / 'runtime'
    runtime.mkdir()
    with tarfile.open(bundle / 'runtime.tar.gz') as archive:
        assert all(Path(n).parts[0] == '.next' for n in archive.getnames())
        archive.extractall(runtime, filter='data')
    recipe = bundle / 'Dockerfile'
    recipe.write_text('FROM ' + backup + '\nUSER root\nRUN rm -rf /app/.next\nCOPY --chown=10001:10001 .next /app/.next\nUSER 10001:10001\n')
    print(run(['docker', 'build', '--network', 'none', '-t', candidate, '-f', str(recipe), str(runtime)]), flush=True)
    envfile = bundle / 'check.env'
    envfile.write_text('\n'.join(frontend['Config']['Env']) + '\n')
    networks = list(frontend['NetworkSettings']['Networks'])
    try:
        run(['docker', 'create', '--name', check_name, '--network', networks[0], '--read-only', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '256', '--memory', '384m', '--tmpfs', '/tmp:size=64m', '--env-file', str(envfile), '-p', '127.0.0.1:13112:8080', candidate])
        for network in networks[1:]:
            run(['docker', 'network', 'connect', network, check_name])
        run(['docker', 'start', check_name])
        ready(check_base)
        unaffected()
        state['stagedContainerPassed'] = True
        save()
        print('PASS: candidate ready on loopback; SMS-only login retained; production untouched.', flush=True)
    except BaseException:
        remove_check()
        raise
    finally:
        envfile.unlink(missing_ok=True)
else:
    state = json.loads(statefile.read_text())
    if args.action == 'rollback':
        rollback()
    else:
        assert state.get('stagedContainerPassed') and not state['activated']
        assert (bundle / 'browser-tests-passed.json').is_file(), 'Candidate browser tests required'
        sources_unchanged()
        unaffected()
        assert containers()['/castyar-frontend-1']['Image'] == state['oldImage']
        ready(check_base)
        try:
            state['activated'] = True
            save()
            run(['docker', 'tag', candidate, 'castyar-frontend:dev'])
            with tarfile.open(bundle / 'source.tar.gz') as archive:
                assert set(archive.getnames()) == set(manifest['sourceFiles'])
                archive.extractall(root, filter='data')
            start()
            ready(base)
            unaffected()
            assert run(['docker', 'exec', 'castyar-frontend-1', 'cat', '/app/.next/BUILD_ID']) == manifest['buildId']
            state.update(complete=True, verifiedAt=dt.datetime.now(dt.timezone.utc).isoformat(), newImage=containers()['/castyar-frontend-1']['Image'])
            save()
            remove_check()
            print('PASS: countdown deployed; only frontend replaced; volumes and SMS-only authentication preserved.', flush=True)
        except BaseException:
            rollback()
            raise
