-- +goose Up
-- One verified login may own several real legacy profiles. Secondary profiles
-- are application records, not fabricated authentication identities.
ALTER TABLE profiles ADD COLUMN owner_profile_id bigint REFERENCES profiles(id);
ALTER TABLE profiles ALTER COLUMN identity_user_id DROP NOT NULL;
ALTER TABLE profiles ADD CONSTRAINT profiles_identity_owner CHECK (
 (owner_profile_id IS NULL AND identity_user_id IS NOT NULL) OR
 (owner_profile_id IS NOT NULL AND identity_user_id IS NULL AND owner_profile_id<>id)
);
CREATE INDEX profiles_owner_idx ON profiles(owner_profile_id);
CREATE TABLE profile_import_batches (
 id text PRIMARY KEY,
 source_sha256 char(64) NOT NULL UNIQUE,
 source_filename text NOT NULL,
 row_count integer NOT NULL CHECK(row_count>0),
 imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE profile_import_accounts (
 id text PRIMARY KEY,
 primary_profile_id bigint NOT NULL UNIQUE REFERENCES profiles(id),
 phone varchar(16) UNIQUE CHECK(phone IS NULL OR phone ~ '^\+989[0-9]{9}$'),
 claimed_central_user_id uuid UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE profile_import_records (
 batch_id text NOT NULL REFERENCES profile_import_batches(id),
 source_profile_id bigint NOT NULL,
 source_row integer NOT NULL,
 source_user_id text NOT NULL,
 account_id text NOT NULL REFERENCES profile_import_accounts(id),
 profile_id bigint NOT NULL UNIQUE REFERENCES profiles(id),
 specialty_id bigint REFERENCES specialties(id) ON DELETE SET NULL,
 entity text NOT NULL DEFAULT '',
 organization text NOT NULL DEFAULT '',
 profile_type text NOT NULL DEFAULT '',
 specialty_text text NOT NULL DEFAULT '',
 display_name text NOT NULL,
 original_status text NOT NULL,
 legacy_blue_badge boolean NOT NULL DEFAULT false,
 registered_at timestamptz NOT NULL,
 original_cells jsonb NOT NULL,
 PRIMARY KEY(batch_id,source_profile_id),
 UNIQUE(batch_id,source_row)
);
CREATE INDEX profile_import_records_account ON profile_import_records(account_id);
ALTER TABLE specialties DROP CONSTRAINT IF EXISTS specialties_review_status_check;
ALTER TABLE specialties ADD CONSTRAINT specialties_review_status_check CHECK(review_status IN('review','active','revision','rejected'));
-- +goose StatementBegin
CREATE FUNCTION castyar_profile_owner_plan() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent profiles;
BEGIN
 IF NEW.owner_profile_id IS NOT NULL THEN
  SELECT * INTO STRICT parent FROM profiles WHERE id=NEW.owner_profile_id FOR SHARE;
  IF parent.owner_profile_id IS NOT NULL THEN RAISE EXCEPTION 'Profile owner must be a login profile'; END IF;
  NEW.plan:=parent.plan; NEW.plan_expires_at:=parent.plan_expires_at;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER profile_owner_plan BEFORE INSERT OR UPDATE OF owner_profile_id,plan,plan_expires_at ON profiles FOR EACH ROW EXECUTE FUNCTION castyar_profile_owner_plan();
CREATE FUNCTION castyar_sync_owned_plans() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.owner_profile_id IS NULL AND (NEW.plan,NEW.plan_expires_at) IS DISTINCT FROM (OLD.plan,OLD.plan_expires_at) THEN
  UPDATE profiles SET plan=NEW.plan,plan_expires_at=NEW.plan_expires_at WHERE owner_profile_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sync_owned_plans AFTER UPDATE OF plan,plan_expires_at ON profiles FOR EACH ROW EXECUTE FUNCTION castyar_sync_owned_plans();
CREATE FUNCTION castyar_sync_imported_display_name() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE public_name text;
BEGIN
 public_name:=regexp_replace(btrim(NEW.first_name||' '||NEW.last_name),'(\+98|0)9[0-9]{9}','•••','g');
 IF btrim(public_name,'• ')='' THEN public_name:='کاربر کست‌یار'; END IF;
 UPDATE profile_import_records SET display_name=public_name
  WHERE profile_id=NEW.profile_id AND entity<>'سازمان'
   AND COALESCE(original_cells->>('I'||source_row),'') IN ('','—','-');
 RETURN NEW;
END $$;
CREATE TRIGGER sync_imported_display_name AFTER UPDATE OF first_name,last_name ON profile_accounts FOR EACH ROW EXECUTE FUNCTION castyar_sync_imported_display_name();
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='castyar_runtime') THEN
  REVOKE ALL ON profile_import_batches,profile_import_accounts,profile_import_records FROM castyar_runtime;
  GRANT SELECT ON profile_import_batches,profile_import_accounts,profile_import_records TO castyar_runtime;
  GRANT UPDATE(primary_profile_id,claimed_central_user_id) ON profile_import_accounts TO castyar_runtime;
  GRANT UPDATE(display_name) ON profile_import_records TO castyar_runtime;
 END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
-- Irreversible after import: deleting secondary profiles would lose real users'
-- data. Restore the coordinated private backups to undo an imported dataset.
