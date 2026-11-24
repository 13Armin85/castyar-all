"""Remove positively identified demo data; default is a read-only inventory.

Run on the existing Ubuntu Docker host with --plan, --check, then --apply.
--check exercises the complete application deletion in a rolled-back transaction.
Real profiles, projects, calls, media and identity records are fingerprinted inside
the transactions. Object storage credentials are read in memory from the API.
"""
import argparse
import hashlib
import ipaddress
import json
import os
import subprocess
from pathlib import Path

import boto3

os.umask(0o077)
WORK = Path('/opt/castyar-transfer/raw-site-20261124')
APP = 'castyar-postgres-1'
IDENTITY = 'castyar-identity-identity-postgres-1'


def sql(query, container=APP):
    return subprocess.check_output([
        'docker', 'exec', '-i', container, 'sh', '-c',
        'exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At',
    ], input=query, text=True).strip()


def rows(query, container=APP):
    return json.loads(sql("SELECT COALESCE(jsonb_agg(x),'[]') FROM (" + query + ') x', container))


def inspect(name):
    return json.loads(subprocess.check_output(['docker', 'inspect', name], text=True))[0]


def ids(values):
    return ','.join(str(int(v)) for v in values) or 'NULL'


def quoted(value):
    return "'" + str(value).replace("'", "''") + "'"


def fingerprint(table, condition):
    return "SELECT md5(COALESCE(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text,'[]')) FROM " + table + ' t WHERE ' + condition


def guarded_deletes(statements, protected, commit):
    query = ['BEGIN ISOLATION LEVEL REPEATABLE READ;', "SET LOCAL lock_timeout='10s';", "SET LOCAL statement_timeout='90s';"]
    for i, statement in enumerate(protected):
        query.append('CREATE TEMP TABLE protected_' + str(i) + ' AS ' + statement + ';')
    query += statements
    for i, statement in enumerate(protected):
        query.append("DO $$ BEGIN IF (" + statement + ') IS DISTINCT FROM (SELECT * FROM protected_' + str(i) + ") THEN RAISE EXCEPTION 'Protected data changed: " + str(i) + "'; END IF; END $$;")
    query.append('COMMIT;' if commit else 'ROLLBACK;')
    return '\n'.join(query)


def storage():
    env = dict(v.split('=', 1) for v in inspect('castyar-api-1')['Config']['Env'])
    network = inspect('castyar-minio-1')['NetworkSettings']
    bindings = network['Ports'].get('9000/tcp') or []
    if bindings:
        binding = bindings[0]
        assert binding['HostIp'] in ['127.0.0.1', '::1'], 'Storage must remain loopback-only'
        endpoint = 'http://127.0.0.1:' + binding['HostPort']
    else:
        # The hardened deployment has no published storage port. Use only the
        # inspected private container address from the Docker host.
        address = next(v['IPAddress'] for v in network['Networks'].values() if v['IPAddress'])
        assert ipaddress.ip_address(address).is_private
        endpoint = 'http://' + address + ':9000'
    client = boto3.client('s3', endpoint_url=endpoint,
        aws_access_key_id=env['S3_ACCESS_KEY'], aws_secret_access_key=env['S3_SECRET_KEY'],
        region_name=env.get('S3_REGION', 'us-east-1'))
    return client, env['S3_BUCKET']


def collect():
    fixtures = rows("SELECT id::text FROM users WHERE (phone IS NULL OR phone='') AND email ~ '^(smoke[0-9]+|ui-smoke-[0-9]+|zip-smoke-[0-9]+)@(example\\.test|example\\.com)$' ORDER BY id", IDENTITY)
    uuids = ','.join(quoted(v['id']) for v in fixtures) or 'NULL'
    profiles = rows("SELECT p.id,p.handle,p.identity_user_id::text FROM profiles p WHERE p.identity_user_id::text IN (" + uuids + ") OR (p.handle ~ '^mock_(artist|group)_[0-9]+$' AND EXISTS(SELECT 1 FROM site_content c WHERE c.kind='config' AND c.slug IN ('mock-profile-'||p.handle,'mock-group-'||p.handle) AND c.data->>'identityId'=p.identity_user_id::text)) ORDER BY p.id")
    pids = ids(v['id'] for v in profiles)
    projects = rows("SELECT id FROM projects WHERE profile_id IN (" + pids + ") OR data->>'mockKey' LIKE 'mock-%' ORDER BY id")
    calls = rows("SELECT id FROM job_calls WHERE is_sample OR source_key LIKE 'mock-%' OR project_id IN (" + ids(v['id'] for v in projects) + ') ORDER BY id')
    content = rows("SELECT id,kind,slug,data->'portfolio'->>'id' AS artist_alias,data->'group'->>'id' AS group_alias FROM site_content WHERE is_example OR slug LIKE 'mock-%' ORDER BY id")
    media = rows('SELECT id,object_key,size FROM media WHERE profile_id IN (' + pids + ') ORDER BY id')
    known = {v['object_key'] for v in media}
    prefixes = ['mock-reference-20261123/'] + [v['id'] + '/' for v in fixtures]
    client, bucket = storage()
    objects = []
    for page in client.get_paginator('list_objects_v2').paginate(Bucket=bucket):
        for obj in page.get('Contents', []):
            if obj['Key'] in known or any(obj['Key'].startswith(p) for p in prefixes):
                objects.append({'key': obj['Key'], 'size': obj['Size'], 'etag': obj['ETag']})
    keys = known | {v['key'] for v in objects}
    if keys:
        assert int(sql('SELECT count(*) FROM media WHERE profile_id NOT IN (' + pids + ') AND object_key IN (' + ','.join(quoted(k) for k in keys) + ')')) == 0, 'A real account references a selected object'
    assert int(sql('SELECT count(*) FROM central_identity_links WHERE central_user_id::text IN (' + uuids + ') OR local_identity_id::text IN (' + uuids + ')')) == 0, 'An SMS identity is linked to a legacy fixture'
    return {'profiles': profiles, 'projects': projects, 'calls': calls, 'content': content,
        'media': media, 'identityFixtures': fixtures, 'objects': sorted(objects, key=lambda v: v['key']), 'bucket': bucket}


def application_cleanup(plan, commit):
    pids = ids(v['id'] for v in plan['profiles'])
    projects = ids(v['id'] for v in plan['projects'])
    calls = ids(v['id'] for v in plan['calls'])
    content = ids(v['id'] for v in plan['content'])
    safe = 'profile_id NOT IN (' + pids + ')'
    protected = [fingerprint('profiles', 'id NOT IN (' + pids + ')')]
    for table in ['profile_accounts', 'profile_details', 'profile_appearance', 'profile_preferences', 'profile_catalog', 'profile_languages', 'profile_personal_skills', 'profile_identity_verifications', 'account_events', 'specialties', 'media', 'art_groups', 'site_publication']:
        protected.append(fingerprint(table, safe))
    protected += [fingerprint('projects', 'id NOT IN (' + projects + ')'), fingerprint('job_calls', 'id NOT IN (' + calls + ')'), fingerprint('site_content', 'id NOT IN (' + content + ')')]
    targets = []
    for row in plan['profiles']:
        targets += [('talent', row['handle']), ('group', row['handle'])]
    for row in plan['content']:
        for kind, key in [('talent', 'artist_alias'), ('group', 'group_alias')]:
            if row[key]: targets.append((kind, row[key]))
        if row['kind'] in ['article', 'workshop']: targets.append((row['kind'], row['slug']))
    targets += [('call', str(v['id'])) for v in plan['calls']]
    target_condition = ' OR '.join('(kind=' + quoted(k) + ' AND target=' + quoted(v) + ')' for k, v in targets) or 'false'
    statements = [
        'CREATE TEMP TABLE doomed_applications AS SELECT id FROM job_applications WHERE call_id IN (' + calls + ') OR profile_id IN (' + pids + ');',
        "DELETE FROM notifications WHERE profile_id IN (" + pids + ") OR EXISTS(SELECT 1 FROM job_calls c WHERE c.id IN (" + calls + ") AND (href ~ ('^/(calls|jobs)/'||c.id||'([/?]|$)') OR event_key='invite:'||c.id)) OR EXISTS(SELECT 1 FROM doomed_applications a WHERE event_key ~ ('^(application|received):'||a.id||':')) OR EXISTS(SELECT 1 FROM projects p WHERE p.id IN (" + projects + ") AND href ~ ('^/projects/'||p.id||'([/?]|$)'));",
        'DELETE FROM site_bookmarks WHERE ' + target_condition + ';',
        'DELETE FROM site_daily_views WHERE ' + target_condition + ';',
        'DELETE FROM site_registrations WHERE profile_id IN (' + pids + ') OR content_id IN (' + content + ');',
        'DELETE FROM site_support_messages WHERE profile_id IN (' + pids + ');',
        'DELETE FROM job_calls WHERE id IN (' + calls + ');',
        'DELETE FROM projects WHERE id IN (' + projects + ');',
        'DELETE FROM art_group_members WHERE profile_id IN (' + pids + ') OR member_profile_id IN (' + pids + ');',
    ]
    for table in ['central_profile_avatars', 'art_group_media', 'profile_catalog_media', 'specialty_catalog_media', 'profile_media', 'specialty_media', 'job_application_media']:
        statements.append('DELETE FROM ' + table + ' WHERE profile_id IN (' + pids + ');')
    statements += ['DELETE FROM profiles WHERE id IN (' + pids + ');', 'DELETE FROM site_content WHERE id IN (' + content + ');']
    sql(guarded_deletes(statements, protected, commit))


def identity_cleanup(plan, commit):
    uuids = ','.join(quoted(v['id']) for v in plan['identityFixtures']) or 'NULL'
    protected = [fingerprint('users', 'id::text NOT IN (' + uuids + ')')]
    for table in ['password_credentials', 'user_sessions', 'avatar', 'legacy_imports']:
        protected.append(fingerprint(table, 'user_id::text NOT IN (' + uuids + ')'))
    statements = ['DELETE FROM phone_challenges WHERE target_user_id::text IN (' + uuids + ');', 'DELETE FROM legacy_imports WHERE user_id::text IN (' + uuids + ');', 'DELETE FROM users WHERE id::text IN (' + uuids + ');']
    sql(guarded_deletes(statements, protected, commit), IDENTITY)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    for flag in ['plan', 'check', 'apply']:
        modes.add_argument('--' + flag, action='store_true')
    args = parser.parse_args()
    mode = '--apply' if args.apply else '--check' if args.check else '--plan'
    WORK.mkdir(parents=True, exist_ok=True)
    path = WORK / 'cleanup-plan.json'
    if mode == '--plan':
        plan = collect();path.write_text(json.dumps(plan, ensure_ascii=False, indent=2) + '\n')
    else:
        plan = json.loads(path.read_text())
        assert collect() == plan, 'Inventory changed; review a new --plan before deletion'
        application_cleanup(plan, False);identity_cleanup(plan, False)
        if mode == '--apply':
            for container, name in [(APP, 'application'), (IDENTITY, 'legacy-identity')]:
                backup = WORK / (name + '-before-cleanup.dump')
                assert not backup.exists(), 'A previous cleanup attempt needs review'
                with backup.open('wb') as output:
                    subprocess.run(['docker', 'exec', container, 'sh', '-c', 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'], stdout=output, check=True)
            application_cleanup(plan, True);identity_cleanup(plan, True)
            client, bucket = storage()
            keys = sorted({v['object_key'] for v in plan['media']} | {v['key'] for v in plan['objects']})
            versioned = client.get_bucket_versioning(Bucket=bucket).get('Status') == 'Enabled'
            for key in keys:
                for page in client.get_paginator('list_object_versions').paginate(Bucket=bucket, Prefix=key):
                    for obj in page.get('Versions', []) + page.get('DeleteMarkers', []):
                        if obj['Key'] == key: client.delete_object(Bucket=bucket, Key=key, VersionId=obj['VersionId'])
                if not versioned: client.delete_object(Bucket=bucket, Key=key)
                versions = client.list_object_versions(Bucket=bucket, Prefix=key)
                assert not any(v['Key'] == key for v in versions.get('Versions', []) + versions.get('DeleteMarkers', [])), 'Object version remains'
            remaining = collect()
            assert all(not remaining[k] for k in ['profiles', 'projects', 'calls', 'content', 'media', 'identityFixtures', 'objects']), 'Demo remnants remain'
            (WORK / 'cleanup-complete.json').write_text(json.dumps({'complete': True, 'deleted': {k: len(v) for k, v in plan.items() if isinstance(v, list)}, 'realDataPreserved': True}, indent=2) + '\n')
    print(json.dumps({'mode': mode, 'identified': {k: len(v) for k, v in plan.items() if isinstance(v, list)}, 'planSha256': hashlib.sha256(path.read_bytes()).hexdigest(), 'protectedDataChecked': mode != '--plan', 'deletionCommitted': mode == '--apply'}, indent=2))


if __name__ == '__main__':
    main()
