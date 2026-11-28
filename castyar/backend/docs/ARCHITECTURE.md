# Architecture

Current storage and identity boundaries are described in [data model](DATA_MODEL.md).
The deployed login uses the external Actyar HTTPS/SMS identity provider; the
independent gRPC identity project remains an explicitly configured legacy adapter.
The Go backend owns authentication adaptation, authorization and domain writes.
Next.js renders the UI and forwards same-origin API requests; it never grants a
plan or verifies an OTP itself. Typed relational fields enforce identity,
ownership and relationships. Bounded JSONB stores dynamic catalog answers,
project details and application schemas; it is validated before persistence.

## Principles

1. **Simplicity first.** Plain Go, standard library where it suffices, no DI
   framework, no generic repositories, no speculative layers.
2. **Explicit dependencies.** Infrastructure dependencies are passed to
   constructors. Request/session state is not kept in package globals.
   Embedded policy/catalog definitions are parsed once at startup and treated
   as immutable. The Redis logger hook is installed centrally.
3. **Interfaces at the consumer.** Interfaces are declared by the package that
   uses them and kept to the methods it calls (see `mock.Store`). Platform
   packages return concrete types (`*pgxpool.Pool`, `*redis.Client`,
   `*storage.Client`).
4. **Fail loudly, leak nothing.** Errors are returned and wrapped with `%w`,
   classified with sentinels where callers branch on them, and never contain
   secrets. Startup failures close whatever was already opened.
5. **Prototype-driven domain.** Account/profile forms, acting specialties and
   uploads have durable storage and Chi v5 endpoints in `internal/httpapi`.
   Unfinished product modules remain deferred. See [API contract](API.md).
6. **Server authority.** Prices and membership display data come from PostgreSQL
   through a validated Go contract. Entitlements come from Go membership policy
   and the effective stored expiry. Catalog descriptions and browser state
   cannot grant privileges. Purchases fail closed until a real gateway exists.
7. **Bounded execution.** JSON API reads carry a 30-second deadline, writes 45
   seconds, and media requests 90 seconds. SQL/Redis/upstream calls share the
   request context. Catalog database reads use the public Redis/IP budget;
   authenticated writes reject a missing or unavailable limiter.

The extracted `internal/membership` package owns offer parsing, safe integer
prices, discount calculations, canonical plan ordering and access policy. HTTP
handlers own transport, SQL loading and error mapping. Display permissions are
convenience only; every protected operation checks the stored plan and owner.

## Package layout

```
backend/
├── cmd/
│   ├── app/            HTTP server + CLI: serve, init, migrate, storage, version
│   ├── doctor/         infrastructure diagnostics
│   └── demo/           in-memory mock demonstration
├── internal/
│   ├── config/         env parsing, validation, Secret type, .env reader
│   ├── bootstrap/      logger construction, Connect (with retries), Close, signals
│   ├── doctor/         check runner and report rendering
│   ├── httpapi/        Chi routes, accounts, sessions, profiles, specialties, media
│   ├── mock/           neutral in-memory demo (deletable)
│   └── platform/       infrastructure adapters, no business logic
│       ├── database/   pgxpool Open, goose Migrator
│       ├── cache/      go-redis Open/Ping
│       ├── storage/    S3 client, CheckBucket, EnsureBucket (dev)
│       ├── logging/    slog handler setup and redaction
│       └── retry/      bounded exponential backoff
├── migrations/         goose application schema migrations
├── queries/            sqlc queries (empty)
├── tests/integration/  Testcontainers-based tests (build tag: integration)
└── docs/
```

Everything lives under `internal/`: the module is an application, not a
library, and nothing here is meant to be imported by other modules. The
`platform` directory sits inside `internal` rather than at the repository
root (as sketched in the original brief) for that reason.

## Dependency rules

```
cmd/*  ──►  bootstrap  ──►  platform/*  ──►  config
  │            │                              ▲
  └──────────► config ◄───────────────────────┘
  └──► doctor, mock         (mock depends only on platform/logging in tests)
```

- `config` imports nothing from the project.
- `platform/*` packages depend on `config` (for their settings struct) and their
  client library only. They never import each other or `bootstrap`.
- `bootstrap` composes `platform/*`; it is the only place that knows about all
  infrastructure at once.
- `cmd/*` are thin: parse flags, call bootstrap, run the server or an operation,
  and map errors to exit codes. `internal/httpapi` owns HTTP handling and graceful
  server shutdown.
- Future feature modules (see FUTURE_INTEGRATION.md) will depend on `platform`
  types or on interfaces they declare themselves, never the other way round.

## Bootstrap lifecycle

Every command that needs infrastructure follows the same sequence
(`cmd/app/main.go: withRuntime`):

1. **Load configuration**: `config.ProcessLookup()` (process env over `.env`),
   then `config.Load`, which validates every section and reports all errors at
   once.
2. **Build the logger**: `bootstrap.NewLogger` (JSON in production, text
   otherwise; UTC timestamps; `app` and `env` attributes on every record).
3. **Signal context**: `bootstrap.SignalContext` cancels on SIGINT/SIGTERM.
4. **Connect**: `bootstrap.Connect` opens only the services in `Requirements`.
   Each connection is retried `STARTUP_CONNECT_ATTEMPTS` times with exponential
   backoff (0.5s, 1s, 2s, ... capped at 5s), so a dependency that is a moment
   behind its health check does not fail the process. Each attempt is bounded
   by the service's `*_CONNECT_TIMEOUT`. If any service fails, the ones already
   opened are closed before the error is returned.
5. **Run** the command with the signal context.
6. **Close** in reverse acquisition order within `SHUTDOWN_TIMEOUT`; all close
   errors are joined and returned, and a stuck close produces a timeout error
   rather than a hang.

`doctor` deliberately does *not* use `Connect`: it must report each service
independently, so it runs one single-attempt check per service concurrently,
each bounded by `-timeout`.

## Infrastructure adapters

| Adapter | Constructor | Verification | Notes |
|---|---|---|---|
| PostgreSQL | `database.Open(ctx, cfg, appName)` | `Ping` within `DB_CONNECT_TIMEOUT` | pool sizing from config; `application_name` set for `pg_stat_activity` |
| Migrations | `database.NewMigrator(pool, dir)` | n/a | goose Provider over a `database/sql` adapter; closing it never closes the pool; empty dir is a valid no-op state |
| Redis | `cache.Open(ctx, cfg, clientName)` | `PING` within `REDIS_CONNECT_TIMEOUT` | read/write timeouts derived from connect timeout |
| Object storage | `storage.New(cfg)` | `CheckBucket` = `HeadBucket` | static credentials, no shared-config/IMDS lookups; works with bucket-scoped credentials; 404/403 classified as `ErrBucketNotFound`/`ErrAccessDenied` |

## Configuration model

- `config.Secret` wraps passwords/keys/DSNs; `String`, `GoString` and
  `LogValue` all redact, so `%v`, `%+v`, `%#v` and slog cannot leak them.
  `Reveal()` is called only where a client library needs the raw value.
- `Database`, `Redis`, `Storage` have redacting `String()` methods and a
  credential-free `Target()` used by logs and diagnostics.
- Sections are independent. `config.LoadApp` exists for commands that need only
  process settings. A new section (e.g. HTTP) is added as a new struct + parse
  function; existing commands are unaffected unless they opt in.

## Logging

- `log/slog` only. `logging.New` adds UTC timestamps and redacts attributes
  whose key contains `password`, `secret`, `token`, `authorization`,
  `credential`, `dsn`, `api_key`, `access_key` — a safety net, not a licence
  to log secrets.
- Loggers are passed explicitly; `slog.SetDefault` is never called.
- Logs go to stderr; command *results* (doctor report, migration status, demo
  output) go to stdout so they can be piped.

## Error handling

- Wrap with context: `fmt.Errorf("ping postgres at %s: %w", target, err)`.
- Sentinels only where a caller branches: `storage.ErrBucketNotFound`,
  `storage.ErrAccessDenied`, `mock.ErrNotFound`, `mock.ErrInvalid`,
  `config.FieldError` (via `errors.As`).
- `context.Canceled`/`DeadlineExceeded` propagate unchanged through wrapping,
  so `errors.Is(err, context.Canceled)` works at the top.
- No `panic` for runtime failures.

## Observability (prepared, not implemented)

HTTP liveness/readiness and structured lifecycle logs are implemented. Tracing
and metrics can be added when feature traffic needs them:

- **Tracing — OpenTelemetry.** Initialise a `TracerProvider` in `bootstrap`
  (OTLP exporter, endpoint from config), register its shutdown as a closer, and
  pass it explicitly. Instrument pgx with its tracer hook
  (`pgx.ConnConfig.Tracer`), go-redis with `redisotel`, the AWS SDK with
  `otelaws`, and HTTP with `otelhttp`.
- **Metrics — Prometheus.** Expose `/metrics` on a *separate* internal listener
  (not the public API port) once an HTTP server exists. Export pgxpool `Stat()`,
  go-redis `PoolStats()`, request latencies and job queue depth. Grafana reads
  from Prometheus; both run as additional Compose services only on the server
  that needs them.
- **Errors — Sentry.** Add a slog handler wrapper (or explicit capture at the
  top of request/job handlers) that forwards `ERROR` records; initialise and
  flush it via the bootstrap closer list.
- **Logs.** Already structured JSON in production. Add `trace_id`/`span_id`
  attributes from the request context once tracing exists.
