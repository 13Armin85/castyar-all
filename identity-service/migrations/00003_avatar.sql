-- +goose Up
CREATE TABLE avatar (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name varchar(240) NOT NULL,
    content_type text NOT NULL CHECK(content_type IN ('image/jpeg','image/png')),
    size integer NOT NULL CHECK(size BETWEEN 1 AND 2097152),
    sha256 char(64) NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
    data bytea NOT NULL CHECK(octet_length(data)=size),
    is_current boolean NOT NULL DEFAULT true,
    source_reference varchar(200) UNIQUE,
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX avatar_current_user ON avatar(user_id) WHERE is_current;
CREATE INDEX avatar_user ON avatar(user_id);

-- +goose Down
DROP TABLE avatar;
