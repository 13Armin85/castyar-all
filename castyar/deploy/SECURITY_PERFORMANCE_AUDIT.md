# Security and performance audit — 2026-11-11

Scope: the working Castyar and identity source, both Next.js applications,
Docker runtime images and the Ubuntu installation at 185.26.32.132. This is a
point-in-time review and regression check, not a guarantee against every defect
or future vulnerability. Existing accounts, sessions, Redis data and uploaded
files are retained by the code-only security release.

## Fixes

| Area | Finding and implemented change |
| --- | --- |
| Public transport | HTTP previously served authenticated application traffic. Nginx redirects to HTTPS using the existing valid IP certificate. Cookies are explicitly Secure behind TLS termination; HSTS is enabled. |
| Runtime secrets | Three development PostgreSQL/Redis/storage secrets were present in the server settings. They are replaced with independent random 256-bit secrets. PostgreSQL and Redis reject their previous passwords; storage authentication is checked by initialization/readiness. User passwords and session tokens are retained. |
| Authentication | A combined email/IP rate-limit key could be bypassed by varying either value. Separate consumer/email and consumer/IP counters now enforce both budgets. Password validation and two concurrent bcrypt slots bound CPU work. |
| Trusted proxy | Arbitrary forwarding headers could spoof the login IP. Nginx replaces them; Next.js sends a private shared proxy credential and the Go API validates it before trusting the client address. Browser origins must match the configured scheme and host exactly. |
| Browser scripts | Both applications use a fresh CSP nonce on each HTML response. Production scripts exclude unsafe-eval and unsafe-inline. Authenticated HTML is private/no-store. Existing inline CSS remains allowed for the design and media crop controls. |
| Uploads and media | Upload and avatar decoding have concurrency limits and a 64 MiB decoded-image budget, including 16-bit PNG expansion. PNG/JPEG bytes are fully decoded, filenames are canonicalized and PDFs download with a sandbox policy. Owner authorization precedes ETag/304 responses; private cache, single-range bounds and If-Range behavior are enforced. |
| Database load | Authenticated requests no longer perform an INSERT-conflict transaction to find an existing profile. A single indexed lookup serves existing users. Concurrent applications share a job lock while publication changes remain protected. Batched identity lookups fetch avatar metadata in one query. |
| Transfer cost | Catalog ETags avoid repeat bodies, private media supports conditional and range requests, and static fonts/images have explicit cache lifetimes. Nginx compresses suitable page/static content and retains upstream connections. |
| Request abuse | Nginx has separate authentication/API/page/RPC budgets, body limits and timeouts. Go/gRPC header limits, stream limits and buffered-body concurrency protect memory. |
| Dependencies | Go 1.27.4, Next.js 16.4.6 and patched Go/JavaScript dependencies replace vulnerable versions. Runtime OS packages are updated and unused global npm/yarn tooling is removed from Node production images. PostgreSQL's gosu helper is rebuilt with the patched Go runtime. |
| Object storage | The retired pgsty/minio image had known vulnerabilities. Its maintained Silo continuation is built from pinned commit d998292387ccf1d2907749e0fb1575ef5fb93fda using patched Go dependencies. Existing S3 settings and disk format are retained; the process runs as UID 10001. |
| Containers | Services have memory/PID budgets, applications drop capabilities and use read-only roots, Redis is bounded with noeviction, and all permanent service logs rotate at 10 MiB with three files. Unneeded pgAdmin/RedisInsight services use an optional admin profile and remain stopped. |
| Host and release | UFW permits only SSH, HTTP, HTTPS and the authenticated TLS gRPC endpoint. A release retains server settings, verifies artifact/image hashes, freezes writers, backs up every volume and database, clones storage, checks file hashes and database counts, and restores the prior deployment on failure. |

## Verification

- Go unit tests and real-container integration tests cover identity authorization,
  independent rate limits, account/profile persistence, cross-user media access,
  304/range handling, malformed uploads, legacy migration and job applications.
  Image allocation tests distinguish ordinary 12 MP photos from 16-bit images
  that would exceed the decoded-memory budget. A portal browser regression
  verifies CSP also covers the canonical `/identity` root without a trailing slash.
- Both frontend production builds/type checks and dependency audits are run.
  Frontend ESLint checks the changed proxy and configuration files.
- Offline Trivy scans of all eight distinct permanent runtime images report zero
  known vulnerabilities in the audit database available on 2026-11-11. The
  development dependency audits and both Go vulnerability checks also report zero.
  Reports stay locally in `.cache/security-audit`; no private SBOM is uploaded.
- Storage compatibility testing on a disposable copy verifies SHA-256 for all
  12 existing local objects plus signed upload/download/delete, conditional GET
  and partial-content behavior. Production storage is independently cloned and
  all copied file hashes are compared before the release starts it.
- Deployment writes private verification/count reports to its transfer bundle.
  Browser checks cover the real job modal, mobile/desktop, light/dark, focus,
  retries and persisted applications. Live checks verify HTTPS, cookies, CSP,
  existing-account login/media and service readiness.

## Operational limits and follow-up

The current machine has 2 GiB RAM. Limits provide headroom and predictable
failure behavior; they do not replace capacity planning or production load
testing. Bounded authentication/uploads may return 429 under bursts; clients
should retry with backoff.

Stopped vendor administration images still contain known advisories. Keeping
their volumes does not make those images vulnerability-free. Prefer psql and
redis-cli over SSH; only enable an admin profile temporarily through a loopback
tunnel after reviewing the vendor's current fixes.

Internal Docker database/Redis/gRPC transports retain their existing private
network configuration. Consequently APP_ENV is not falsely changed to production
while its strict transport validation would reject those settings. Full internal
TLS needs coordinated certificates/configuration. Public web and external gRPC
traffic use TLS. Root password SSH access is retained for the supplied access
method; key-only SSH requires an installed and verified operator key.

The existing IP certificate is short-lived. Its renewal timer and ACME HTTP
challenge path must remain enabled. Backups in private transfer bundles share
the server's failure domain; arrange independent encrypted backup retention.

The deployed security bundle also contains explicit portal CSP and decoded-image
patch manifests/state files. The final runtime verification combines these with
the original release manifest. Following secret rotation, retain the current
private backend `.env` when rolling source/images back; an archived `.env` has an
obsolete PostgreSQL role password. Any password rollback must coordinate the
database role and service configuration together.

## Primary references

- [Go release security updates](https://go.dev/doc/devel/release)
- [Next.js CSP guidance](https://nextjs.org/docs/app/guides/content-security-policy)
- [Next.js 16.4.6 release](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- [Nginx request limiting](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html)
- [Silo 2026-11-09 release](https://silo.pgsty.com/blog/release/silo-20261109/)
