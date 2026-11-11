# Shared phone authentication integration — current direction

## Current operator direction (supersedes the historical notes below)

Castyar stays on 185.26.32.132 and uses the existing central HTTPS service at
https://api.actyar.ir/auth. Dedicated Castyar credentials have been supplied and
installed privately on that host. The HTTP adapter is now wired into an opt-in
backend configuration, with encrypted local sessions, explicit identity mapping,
live validation, durable refresh, CSRF and app-scoped device management. Password
entry is disabled in central mode. See [the current runbook](CENTRAL_AUTH.md).

The release is active at https://185.26.32.132. All ten permanent containers are
healthy and live configuration reports central identity with passwords disabled.
A real login challenge for the owner's supplied phone was accepted; the owner
explicitly chose to perform real-code verification themselves, so successful
end-to-end real SMS login is not claimed. Historical statements below about
missing DNS/credentials or building a separate SMS sender do not describe this rollout.

The operator has now confirmed that no external shared HTTP authentication
service is deployed and asked to build phone/SMS login using SMS.ir. This
supersedes the earlier external-service assumptions recorded below.

The current implementation extends the independent Go `identity-service` with
`StartPhoneAuth` and `VerifyPhoneAuth`, secure OTP storage/rate limits, phone-only
identities, verified linking of existing accounts, and the Castyar Next.js/Go
browser flow. Castyar continues to consume authenticated gRPC and its existing
UUID/session/avatar contract. SMS.ir credentials stay only in identity.

See [the current implementation and activation runbook](../../identity-service/PHONE_AUTH.md).
The older `backend/internal/sharedauth` HTTP adapter is unused, and the historical
outstanding list below is not the current implementation plan. No deployment
against `api.actyar.ir`, direct-IP override, JWT/token vault or fabricated APP_KEY
is needed for this gRPC implementation. Real SMS acceptance still requires the
owner's active SMS.ir account, key, approved template and controlled test phone.

## Historical discovery before the operator correction

The attached pasted handoff is an external API specification, not evidence that
its deployment commands apply to this server. Its sample application ID,
filesystem paths and credentials must not be executed or reused blindly.

Confirmed direction: connect Castyar to the existing shared authentication
service. SMS.ir remains configured only there; Castyar must never hold its SMS
API key or implement its own SMS sender. The later clarification supersedes the
earlier request to build a new provider.

Discovery on 2026-11-11:

- `api.actyar.ir` did not resolve from the developer machine or the current
  Castyar Ubuntu host. No TLS verification bypass or production fixed-IP override
  was used.
- Subsequent public DNS checks through Google and Cloudflare confirmed that
  `actyar.ir` has A record `194.117.64.165`, while `api.actyar.ir` has no A answer.
  A diagnostic request using `curl --resolve` to that IP preserved HTTPS hostname
  and certificate validation and returned HTTP 200 with
  `auth_contract=application-scoped-v1`. This diagnostic override is never used
  by the application or its production configuration. Correct the DNS record.
- `/opt/actyar/auth/current` and its application-credentials directory are absent
  on 185.26.32.132. The supplied attachment includes a pasted specification;
  the RAR, PDF and authoritative `user_management` source mentioned inside it
  were not actually attached to this workspace.
- Existing business records still reference the legacy identity UUIDs. They
  must be explicitly linked to verified central UUIDs, preserving local IDs.
  Matching by display name, assumed phone, or platform ADMIN role is forbidden.

Latest operator clarification and recheck on 2026-11-11:

- The operator subsequently identified `185.26.32.132` as the intended identity
  host, superseding the earlier host instruction. Do not deploy against
  `194.117.64.165` based on the diagnostic response alone.
- Rechecked local DNS plus Google and Cloudflare DNS-over-HTTPS: neither public
  resolver returned an A answer for `api.actyar.ir`; normal HTTPS failed with
  `Could not resolve host`. No DNS records were changed.
- Requested default-key BatchMode SSH initially failed host-key verification.
  Retrying with strict verification and the existing workspace-pinned host key
  reached authentication but failed `Permission denied (publickey,password)`.
  The local default `.ssh` directory is absent and the SSH agent is stopped.
  No private keys were displayed or modified.
- An already authenticated, host-key-verified SSH session to `185.26.32.132`
  allowed read-only inspection. Both `/opt/actyar/auth/current` and
  `/opt/actyar/auth/shared/application-credentials` are absent. The running
  identity containers belong to the legacy Castyar gRPC identity deployment.
- A diagnostic HTTPS request resolving the hostname to `185.26.32.132` failed
  certificate hostname validation. TLS verification was preserved. This IP is
  not currently a verified endpoint for the shared HTTP authentication contract.
- Credential issuance is blocked until the actual shared-service deployment is
  located or the operator confirms that deployment is still required. Do not
  invent an APP_KEY or issue a legacy gRPC credential as a substitute.

Implemented and tested so far:

`backend/internal/sharedauth` is a backend-only HTTPS adapter with dedicated
application headers, strict origin configuration, blocked redirects, bounded
timeouts/body sizes, secret-redacted errors, phone/digit normalization, explicit
login/registration challenges, validation, refresh, logout and app-scoped device
operations. Token pairs are checked for expected app/UUID/active identity.
Mutation calls are never automatically retried. Tests use isolated TLS servers,
not real SMS. The adapter is deliberately not wired into live authentication yet.

Outstanding implementation before switching any user:

1. Resolve the deployment-location mismatch described above. Obtain SSH/operator
   access to the actual shared service or the path of an existing private
   `castyar` credential. Provision only if absent and issue a dedicated key
   without printing it. Preserve HTTPS verification and enable production only
   after the configured hostname resolves to the verified service.
2. Implement additive external mappings, encrypted token storage, browser-bound
   pending OTP flows and CSRF, distributed limits and crash-safe refresh claims.
3. Wire authentication and all protected routes to live central validation;
   remove password login from the enabled central-auth configuration. Add OTP
   screens, expiry/resend, logout and device-session management.
4. Preserve avatars explicitly: the existing avatar mutation API currently
   requires a legacy identity session, which the new central provider does not
   issue. Agree application-owned avatar storage or an authenticated bridge.
5. Add dry-run operator linking and app-owned permission management; preserve
   business data and avoid silently granting existing demo privileges.
6. Run complete persistence/browser regressions and opt-in real SMS acceptance:
   registration, login, refresh, logout, revocation and cross-app rejection.

Nothing in this work should be reported as a completed SMS login or a production
cutover. Current production authentication has not been replaced. The handoff's
own unresolved verification 401 must also be checked against the actual provider.
