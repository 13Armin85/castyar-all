-- +goose Up
-- One canonical public handle per account. The generated namespace is reserved
-- per primary key, so even a custom handle cannot block future registrations.
ALTER TABLE profiles ADD COLUMN handle varchar(30);
UPDATE profiles SET handle='castyar_' || id::text;
ALTER TABLE profiles ALTER COLUMN handle SET NOT NULL;
ALTER TABLE profiles ADD CONSTRAINT profiles_handle_format CHECK (
 handle ~ '^[a-z][a-z0-9_]{3,29}$' AND
 (left(handle,8) <> 'castyar_' OR handle='castyar_' || id::text)
);
ALTER TABLE profiles ADD CONSTRAINT profiles_handle_unique UNIQUE(handle);
-- +goose StatementBegin
CREATE FUNCTION castyar_default_handle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.handle IS NULL THEN NEW.handle := 'castyar_' || NEW.id::text; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER profiles_default_handle BEFORE INSERT ON profiles
 FOR EACH ROW EXECUTE FUNCTION castyar_default_handle();
-- +goose StatementEnd

-- Keep legacy free-text members intact, without guessing their identity.
ALTER TABLE art_group_members ALTER COLUMN name TYPE varchar(401);
ALTER TABLE art_group_members ADD COLUMN member_profile_id bigint REFERENCES profiles(id);
ALTER TABLE art_group_members ADD CONSTRAINT art_group_member_not_leader CHECK(member_profile_id <> profile_id);
CREATE UNIQUE INDEX art_group_member_unique ON art_group_members(profile_id,member_profile_id)
 WHERE member_profile_id IS NOT NULL;
CREATE INDEX art_group_member_profile ON art_group_members(member_profile_id);

-- +goose Down
-- Retain the wider name column so rollback cannot truncate full account names.
DROP INDEX art_group_member_profile;
DROP INDEX art_group_member_unique;
ALTER TABLE art_group_members DROP CONSTRAINT art_group_member_not_leader;
ALTER TABLE art_group_members DROP COLUMN member_profile_id;
DROP TRIGGER profiles_default_handle ON profiles;
DROP FUNCTION castyar_default_handle();
ALTER TABLE profiles DROP COLUMN handle;
