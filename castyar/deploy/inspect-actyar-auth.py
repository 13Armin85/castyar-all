#!/usr/bin/env python3
"""Read-only shared-auth migration inventory. Never prints environment values.

Run on the actual identity source host before modifying its deployment. This
script does not start/stop containers, send SMS, write files or change DNS.
"""
import argparse
import hmac
import json
import re
import subprocess
from pathlib import Path


def read_environment(path):
    values = {}
    with path.open(encoding='utf-8') as handle:
        for line in handle:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            name, value = line.removeprefix('export ').split('=', 1)
            name, value = name.strip(), value.strip()
            if not re.fullmatch(r'[A-Z_][A-Z0-9_]{0,100}', name):
                continue
            if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
                value = value[1:-1]
            values[name] = value
    return values


def sms_metadata(file_values, runtime_values):
    names = sorted(name for name in file_values.keys() | runtime_values.keys()
                   if 'SMS' in name and re.fullmatch(r'[A-Z_][A-Z0-9_]{0,100}', name))
    return [{
        'name': name,
        'present_in_env_file': bool(file_values.get(name)),
        'present_in_container_environment': bool(runtime_values.get(name)),
        'matches_env_file_literal': hmac.compare_digest(
            file_values[name].encode(), runtime_values[name].encode())
            if name in file_values and name in runtime_values else None,
        'env_file_uses_interpolation': '${' in file_values.get(name, ''),
        'configured_as_file': name.endswith('_FILE'),
    } for name in names]


def docker(*args):
    result = subprocess.run(['docker', *args], text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError('Docker inventory command failed; raw output withheld.')
    return result.stdout


def inventory(env_path, deployment_root, explicit_containers):
    file_values = read_environment(env_path) if env_path.is_file() else {}
    containers = []
    identifiers = docker('ps', '-q').split()
    for container in json.loads(docker('inspect', *identifiers)) if identifiers else []:
        labels = container.get('Config', {}).get('Labels') or {}
        workdir = labels.get('com.docker.compose.project.working_dir', '')
        compose_files = labels.get('com.docker.compose.project.config_files', '')
        name = container.get('Name', '').lstrip('/')
        if name not in explicit_containers and not any(
                str(deployment_root) in value for value in [workdir, compose_files]):
            continue
        runtime = dict(entry.split('=', 1) for entry in container.get('Config', {}).get('Env', []) if '=' in entry)
        containers.append({
            'name': name,
            'image': container.get('Config', {}).get('Image'),
            'image_id': container.get('Image'),
            'running': container.get('State', {}).get('Running'),
            'started_at': container.get('State', {}).get('StartedAt'),
            'compose_project': labels.get('com.docker.compose.project'),
            'compose_working_directory': workdir,
            'compose_files': compose_files,
            'sms_configuration': sms_metadata(file_values, runtime),
            'mounts': [{key: mount.get(key) for key in ['Type', 'Name', 'Source', 'Destination', 'RW']}
                       for mount in container.get('Mounts', [])],
            'published_ports': container.get('NetworkSettings', {}).get('Ports'),
        })
    return {
        'env_path': str(env_path),
        'env_exists': env_path.is_file(),
        'deployment_root': str(deployment_root),
        'deployment_exists': deployment_root.is_dir(),
        'sms_env_file_metadata': sms_metadata(file_values, {}),
        'containers': containers,
        'limitations': [
            'Environment presence/matching proves injection, not application-level secret loading.',
            'For *_FILE settings inspect the configured read-only mount and startup loader privately.',
            'Health or configured credentials do not prove real SMS delivery or successful verification.',
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env', type=Path, default=Path('/opt/actyar/auth/shared/app.env'))
    parser.add_argument('--root', type=Path, default=Path('/opt/actyar/auth'))
    parser.add_argument('--container', action='append', default=[])
    args = parser.parse_args()
    try:
        result = inventory(args.env, args.root, set(args.container))
    except Exception:
        raise SystemExit('Read-only inventory failed. Environment/container contents were not printed.') from None
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
