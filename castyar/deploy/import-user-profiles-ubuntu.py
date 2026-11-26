"""Replace application content with every reviewed spreadsheet row, keeping users.

Defaults to a plan. --check performs the full SQL transaction and rolls it back.
--apply requires a successful check for this exact private payload and database.
No identity-service database, password, session or OTP state is modified.
"""
import argparse,hashlib,json,os,subprocess
from pathlib import Path

os.umask(0o077)
WORK=Path('/opt/castyar-transfer/user-import-20261126')
APP='castyar-postgres-1'

def sql(query,container):
 return subprocess.check_output(['docker','exec','-i',container,'sh','-c','exec psql -X -q -v ON_ERROR_STOP=1 -U "${POSTGRES_USER:-postgres}" -d "$POSTGRES_DB" -At'],input=query,text=True).strip()
def rows(query,container):return json.loads(sql("SELECT COALESCE(jsonb_agg(x),'[]') FROM ("+query+') x',container))

def transaction(payload,commit):
 encoded=json.dumps(payload,ensure_ascii=False,separators=(',',':'))
 delimiter='$import_'+hashlib.sha256(encoded.encode()).hexdigest()[:20]+'$'
 assert delimiter not in encoded
 ending='COMMIT;' if commit else 'ROLLBACK;'
 # The spreadsheet's cells remain inside one JSON SQL literal. In particular,
 # the operations column is archived and never interpreted as instructions.
 return r'''
BEGIN ISOLATION LEVEL SERIALIZABLE;
SET LOCAL lock_timeout='15s';
SET LOCAL statement_timeout='180s';
LOCK TABLE profiles IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE payload(data jsonb);
INSERT INTO payload VALUES('''+delimiter+encoded+delimiter+r'''::jsonb);
CREATE TEMP TABLE incoming_records AS SELECT value AS data,value->>'accountId' AS account_id FROM jsonb_array_elements((SELECT data->'records' FROM payload));
CREATE INDEX incoming_records_account_idx ON incoming_records(account_id);
ANALYZE incoming_records;
CREATE TEMP TABLE preserved_users AS
 SELECT id,identity_user_id,owner_profile_id,plan,plan_expires_at FROM profiles;
CREATE TEMP TABLE preserved_accounts AS SELECT * FROM profile_accounts;
CREATE TEMP TABLE preserved_auth AS SELECT md5(COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.central_user_id)::text,'[]')) AS digest FROM central_identity_links x;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM profile_import_batches) THEN RAISE EXCEPTION 'An import already exists; explicit reconciliation is required'; END IF;
 IF (SELECT count(*) FROM jsonb_array_elements((SELECT data->'records' FROM payload)))<>(SELECT (data->>'rowCount')::int FROM payload) THEN RAISE EXCEPTION 'Source row count mismatch'; END IF;
END $$;
DELETE FROM application_requests;
DELETE FROM job_application_media;
DELETE FROM job_application_events;
DELETE FROM job_application_drafts;
DELETE FROM job_applications;
DELETE FROM job_invitations;
DELETE FROM job_calls;
DELETE FROM projects;
DELETE FROM site_registrations;
DELETE FROM site_bookmarks;
DELETE FROM site_daily_views;
DELETE FROM site_support_messages;
DELETE FROM site_content;
DELETE FROM site_publication;
DELETE FROM art_group_members;
DELETE FROM art_group_media;
DELETE FROM art_groups;
DELETE FROM profile_catalog_media;
DELETE FROM specialty_catalog_media;
DELETE FROM profile_media;
DELETE FROM specialty_media;
DELETE FROM media m WHERE NOT EXISTS(SELECT 1 FROM central_profile_avatars av WHERE av.media_id=m.id);
DELETE FROM specialties;
DELETE FROM profile_personal_skills;
DELETE FROM profile_languages;
DELETE FROM profile_catalog;
UPDATE profile_details SET biography='',other_language='',special_appearance='',special_appearance_status='no',biography_saved=false,other_language_saved=false,special_appearance_saved=false;
UPDATE profile_appearance SET height='',weight='',hair='',eyes='';
UPDATE profiles SET version=version+1,updated_at=now();
INSERT INTO profile_import_batches(id,source_sha256,source_filename,row_count)
 SELECT data->>'batchId',data->>'sourceSha256',data->>'sourceFilename',(data->>'rowCount')::int FROM payload;
DO $$
DECLARE d jsonb; a jsonb; r jsonb; preferred jsonb; mapped_fields jsonb; parent_id bigint; pid bigint; sid bigint; was_existing boolean; mapped_identity uuid; prior_claim uuid; source_batch text;
BEGIN
 SELECT data INTO d FROM payload;source_batch:=d->>'batchId';
 FOR a IN SELECT value FROM jsonb_array_elements(d->'accounts') ORDER BY value->>'id' LOOP
  SELECT data INTO preferred FROM incoming_records WHERE account_id=a->>'id'
   ORDER BY (data->>'reviewStatus'='active') DESC,(data->>'registeredAt')::timestamptz DESC,(data->>'sourceProfileId')::bigint LIMIT 1;
  parent_id:=NULL;prior_claim:=NULL;was_existing:=false;
  -- A pre-existing, successfully verified phone is strong enough to match an
  -- existing account. Names alone are never used to merge users.
  IF a->>'phone' IS NOT NULL THEN
   SELECT p.id,l.central_user_id INTO parent_id,prior_claim FROM profile_identity_verifications v
    JOIN profiles p ON p.id=v.profile_id LEFT JOIN central_identity_links l ON l.local_identity_id=p.identity_user_id
    WHERE (CASE WHEN v.phone LIKE '09%' THEN '+98'||substr(v.phone,2) ELSE v.phone END)=a->>'phone' AND p.owner_profile_id IS NULL ORDER BY p.id LIMIT 1;
  END IF;
  IF parent_id IS NULL THEN
   mapped_identity:=(a->>'identity')::uuid;
   IF EXISTS(SELECT 1 FROM profiles WHERE identity_user_id=mapped_identity) THEN RAISE EXCEPTION 'Unexpected identity collision'; END IF;
   INSERT INTO profiles(identity_user_id,handle,created_at) VALUES(mapped_identity,'cst_'||(preferred->>'sourceProfileId'),(preferred->>'registeredAt')::timestamptz) RETURNING id INTO parent_id;
  ELSE was_existing:=true;
  END IF;
  INSERT INTO profile_import_accounts(id,primary_profile_id,phone,claimed_central_user_id) VALUES(a->>'id',parent_id,a->>'phone',prior_claim);
  FOR r IN SELECT data FROM incoming_records WHERE account_id=a->>'id' ORDER BY (data->>'sourceProfileId')::bigint LOOP
   mapped_fields:=CASE WHEN r->>'groupId'='acting' THEN jsonb_build_object('first_name',r->>'first','last_name',r->>'last') ELSE '{}'::jsonb END;
   IF NOT was_existing AND r->>'sourceProfileId'=preferred->>'sourceProfileId' THEN pid:=parent_id;
   ELSE
    INSERT INTO profiles(identity_user_id,owner_profile_id,handle,created_at) VALUES(NULL,parent_id,'cst_'||(r->>'sourceProfileId'),(r->>'registeredAt')::timestamptz) RETURNING id INTO pid;
   END IF;
   INSERT INTO profile_accounts(profile_id,first_name,last_name,city) VALUES(pid,r->>'first',r->>'last',r->>'city');
   INSERT INTO profile_details(profile_id) VALUES(pid);
   INSERT INTO profile_appearance(profile_id) VALUES(pid);
   INSERT INTO profile_preferences(profile_id) VALUES(pid);
   INSERT INTO profile_catalog(profile_id,type_id,fields,group_id,jobs) VALUES(pid,(r->>'typeId')::bigint,mapped_fields,COALESCE(r->>'groupId',''),ARRAY(SELECT jsonb_array_elements_text(r->'jobs')));
   sid:=NULL;
   IF r->>'groupId' IS NOT NULL THEN
    INSERT INTO specialties(profile_id,status,group_key,step,experience,resume_saved,review_status,created_at,catalog)
     VALUES(pid,'submitted',r->>'groupId',4,'',false,r->>'reviewStatus',(r->>'registeredAt')::timestamptz,
      jsonb_build_object('typeId',(r->>'typeId')::bigint,'subtypeIds','[]'::jsonb,'fields',mapped_fields,'groupId',r->>'groupId','jobs',r->'jobs','filters','{}'::jsonb)) RETURNING id INTO sid;
    INSERT INTO specialty_details(specialty_id) VALUES(sid);
    INSERT INTO specialty_appearance(specialty_id) VALUES(sid);
    INSERT INTO specialty_roles(specialty_id,value,position) SELECT sid,value,ordinality-1 FROM jsonb_array_elements_text(r->'jobs') WITH ORDINALITY;
   END IF;
   INSERT INTO profile_import_records(batch_id,source_profile_id,source_row,source_user_id,account_id,profile_id,specialty_id,entity,organization,profile_type,specialty_text,display_name,original_status,legacy_blue_badge,registered_at,original_cells)
    VALUES(source_batch,(r->>'sourceProfileId')::bigint,(r->>'sourceRow')::int,r->>'sourceUserId',a->>'id',pid,sid,r->>'entity',r->>'organization',r->>'profileType',r->>'specialtyText',r->>'displayName',r->>'originalStatus',(r->>'blueBadge')::boolean,(r->>'registeredAt')::timestamptz,r->'originalCells');
   INSERT INTO site_publication(profile_id,profile_visible,group_visible,share_contact,available,headline,display_name,display_name_custom,entity,organization,profile_type,specialty_text,availability_known) VALUES(pid,r->>'reviewStatus'='active',false,false,false,CASE WHEN length(r->>'specialtyText')<=160 THEN r->>'specialtyText' ELSE '' END,r->>'displayName',COALESCE(r->'originalCells'->>('I'||(r->>'sourceRow')),'') NOT IN('','—','-') OR r->>'entity'='سازمان',r->>'entity',r->>'organization',r->>'profileType',r->>'specialtyText',false);
  END LOOP;
 END LOOP;
END $$;
-- Original users retain all login mappings, plans and account fields. Their
-- unrelated old content is cleared and optimistic versions were advanced.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM preserved_users u LEFT JOIN profiles p ON p.id=u.id WHERE p.id IS NULL OR (p.identity_user_id,p.owner_profile_id,p.plan,p.plan_expires_at) IS DISTINCT FROM (u.identity_user_id,u.owner_profile_id,u.plan,u.plan_expires_at)) THEN RAISE EXCEPTION 'An original user or plan changed'; END IF;
 IF EXISTS(SELECT 1 FROM preserved_accounts a LEFT JOIN profile_accounts b ON b.profile_id=a.profile_id WHERE to_jsonb(a) IS DISTINCT FROM to_jsonb(b)) THEN RAISE EXCEPTION 'An original user account changed'; END IF;
 IF (SELECT digest FROM preserved_auth) IS DISTINCT FROM (SELECT md5(COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.central_user_id)::text,'[]')) FROM central_identity_links x) THEN RAISE EXCEPTION 'Authentication mappings changed'; END IF;
 IF (SELECT count(*) FROM profile_import_records)<>(SELECT (data->>'rowCount')::int FROM payload) THEN RAISE EXCEPTION 'Rows missing after import'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements((SELECT data->'records' FROM payload)) r LEFT JOIN profile_import_records i ON i.source_profile_id=(r->>'sourceProfileId')::bigint WHERE i.profile_id IS NULL OR i.original_cells IS DISTINCT FROM r->'originalCells' OR i.original_status IS DISTINCT FROM r->>'originalStatus' OR i.legacy_blue_badge IS DISTINCT FROM (r->>'blueBadge')::boolean) THEN RAISE EXCEPTION 'A source cell, status or badge was lost'; END IF;
 IF EXISTS(SELECT 1 FROM profiles p JOIN profiles o ON o.id=p.owner_profile_id WHERE o.owner_profile_id IS NOT NULL OR (p.plan,p.plan_expires_at) IS DISTINCT FROM (o.plan,o.plan_expires_at)) THEN RAISE EXCEPTION 'Profile ownership or entitlements are inconsistent'; END IF;
END $$;
DELETE FROM notifications;
DELETE FROM account_events;
'''+ending

def summary(container):
 return rows("SELECT (SELECT count(*) FROM profile_import_records) AS records,(SELECT count(*) FROM profile_import_accounts) AS source_accounts,(SELECT count(*) FROM profile_import_records WHERE original_status='تایید شده') AS approved,(SELECT count(*) FROM profile_import_records WHERE original_status='رد شده') AS rejected,(SELECT count(*) FROM profile_import_records WHERE original_status='نیازمند اصلاح') AS revision,(SELECT count(*) FROM profile_import_records WHERE legacy_blue_badge) AS blue_badges,(SELECT count(*) FROM profiles WHERE owner_profile_id IS NULL) AS login_profiles,(SELECT count(*) FROM profile_import_accounts WHERE phone IS NULL) AS accounts_needing_phone",container)[0]

def main():
 parser=argparse.ArgumentParser(description=__doc__);mode=parser.add_mutually_exclusive_group();mode.add_argument('--plan',action='store_true');mode.add_argument('--check',action='store_true');mode.add_argument('--apply',action='store_true');mode.add_argument('--verify',action='store_true')
 parser.add_argument('--database-container',default=APP);parser.add_argument('--payload',type=Path,default=WORK/'profiles-private.json');args=parser.parse_args()
 container=args.database_container
 assert container==APP or container.startswith('castyar-import-test-'),'Only the app DB or an explicitly disposable test container is allowed'
 payload=json.loads(args.payload.read_text());assert payload['rowCount']==2966 and len(payload['records'])==2966
 assert len({r['sourceProfileId'] for r in payload['records']})==2966
 digest=hashlib.sha256(args.payload.read_bytes()).hexdigest();prefix='production' if container==APP else 'disposable'
 WORK.mkdir(parents=True,exist_ok=True);check=WORK/(prefix+'-import-check.json')
 if args.verify:
  result=summary(container);assert result['records']==2966;print(json.dumps(result,indent=2));return
 if not (args.check or args.apply):
  result={'sourceProfiles':2966,'sourceAccounts':len(payload['accounts']),'existingUsers':int(sql('SELECT count(*) FROM profiles WHERE owner_profile_id IS NULL',container)),'existingContentRows':{t:int(sql('SELECT count(*) FROM '+t,container)) for t in ['projects','job_calls','specialties','media','site_content']},'payloadSha256':digest}
  print(json.dumps(result,indent=2));return
 if args.apply:
  assert json.loads(check.read_text())=={'payloadSha256':digest,'container':container,'passed':True},'Run --check for this exact reviewed payload first'
  if container==APP:
   backup=WORK/'application-before-user-import.dump';assert not backup.exists(),'A previous attempt needs review'
   with backup.open('wb') as out:subprocess.run(['docker','exec',container,'sh','-c','exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc'],stdout=out,check=True)
  sql(transaction(payload,True),container)
  result=summary(container);assert result['records']==2966 and result['approved']==2921 and result['rejected']==36 and result['revision']==9 and result['blue_badges']==209
  (WORK/(prefix+'-import-complete.json')).write_text(json.dumps({'complete':True,'payloadSha256':digest,'result':result,'originalUsersAndPlansPreserved':True},indent=2)+'\n')
  print(json.dumps(result,indent=2))
 else:
  sql(transaction(payload,False),container)
  check.write_text(json.dumps({'payloadSha256':digest,'container':container,'passed':True})+'\n')
  print('PASS: every source row and cell imported in a rolled-back transaction; original accounts, login mappings and plans preserved')

if __name__=='__main__':main()
