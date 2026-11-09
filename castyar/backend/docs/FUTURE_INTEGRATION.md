# Future integration with the frontend

> Historical foundation plan. The supplied prototype is now connected using
> Chi v5, PostgreSQL, Redis and MinIO. Read [current integration](FRONTEND_INTEGRATION.md)
> and [API contract](API.md) for implemented behavior. The notes below describe
> potential future module extraction, not the current runtime.

This document describes the **process** for turning the foundation into the
real backend once the frontend is available. It deliberately defines no
endpoints, tables or models — those come out of step 1.

## 1. Requirements discovery

From the frontend (screens, flows, components, API calls it expects):

- list user-visible capabilities and the data each screen reads and writes;
- identify actors and permissions;
- group capabilities into candidate **modules** (bounded contexts) with minimal
  coupling;
- note non-functional needs: expected load, latency, file sizes, real-time
  updates, background work, retention, audit.

Record significant choices as new ADRs in `ARCHITECTURE_DECISIONS.md`.

## 2. API contract

- Choose the style (REST/JSON is the default expectation) and write the
  contract first, preferably as OpenAPI, reviewed with the frontend.
- Agree on cross-cutting conventions once: error format, pagination,
  filtering, IDs, timestamps (RFC 3339 UTC), versioning, idempotency keys for
  unsafe retries.
- DTOs are defined per module from this contract; they are separate from
  database rows (sqlc types are never exposed directly).

## 3. Extend the HTTP server

- `internal/httpapi` already serves `/`, `/healthz` and `/readyz` with the
  standard library router. `app serve` runs it with signal-driven shutdown,
  connection verification and request draining. `HTTP_ADDR` and API mode
  configuration already exist.
- Compose includes `api` with a readiness health check and `init` for migrations
  and local bucket provisioning. Add a TLS reverse proxy for production.
- Extend the router with feature routes when contracts are agreed; introduce
  Chi v5 (ADR-008) if its middleware/routing helps. Add request IDs, access logs,
  body size limits and frontend-origin CORS as needed by those contracts.

## 4. Module structure

Each module lives in `internal/<module>/` and owns:

```
internal/<module>/
  service.go      business logic; depends on interfaces it declares
  store.go        persistence using sqlc-generated queries
  http.go         handlers translating DTOs <-> service calls
  *_test.go
```

- Modules interact through their service APIs, never through each other's
  tables.
- Wiring happens in one place (bootstrap / `cmd/app`) with explicit
  constructors.
- Start with the smallest structure that works; split files when they grow.

## 5. Database

- Design the schema per module from the requirements; review it before the
  first migration.
- `make migrate-create NAME=...`, write `Up` and `Down`, keep changes
  backward compatible (expand/contract) for zero-downtime deploys.
- Add queries in `queries/`, run `make sqlc`, commit generated code.
- Use transactions at the service level when a use case spans several
  statements (`pgx.BeginTxFunc` or a small helper added then).

## 6. Security features (guidance, not implemented)

- **Authentication:** decide between server-side sessions (opaque token in an
  `HttpOnly; Secure; SameSite` cookie, session state in PostgreSQL/Redis) and
  short-lived JWT access tokens with rotating refresh tokens. For a first-party
  web frontend, cookie sessions are usually simpler and safer.
- **Passwords:** Argon2id (`golang.org/x/crypto/argon2`) with per-user salt, or
  bcrypt cost ≥ 12; never log or return hashes.
- **Authorization:** explicit checks in the service layer (not only in
  handlers); deny by default; test permission matrices.
- **Input validation:** validate at the HTTP boundary (types, sizes, formats)
  and enforce invariants again in services and with database constraints.
- **Rate limiting:** Redis-backed limits on authentication and other abuse-prone
  endpoints.
- **Audit logging:** an append-only table for security-relevant events (who,
  what, when, from where), separate from application logs.
- **Secrets:** add new secrets as `config.Secret`, required in production, with
  no defaults.

## 7. Background work

When a real asynchronous task appears (emails, media processing, scheduled
cleanup), add Asynq (ADR-004): a `worker` app mode, task types owned by the
module that enqueues them, retries with backoff, idempotent handlers, and
Asynq configuration reusing the existing Redis settings.

## 8. Files

When file features exist: upload via presigned PUT URLs from
`storage.Client.S3()` with size/type constraints, store object keys (not URLs)
in PostgreSQL, serve via presigned GET or a CDN, and validate content
server-side when it matters.

## 9. Remove the mock

Delete `internal/mock/` and `cmd/demo/` (and the `demo` Makefile target and CI
smoke step) once real modules demonstrate the patterns.

## 10. Definition of done for each feature

Contract agreed · migration reviewed · unit tests and integration tests ·
`make check` and CI green · docs/ADR updated · observability (logs, and
metrics/traces once available) for the new paths.
