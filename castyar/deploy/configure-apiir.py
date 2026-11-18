"""Activate the owner's api.ir key without printing it or making a paid inquiry."""
import argparse
import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import urllib.request

os.umask(0o077)
parser = argparse.ArgumentParser()
parser.add_argument('--key-file', type=Path, default=Path('/root/apiir-token'))
args = parser.parse_args()
token = args.key_file.read_text().strip()
assert len(token) >= 16 and not any(c.isspace() for c in token), 'A valid raw api.ir key is required'
request = urllib.request.Request('https://s.api.ir/api/Sandbox/Echo', data=b'{"name":"Castyar"}', headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'}, method='POST')
with urllib.request.urlopen(request, timeout=20) as response:
    result = json.load(response)
assert result.get('success') is True and (result.get('data') or {}).get('tokenStatus') is True, 'api.ir did not validate this key; production configuration was not changed'
root = Path('/opt/castyar-all')
env = root / 'castyar/backend/.env'
backup = env.with_name('.env.before-apiir-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S'))
shutil.copy2(env, backup)
backup.chmod(0o600)
try:
    lines = [line for line in env.read_text().splitlines() if line.split('=', 1)[0].strip() != 'APIIR_TOKEN']
    # Compose env files support literal values in single quotes, without interpolation.
    assert "'" not in token and '\\' not in token, 'Unexpected key characters'
    env.write_text('\n'.join(lines) + "\nAPIIR_TOKEN='" + token + "'\n")
    env.chmod(0o600)
    command = ['docker', 'compose', '--project-directory', str(root / 'castyar')]
    subprocess.run(command + ['config', '--quiet'], check=True)
    subprocess.run(command + ['up', '-d', '--no-deps', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '150', 'api'], check=True)
    with urllib.request.urlopen('https://185.26.32.132/api/v1/auth/config', timeout=20) as response:
        config = json.load(response)
    assert config['mode'] == 'phone' and config['allowPassword'] is False
    print('PASS: api.ir key validated and installed; SMS-only login retained. No paid identity inquiry was sent.')
except BaseException:
    shutil.copy2(backup, env)
    subprocess.run(['docker', 'compose', '--project-directory', str(root / 'castyar'), 'up', '-d', '--no-deps', '--no-build', '--wait', 'api'], check=True)
    raise
