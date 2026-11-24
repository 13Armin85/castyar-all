# Database migrations

This directory holds [goose](https://github.com/pressly/goose) SQL migrations.

`00001_application.sql` creates users, media, specialties and notifications for
the connected frontend. Compose runs `app init` before starting the API, applying
pending migrations. Running it again preserves existing records.

`00002_normalize_and_external_identity.sql` replaces JSON state with related
tables and links profiles to external identity UUIDs. Existing credentials stay
temporarily in `legacy_users` until the independent importer and
`app identity-finalize` verify the transfer. Fresh installs remove that empty
temporary table immediately. This boundary change requires the pre-migration
backup for rollback; its Down command intentionally refuses destructive reversal.
See [data model](../docs/DATA_MODEL.md).

`00003_external_avatar.sql` moves avatar ownership to the independent users
service. Existing files are staged until `app avatar-migrate` verifies copies
over gRPC; the API refuses unfinished transfers. Fresh installs need no copy.
See [avatar migration](../docs/AVATAR_MIGRATION.md) for the coordinated upgrade.

Only `*.sql` files are treated as migrations; this README is ignored.

## Adding another migration

```bash
make migrate-create NAME=create_example_table
# or: go run ./cmd/app migrate create create_example_table
```

This writes `<timestamp>_create_example_table.sql` with `-- +goose Up` and
`-- +goose Down` sections. Rules:

- Every migration must have a working `Down` section (or a comment explaining why it is irreversible).
- Never edit a migration that has been applied anywhere shared; add a new one.
- Keep migrations transactional (goose wraps each file in a transaction by default). Use `-- +goose NO TRANSACTION` only for statements that require it, such as `CREATE INDEX CONCURRENTLY`.
- These files are also the schema source for sqlc (see `../sqlc.yaml`).

`00004_profile_preferences.sql` adds normalized per-user light/dark preferences,
initializing existing profiles to light without changing their form data.

`00006_opportunities_and_specialty_media.sql` adds published opportunity calls,
their age groups, specialty review status and per-media project titles. It
preserves existing records and seeds the ZIP's 35 explicitly fictional samples.
Sample deadlines start on migration day and expire normally. See the
[API contract](../docs/API.md) for discovery and personalization behavior.

`00016_remove_sample_calls.sql` removes those historical fictional calls, so a
fresh installation ends without seeded opportunities. Sample isolation tests
create their own fixtures in a disposable database. Operator-imported demo
profiles, content and media are removed separately with
`deploy/cleanup-demo-data-ubuntu.py`; real accounts are retained.
