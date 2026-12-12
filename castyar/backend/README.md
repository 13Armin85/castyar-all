# Castyar backend

Go backend with a running HTTP service, PostgreSQL, Redis and S3-compatible
storage. Docker Compose builds the app, applies pending migrations, initializes
the storage bucket and waits for live dependency readiness. The separate React/Next.js
frontend runs in its own Node.js container. See the [project guide](../README.md).

Users are provided by the independently deployed gRPC service in
[`identity-service`](../../identity-service/README.md), outside this checkout with a separate Docker
project, PostgreSQL and Redis. Castyar stores its domain data in normalized
tables; see [data model](docs/DATA_MODEL.md). Authentication credentials and
sessions are not stored in Castyar's database or Redis.

Chi v5 exposes authentication, accounts, profiles, uploads, acting specialties,
notifications and health endpoints. See [API contract](docs/API.md). The separate
`demo` command remains an isolated in-memory CLI example.

## Start with Docker

Prerequisite: Docker Desktop running Linux containers (WSL2 on Windows), or
Docker Engine with Compose. Go is only needed for host development.

Start the external identity service from its own folder first. Then run
`scripts/start.ps1` / `scripts/start.sh` from the application root; they deploy
only Castyar and never read or build identity server sources. The one-off
`scripts/migrate-legacy-identity.ps1 -IdentityDirectory <external checkout>` is
available for installations that still have legacy users. Current data has
already been migrated. Integration tests consume `IDENTITY_TEST_IMAGE`; see
[consumer test setup](tests/README.md).

From this directory, create `.env` **only if missing**:

```powershell
# PowerShell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
docker compose up -d --build --wait --wait-timeout 180
```

```bash
# Linux / macOS / WSL
test -f .env || cp .env.example .env
docker compose up -d --build --wait --wait-timeout 180
```

The initial build can take several minutes. The `init` container should finish
with exit code 0; the other seven services should remain running and healthy.

| Address | Purpose |
|---|---|
| http://127.0.0.1:13000/ | Frontend; register an account on first use |
| http://127.0.0.1:18080/ | Backend name, version and health URLs |
| http://127.0.0.1:18080/healthz | Process liveness (HTTP 200) |
| http://127.0.0.1:18080/readyz | PostgreSQL, Redis and bucket readiness (200 or 503) |
| `postgres:5432` (Docker network) | PostgreSQL; browser access through pgAdmin below |
| http://127.0.0.1:5050 | pgAdmin web UI (login: `PGADMIN_DEFAULT_EMAIL` / `PGADMIN_DEFAULT_PASSWORD` in `.env`) |
| `redis:6379` (Docker network) | Redis; browser access through RedisInsight below |
| http://127.0.0.1:5540 | RedisInsight web UI (preconfigured **Castyar Redis** connection) |
| http://127.0.0.1:19001 | MinIO console (credentials: `S3_ACCESS_KEY`, `S3_SECRET_KEY`) |

Published ports bind to localhost and are configurable in `.env`. By default,
only browser endpoints are published so Docker Desktop links open the correct UI.
For direct host clients, add `-f compose.yaml -f compose.host-ports.yaml`.
API port 18080 avoids commonly used and Windows-reserved 8080/8081 ports.

```bash
docker compose ps -a
docker compose logs --tail 100 api init
docker compose run --rm cli doctor
docker compose run --rm cli app migrate status
docker compose down                     # stop; data is kept
docker compose up -d --wait              # start again
```

### مدیریت سامانه

پس از اجرای migration، اپراتور سرور با شناسهٔ عمومی یک حساب موجود که قبلاً
با پیامک وارد شده، اولین مدیر کل را فعال می‌کند.

```bash
docker compose run --rm cli app admin bootstrap <profile-handle>
```

این دستور فقط وقتی فهرست مدیران خالی است اجرا می‌شود. حساب می‌تواند از
`/admin` یا منوی «مدیریت سامانه» وارد پنل شود. مدیر کل از فهرست کاربران
می‌تواند حساب‌های دارای ورود پیامکی را به نقش مدیر کل، مدیر کاربران، ناظر
سامانه، مدیر محتوا یا پشتیبان منصوب کند و نقش آن‌ها را تغییر دهد. تغییر
نقش خودِ مدیر کل از پنل مجاز نیست تا سامانه همواره یک مدیر کل داشته باشد.

تغییرات مدیریتی به دلیل نیاز دارند و همراه شناسهٔ مدیر، رکورد و زمان ثبت
می‌شوند. تعلیق، نشست‌های کست‌یار را می‌بندد و تا زمان رفع تعلیق دسترسی به
سامانه را مسدود می‌کند. مسیرهای سرور سطح دسترسی را برای هر درخواست بررسی
می‌کنند. اصلاح انتشار، تعلیق و بایگانی، سوابق قبلی را نگه می‌دارند.

Named volumes persist PostgreSQL data, Redis AOF, MinIO files, pgAdmin settings
and RedisInsight settings.
`docker compose down -v` deletes those volumes and their data.

## Startup behavior

1. PostgreSQL, Redis and MinIO pass their health checks.
2. `init` applies SQL migrations and creates the bucket if missing in development/test.
   Repeating initialization is safe.
3. `api` verifies authenticated connections with bounded retries and starts HTTP.
4. `/readyz` checks all dependencies concurrently on every request. Outages produce
   HTTP 503; `/healthz` continues to report process liveness.
5. SIGTERM drains active HTTP requests before closing infrastructure clients.

`00002_normalize_and_external_identity.sql` converts the legacy document schema
to typed profile, appearance, language, skill, media and specialty tables and
prepares identity transfer. The finalizer removes the temporary credential source.
Integration tests verify authentication, ownership, plan limits, file uploads,
SQL migrations and committed data in isolated databases.

## Configuration

`.env.example` documents the settings. `.env` is excluded from version control
and the Docker build context. Example credentials are for local development only.

- `APP_ENV` is required: `development`, `test` or `production`.
- `HTTP_ADDR` controls the listener for host Go commands; Compose overrides it
  to `0.0.0.0:8080` inside the container.
- `API_HOST_PORT` independently controls the API's published Docker port.
- Host clients use localhost addresses; application containers use
  `postgres:5432`, `redis:6379` and `minio:9000`.
- Use `DATABASE_URL` or discrete `DB_*` connection fields, never both.
  The bundled Compose stack uses discrete fields.
- Production enforces PostgreSQL TLS, S3 TLS and non-placeholder secrets.
  Production buckets must already exist; `app init` only verifies them.

## Development and tests

Go 1.27.3+ is required for host commands. With the infrastructure running:

```bash
docker compose -f compose.yaml -f compose.host-ports.yaml up -d --wait
docker compose stop api                 # free the port before local Go development
# Enable compose.host-ports.yaml inside the separate identity checkout for native gRPC access.
go run ./cmd/app serve
go run ./cmd/doctor
go test ./...
go vet ./...
go test -tags=integration -count=1 -v ./tests/integration/...
```

Integration tests create isolated containers and do not use the project's database.
They exercise SQL writes/reconnects, migrations up/down, Redis writes and reads,
S3 uploads/downloads/deletes, and connection cleanup.

On Windows, set this before integration tests:

```powershell
$env:TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE='/var/run/docker.sock'
```

Commands:

```text
app serve
app init
app identity-finalize
app migrate up | down [-yes] | status | create <name>
app storage init-dev-bucket
app version | help
doctor [-timeout 10s]
demo [-v]
```

## Troubleshooting

| Problem | Action |
|---|---|
| API port unavailable/forbidden on Windows | Change `API_HOST_PORT`, then `docker compose up -d --wait`. Inspect reserved ports with `netsh interface ipv4 show excludedportrange protocol=tcp`. |
| Infrastructure port already allocated | Change its `*_HOST_PORT` and matching host address in `.env`. |
| Authentication fails after editing `DB_PASSWORD` | PostgreSQL retains the credentials in its volume. Restore the matching password or explicitly rotate the database role password. |
| `init` exits nonzero | Inspect `docker compose logs init`; the API waits for successful initialization. |
| API unhealthy | Inspect `/readyz`, `docker compose logs api` and `docker compose run --rm cli doctor`. |
| Module proxy returns 403 | Set a reachable `GOPROXY` before building; checksum verification remains enabled. |

See [Docker](docs/DOCKER.md), [deployment](docs/DEPLOYMENT.md),
[architecture](docs/ARCHITECTURE.md), and [development](docs/DEVELOPMENT.md).
