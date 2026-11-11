# Ubuntu deployment

The application runs from `/opt/castyar-all` on Ubuntu. It retains two independent Docker Compose projects, `castyar` and `castyar-identity`, with separate PostgreSQL and Redis volumes. Nginx publishes the Next.js frontend at `https://185.26.32.132` and redirects HTTP to HTTPS; the Go API, databases and management panels retain their loopback/private bindings.

```bash
cd /opt/castyar-all/identity-service
docker compose ps --all
cd ../castyar
docker compose ps --all
curl -f https://185.26.32.132/readyz
```

Both Docker and Nginx start at boot, and the service containers use `restart: unless-stopped`. The one-shot `init` service exits successfully after migrations and storage initialization.

To start the copied release without contacting a registry or rebuilding:

```bash
cd /opt/castyar-all/identity-service
docker compose up -d --no-build --pull never --wait
cd ../castyar
docker compose up -d --no-build --pull never --wait
```

The private settings remain in `castyar/backend/.env` and `identity-service/.env` with mode 0600. The parent installation directory and transfer directory have mode 0700. Do not commit or publish the transfer archives: they contain the private environment and actual database, session and media data.

Management panels are stopped by default under the optional `admin` profile.
Prefer `docker compose exec postgres psql` and authenticated `redis-cli` through
SSH. Their retained vendor images still have known advisories; if temporarily
needed, review current vendor fixes, start the specific panel with
`docker compose --profile admin up -d <service>` and stop it after use. Panels
remain reachable only through an SSH tunnel. These local ports differ from the
default development ports so the local Docker deployment can continue running:

```powershell
ssh -N -L 25050:127.0.0.1:5050 -L 25540:127.0.0.1:5540 -L 29001:127.0.0.1:19001 -L 35050:127.0.0.1:15050 root@185.26.32.132
```

- Application PostgreSQL administration: http://localhost:25050
- RedisInsight: http://localhost:25540
- MinIO console: http://localhost:29001
- Independent users/avatars database administration: http://localhost:35050

Use the existing panel credentials from the corresponding server `.env` file. The SSH root password was changed at the user's explicit request because Ubuntu forced an initial password change; the password is provided separately, never in this repository.

`../scripts/migrate-ubuntu.py` creates a consistent local backup, briefly stops only these two projects, restores them in a `finally` block, exports the pinned runtime images, includes the complete working source tree/Git history/private settings, and produces a SHA-256 manifest. It excludes local caches, dependencies, build output and historical artifact directories.

`restore-ubuntu.py` verifies every archive and image, restores the eight volumes into a fresh target, starts identity before the application, compares all database table counts, and installs the Nginx proxy. It refuses to overwrite an unrelated installation or existing nonempty volumes. Its state file supports resuming the same migration after a connection interruption.

The transfer backup and verification report are under `/opt/castyar-transfer/transfer-<UTC timestamp>/`. Docker image versions are identical to the source machine, so neither database migration compatibility nor a production rebuild is inferred from a different image tag.

The external identity gRPC endpoint is `185.26.32.132:15051` with TLS and a separate consumer credential. Its handover and maintenance instructions are in `../../identity-service/README.md`. The private upstream is `127.0.0.1:15052`; databases and management panels remain private.

## Updating an existing server with a full local snapshot

`update-ubuntu.py` handles an already populated installation. It verifies archive
checksums and runtime image IDs, restores all eight local volumes into new named
volumes and checks the SHA-256 of every restored file before stopping the server.
It then retains the original source, volumes and image IDs for rollback, verifies
every database table against the local snapshot, and starts identity before the
application. Existing Nginx/TLS, the identity portal and server-only consumer
credentials are retained.

Server-only accounts, password hashes, avatars, sessions and profile records are
merged without updating local records; colliding numeric specialty/profile IDs
are remapped with their relationships. Nonconflicting server Redis keys retain
their remaining TTL. A server-only account with application media deliberately
stops the update and triggers rollback until its objects are reconciled; files
are never silently omitted. The 2026-11-10 update preserved three such accounts
and one specialty, with no server-only application media.

```bash
python3 /opt/castyar-transfer/transfer-20261111-074406/update-ubuntu.py \
  /opt/castyar-transfer/transfer-20261111-074406
# Restore the previous installation, if explicitly needed:
python3 /opt/castyar-transfer/transfer-20261111-074406/update-ubuntu.py \
  /opt/castyar-transfer/transfer-20261111-074406 --rollback
```

The bundle's `verification.json` and `update-state.json` record the verified
counts, active volume names and rollback location. Keep the entire bundle and
`server-before/` private. Original volume names remain untouched. Active names
are selected in `castyar/backend/.env` with `CASTYAR_POSTGRES_VOLUME`,
`CASTYAR_REDIS_VOLUME`, `CASTYAR_MINIO_VOLUME`, `CASTYAR_PGADMIN_VOLUME` and
`CASTYAR_REDISINSIGHT_VOLUME`; identity uses `IDENTITY_POSTGRES_VOLUME`,
`IDENTITY_REDIS_VOLUME` and `IDENTITY_PGADMIN_VOLUME`. Unset variables retain
the original local-development volume names. Normal `docker compose up` uses
the selected active volumes after a reboot.

The 2026-11-11 snapshot is `transfer-20261111-074406`. It includes the job-detail
modal, Go application endpoints, migration 7, both databases, both Redis volumes,
MinIO, and the management-panel volumes. Shared server records are checked again
after writers stop; an unexpected edit aborts the replacement and restores the
previous deployment. Three server-only users and their related records were retained.

For transfers to an existing server, `migrate-ubuntu.py --remote-inventory <file>`
can export only image tags whose IDs differ from a freshly verified server
inventory. The receiving update still verifies every declared runtime image,
including images already present on the server.

`verify-update.py` audits the immediate post-migration state: table counts,
original server password hashes, MinIO and avatar hashes, Redis persistence,
13 runtime containers, restart settings, private environment-file modes and gRPC
TLS. Its results are saved in the private bundle's `final-verification.json`.
The table-count comparison is a migration audit, not a health check for a live
installation after further user writes. Use `/readyz` for ongoing readiness.

## Code-only security release

Read [the audit](SECURITY_PERFORMANCE_AUDIT.md) for the fixes, test scope and
remaining operational limits. This update retains production data rather than
restoring a developer's local snapshot. Run `scripts/package-security-release.py`
from the repository root after building/testing the Compose images. Privately
upload its unique `.cache/deployment/security-<UTC timestamp>` bundle and
`deploy/release-security-ubuntu.py` to `/opt/castyar-transfer/<bundle name>`.
Run the release script with that absolute bundle path. It preserves server env
and portal credentials, backs up source, images and all eight volumes, clones
production storage into a new volume and checks bytes and table counts before
finishing. Its private `release-state.json` and `verification.json` record the
result. Do not remove `server-before/` or rollback images until the release has
been accepted and backed up independently.

Ten permanent containers now serve the site, identity portal, databases, Redis
and storage; the three administration panels are stopped. Public ports are
22, 80, 443 and 15051. Retain the IP certificate renewal timers and port 80 ACME
challenge access. Cookies use `COOKIE_SECURE=true` and the frontend uses
`PUBLIC_ORIGIN=https://185.26.32.132`; `INTERNAL_PROXY_TOKEN` must match on the
Next.js and Go API services and must stay private.
