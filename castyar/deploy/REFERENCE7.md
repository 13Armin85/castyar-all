# Reference 7 release

The `castyar7.zip` design is implemented as React components in Next.js. The Go
API owns project/call persistence, publication, applicant reviews, invitations,
file authorization, validation, subscription enforcement and notifications.
PostgreSQL migration 13 is additive; existing accounts, files and sessions stay
in place. Redis supplies cross-instance write rate limits, unique view counting
and dashboard caching. Private uploaded application media are accessible only
to the uploader and the authorized owner of the corresponding project.

Notifications are transactionally generated for registration, profile saves,
membership changes, specialty/group review, project/call saves, applications,
reviews, requests for additional material and invitations. Subscription expiry
and renewal reminders are generated idempotently when the inbox is requested.
The UI refreshes the authenticated inbox every 10 seconds while visible and on
focus/reconnection. Read state is persisted in PostgreSQL. The full inbox uses
cursor pagination; the unread badge counts all unread rows, including old ones.
These are in-app notifications; the request dialog does not promise an SMS.

Only the casting project category supports calls, as in the reference. Other
project categories can be created and retain their reference “coming soon” state.
Uploaded company documents do not automatically grant a verified identity badge.

Validation performed:

- `npm run typecheck` and `npm run build` in `frontend`.
- `go test ./...` in `backend`.
- `TestProjectsNotificationsEndToEnd` against disposable real PostgreSQL, Redis,
  storage and identity containers: multiple users, ownership, stale writes,
  actual PDF authorization, application submission/revision, notifications,
  read state, expiry and preserved application history.
- `scripts/reference7-browser-smoke.cjs` with browser-only fixtures: project and
  call wizards, persistent API review writes, genuine dropdowns, notification
  read state and responsive rendering at 1440, 390 and 320 pixels.

`release-reference7-ubuntu.py` is restricted to the release bundle at
`/opt/castyar-transfer/reference7-20261116`. It verifies artifact checksums,
the matching integration result, dependencies and existing source; builds from
installed runtime images without registry access; keeps previous images/source
and a private database dump; applies migration 13; then verifies HTTPS routes
and dependency health. The activation record is `release-state.json` and its
result is `verification.json` inside the private bundle. The script restores
previous images/source on activation failure while retaining the additive schema.

Production SMS credentials, identity settings, Nginx configuration and all
database/Redis/storage volumes are preserved by this code-only release.
