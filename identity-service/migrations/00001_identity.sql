-- +goose Up
CREATE TABLE users (
    id uuid PRIMARY KEY,
    email varchar(254) NOT NULL UNIQUE CHECK (email=lower(btrim(email))),
    first_name varchar(200) NOT NULL,
    last_name varchar(200) NOT NULL,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE password_credentials (
    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    password_hash text NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE service_clients (
    id varchar(100) PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE user_sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id varchar(100) NOT NULL REFERENCES service_clients(id),
    token_hash char(64) NOT NULL UNIQUE,
    issued_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (expires_at>issued_at)
);
CREATE INDEX user_sessions_user_idx ON user_sessions(user_id,expires_at);
CREATE INDEX user_sessions_active_idx ON user_sessions(expires_at) WHERE revoked_at IS NULL;
CREATE TABLE legacy_imports (
    source varchar(100) NOT NULL,
    source_user_id bigint NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id),
    imported_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(source,source_user_id)
);

-- +goose Down
DROP TABLE legacy_imports;
DROP TABLE user_sessions;
DROP TABLE service_clients;
DROP TABLE password_credentials;
DROP TABLE users;
