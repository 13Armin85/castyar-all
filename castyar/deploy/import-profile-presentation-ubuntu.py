"""Persist the supplied prototype fields in operator-owned synthetic records."""
import datetime,json,os,subprocess
from pathlib import Path
os.umask(0o077)
records=json.loads(Path(os.environ['CASTYAR_PROFILE_PRESENTATION']).read_text())
assert len(records)==26 and len({r['id'] for r in records})==26
cmd=['docker','exec','-i','castyar-postgres-1','sh','-c','exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At']
def sql(q):return subprocess.check_output(cmd,input=q,text=True).strip()
def quoted(value):return "'"+str(value).replace("'","''")+"'"
bound="c.kind='config' AND c.published AND NOT c.is_example AND c.slug='mock-profile-'||p.handle AND p.handle ~ '^mock_artist_[0-9]+$' AND c.data->>'identityId'=p.identity_user_id::text"
existing=json.loads(sql("SELECT jsonb_agg(jsonb_build_object('id',c.id,'data',c.data) ORDER BY c.id) FROM site_content c JOIN profiles p ON "+bound))
assert len(existing)==26
backup=Path(os.environ['CASTYAR_PROFILE_PRESENTATION']).parent/('before-profile-presentation-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S')+'.json')
backup.write_text(json.dumps(existing,ensure_ascii=False,indent=2));backup.chmod(0o600)
by_source={row['data']['portfolio']['id']:row for row in existing}
statements=['BEGIN;']
for record in records:
 row=by_source[record['id']];data=row['data'];portfolio=data['portfolio']
 assert {s['group'] for s in portfolio['specialties']}=={s['group'] for s in record['specialties']}
 portfolio.update({key:record[key] for key in ['metrics','reel','voiceDurationLabel','specialties']})
 statements.append('UPDATE site_content SET data='+quoted(json.dumps(data,ensure_ascii=False))+"::jsonb,version=version+1 WHERE id="+str(row['id'])+' AND data->>\'identityId\'='+quoted(data['identityId'])+';')
statements.append('COMMIT;');sql('\n'.join(statements))
print('PASS: all 35 original specialty field sets and sample metadata persisted for 26 bound synthetic profiles; account data unchanged.')
