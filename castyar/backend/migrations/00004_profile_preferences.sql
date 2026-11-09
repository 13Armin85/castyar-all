-- +goose Up
CREATE TABLE profile_preferences (
    profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    theme text NOT NULL DEFAULT 'light' CHECK(theme IN ('light','dark'))
);
INSERT INTO profile_preferences(profile_id) SELECT id FROM profiles;

-- +goose Down
DROP TABLE profile_preferences;
