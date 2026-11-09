# sqlc queries

This directory will hold annotated SQL queries for [sqlc](https://sqlc.dev).
Application queries currently live beside their handlers in `internal/httpapi`.
This directory remains available for moving stable queries into sqlc as the
domain grows. The schema is defined in `migrations/00001_application.sql`.

When the first migration and query are added:

1. Write the schema change in `../migrations/` (goose format; sqlc reads it as the schema).
2. Add queries here, e.g. `queries/<module>.sql`:

   ```sql
   -- name: GetThing :one
   SELECT id, created_at FROM thing WHERE id = $1;
   ```

3. Run `make sqlc` (uses the pinned `sqlc/sqlc` Docker image, so no local install is needed).
4. Generated code goes to `internal/platform/database/sqlcgen` (see `../sqlc.yaml`); commit it.
   Feature modules wrap the generated `Queries` in their own small store types;
   generated types are not exposed as API contracts.

If the project later grows several modules with clearly separate tables, split
`sqlc.yaml` into one `sql:` entry per module with its own output package.
