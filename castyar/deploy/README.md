# Ubuntu deployment

The application runs from `/opt/castyar-all` on Ubuntu. It retains two independent Docker Compose projects, `castyar` and `castyar-identity`, with separate PostgreSQL and Redis volumes. Nginx publishes the Next.js frontend at `http://185.26.32.132`; the Go API, databases and management panels retain their loopback/private bindings.

```bash
cd /opt/castyar-all/identity-service
docker compose ps --all
cd ../castyar
docker compose ps --all
curl -f http://127.0.0.1/readyz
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

Management panels are available through an SSH tunnel. These local ports differ from the default development ports so the local Docker deployment can continue running:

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
