# Moving existing avatars to identity

New installations need no data transfer. Upgrade the independent identity image
first so it exposes `identity.v1.AvatarService` and has applied its avatar migration.
The service stays independent; the application uses gRPC and never connects to
identity PostgreSQL or imports server source.

For an existing deployment:

1. Back up both PostgreSQL databases and preserve the matching images. Stop
   application writers (`docker compose stop frontend api`).
2. In the independent identity configuration, add a temporary, unique service ID
   and strong token to `IDENTITY_CLIENT_TOKENS`. Set
   `IDENTITY_AVATAR_IMPORT_CLIENTS` to that temporary ID and recreate identity-api.
   Normal consumer credentials must not have import permission.
3. Build the new application image and run `docker compose run --rm cli app init`.
   Migration 00003 stages existing files without deleting their contents.
4. Create a private temporary file containing only these settings:

   ```dotenv
   IDENTITY_SERVICE_ID=your-temporary-migration-client
   IDENTITY_SERVICE_TOKEN=your-temporary-secret
   ```

   From `backend/`, use the absolute file path and run:

   ```powershell
   $env:AVATAR_MIGRATION_ENV_FILE='C:/private/avatar-migration.env'
   docker compose -f compose.yaml -f compose.avatar-migration.yaml run --rm cli app avatar-migrate
   ```

5. Each file is copied through gRPC, read back and SHA-256 verified before its
   old MinIO object and Castyar row are removed. The command can be resumed after
   interruption. Completion removes the staging table. A failed transfer retains
   its inventory and blocks application startup until resolved.
6. Remove the temporary client token and import allowlist from identity, recreate
   identity-api, and delete the private temporary credential file. Start the
   application with `docker compose up -d --wait`.

The result has one current avatar per global user. Unused historical files found
by the transfer remain in identity as `is_current=false`; only an explicitly
privileged importer can fetch them. A subsequent user replacement or deletion
also removes these historical bytes. Gallery, award and specialty files stay
in Castyar. Database rollback requires the coordinated pre-migration backups.
