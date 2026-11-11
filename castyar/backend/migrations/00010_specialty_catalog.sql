-- +goose Up
-- Preserve existing specialties; API-defined answers belong to each specialty.
ALTER TABLE specialties ADD COLUMN catalog jsonb CHECK(catalog IS NULL OR jsonb_typeof(catalog)='object');
CREATE TABLE specialty_catalog_media (
    specialty_id bigint NOT NULL,
    profile_id bigint NOT NULL,
    field_key varchar(100) NOT NULL,
    media_id bigint NOT NULL,
    position integer NOT NULL CHECK(position>=0),
    PRIMARY KEY(specialty_id,field_key,media_id),
    FOREIGN KEY(specialty_id,profile_id) REFERENCES specialties(id,profile_id) ON DELETE CASCADE,
    FOREIGN KEY(media_id,profile_id) REFERENCES media(id,profile_id)
);
CREATE INDEX specialty_catalog_media_file_idx ON specialty_catalog_media(media_id);

-- +goose Down
DROP TABLE specialty_catalog_media;
ALTER TABLE specialties DROP COLUMN catalog;
