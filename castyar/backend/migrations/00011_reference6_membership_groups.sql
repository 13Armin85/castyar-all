-- +goose Up
ALTER TABLE profiles ADD COLUMN plan_expires_at timestamptz;
CREATE INDEX profiles_paid_expiry ON profiles(plan_expires_at) WHERE plan <> 'free';
CREATE INDEX job_invitations_profile ON job_invitations(profile_id,created_at DESC);
-- Evaluate on every protected read/write; a stale browser or Redis entry cannot
-- extend an expired subscription. NULL preserves existing undated subscriptions.
-- +goose StatementBegin
CREATE FUNCTION castyar_effective_plan(tier text, expires timestamptz) RETURNS text
LANGUAGE sql STABLE AS $$
 SELECT CASE WHEN tier IN ('silver','gold') AND expires <= now() THEN 'expired' ELSE tier END
$$;
-- +goose StatementEnd

CREATE TABLE art_groups (
 profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 name varchar(80) NOT NULL,
 year smallint NOT NULL CHECK(year BETWEEN 1300 AND 1500),
 topic varchar(100) NOT NULL,
 city varchar(200) NOT NULL,
 instagram varchar(200) NOT NULL DEFAULT '',
 travel boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'review' CHECK(status IN ('review','approved','revision')),
 version bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE art_group_members (
 profile_id bigint NOT NULL REFERENCES art_groups(profile_id) ON DELETE CASCADE,
 position smallint NOT NULL CHECK(position BETWEEN 0 AND 49),
 name varchar(100) NOT NULL,
 pid varchar(100) NOT NULL DEFAULT '',
 PRIMARY KEY(profile_id,position)
);
CREATE TABLE art_group_media (
 profile_id bigint NOT NULL REFERENCES art_groups(profile_id) ON DELETE CASCADE,
 media_id bigint NOT NULL,
 kind text NOT NULL CHECK(kind IN ('cover','images','videos')),
 position smallint NOT NULL CHECK(position BETWEEN 0 AND 19),
 PRIMARY KEY(profile_id,kind,media_id),
 FOREIGN KEY(media_id,profile_id) REFERENCES media(id,profile_id)
);
CREATE INDEX art_group_media_file ON art_group_media(media_id);
CREATE TABLE account_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 title varchar(200) NOT NULL,
 description text NOT NULL DEFAULT '',
 icon varchar(50) NOT NULL DEFAULT 'history',
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_events_owner_time ON account_events(profile_id,created_at DESC,id DESC);
INSERT INTO account_events(profile_id,title,description,icon,created_at)
 SELECT id,'ایجاد حساب کاربری','حساب کاربری در کست‌یار ساخته شد.','user-plus',created_at FROM profiles;

-- +goose StatementBegin
CREATE FUNCTION castyar_membership_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.plan IS DISTINCT FROM OLD.plan OR NEW.plan_expires_at IS DISTINCT FROM OLD.plan_expires_at THEN
  INSERT INTO account_events(profile_id,title,description,icon)
   VALUES(NEW.id,'تغییر پلن عضویت',CASE NEW.plan WHEN 'gold' THEN 'پلن طلایی' WHEN 'silver' THEN 'پلن نقره‌ای' ELSE 'پلن رایگان' END,'crown');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER profiles_membership_event AFTER UPDATE OF plan,plan_expires_at ON profiles
 FOR EACH ROW EXECUTE FUNCTION castyar_membership_event();
-- +goose StatementEnd

-- +goose Down
DROP TRIGGER profiles_membership_event ON profiles;
DROP FUNCTION castyar_membership_event();
DROP TABLE account_events,art_group_media,art_group_members,art_groups;
DROP FUNCTION castyar_effective_plan(text,timestamptz);
DROP INDEX profiles_paid_expiry;
DROP INDEX job_invitations_profile;
ALTER TABLE profiles DROP COLUMN plan_expires_at;
