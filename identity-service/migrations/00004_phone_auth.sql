-- +goose Up
-- Preserve all old UUIDs, passwords, avatars and application mappings.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ADD COLUMN phone varchar(16) UNIQUE
    CHECK(phone ~ '^\+989[0-9]{9}$');
CREATE TABLE phone_challenges (
    id uuid PRIMARY KEY,
    client_id varchar(100) NOT NULL REFERENCES service_clients(id),
    phone varchar(16) NOT NULL CHECK(phone ~ '^\+989[0-9]{9}$'),
    purpose text NOT NULL CHECK(purpose IN ('login','registration','link')),
    target_user_id uuid REFERENCES users(id),
    first_name varchar(200) NOT NULL,
    last_name varchar(200) NOT NULL,
    binding_hash char(64) NOT NULL,
    code_hash char(64) NOT NULL,
    eligible boolean NOT NULL,
    delivered boolean NOT NULL DEFAULT false,
    attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX phone_challenges_expiry ON phone_challenges(expires_at);

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Phone identities require a coordinated backup restore to roll back'; END $$;
-- +goose StatementEnd
