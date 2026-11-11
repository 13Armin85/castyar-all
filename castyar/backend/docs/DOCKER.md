# Docker

The independent `castyar-identity` Docker project must be running before Castyar's
API. Start it from its own external checkout, then use the application start scripts. Its
PostgreSQL, Redis, volume set and pgAdmin port 15050 are separate; see
[identity service](../../../identity-service/README.md). Castyar's API joins only the
identity RPC network and communicates on `identity-api:50051`, never its database.

## Services

| Service | Role | Host address | Persistent volume |
|---|---|---|---|
| `postgres` | PostgreSQL 18.6 | internal `postgres:5432`; use pgAdmin in browser | `postgres-data` at `/var/lib/postgresql` |
| `pgadmin` | PostgreSQL web administration | `127.0.0.1:5050` | `pgadmin-data` at `/var/lib/pgadmin` |
| `redis` | Redis 8.8.4, password and AOF | internal `redis:6379`; use RedisInsight in browser | `redis-data` at `/data` |
| `redisinsight` | Redis web administration | `127.0.0.1:5540` | `redisinsight-data` at `/data` |
| `minio` | S3-compatible storage | console `127.0.0.1:19001`; API internal `minio:9000` | `minio-data` at `/data` |
| `init` | Apply migrations, prepare the local bucket; exits 0 on success | none | none |
| `api` | Long-running Go HTTP backend | `127.0.0.1:18080` | none |
| `frontend` | Static browser assets and API reverse proxy | `127.0.0.1:13000` | none |
| `cli` (profile `cli`) | On-demand operational commands | none | none |

Ports are configurable in `.env`. Application containers use service names on
the `castyar-backend` network. The host API port maps to container port 8080.
The PostgreSQL 18 volume mount preserves the major-version directory layout.
Exact image versions are pinned in `compose.yaml`.

Docker Desktop's `castyar` group shows published browser links on `frontend`,
`pgadmin`, `redisinsight`, `minio` and `api`. Ports use descriptive names and
`app_protocol: http`. Database protocol ports and the S3 API stay internal so
their rows do not offer misleading host browser links.

For Go processes or database/S3 clients running on the host, opt in from `backend/`:

```bash
docker compose -f compose.yaml -f compose.host-ports.yaml up -d --wait
```

This additionally publishes PostgreSQL 5432, Redis 6379 and S3 API 19000 on
localhost, using the existing `.env` port variables. The S3 API is a protocol
endpoint, not the storage console. Ordinary `docker compose up -d --wait`
restores the browser-only published ports.

## Run

Create `.env` from `.env.example` if missing, then:

```bash
docker compose up -d --build --wait --wait-timeout 180
docker compose ps -a
docker compose logs --tail 100 api init
docker compose run --rm cli doctor
docker compose run --rm cli app migrate status
docker compose down
```

An exited `init` container with code 0 is expected. All other default services
remain running. Repeating `up` runs initialization safely again. The CLI profile
is not started by default; `docker compose run` activates its service.

## pgAdmin

Open http://127.0.0.1:5050 and sign in with `PGADMIN_DEFAULT_EMAIL` and
`PGADMIN_DEFAULT_PASSWORD` from `.env`. These are web login credentials,
separate from the PostgreSQL account. Setup generates a random web password
in the local `.env`; `.env.example` contains a development placeholder.

Expand **Castyar > Castyar PostgreSQL > Databases > castyar**. The connection
is registered on the first start and uses `postgres:5432` inside Docker.
Its password file is generated from `DB_PASSWORD` with mode 0600 inside the
pgAdmin volume, so no database password prompt is needed. No database
credentials are committed in the server definition.

The `docker/pgadmin/bootstrap.py` wrapper prepares the connection, then runs
the image's normal entrypoint. The server import and persistent user settings
follow [pgAdmin's container deployment](https://www.pgadmin.org/docs/pgadmin4/9.17/container_deployment.html).

Account settings and custom server registrations survive container recreation.
Changing `PGADMIN_DEFAULT_PASSWORD` after initialization does not change the
existing login password; use pgAdmin's Change Password action while signed in.
If database credentials change, recreate the pgAdmin container to refresh the
password file, and update its saved server settings if the database/user changed.

```bash
docker compose up -d --wait pgadmin
docker compose logs --tail 50 pgadmin
```

## RedisInsight

Redis speaks the Redis protocol on port 6379, so an HTTP browser cannot open
that port. Open http://127.0.0.1:5540 for RedisInsight. The first visit shows
the application's terms screen. After you complete that step, RedisInsight
imports the preconfigured connection; select **Castyar Redis**.
The connection uses `redis:6379`, the configured `REDIS_DB` index and
`REDIS_PASSWORD` automatically. No Redis Cloud account or manual server setup
is required for this local connection.

The setup leaves the terms decision to the user and does not accept it
automatically. Until that first-run step is complete, RedisInsight deliberately
does not populate its database list.

`REDISINSIGHT_HOST_PORT` controls the published web port. The UI binds to
localhost only and has no separate web login. Keep it local. The Redis server
continues to require its password for direct connections.

Connection settings and Workbench history persist in `redisinsight-data`.
Keep `REDISINSIGHT_ENCRYPTION_KEY` in `.env` stable across container recreation;
it protects saved sensitive data. The setup follows Redis's official
[Docker installation](https://redis.io/docs/latest/operate/redisinsight/install/install-on-docker/)
and [connection configuration](https://redis.io/docs/latest/operate/redisinsight/configuration/).

```bash
docker compose up -d --wait redisinsight
docker compose logs --tail 50 redisinsight
```

## Infrastructure health

PostgreSQL uses `pg_isready`, Redis uses an authenticated PING, and MinIO uses
its live health URL. Initialization waits for all three, then the API waits
for initialization to complete and for healthy infrastructure.

The app verifies authenticated connections with bounded startup retries.
Its Docker health check calls `/readyz`, which checks PostgreSQL, Redis and
bucket access. Dependency failures return 503 without exposing connection
details. `/healthz` checks only process liveness.

Docker does not automatically restart unhealthy containers. The API stays
running during temporary dependency outages and becomes ready again when
they recover. Process failures trigger `restart: unless-stopped`.

## Data and credentials

Data survives normal stops and container recreation.
`docker compose down -v` deletes all local project volumes and their data.
No application data is stored in the API container's filesystem.

PostgreSQL initializes its database/user/password only on the first start of
an empty volume. Editing `.env` does not rotate the stored role password.

The MinIO console uses `S3_ACCESS_KEY` and `S3_SECRET_KEY`; initialization creates
`S3_BUCKET` only if missing in development/test. Production initialization checks
an existing bucket and never creates one.

## Application image

The Dockerfile builds static binaries with Go 1.27.4 and verified module
checksums, then copies them into Alpine 3.24 with CA certificates, tzdata and
SQL migrations. BuildKit caches modules and compilation. Set `GOPROXY` if needed.

The runtime uses UID/GID 10001. The default command is `app serve`. Compose
application containers have a read-only root filesystem, no capabilities,
and no privilege escalation. Application logs rotate at 10 MB, with three files.

```bash
docker compose build
docker compose run --rm cli app version
```

For host development, stop the Compose API (`docker compose stop api`) and run
`go run ./cmd/app serve`; infrastructure stays in Docker. The host listener
defaults to `127.0.0.1:18080` in `.env.example`.

Windows can reserve ports even without a listening process. Inspect
`netsh interface ipv4 show excludedportrange protocol=tcp`, choose a free
`API_HOST_PORT` and recreate the API with `docker compose up -d --wait`.
