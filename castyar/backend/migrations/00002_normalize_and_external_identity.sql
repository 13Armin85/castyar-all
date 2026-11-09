-- +goose Up
-- Credentials are retained only in a temporary migration source. The verified
-- identity-finalize command removes this table after the independent import.
ALTER TABLE users RENAME TO legacy_users;
ALTER TABLE specialties RENAME TO legacy_specialties;
ALTER INDEX specialties_pkey RENAME TO legacy_specialties_pkey;

CREATE TABLE profiles (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    identity_user_id uuid NOT NULL UNIQUE,
    plan text NOT NULL DEFAULT 'free' CHECK(plan IN ('free','silver','gold')),
    version bigint NOT NULL DEFAULT 1 CHECK(version>0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO profiles(id,identity_user_id,plan,version,created_at,updated_at) OVERRIDING SYSTEM VALUE
SELECT id,md5('castyar:legacy:'||id::text)::uuid,plan,version,created_at,updated_at FROM legacy_users;
SELECT setval(pg_get_serial_sequence('profiles','id'),COALESCE(max(id),1),count(*)>0) FROM profiles;

ALTER TABLE media DROP CONSTRAINT media_user_id_fkey;
ALTER TABLE media RENAME COLUMN user_id TO profile_id;
ALTER TABLE media ADD CONSTRAINT media_profile_fk FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE media ADD CONSTRAINT media_id_profile_unique UNIQUE(id,profile_id);
ALTER INDEX media_user_idx RENAME TO media_profile_idx;
ALTER TABLE notifications DROP CONSTRAINT notifications_user_id_fkey;
ALTER TABLE notifications RENAME COLUMN user_id TO profile_id;
ALTER TABLE notifications ADD CONSTRAINT notifications_profile_fk FOREIGN KEY(profile_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER INDEX notifications_user_idx RENAME TO notifications_profile_idx;

CREATE TABLE profile_accounts (
    profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    first_name varchar(200) NOT NULL DEFAULT '',
    last_name varchar(200) NOT NULL DEFAULT '',
    gender text NOT NULL DEFAULT '' CHECK(gender IN ('','male','female')),
    birth_year smallint,
    birth_month smallint CHECK(birth_month BETWEEN 1 AND 12),
    birth_day smallint CHECK(birth_day BETWEEN 1 AND 31),
    province varchar(200) NOT NULL DEFAULT '',
    city varchar(200) NOT NULL DEFAULT '',
    contact_email varchar(254) NOT NULL DEFAULT '',
    instagram varchar(30) NOT NULL DEFAULT '',
    imdb varchar(500) NOT NULL DEFAULT '',
    CHECK(num_nonnulls(birth_year,birth_month,birth_day) IN (0,3))
);

CREATE TABLE profile_details (
    profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    avatar_media_id bigint,
    biography text NOT NULL DEFAULT '',
    other_language text NOT NULL DEFAULT '',
    special_appearance_status text NOT NULL DEFAULT 'no' CHECK(special_appearance_status IN ('','no','yes')),
    special_appearance text NOT NULL DEFAULT '',
    national_id varchar(10) NOT NULL DEFAULT '' CHECK(national_id='' OR national_id ~ '^[0-9]{10}$'),
    biography_saved boolean NOT NULL DEFAULT false,
    other_language_saved boolean NOT NULL DEFAULT false,
    special_appearance_saved boolean NOT NULL DEFAULT false,
    FOREIGN KEY(avatar_media_id,profile_id) REFERENCES media(id,profile_id)
);
CREATE INDEX profile_avatar_idx ON profile_details(avatar_media_id) WHERE avatar_media_id IS NOT NULL;
CREATE TABLE profile_appearance (
    profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    height varchar(100) NOT NULL DEFAULT '',
    weight varchar(100) NOT NULL DEFAULT '',
    hair varchar(100) NOT NULL DEFAULT '',
    eyes varchar(100) NOT NULL DEFAULT ''
);
CREATE TABLE profile_languages (
    profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    value varchar(200) NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(profile_id,value)
);
CREATE TABLE profile_personal_skills (
    profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    value varchar(200) NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(profile_id,value)
);
CREATE TABLE profile_media (
    profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    media_id bigint NOT NULL,
    kind text NOT NULL CHECK(kind IN ('gallery','awards')),
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(profile_id,kind,media_id),
    FOREIGN KEY(media_id,profile_id) REFERENCES media(id,profile_id)
);
CREATE INDEX profile_media_file_idx ON profile_media(media_id);

CREATE TABLE specialties (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted')),
    group_key varchar(100) NOT NULL,
    step smallint NOT NULL CHECK(step BETWEEN 1 AND 4),
    experience text NOT NULL DEFAULT 'interested' CHECK(experience IN ('','interested','experienced')),
    resume text NOT NULL DEFAULT '',
    resume_saved boolean NOT NULL DEFAULT false,
    travel_available boolean,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE(id,profile_id)
);
CREATE INDEX specialties_profile_idx ON specialties(profile_id,status);
CREATE TABLE specialty_details (
    specialty_id bigint PRIMARY KEY REFERENCES specialties(id) ON DELETE CASCADE,
    biography text NOT NULL DEFAULT '',
    other_language text NOT NULL DEFAULT '',
    special_appearance_status text NOT NULL DEFAULT 'no' CHECK(special_appearance_status IN ('','no','yes')),
    special_appearance text NOT NULL DEFAULT '',
    national_id varchar(10) NOT NULL DEFAULT '',
    biography_saved boolean NOT NULL DEFAULT false,
    other_language_saved boolean NOT NULL DEFAULT false,
    special_appearance_saved boolean NOT NULL DEFAULT false
);
CREATE TABLE specialty_appearance (
    specialty_id bigint PRIMARY KEY REFERENCES specialties(id) ON DELETE CASCADE,
    height varchar(100) NOT NULL DEFAULT '',
    weight varchar(100) NOT NULL DEFAULT '',
    hair varchar(100) NOT NULL DEFAULT '',
    eyes varchar(100) NOT NULL DEFAULT ''
);
CREATE TABLE specialty_languages (
    specialty_id bigint NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
    value varchar(200) NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(specialty_id,value)
);
CREATE TABLE specialty_personal_skills (
    specialty_id bigint NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
    value varchar(200) NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(specialty_id,value)
);
CREATE TABLE specialty_roles (
    specialty_id bigint NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
    value varchar(200) NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(specialty_id,value)
);
CREATE TABLE specialty_abilities (
    specialty_id bigint NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
    value varchar(200) NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(specialty_id,value)
);
CREATE TABLE specialty_experiences (
    specialty_id bigint NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
    value varchar(200) NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(specialty_id,value)
);
CREATE TABLE specialty_media (
    specialty_id bigint NOT NULL,
    profile_id bigint NOT NULL,
    media_id bigint NOT NULL,
    kind text NOT NULL CHECK(kind IN ('images','videos','actor_avatar','actor_gallery','actor_awards')),
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(specialty_id,kind,media_id),
    FOREIGN KEY(specialty_id,profile_id) REFERENCES specialties(id,profile_id) ON DELETE CASCADE,
    FOREIGN KEY(media_id,profile_id) REFERENCES media(id,profile_id)
);
CREATE INDEX specialty_media_file_idx ON specialty_media(media_id);

-- Migration-only helpers accept null arrays from the original DTOs.
CREATE FUNCTION migration_array(j jsonb) RETURNS jsonb LANGUAGE SQL IMMUTABLE AS
$$ SELECT CASE WHEN jsonb_typeof(j)='array' THEN j ELSE '[]'::jsonb END $$;
CREATE FUNCTION migration_media_id(u text) RETURNS bigint LANGUAGE SQL IMMUTABLE AS
$$ SELECT CASE WHEN u ~ '^/api/v1/media/[0-9]+$' THEN substring(u FROM '[0-9]+$')::bigint ELSE NULL END $$;

INSERT INTO profile_accounts
SELECT id,COALESCE(account->>'first',''),COALESCE(account->>'last',''),COALESCE(account->>'gender',''),
    (account->'birth'->>'y')::smallint,(account->'birth'->>'m')::smallint,(account->'birth'->>'d')::smallint,
    COALESCE(account->>'province',''),COALESCE(account->>'city',''),COALESCE(account->>'email',''),COALESCE(account->>'instagram',''),COALESCE(account->>'imdb','') FROM legacy_users;
INSERT INTO profile_details
SELECT id,migration_media_id(profile->>'avatar'),COALESCE(profile->>'biography',''),COALESCE(profile->>'otherLang',''),
    COALESCE(profile->>'specialAppearanceStatus','no'),COALESCE(profile->>'specialAppearance',''),COALESCE(profile->>'nid',''),
    COALESCE((profile->'profileSaved'->>'biography')::boolean,false),COALESCE((profile->'profileSaved'->>'otherLang')::boolean,false),COALESCE((profile->'profileSaved'->>'specialAppearance')::boolean,false) FROM legacy_users;
INSERT INTO profile_appearance
SELECT id,COALESCE(profile->'appearance'->>'height',''),COALESCE(profile->'appearance'->>'weight',''),COALESCE(profile->'appearance'->>'hair',''),COALESCE(profile->'appearance'->>'eyes','') FROM legacy_users;
INSERT INTO profile_languages SELECT id,value,ordinality-1 FROM legacy_users CROSS JOIN LATERAL jsonb_array_elements_text(migration_array(profile->'langs')) WITH ORDINALITY ON CONFLICT DO NOTHING;
INSERT INTO profile_personal_skills SELECT id,value,ordinality-1 FROM legacy_users CROSS JOIN LATERAL jsonb_array_elements_text(migration_array(profile->'personalSkills')) WITH ORDINALITY ON CONFLICT DO NOTHING;
INSERT INTO profile_media SELECT u.id,(f.value->>'id')::bigint,k.kind,f.ordinality-1 FROM legacy_users u CROSS JOIN (VALUES('gallery'),('awards')) k(kind) CROSS JOIN LATERAL jsonb_array_elements(migration_array(u.profile->k.kind)) WITH ORDINALITY f ON CONFLICT DO NOTHING;

INSERT INTO specialties(id,profile_id,status,group_key,step,experience,resume,resume_saved,travel_available,created_at,updated_at) OVERRIDING SYSTEM VALUE
SELECT id,user_id,status,COALESCE(data->>'group','acting'),COALESCE((data->>'step')::smallint,1),COALESCE(data->>'experience','interested'),COALESCE(data->>'resume',''),COALESCE((data->>'resumeSaved')::boolean,false),CASE data->>'travel' WHEN 'yes' THEN true WHEN 'no' THEN false ELSE NULL END,updated_at,updated_at FROM legacy_specialties;
SELECT setval(pg_get_serial_sequence('specialties','id'),COALESCE(max(id),1),count(*)>0) FROM specialties;
INSERT INTO specialty_details
SELECT id,COALESCE(data->'actor'->>'biography',''),COALESCE(data->'actor'->>'otherLang',''),COALESCE(data->'actor'->>'specialAppearanceStatus','no'),COALESCE(data->'actor'->>'specialAppearance',''),COALESCE(data->'actor'->>'nid',''),
    COALESCE((data->'actor'->'profileSaved'->>'biography')::boolean,false),COALESCE((data->'actor'->'profileSaved'->>'otherLang')::boolean,false),COALESCE((data->'actor'->'profileSaved'->>'specialAppearance')::boolean,false) FROM legacy_specialties;
INSERT INTO specialty_appearance SELECT id,COALESCE(data->'actor'->'appearance'->>'height',''),COALESCE(data->'actor'->'appearance'->>'weight',''),COALESCE(data->'actor'->'appearance'->>'hair',''),COALESCE(data->'actor'->'appearance'->>'eyes','') FROM legacy_specialties;
INSERT INTO specialty_languages SELECT id,value,ordinality-1 FROM legacy_specialties CROSS JOIN LATERAL jsonb_array_elements_text(migration_array(data->'actor'->'langs')) WITH ORDINALITY ON CONFLICT DO NOTHING;
INSERT INTO specialty_personal_skills SELECT id,value,ordinality-1 FROM legacy_specialties CROSS JOIN LATERAL jsonb_array_elements_text(migration_array(data->'actor'->'personalSkills')) WITH ORDINALITY ON CONFLICT DO NOTHING;
INSERT INTO specialty_roles SELECT id,value,ordinality-1 FROM legacy_specialties CROSS JOIN LATERAL jsonb_array_elements_text(migration_array(data->'roles')) WITH ORDINALITY ON CONFLICT DO NOTHING;
INSERT INTO specialty_abilities SELECT id,value,ordinality-1 FROM legacy_specialties CROSS JOIN LATERAL jsonb_array_elements_text(migration_array(data->'abilities')) WITH ORDINALITY ON CONFLICT DO NOTHING;
INSERT INTO specialty_experiences SELECT id,value,ordinality-1 FROM legacy_specialties CROSS JOIN LATERAL jsonb_array_elements_text(migration_array(data->'experiences')) WITH ORDINALITY ON CONFLICT DO NOTHING;
INSERT INTO specialty_media SELECT s.id,s.user_id,(f.value->>'id')::bigint,k.kind,f.ordinality-1 FROM legacy_specialties s CROSS JOIN (VALUES('images'),('videos')) k(kind) CROSS JOIN LATERAL jsonb_array_elements(migration_array(s.data->k.kind)) WITH ORDINALITY f ON CONFLICT DO NOTHING;
INSERT INTO specialty_media SELECT s.id,s.user_id,(f.value->>'id')::bigint,'actor_'||k.kind,f.ordinality-1 FROM legacy_specialties s CROSS JOIN (VALUES('gallery'),('awards')) k(kind) CROSS JOIN LATERAL jsonb_array_elements(migration_array(s.data->'actor'->k.kind)) WITH ORDINALITY f ON CONFLICT DO NOTHING;
INSERT INTO specialty_media SELECT id,user_id,migration_media_id(data->'actor'->>'avatar'),'actor_avatar',0 FROM legacy_specialties WHERE migration_media_id(data->'actor'->>'avatar') IS NOT NULL ON CONFLICT DO NOTHING;

DROP FUNCTION migration_array(jsonb);
DROP FUNCTION migration_media_id(text);
DROP TABLE legacy_specialties;

-- A fresh install has no credentials to migrate.
-- +goose StatementBegin
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM legacy_users) THEN DROP TABLE legacy_users; END IF; END $$;
-- +goose StatementEnd

-- +goose Down
-- Credential ownership changes cannot be reversed by a SQL down migration.
-- Restore the pre-migration backup together with the matching application version.
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'External identity migration is irreversible; restore the verified pre-migration backup'; END $$;
-- +goose StatementEnd
