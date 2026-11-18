-- +goose Up
CREATE TABLE profile_identity_verifications (
 profile_id bigint PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
 national_id text NOT NULL,
 phone text NOT NULL,
 verified_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE profile_identity_verifications;
