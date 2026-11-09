# Deployment

## Current local Docker deployment

The identity server is an external project, normally in the sibling
`../identity-service` checkout relative to the application root. Run its own
`docker compose up -d --build --wait` first. Castyar's normal startup builds only
the application and connects through the configured gRPC address and service key.

The backend runs without a frontend. From `backend/`, keep the existing `.env`
(or copy `.env.example` if missing) and run:

```bash
docker compose up -d --build --wait --wait-timeout 180
docker compose ps -a
docker compose run --rm cli doctor
```

The API is at http://127.0.0.1:18080/ (configurable with `API_HOST_PORT`).
`/healthz` reports liveness; `/readyz` returns 200 only when PostgreSQL, Redis
and the storage bucket and external identity are accessible, otherwise 503. PostgreSQL runs at
`postgres:5432` inside Docker; database/user come from `DB_NAME`/`DB_USER`, with `DB_PASSWORD`
from `.env`. No system PostgreSQL installation is needed.

Compose starts infrastructure, then `init` applies pending migrations and
creates the development bucket, then starts `api`. `init` exiting 0 is expected.
The API, PostgreSQL, Redis, MinIO, pgAdmin and RedisInsight remain running and healthy.

For Redis administration in a browser, open http://127.0.0.1:5540 and select
**Castyar Redis**. The connection is preconfigured from `REDIS_PASSWORD` and
`REDIS_DB`; direct Redis clients still connect to port 6379. RedisInsight is
bound to localhost and has no separate web login; keep it off public ports.

For database administration in a browser, open http://127.0.0.1:5050 and use
`PGADMIN_DEFAULT_EMAIL` / `PGADMIN_DEFAULT_PASSWORD` from `.env`. The
**Castyar PostgreSQL** connection is preconfigured with the database password.
The pgAdmin login is a separate account from the PostgreSQL user. Settings
persist in the `pgadmin-data` volume. Keep this local admin UI off public ports.

```bash
docker compose logs --tail 100 api init
docker compose run --rm cli app migrate status
docker compose down                  # keeps all data volumes
docker compose up -d --wait           # start again
```

Initialization applies the application schema from `migrations/` before the
API starts. Chi v5 provides accounts, profiles, acting specialties and uploads;
see [the API contract](API.md). The frontend is at http://127.0.0.1:13000/.

## Linux VPS preparation

The remaining sections describe a separate Ubuntu Server LTS deployment.
Local Compose uses development credentials and localhost port bindings;
remote production needs its own configuration, TLS and reverse proxy.

## Target topology

```
                 internet
                    │  443 (later: reverse proxy → api)
┌───────────────────┴──────────────────────────────┐
│ Ubuntu Server LTS                                 │
│  Docker network (private)                         │
│   ├── api            (castyar-backend)            │
│   ├── postgres       (volume, no public port)     │
│   ├── redis          (volume, no public port)     │
│   └── object storage (managed S3 or MinIO)        │
└───────────────────────────────────────────────────┘
```

The image defaults to the long-running `app serve` command and also provides
one-shot commands (`app init`, `app migrate up`, `doctor`).

## Host preparation

1. Ubuntu Server LTS, fully updated; unattended security upgrades enabled.
2. Non-root admin user with SSH key login; disable password and root SSH login.
3. Firewall (`ufw`): allow SSH (ideally restricted by source IP) and 80/443 for
   the reverse proxy. Keep the API on localhost behind it. **Never** open
   5432, 6379, 9000 or 9001.
4. Install Docker Engine and the Compose plugin from Docker's official apt
   repository. Do not add untrusted users to the `docker` group (it is root
   equivalent).
5. Configure Docker log rotation in `/etc/docker/daemon.json`:
   ```json
   { "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
   ```
6. Time sync (`systemd-timesyncd`) — TLS and S3 request signing need a correct clock.

## Production configuration

- Create `/opt/castyar/.env` owned by root, mode `0600` (or use Docker secrets
  / an external secret manager). Never copy `.env.example` values.
- Required differences from development:
  - `APP_ENV=production` (enables strict validation and JSON logs)
  - `DB_SSL_MODE=require` or better (`verify-full` with a CA when the database
    is remote/managed)
  - strong, unique `DB_PASSWORD`, `REDIS_PASSWORD`, `S3_SECRET_KEY` (e.g.
    `openssl rand -base64 32`); the app refuses `dev-only`/`change-me` values
  - `S3_USE_TLS=true`; a real bucket created by infrastructure tooling with a
    least-privilege access key scoped to that bucket
- When PostgreSQL runs in the same Compose project, TLS on the private Docker
  network still requires server certificates; either provision them, or prefer
  a managed PostgreSQL with TLS. Do not weaken `DB_SSL_MODE` validation.

## Production Compose (outline)

Create a separate `compose.prod.yaml` on the server (not committed with
secrets). Differences from the development file:

- no `ports:` on postgres/redis/minio;
- application image referenced by immutable tag or digest
  (`registry.example/castyar-backend:1.4.2@sha256:...`), never `latest`;
- resource limits (`deploy.resources.limits` for memory/CPU) on every service;
- `restart: unless-stopped` for long-running services;
- PostgreSQL tuned for the host (`shared_buffers` ≈ 25% RAM, etc.).

Migrations run as an explicit one-shot step before starting a new version:

```bash
docker compose -f compose.prod.yaml run --rm cli app migrate up
docker compose -f compose.prod.yaml run --rm cli doctor
docker compose -f compose.prod.yaml up -d --wait api
```

## Building and publishing images

```bash
docker buildx build --platform linux/amd64 \
  --build-arg VERSION="$(git describe --tags --always)" \
  -t <registry>/castyar-backend:<version> --push .
```

CI currently builds (amd64 + arm64) but does not push. Adding a publish job
requires a registry and credentials, and should run only on tags from the
protected main branch.

## Updating and rollback

1. Pull the new image tag.
2. Take a database backup (below).
3. `app migrate up` with the new image.
4. Restart services on the new tag; run `doctor`.
5. **Rollback:** redeploy the previous image tag. Because migrations are not
   automatically reversible in production (`migrate down` requires `-yes`),
   write migrations to be backward compatible (expand → migrate code →
   contract), so the previous version still runs against the new schema. Use
   `migrate down -yes` only when a migration's `Down` is known to be safe, or
   restore from backup.

## Backups

- **PostgreSQL:** nightly `pg_dump -Fc` (via `docker compose exec postgres`) to
  storage *off the server*, plus WAL archiving (e.g. pgBackRest or WAL-G) once
  data matters for point-in-time recovery. Test restores regularly.
- **Redis:** AOF is enabled; treat Redis as reconstructable cache/queue state. If
  queues become business-critical, back up `/data` or move jobs to PostgreSQL.
- **Object storage:** enable versioning and replication at the provider, or
  mirror the MinIO bucket (`mc mirror`) to a second location.
- Encrypt backups and keep at least one copy in a different provider/region.

## Logs and monitoring

- Application logs are JSON on stderr; collect with Docker's log driver now, and
  a shipper (Vector/Promtail → Loki, or a hosted service) later.
- See "Observability" in ARCHITECTURE.md for extending the running HTTP server
  with OpenTelemetry, Prometheus, Grafana and Sentry as needed.

## Resource considerations

- Pool sizes: `DB_MAX_CONNS × number of app processes` must stay well below
  PostgreSQL `max_connections` (default 100). Start with 10 per process.
- `REDIS_POOL_SIZE` 10 per process is ample initially.
- A 2 vCPU / 4 GB VPS comfortably runs the full stack at low traffic; give
  PostgreSQL the largest memory share.

## Security checklist

- [ ] No secrets in git, images or build args
- [ ] `.env` mode 0600, owned by root
- [ ] Only SSH (+80/443 later) reachable from the internet
- [ ] Database/Redis/MinIO never published on public interfaces
- [ ] TLS for PostgreSQL and S3 enforced (the app validates this)
- [ ] Images pinned by tag/digest; base images rebuilt regularly for patches
- [ ] Backups tested by restore
