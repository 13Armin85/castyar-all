-- +goose Up
-- Historical migrations imported fictional calls. A production installation,
-- including a fresh database, must finish with no seeded opportunities.
-- User-created calls always have is_sample=false and are preserved.
DELETE FROM job_calls WHERE is_sample;

-- +goose Down
-- Intentionally irreversible: restoring fictional content would republish data
-- the operator explicitly removed. Use an operator backup for data recovery.
