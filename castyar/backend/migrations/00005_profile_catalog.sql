-- +goose Up
-- Answers to the catalog API: one profile type (with subtypes and its dynamic
-- fields) and one specialty group (with jobs and schema choices) per profile.
-- Definitions themselves are served from the embedded catalog API data.
CREATE TABLE profile_catalog (
    profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    type_id bigint NOT NULL DEFAULT 0 CHECK(type_id>=0),
    subtype_ids bigint[] NOT NULL DEFAULT '{}',
    fields jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(fields)='object'),
    group_id varchar(100) NOT NULL DEFAULT '',
    jobs text[] NOT NULL DEFAULT '{}',
    filters jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(filters)='object'),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Files referenced by catalog fields, so referenced media cannot be deleted.
CREATE TABLE profile_catalog_media (
    profile_id bigint NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    field_key varchar(100) NOT NULL,
    media_id bigint NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(profile_id,field_key,media_id),
    FOREIGN KEY(media_id,profile_id) REFERENCES media(id,profile_id)
);
CREATE INDEX profile_catalog_media_file_idx ON profile_catalog_media(media_id);

ALTER TABLE media DROP CONSTRAINT media_kind_check;
ALTER TABLE media ADD CONSTRAINT media_kind_check CHECK(kind IN ('avatar','gallery','awards','images','videos','catalog'));

ALTER TABLE specialties ADD COLUMN filters jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(filters)='object');

-- +goose Down
ALTER TABLE specialties DROP COLUMN filters;
DROP TABLE profile_catalog_media;
DROP TABLE profile_catalog;
DELETE FROM media WHERE kind='catalog';
ALTER TABLE media DROP CONSTRAINT media_kind_check;
ALTER TABLE media ADD CONSTRAINT media_kind_check CHECK(kind IN ('avatar','gallery','awards','images','videos'));
