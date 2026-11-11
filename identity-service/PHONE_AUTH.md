# Shared phone authentication

Latest user direction: there is no existing external Actyar HTTP deployment.
Implement phone/SMS authentication in this independent Go identity service,
using its own PostgreSQL/Redis, existing per-application service credentials and
the Castyar Next.js → Go backend → identity gRPC connection. The older pasted
HTTP handoff does not describe the running service. Its HTTP adapter remains
unused; no production dependency on `api.actyar.ir` or DNS override is added.

## Implemented

- `StartPhoneAuth` / `VerifyPhoneAuth`: explicit login, registration and verified
  linking of an existing logged-in account. Iranian mobile numbers normalize
  Persian/Arabic digits and `09…` to E.164. No account is created before the code
  is verified. No email/password is needed for new phone identities.
- Random five-digit, five-minute OTPs. Only an HMAC with a private server key is
  stored. A code is bound to its UUID challenge, application and browser cookie.
  Atomic PostgreSQL row locking enforces one use and five incorrect attempts.
- Global phone cooldown/budgets and separate application/IP budgets in Redis.
  Service/Redis/SMS failures fail closed. No fixed/test code in production and
  no automatic retries after SMS timeouts. Stale challenges are cleaned up.
- SMS.ir `POST https://api.sms.ir/v1/send/verify`, approved template and `CODE`
  parameter. HTTPS validation, no redirects, bounded response/timeout, generic
  errors; no key, OTP or provider response body in logs.
  Protocol reference: [official SDK](https://github.com/cryptommer/smsir/blob/main/Send.md).
- Existing random, hashed, application-scoped PostgreSQL sessions remain
  authoritative. The browser gets a host-only Secure/HttpOnly/SameSite=Lax opaque
  cookie. Every protected request validates the live session through gRPC.
  This implementation uses fixed-expiry opaque sessions, not JWT refresh pairs.
- Castyar keeps only the UUID mapping and its own business data/permissions.
  Old UUIDs, application IDs, plans, avatars and data are retained. Linking needs
  BOTH an existing live session and control of the new mobile; never match names
  or automatically merge an already registered phone into another account.
- Next.js phone form: registration/login, code entry with leading zeros,
  expiry/resend, number correction, errors and profile onboarding. Existing users
  can link their verified phone from Account while their old session is valid.
- `AUTH_PHONE_UI=true` shows mobile entry first with a visible temporary password
  fallback. It enables the phone flow without changing the password policy;
  `/auth/config` returns `mode=phone` and `allowPassword=true`. Use this while
  provisioning SMS so existing users retain a working login. UI availability
  does not mean SMS delivery has been configured or verified.
- `AUTH_PHONE_ONLY=true` disables Castyar password endpoints, enables mobile UI
  and removes the password fallback only after real SMS acceptance. Also set
  `IDENTITY_PHONE_ONLY=true` to disable password RPCs for every consumer.

## Deployment and real SMS acceptance

Software can be staged without an SMS.ir account, but real SMS login cannot be
verified or activated until the owner provides an active panel/API key, credit,
an approved template and a phone they control. `284160`/`CODE` came from the pasted
example and must be approved in the actual owner's SMS.ir account. Never claim
it belongs to the newly created integration merely because it was in the file.

The Ubuntu helper `castyar/deploy/configure-phone-auth.py` creates a private HMAC
key under `/opt/castyar-secrets/identity-phone`, mounts it read-only and preserves
all existing service/consumer credentials. Secret files are owner-readable only;
the container identity UID is 10001. The SMS key stays exclusively in identity.

1. Owner creates/activates the SMS.ir account and privately places the **raw API
   key only** in a root-owned file, e.g. `/root/smsir-api-key` with mode 0600.
   No key is sent through chat or committed. Configure with:

   ```sh
   python3 /opt/castyar-all/castyar/deploy/configure-phone-auth.py \
     --key-file /root/smsir-api-key --template-id APPROVED_TEMPLATE_ID
   ```

2. Start a real challenge on a phone explicitly supplied by its owner. Use
   `--purpose registration` for a new phone, `login` for an existing identity.
   Never use a phone copied from an example document. The helper mounts a
   private writable state directory for this operator command only:

   ```sh
   cd /opt/castyar-all/identity-service
   docker compose run --rm --no-deps -T \
     -v /opt/castyar-secrets/identity-phone:/qa \
     identity-api phone-start -app castyar -phone OWNER_PHONE \
     -purpose registration -state /qa/acceptance-UNIQUE.json
   ```

3. Feed the actual received five-digit code through stdin, never a command-line
   argument, log or saved script:

   ```sh
   docker compose run --rm --no-deps -T \
     -v /opt/castyar-secrets/identity-phone:/qa \
     identity-api phone-verify -app castyar \
     -state /qa/acceptance-UNIQUE.json
   ```

   Successful verification checks live validation, rejects code replay, revokes
   the test session, checks rejection after revocation and writes a private
   `acceptance-UNIQUE.json.verified.json` receipt. It prints no tokens. A new
   identity used for registration remains as a real verified identity, and the
   phone can subsequently log in. The operator test does not create Castyar
   business records or grant a paid plan/admin role.

4. Plan legacy-account phone linking before disabling password entry. Existing
   unlinked accounts are kept; they are not guessed or merged. Once the real SMS
   checks pass, activate the feature using the fresh receipt:

   ```sh
   python3 /opt/castyar-all/castyar/deploy/configure-phone-auth.py \
     --template-id APPROVED_TEMPLATE_ID --enable \
     --acceptance-receipt /opt/castyar-secrets/identity-phone/acceptance-UNIQUE.json.verified.json
   ```

5. Verify through the actual HTTPS browser: new registration, later login,
   resend, wrong/expired code, logout, old account linking, protected profile and
   avatar operations. Remote consumer TLS/service isolation must stay intact.

`configure-phone-auth.py --no-restart` stages secret mounts/configuration for a
release. It does not invent an SMS.ir API key or silently activate phone-only
login. Restarting without a configured key leaves start requests unavailable.

## Automated validation

Unit tests cover SMS serialization/status/size/redirect/error redaction,
configuration, normalization, browser cookies, CSRF and disabled password routes.
`TestPhoneDatabaseLifecycle` uses isolated PostgreSQL/Redis and an in-process fake
SMS sender: registration, concurrent replay, app/browser isolation, rate limits,
guessing cap, expiry, provider failure, login/logout and legacy UUID linking.
`TestPhoneBrowserFlowPersistence` tests shared Redis flow state and serialization.
Set only disposable `PHONE_TEST_DATABASE_URL` (database `phone_auth_test`) and
`PHONE_TEST_REDIS_ADDR` to run these optional infrastructure tests. They never
flush existing Redis or send real SMS.

`castyar/scripts/phone-auth-browser-smoke.cjs` tests responsive Next.js forms with
mock HTTP replies. These results do not prove real SMS delivery. Existing
identity/application PostgreSQL/Redis/storage integration regressions also run
against the rebuilt identity image. Production activation requires the real
provider and browser acceptance in addition to these automated checks.
