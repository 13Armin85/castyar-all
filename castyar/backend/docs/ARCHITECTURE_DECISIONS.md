# Architecture decision records

Short records of decisions made in the foundation phase. Status for all:
**Accepted** (2026-11-07). Supersede a record by adding a new one that
references it, rather than editing history.

---

## ADR-001: Modular monolith

**Context.** One product, one small team, a single Linux VPS as the first
target. Requirements are not yet known.

**Decision.** Build a single Go module and a single deployable image. Future
features become packages under `internal/` with clear boundaries (each owns its
tables, queries and logic and exposes a small API to other modules).

**Consequences.** One build, one deploy, in-process calls, simple transactions
and debugging. Boundaries are enforced by package structure and review, not by
the network. A module can be extracted into a service later if load or team
structure demands it; nothing in the foundation prevents that.

**Rejected.** Microservices (operational cost, distributed transactions and
observability burden with no current benefit).

## ADR-002: PostgreSQL as the primary datastore

**Decision.** PostgreSQL 18.

**Why.** Mature, transactional, strong constraint and indexing support, JSONB
for semi-structured data, full-text search, extensions; first-class managed
offerings exist if we leave the VPS. One general-purpose database avoids
premature polyglot persistence.

## ADR-003: pgx v5 + pgxpool, sqlc, goose

**Decision.** Use pgx directly (not `database/sql`) with pgxpool; generate
typed query code with sqlc; manage schema with goose SQL migrations.

**Why.** pgx is the most complete and performant PostgreSQL driver for Go
(native types, `COPY`, batch, listen/notify, tracing hooks). sqlc keeps SQL as
the source of truth and produces compile-time-checked code without an ORM.
goose is simple, SQL-first, embeddable as a library (we run it from `cmd/app`,
no extra binary), and its format is understood by sqlc.

**Consequences.** Developers write real SQL. goose needs a `database/sql`
handle, obtained via `stdlib.OpenDBFromPool` so migrations share the pool's
configuration without closing it.

**Rejected.** GORM/ent (hidden queries, migration magic, harder tuning).

## ADR-004: Redis for cache and future job queue

**Decision.** Redis 8 via go-redis v9. Asynq (Redis-backed) is the approved
choice for background jobs, but is **not** added until a real job exists.

**Why.** One small, well-understood component covers caching, rate limiting,
short-lived tokens and a durable-enough job queue for a single-VPS product,
without introducing a separate message broker.

**Consequences.** No caching keys, TTL policies or queues exist yet; they will
be designed per feature. If job volumes or delivery guarantees outgrow Redis,
revisit (e.g. a PostgreSQL-backed queue or a dedicated broker).

## ADR-005: S3-compatible object storage via AWS SDK v2; MinIO locally

**Decision.** Talk S3 through the official AWS SDK for Go v2 with static
credentials, configurable endpoint, path-style addressing and TLS. Use MinIO
for local development.

**Why.** S3 is the de-facto object storage API; the same code works with AWS
S3, MinIO, Cloudflare R2, Backblaze B2, Hetzner/Arvan and other providers.

**Details.**
- Connectivity is checked with `HeadBucket` on the configured bucket, which
  works with bucket-scoped credentials (unlike `ListBuckets`).
- Buckets are never created automatically. `app storage init-dev-bucket` is an
  explicit command that refuses to run outside `development`/`test`.
- The upstream `minio/minio` container images are no longer published, so the
  Compose stack pins a community-maintained build of the same server,
  `pgsty/minio:RELEASE.2026-08-04T00-00-00Z`. It is used for local development
  and tests only. If that image becomes unavailable, any S3-compatible server
  image can be substituted (only the image line, root-credential env vars and
  health check need to change).

## ADR-006: Docker Compose for local and single-server environments

**Decision.** Compose defines PostgreSQL, Redis and MinIO with health checks,
named volumes, a private network and loopback-only port bindings. The Go image
is an on-demand CLI container (`cli` profile) rather than a long-running
service.

**Why.** Reproducible environment on Windows (Docker Desktop + WSL2), Linux
laptops and an Ubuntu VPS with one tool. Kubernetes is unnecessary for one
server.

**Consequences.** No fake long-running process exists to keep a container
alive. When the API is implemented, a long-running `api` service is added with
its own health check.

## ADR-007: Business schema design is deferred

**Status:** Superseded by ADR-011 after the frontend prototype became available.

**Decision.** No tables, entities, DTOs, queries or migrations are created in
this phase.

**Why.** The frontend and product requirements are not available. A schema
invented now would encode guesses, and migrations are expensive to undo once
data exists. The infrastructure (pool, migration runner, sqlc config) is ready
so the first real migration is a small, reviewed change.

## ADR-008: No HTTP API in this phase

**Status:** Superseded by ADR-010 and ADR-011. The original
decision below still explains why business endpoints wait for requirements.

**Decision.** No HTTP listener, router, handlers or middleware exist yet. Chi
v5 is the approved router for the API phase and is not added to `go.mod` until
then.

**Why.** Endpoints without requirements would be speculative contracts that
the frontend might then depend on. An idle server would also add attack
surface and a process to operate for no value. Operational needs (migrations,
diagnostics) are met by CLI commands.

**Consequences.** `APP_MODE` accepts only `cli` today; `api` (and later
`worker`) will be added together with their implementation.

## ADR-009: Standard library for configuration

**Decision.** Parse configuration with a small in-house parser over
`os.LookupEnv`, plus a minimal `.env` reader, instead of a configuration
library.

**Why.** The needs are simple (typed values, ranges, required keys,
precedence, environment rules); a ~300-line package with full test coverage is
easier to audit than a dependency, and lets us guarantee values never appear
in error messages.

## ADR-010: Run the backend as an HTTP service in Docker

**Decision.** Implement `app serve` and `internal/httpapi` using Go's standard
library. Expose service information, `/healthz` for process liveness, and
`/readyz` for live PostgreSQL, Redis and storage bucket readiness. Keep
business schema/API design deferred under ADR-007.

**Why.** The backend must run continuously without a frontend, and Docker
must be able to tell whether its dependencies are usable. These operational
routes need no speculative product contracts or additional router dependency.

**Consequences.** `APP_MODE` accepts `cli` and `api`; explicit commands choose
the operation. Compose runs initialization before the API, provisions local
storage idempotently, and persists infrastructure data in named volumes.
HTTP shutdown drains requests before infrastructure clients close. Chi can
still be introduced if future feature routing benefits from it.

## ADR-011: Connect the supplied frontend through Chi and a same-origin proxy

**Status:** Persistence and authentication ownership revised by ADR-012.

**Decision.** Use Chi v5 for all HTTP routing. Keep the existing frontend as
static browser files and put Nginx deployment configuration in `docker/frontend`.
Serve `/api/v1` through the same frontend origin. Store users, profiles, media
metadata, acting specialties and notifications in PostgreSQL; keep sessions and
authentication rate limits in Redis, and binary objects in MinIO. JSONB stores
the evolving prototype form fields while relational columns enforce ownership,
unique login emails and submission status. Use explicit pgx queries initially.

**Consequences.** Compose starts frontend and backend plus PostgreSQL, Redis,
MinIO, pgAdmin and RedisInsight, after an idempotent migration/bucket init job.
Client plan switches cannot grant privileges; uploaded objects require ownership.
Profile saves reject stale versions. Real email/password sessions replace the
prototype logout overlay. Identity verification stays unavailable until a real
provider is configured. Unfinished product screens keep their existing status.

## ADR-012: Normalize domain storage and extract reusable identities

**Decision.** Replace JSONB form documents with typed profile and specialty rows
plus ordered relationship tables. Keep files in MinIO with relational ownership
and reference checks. Move identities, bcrypt hashes, authoritative sessions and
authentication limits to the standalone Go gRPC identity service, deployed in a
separate Compose project with its own PostgreSQL, Redis, pgAdmin and volumes.

**Consequences.** Castyar stores a global UUID on its artist profile and never
queries identity tables or its Redis. Each trusted consumer has a service token
and independent sessions, while the same account UUID works across consumers.
The v1 Protobuf contract is reusable across languages; both Go modules build
independently. Existing documents are migrated with IDs/order preserved. A
temporary credential source is removed only after gRPC verification of the
idempotent import. Pre-migration dumps preserve recovery; old browser sessions
require login again. Domain form transactions and optimistic versions remain.

## ADR-014: Migrate the complete frontend to React and Next.js

**Status:** Implemented; supersedes the static frontend deployment in ADR-011.

**Decision.** Use React 19, Next.js App Router and TypeScript for every screen and interaction. Preserve the original CSS, fonts, markup classes and icon version. Replace HTML string rendering and manual UI event binding with React components and state. Run the standalone Next.js output in the existing independent frontend container. Keep Go/Chi, identity gRPC and domain persistence in their existing services. Forward same-origin `/api/v1` through streaming, non-caching Route Handlers; validate the external Origin before translating it to the internal upstream Host.

**Consequences.** Direct page navigation and refresh work without hash routing. Legacy hashes remain compatible. Account and public-profile saves remain explicit; avatar changes remain staged until saving. Docker web links and database volumes are unchanged. No Go, database or identity credentials are bundled with the React client. Frontend CI checks lint, TypeScript and production build; browser integration exercises the real Go and gRPC services.