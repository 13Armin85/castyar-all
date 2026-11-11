# Independent identity service

Phone/SMS login, secure OTPs, legacy account linking and SMS.ir activation:
[PHONE_AUTH.md](PHONE_AUTH.md). Phone-only mode disables the password RPCs;
existing user UUIDs, sessions, avatars and application data are preserved.

Standalone Go module and Docker Compose project. This directory can be copied to
its own repository and deployed without Castyar source code, application tables,
Redis, MinIO or frontend. Applications consume its versioned Protobuf/gRPC API.
There are no local module replacements or runtime dependencies on `backend/`.

This is a separate checkout outside the consuming application's directory.
Copy this entire folder into any location or repository; all service sources,
Docker files, schema migrations and release tools are inside it. See
[transfer instructions](TRANSFER.md) for moving the existing user database too.

From this directory:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
docker compose up -d --build --wait --wait-timeout 240
docker compose ps --all
```

The separate Docker project is `castyar-identity`. It owns PostgreSQL, Redis,
pgAdmin, image `castyar-identity:dev`, and independent named volumes. Only the
`identity-api` server joins the consumer network `castyar-identity-rpc`. Consumer
applications have no route to the private identity database network.

The user-database administration UI is http://localhost:15050. Login values are
`IDENTITY_PGADMIN_EMAIL` and `IDENTITY_PGADMIN_PASSWORD` in this directory's `.env`.
Its ready-made **Identity > Shared Users / Identity** connection uses a private
password file generated inside the pgAdmin volume. This is a different database
and a different pgAdmin instance from Castyar's port 5050.

## Contract and consumers

Authoritative contract: [api/identity/v1/identity.proto](api/identity/v1/identity.proto).
Generated Go stubs are committed beside it. Other languages can generate a client
from the same `.proto` without importing Castyar application code.

| RPC | Purpose |
| --- | --- |
| `Register` | Create a shared UUID identity and a consumer-specific session |
| `Authenticate` | Login using the same account from any registered consumer |
| `ValidateSession` | Return the authenticated user for this consumer |
| `RevokeSession` | Revoke this consumer's session |
| `GetUser` | Read a shared identity by UUID |
| `BatchGetUsers` | Read up to 100 identities by UUID |

Every call, including gRPC health, requires metadata:

```text
x-service-id: your-service
authorization: Bearer <your service token>
```

Add `your-service=<unique secret>` to `IDENTITY_CLIENT_TOKENS` in `.env`, retaining
existing entries, and recreate `identity-api`. Give each consumer a different
token. These credentials identify a trusted backend service; they must never be
sent to a browser. Configured consumers can authenticate users and read the shared
directory; do not issue these tokens to untrusted clients. Sessions are scoped
to the consuming service. The same person has one UUID across consumers; logging
out of one consumer does not terminate another consumer's independent session.

Connect a Docker consumer to external network `castyar-identity-rpc` and address
`identity-api:50051`. For native development only:

```powershell
docker compose -f compose.yaml -f compose.host-ports.yaml up -d --wait
```

This optionally publishes gRPC at `127.0.0.1:15051` and HTTP readiness at
`127.0.0.1:18081/readyz`. Host port 15051 avoids Windows' reserved 50000-50059
range; internal gRPC remains on 50051. The gRPC port is not a browser UI. Native Go example:

```powershell
# With the optional host ports enabled; set token from your own .env privately.
go run ./examples/client -user <UUID>
```

The client example reads `IDENTITY_SERVICE_TOKEN` from the environment, uses
deadlines and gRPC metadata, and supports TLS. A consumer keeps only its generated
wire-contract stubs and connection adapter, not this server's implementation.
Regenerate this service's stubs after changing the contract:

```powershell
# From this directory, with protoc and the Go generators on PATH:
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate.ps1
```

Pinned generators: protoc 36.2, protoc-gen-go 1.36.12, protoc-gen-go-grpc 1.6.2.
See the official [gRPC Go quick start](https://grpc.io/docs/languages/go/quickstart/)
and [authentication guide](https://grpc.io/docs/guides/auth/).

## Storage and lifecycle

- `users`: UUID, unique canonical email, shared registration names, active flag,
  creation/update timestamps.
- `password_credentials`: one bcrypt hash per identity; passwords are never stored
  in plaintext or sent back through gRPC.
- `service_clients`: trusted consumer identifiers; secrets remain in configuration.
- `user_sessions`: hashed random session tokens, consumer, expiry and revocation.
  Sessions are authoritative in PostgreSQL; Redis handles authentication limits.
- `legacy_imports`: idempotency records for the one-off Castyar migration.

Migrations are embedded and applied before the server becomes ready. Redis and
PostgreSQL have separate credentials and data volumes. Stopping or removing the
Castyar application stack keeps this identity stack running. No application-side
foreign key, password table, direct database connection or Redis session lookup
is needed to consume identities.

Development uses plaintext gRPC inside Docker's local network. Production requires
`IDENTITY_ENV=production`, PostgreSQL TLS, strong secrets, and a certificate/key
through `IDENTITY_TLS_CERT_FILE` / `IDENTITY_TLS_KEY_FILE` (mount those files using
a deployment override). Consumers enable TLS and validate the server certificate.
Both services enforce deadlines and bound message sizes; the HTTP readiness and
standard gRPC health check verify live PostgreSQL and Redis connectivity.

Run unit/security tests with `go test ./...` and `go vet ./...`. The service has
its own CI workflow. Consumer integration suites use a released Docker image
selected with `IDENTITY_TEST_IMAGE`; they need no server source checkout. The
Castyar suite verifies cross-consumer UUID reuse, session isolation and legacy
account migration against that image in isolated containers.

`identity import-legacy` is an operational command, not an RPC exposed to
consumers. Only its short-lived migration container joins both private database
networks. The normal server never accesses Castyar's database. Import is
idempotent and preserves bcrypt hashes and stable UUID mappings. The application
finalizer checks every migrated identity via authenticated gRPC before removing
temporary credentials and old application Redis authentication keys.

## Global avatar

Profile photos are owned entirely by this service. The **`avatar`** table stores
user UUID, revision UUID, JPEG/PNG bytes, name, MIME type, size, SHA-256 and update
time. It is included in PostgreSQL backups; no consumer's MinIO or source code is
required when moving this project. View it in pgAdmin at http://localhost:15050:
Databases > identity > Schemas > public > Tables > avatar. The user foreign key
cascades on account deletion; a partial unique index permits one current avatar.

The separate gRPC service is `identity.v1.AvatarService`, on the same independently
deployed identity image and authenticated gRPC connection:

| RPC | Input / behavior |
| --- | --- |
| `SetAvatar` | Live consumer session, bytes, filename, expected current avatar UUID (empty for first upload); returns metadata |
| `GetAvatar` | Global user UUID and avatar UUID; returns metadata plus bytes to a trusted consumer |
| `DeleteAvatar` | Live consumer session and current avatar UUID; deletes all stored avatar versions for that user |
| `ImportAvatar` | Privileged one-off migration only; stable source reference makes retries idempotent |

`User.avatar` is optional metadata returned by GetUser, BatchGetUsers,
Authenticate and ValidateSession. Image bytes are fetched explicitly and never
inflate account lookups. A missing value means the application should show its
placeholder. Another registered consumer sees the same photo and may change it
only with its own live session for that user. Services must authorize end users
before exposing directory reads or image bytes through their own public APIs.

Limits: real JPEG/PNG only, up to 2 MiB, 25 million pixels and 64 MiB of decoded
image memory (including 16-bit PNG expansion); the complete image is decoded
and checked. gRPC request/response limits are 3 MiB. Replacing an
avatar invalidates the old revision; Aborted signals a stale revision. Normal
replacement and deletion remove previous bytes. Imported unused photos are
marked is_current=false and hidden from ordinary consumers.

Import permission defaults to disabled. Enable it only for a separate temporary
service ID in IDENTITY_AVATAR_IMPORT_CLIENTS, with its own token in
IDENTITY_CLIENT_TOKENS. Remove both settings after transfer and recreate the API.
Never grant this permission to ordinary application credentials.

The Go example prints avatar metadata and can download its bytes:

```powershell
go run ./examples/client -user <UUID> -avatar-output ./avatar.jpg
```

## External gRPC consumer on the Ubuntu server

The shared identity service is reachable at `185.26.32.132:15051` using HTTP/2 and TLS 1.3. Nginx terminates TLS and forwards only to the loopback Docker mapping `127.0.0.1:15052`; existing Docker consumers continue to use `identity-api:50051`. The databases and Redis remain private.

The `partner-app` consumer has its own independently revocable service token. The public gateway accepts only this external consumer ID; the existing application service IDs keep their internal Docker connections. Its handover archive is `/opt/castyar-handover/partner-app/identity-grpc-partner-app.zip`. This archive contains the wire contract/generated Go client, a health example, `client.env`, and the public `ca.crt`. It contains no server private keys, database passwords, SSH credentials or Castyar token. Keep the archive private because it contains the consumer credential.

The server certificate is signed by the deployment's private CA. Consumers must load the supplied `ca.crt` using `IDENTITY_TLS_CA_FILE` and enable `IDENTITY_TLS=true`; certificate verification remains enabled. The example supports `go run ./examples/client -health`. `examples/consumer-smoke` verifies the external TLS endpoint, rejects invalid credentials and privileged imports, and tests user/session/avatar operations with a disposable synthetic identity.

`deploy/publish-grpc.py` provisions this endpoint, preserves existing consumer credentials, makes a private backup of identity settings, installs the loopback Compose override and builds the handover archive. The daily `castyar-identity-grpc-renew.timer` renews the server certificate before it expires while retaining the same client CA. It does not rotate consumer tokens. The private CA and TLS key remain under `/etc/castyar/identity-grpc` with root-only access.

On the deployed server, ordinary `docker compose up -d --wait` in `identity-service/` automatically uses the generated `compose.override.yaml`. With explicit `-f` arguments, include both `compose.yaml` and `compose.override.yaml`. Do not enable the optional native plaintext port 15051 on this server; that host port belongs to the TLS gateway.
## پنل وب مستقل API

لینک عمومی مستندات و تست: **https://185.26.32.132/identity**

پنل در `web/` با React و Next.js است. درگاه Go در `cmd/gateway` و `internal/webapi` فقط gRPC را فراخوانی می‌کند و به PostgreSQL یا Redis دسترسی مستقیم ندارد. دو ایمیج مستقل `castyar-identity-web:dev` و `castyar-identity-gateway:dev` در همان پروژهٔ Docker کاربران دیده می‌شوند. اطلاعات کاربران بدون Service ID و Bearer token قابل دریافت نیست. قرارداد Proto و وضعیت سلامت عمومی‌اند؛ ZIP دارای توکن به دانلود احراز هویت‌شده نیاز دارد.

تنظیمات Compose افزوده در `deploy/compose.web.yaml` است. روی سرور `compose.override.yaml` شامل تنظیمات پورت gRPC و همین دو سرویس است؛ دستور `docker compose up -d --wait` در پوشهٔ کاربران هر دو را نیز بالا می‌آورد. هنگام تعیین صریح `-f compose.yaml`، `-f compose.override.yaml` را نیز اضافه کنید.

برای نصب اولیه روی سرور مستقر، تصاویر ساخته‌شده را load کنید و `python3 deploy/publish-web.py` را اجرا کنید. این اسکریپت توکن مصرف‌کنندهٔ قبلی را حفظ می‌کند، فایل خصوصی `.env.portal` می‌سازد، فقط دو سرویس وب را راه‌اندازی می‌کند، HTTPS معتبر IP را با Certbot فعال و تمدید دو بار در روز را تنظیم می‌کند. Nginx پورت 443 را به وب روی loopback پورت 15080 متصل می‌کند؛ درگاه JSON پورت عمومی ندارد. gRPC قبلی روی 15051 و CA آن تغییر نمی‌کند.

عملیات:
```sh
cd /opt/castyar-all/identity-service
docker compose ps
docker compose logs --tail=100 identity-web identity-gateway
systemctl list-timers castyar-identity-web-renew.timer
systemctl start castyar-identity-web-renew.service
curl --fail https://185.26.32.132/identity/api/readyz
```

آزمون‌ها: `go test ./...`، `go vet ./...` و در `web/`، `npm ci && npm run build`. قرارداد JSON از descriptorهای Proto استخراج می‌شود؛ تکرار دستی قرارداد نداریم.
