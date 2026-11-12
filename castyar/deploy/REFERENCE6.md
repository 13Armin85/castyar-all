# Reference 6 release

The Next.js/React interface follows `castyar-6-end.zip`, including its CSS,
membership cards/prices, dashboard, account history, four-step art group form,
expired banners and locked navigation. Existing API-driven specialty forms,
account/profile saves, job filters and call workflows are retained.

| Capability | Free | Silver | Gold | Expired |
| --- | --- | --- | --- | --- |
| Send call application | Invitation only | Yes | Yes | Invitation only |
| Art group | No | One | One | Retained, read only |
| Projects/calls menu | Hidden | Hidden | Yes | Read only for former gold |
| Specialties | One | Existing paid limits | Existing paid limits | First retained active; extra entries locked |

Migration **11** adds an optional expiry timestamp, a database function used by
every protected membership read/write, normalized art group/member/media tables,
account events and supporting indexes. Existing accounts, settings, sessions,
files and undated paid memberships are preserved. Existing undated memberships
remain active until an operator assigns their actual expiry; no dates are guessed.

Operator grants now default to one year; free clears expiry. An explicit end
date can be supplied (including a past date for controlled test accounts):

```sh
docker compose exec -T api app plan set <profile-id> gold --expires 2027-11-13T00:00:00Z
```

There is no public self-upgrade endpoint. Checkout in the reference is a demo;
the purchase button reports that no payment gateway is connected and never
grants access. Active gold's project creation page remains the reference's
work-in-progress page. Fictional projects, purchases, views and account events
are not inserted into real users' accounts. Human review must approve groups
before publication; this release does not introduce an operator review portal.

All new user input goes through bound PostgreSQL parameters. Group media uses
one batch ownership/type query and composite foreign keys. Writes lock the
owner row and compare versions; submitted review status cannot be forged by a
browser. Existing CSRF, secure cookies, CSP, upload validation/budgets and private
PostgreSQL/Redis networks are retained. Display counters use a per-profile Redis
cache for 15 seconds with a bounded timeout and database fallback. Permissions
are never read from that cache. This is scoped regression coverage, not a claim
that all security vulnerabilities have been eliminated.

`reference6-browser-smoke.cjs` checks the four membership states, locked records,
navigation, the group form and 320/390/1440px layouts using isolated API fixtures.
`TestReference6Database` tests real PostgreSQL expiry, injection payload storage,
cross-owner file constraints, unique groups and migration up/down/up. The
application integration test adds free/paid/expired group writes, forged review
status, stale writes, attached-file deletion and cross-account isolation.

Production remains on the existing central SMS identity service. Deployment
must verify `mode=phone` and `allowPassword=false`, and rejected password login
routes. Browser fixture tests never send SMS. Actual SMS delivery/code entry is
a separate acceptance check.
