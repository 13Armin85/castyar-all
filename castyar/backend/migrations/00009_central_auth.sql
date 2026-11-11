-- +goose Up
CREATE TABLE central_identity_links (
 central_user_id uuid PRIMARY KEY,
 local_identity_id uuid NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE central_browser_sessions (
 token_hash char(64) PRIMARY KEY,
 central_user_id uuid NOT NULL REFERENCES central_identity_links(central_user_id),
 session_id uuid NOT NULL,
 application_id text NOT NULL,
 encrypted_tokens bytea NOT NULL,
 expires_at timestamptz NOT NULL,
 refresh_state text NOT NULL DEFAULT 'ready' CHECK(refresh_state IN ('ready','running','uncertain')),
 version bigint NOT NULL DEFAULT 0,
 refresh_started_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX central_browser_sessions_expiry ON central_browser_sessions(expires_at);
CREATE INDEX central_browser_sessions_remote ON central_browser_sessions(session_id);
-- App-owned avatars do not require an unrelated legacy identity session.
ALTER TABLE media DROP CONSTRAINT media_no_avatar;
CREATE TABLE central_profile_avatars (
 profile_id bigint PRIMARY KEY REFERENCES profiles(id),
 media_id bigint NOT NULL UNIQUE,
 FOREIGN KEY(media_id,profile_id) REFERENCES media(id,profile_id)
);
-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'Authentication rollback requires coordinated release rollback; retain identity mappings and business data'; END $$;
-- +goose StatementEnd
