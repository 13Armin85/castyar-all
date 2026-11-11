# Central SMS identity deployment

Active release (2026-11-11):
`/opt/castyar-transfer/central-auth-20261111-145416/state.json`.
Live configuration is `provider=central`, `mode=phone`, `allowPassword=false`.
The ten permanent containers and public HTTPS readiness passed after activation.
Private staged frontend/backend checks, unit tests, disposable PostgreSQL/Redis
lifecycle tests, Go vet, frontend typecheck/lint/build and responsive browser
tests passed. A real login start was accepted. The owner explicitly waived
further phone testing and will verify the received code themselves; real-code
login, refresh and device revocation are not claimed as production acceptance.

Castyar runs on 185.26.32.132. With `IDENTITY_BASE_URL` configured, its backend
uses https://api.actyar.ir/auth for registration, login, live session validation,
refresh, logout and application-scoped device management. Password routes return
403 and the browser receives no provider tokens or application keys. The legacy
identity database remains intact; it is not an SMS sender for this configuration.

Backend-only configuration: `IDENTITY_BASE_URL`, `IDENTITY_APP_ID`,
`IDENTITY_APP_KEY`, and `IDENTITY_TOKEN_VAULT_KEY` (32 random bytes, hex encoded).
Keep the production environment root-readable, mode 0600. The supplied credential
ID is inventory metadata for rotation, never a user identity or browser secret.

Migration 9 is additive. It creates explicit central UUID to local identity UUID
links, encrypted browser sessions and app-owned avatar references. Existing local
profile IDs and all business relationships remain intact. Central users receive
new free profiles unless an operator explicitly links their verified identity to
an existing profile. No matching by name or phone, inherited plan, first-user
admin grant, or platform ADMIN role is used.

Browser cookies are host-only, Secure, HttpOnly and SameSite=Lax. Pending flows
are browser-bound in shared Redis with cooldowns and serialized writes. Mutation
requests require a browser-bound CSRF header plus the exact Origin. The backend
uses the existing trusted proxy token when deriving client IPs for shared budgets.

Session token pairs are encrypted with AES-256-GCM, authenticated against the
application and browser session hash. The database stores only a hash of the
opaque browser identifier. Every protected request validates the provider live;
temporary outages fail closed without deleting the local session. Refresh claims
are durable and versioned, without database transactions spanning remote calls.
An ambiguous or crashed refresh requires signing in again and is never replayed.

Expired browser sessions are removed after successful logins. Pending flows and
rate-limit buckets expire in Redis. Device management exposes only the caller's
Castyar sessions. Avatars for central sessions use Castyar's existing private
object storage and ownership checks; legacy avatar bytes are retained.

The release helper stages on loopback port 18081, preserves old image IDs/source/
environment, and takes a consistent application database dump before migration.
Activate only after private smoke checks; verify the public HTTPS cookie flow
after activation. `rollback` restores old images and environment while retaining
the additive schema and identity mapping records.

Vault rotation: retain the original key privately until all affected sessions
have expired, or revoke/delete all local central sessions and force sign-in
before installing a new key. Never replace the key while expecting old ciphertext
to remain readable. Application credential rotation is separate: issue a new
credential centrally, update the private environment and restart the API, then
revoke the old credential. Preserve the vault key during application-key rotation.

Real SMS acceptance requires the owner's phone and matching current challenge.
No fixed code, automatic registration after login rejection, or test identity
privileges are enabled. Automated fake-provider tests do not prove SMS delivery.
