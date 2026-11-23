-- +goose Up
-- Publication is explicitly opt-in. No existing private profile becomes public.
CREATE TABLE site_publication (
 profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 profile_visible boolean NOT NULL DEFAULT false,
 group_visible boolean NOT NULL DEFAULT false,
 share_contact boolean NOT NULL DEFAULT false,
 available boolean NOT NULL DEFAULT true,
 headline varchar(160) NOT NULL DEFAULT '',
 group_bio varchar(3000) NOT NULL DEFAULT '',
 group_works jsonb NOT NULL DEFAULT '[]',
 contact_phone varchar(16) NOT NULL DEFAULT '',
 version bigint NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX site_public_profiles ON site_publication(profile_id) WHERE profile_visible;
CREATE TABLE site_content (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('config','article','workshop','testimonial')),
 slug varchar(100) NOT NULL CHECK(slug ~ '^[a-z0-9][a-z0-9_-]*$'),
 title varchar(200) NOT NULL,
 summary text NOT NULL DEFAULT '',
 image varchar(300) NOT NULL DEFAULT '',
 data jsonb NOT NULL DEFAULT '{}',
 published boolean NOT NULL DEFAULT false,
 is_example boolean NOT NULL DEFAULT false,
 starts_at timestamptz,
 capacity integer NOT NULL DEFAULT 0 CHECK(capacity BETWEEN 0 AND 10000),
 price_toman bigint NOT NULL DEFAULT 0 CHECK(price_toman BETWEEN 0 AND 1000000000),
 version bigint NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(kind,slug)
);
CREATE INDEX site_published_content ON site_content(kind,created_at DESC) WHERE published AND NOT is_example;
CREATE TABLE site_bookmarks (
 profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('talent','call','group','workshop','article')),
 target varchar(100) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(profile_id,kind,target)
);
CREATE TABLE site_registrations (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 content_id bigint NOT NULL REFERENCES site_content(id),
 profile_id bigint NOT NULL REFERENCES profiles(id),
 status text NOT NULL CHECK(status IN ('reserved','confirmed','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(content_id,profile_id)
);
CREATE INDEX site_registration_capacity ON site_registrations(content_id) WHERE status<>'cancelled';
CREATE TABLE site_support_messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 profile_id bigint REFERENCES profiles(id),
 name varchar(160) NOT NULL,
 email varchar(254) NOT NULL,
 topic varchar(30) NOT NULL CHECK(topic IN ('support','report','contact')),
 target varchar(200) NOT NULL DEFAULT '',
 message text NOT NULL CHECK(length(message) BETWEEN 10 AND 4000),
 status text NOT NULL DEFAULT 'new' CHECK(status IN ('new','review','resolved')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE site_daily_views (
 kind text NOT NULL CHECK(kind IN ('talent','call','group','article')),
 target varchar(100) NOT NULL,
 day date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Tehran')::date,
 visitor_hash varchar(64) NOT NULL,
 PRIMARY KEY(kind,target,day,visitor_hash)
);
-- The runtime can read content, but publishing/editorial administration is CLI-only.
-- +goose StatementBegin
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='castyar_runtime') THEN
  REVOKE INSERT, UPDATE, DELETE ON site_content FROM castyar_runtime;
 END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP TABLE site_daily_views,site_support_messages,site_registrations,site_bookmarks,site_content,site_publication;
