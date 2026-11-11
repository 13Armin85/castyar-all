# Current deployment: central SMS identity (2026-11-11)

The external central service at https://api.actyar.ir/auth is now connected to
Castyar on 185.26.32.132 using its dedicated backend-only credential. Live
configuration is mode=phone, allowPassword=false, provider=central. All ten
permanent containers and HTTPS readiness passed after activation. The owner
will perform real-code phone verification themselves; only real challenge-start
acceptance was observed, not successful end-to-end production login. No further
SMS was requested after that instruction. Existing legacy records remain intact.

Release: /opt/castyar-transfer/central-auth-20261111-145416/state.json.
See [the current central-auth runbook](CENTRAL_AUTH.md).

The following notes are historical and describe the superseded direct-SMS stage.

# Phone authentication rollout status — 2026-11-11

Current public UI: mobile-number entry is the default, verified at
`https://185.26.32.132/account` with live configuration
`{"mode":"phone","allowPassword":true}`. UI release:
`/opt/castyar-transfer/phone-ui-20261111-132220/state.json`.
`AUTH_PHONE_UI=true` is independent from phone-only policy. The visible temporary
"ورود با روش قبلی" option retains working email/password access until real SMS is
configured. Automated approval review rejected disabling that working login
while SMS is unavailable because it could cause complete authentication lockout;
the deployment used this safer UI-only alternative. Identity password policy,
SMS credentials and database schemas were not changed by the UI release.

Live browser checks passed at 320/390/1440px: phone field first, no email/password
fields in the default login form, explicit password fallback and return to phone
entry. Invalid-input probes confirmed that the working password paths still
reach identity (login 401, registration 422). HTTPS readiness stayed healthy.

Tested software staged successfully on `185.26.32.132`.
Release/rollback record: `/opt/castyar-transfer/phone-auth-20261111-125703/state.json`.
Application and identity database backups are in that release's private `before/`
directory. Existing business and identity row fingerprints matched after release;
all ten permanent services were healthy. The new additive identity migration is
version 4; old UUIDs, avatars, plans and application records were preserved.

**Real SMS login is not activated or verified yet.** The owner confirmed there
is no existing external HTTP identity deployment, and is preparing an SMS.ir
account. The owner supplied an authorized test phone and subsequently confirmed
the intended template ID as `284160` with the existing `CODE` parameter. No SMS
API key has been provided. A live operator preflight
for that phone stopped with `SMS provider is not configured`; no real SMS was
sent and no fabricated code/key was used. `/root/smsir-api-key` was prepared as
an empty owner-only (0600) input file, separate from the active identity secret
mount. It must contain a genuine panel API key before configuration. Template
`284160` is owner-confirmed; API authorization/delivery still needs verification.

A subsequent real HTTPS request with the actual browser cookie/origin flow
reproduced public `/auth/phone/start` HTTP 503. The private operator command again
reported `SMS provider is not configured`. The owner input file remained empty,
the mounted SMS key file was absent, and `SMSIR_API_KEY_FILE` was empty. No inline
SMS credential was present in the inspected identity/application environments.
This request stopped before contacting SMS.ir, so no delivery or verification
success is claimed and no real SMS was sent.
The previous login remains available until provider acceptance succeeds.

Staged:

- Independent Go identity phone registration/login and secure legacy linking.
- PostgreSQL OTP HMACs, atomic one-use verification, expiry and attempt limits;
  shared Redis budgets and browser flow serialization.
- Next.js phone/code forms and authenticated account linking; backend-only gRPC
  credentials, opaque secure cookies and live session checks.
- Logout clears browser cookies during identity outages and reports whether
  remote revocation was confirmed.
- A private read-only HMAC key mount, UID 10001/mode 0400; no secret content was
  displayed. SMS provider settings are present but the key is unconfigured.
- Edge authentication throttling covers phone start/verify/link operations.
- Owner-only two-step real SMS acceptance and guarded activation tools.

Validation passed: both Go unit suites and vet; isolated PostgreSQL/Redis OTP,
legacy linking, browser flow and operator-tool tests with fake SMS; existing
application persistence/avatar and cross-service integration regressions; Next
build/typecheck/lint; 320/390/1440px browser flows, including a run against the
deployed HTTPS frontend with mocked API responses. Previous identity runtime
compatibility with the additive schema was also checked in a disposable fixture.
Disposable test containers were stopped afterwards.

Live HTTPS readiness reported identity/PostgreSQL/Redis/storage PASS. Public
auth configuration reported `mode=password` at initial staging; the subsequent
UI-only release above now reports phone mode with the password fallback. An unauthenticated
HEAD request from the Ubuntu host reached SMS.ir over verified HTTPS (405);
this confirms connectivity only, not SMS authorization, delivery or verification.
DNS records and external authentication hostnames were not changed.

Next required input: genuine SMS.ir API credentials in the prepared private file.
The intended template is confirmed as `284160`/`CODE`. The test phone is authorized
and is deliberately not copied into this tracked status document. Follow
[the implementation/activation runbook](../../identity-service/PHONE_AUTH.md).
Choose registration versus existing-account linking explicitly so a test cannot
silently replace an old account or its application data. Activation and real
browser acceptance remain pending; a staged software release is not completion
of working production SMS login. The mobile form itself is now publicly visible;
real delivery and the final removal of the temporary fallback remain pending.
