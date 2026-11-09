-- +goose Up
-- Keep a resumable inventory until the gRPC copier verifies every original byte.
CREATE TABLE legacy_avatar_media (
    media_id bigint PRIMARY KEY REFERENCES media(id),
    identity_user_id uuid NOT NULL,
    is_current boolean NOT NULL,
    target_id uuid,
    sha256 char(64)
);
INSERT INTO legacy_avatar_media(media_id,identity_user_id,is_current)
SELECT m.id,p.identity_user_id,EXISTS(SELECT 1 FROM profile_details d WHERE d.profile_id=m.profile_id AND d.avatar_media_id=m.id)
FROM media m JOIN profiles p ON p.id=m.profile_id WHERE m.kind='avatar';
ALTER TABLE profile_details DROP COLUMN avatar_media_id;
DELETE FROM specialty_media WHERE kind='actor_avatar';
ALTER TABLE specialty_media DROP CONSTRAINT specialty_media_kind_check;
ALTER TABLE specialty_media ADD CONSTRAINT specialty_media_kind_check CHECK(kind IN ('images','videos','actor_gallery','actor_awards'));
-- Existing files may remain only while their verified transfer is pending.
ALTER TABLE media ADD CONSTRAINT media_no_avatar CHECK(kind<>'avatar') NOT VALID;
-- +goose StatementBegin
DO $$ BEGIN
    IF NOT EXISTS(SELECT 1 FROM legacy_avatar_media) THEN
        DROP TABLE legacy_avatar_media;
        ALTER TABLE media VALIDATE CONSTRAINT media_no_avatar;
    END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Avatars now belong to identity; restore coordinated backups to roll back'; END $$;
-- +goose StatementEnd
