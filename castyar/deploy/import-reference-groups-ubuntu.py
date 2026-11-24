"""Import the supplied ZIP's synthetic groups, never changing real account data."""
import datetime,hashlib,json,os,subprocess,uuid
from pathlib import Path
os.umask(0o077)
records=json.loads(Path(os.environ['CASTYAR_GROUPS_JSON']).read_text())
assert len(records)==7 and len({g['id'] for g in records})==7
cmd=['docker','exec','-i','castyar-postgres-1','sh','-c','exec psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At']
def sql(query):return subprocess.check_output(cmd,input=query,text=True).strip()
def quote(value):return "'"+str(value).replace("'","''")+"'"
def protected_snapshot():
 return sql("SELECT md5(COALESCE(jsonb_agg(to_jsonb(p)||jsonb_build_object('account',(SELECT to_jsonb(a) FROM profile_accounts a WHERE a.profile_id=p.id),'group',(SELECT to_jsonb(g) FROM art_groups g WHERE g.profile_id=p.id),'publication',(SELECT to_jsonb(v) FROM site_publication v WHERE v.profile_id=p.id)))::text,'')) FROM profiles p WHERE p.handle !~ '^mock_(artist|group)_[0-9]+$'")
before=protected_snapshot()
backup=Path('/root/castyar-before-reference-groups-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d-%H%M%S')+'.dump')
with backup.open('wb') as out:subprocess.run(['docker','exec','castyar-postgres-1','sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=out,check=True)
backup.chmod(0o600)
artists=json.loads(sql("SELECT jsonb_object_agg(c.data->'portfolio'->>'id',jsonb_build_object('id',p.id,'handle',p.handle,'name',c.data->'portfolio'->>'name')) FROM profiles p JOIN site_content c ON c.slug='mock-profile-'||p.handle WHERE p.handle ~ '^mock_artist_[0-9]+$' AND c.kind='config' AND c.published AND c.data->>'identityId'=p.identity_user_id::text"))
assert len(artists)==26
statements=['BEGIN;']
# Retain the old mock dashboard records, but publish the supplied groups instead.
statements.append("UPDATE site_publication v SET group_visible=false WHERE EXISTS(SELECT 1 FROM profiles p JOIN site_content c ON c.slug='mock-profile-'||p.handle WHERE p.id=v.profile_id AND p.handle ~ '^mock_artist_[0-9]+$' AND c.kind='config' AND c.data->>'identityId'=p.identity_user_id::text);")
for index,group in enumerate(records,1):
 handle='mock_group_'+str(index);identity=str(uuid.uuid5(uuid.NAMESPACE_URL,'castyar:reference-group:'+group['id']))
 existing=sql('SELECT identity_user_id::text FROM profiles WHERE handle='+quote(handle))
 assert not existing or existing==identity,('Synthetic group handle is already owned',handle)
 statements.append('INSERT INTO profiles(identity_user_id,handle,plan,plan_expires_at) VALUES('+quote(identity)+','+quote(handle)+",'silver',now()+interval '90 days') ON CONFLICT(identity_user_id) DO NOTHING;")
 pid='(SELECT id FROM profiles WHERE identity_user_id='+quote(identity)+')'
 statements.append('INSERT INTO profile_accounts(profile_id,first_name,last_name,city) VALUES('+pid+','+quote(group['name'])+",' (نمایشی)',"+quote(group['city'])+') ON CONFLICT(profile_id) DO NOTHING;')
 for table in ['profile_details','profile_appearance','profile_preferences','profile_catalog']:statements.append('INSERT INTO '+table+'(profile_id) VALUES('+pid+') ON CONFLICT DO NOTHING;')
 year=int(group['year'].translate(str.maketrans('۰۱۲۳۴۵۶۷۸۹','0123456789')))
 statements.append('INSERT INTO art_groups(profile_id,name,year,topic,city,travel,status) VALUES('+','.join([pid,quote(group['name']),str(year),quote(group['topic']),quote(group['city']),str(group['travel']).lower(),quote('approved')])+') ON CONFLICT(profile_id) DO UPDATE SET name=EXCLUDED.name,year=EXCLUDED.year,topic=EXCLUDED.topic,city=EXCLUDED.city,travel=EXCLUDED.travel,status=EXCLUDED.status;')
 statements.append('INSERT INTO site_publication(profile_id,profile_visible,group_visible,share_contact,group_bio,group_works) VALUES('+pid+',false,true,false,'+quote(group['about'])+','+quote(json.dumps(group['works'],ensure_ascii=False))+"::jsonb) ON CONFLICT(profile_id) DO UPDATE SET profile_visible=false,group_visible=true,share_contact=false,group_bio=EXCLUDED.group_bio,group_works=EXCLUDED.group_works;")
 statements.append('DELETE FROM art_group_members WHERE profile_id='+pid+';')
 for position,source_id in enumerate(group['members']):
  member=artists[source_id]
  statements.append('INSERT INTO art_group_members(profile_id,member_profile_id,name,pid,position) VALUES('+','.join([pid,str(member['id']),quote(member['name']),quote(member['handle']),str(position)])+');')
 data=json.dumps({'identityId':identity,'group':group},ensure_ascii=False)
 statements.append("INSERT INTO site_content(kind,slug,title,data,published) VALUES('config',"+quote('mock-group-'+handle)+','+quote(group['name'])+','+quote(data)+"::jsonb,true) ON CONFLICT(kind,slug) DO UPDATE SET data=EXCLUDED.data,published=true,version=site_content.version+1;")
statements.append('COMMIT;');sql('\n'.join(statements))
assert protected_snapshot()==before,'Real account data changed'
print('PASS: 7 ZIP groups and all supplied memberships imported; real accounts preserved. Backup: '+str(backup))
