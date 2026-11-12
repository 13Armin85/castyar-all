# Membership access

The active reference is now **castyar-6-end.zip**. See [Reference 6](REFERENCE6.md)
for the current policy: silver cannot manage projects; gold can; expired paid
accounts retain their data with free entitlements and locked paid records.
The older implementation notes below describe reference 4 and are historical.

The reference defines free, silver and gold. There is no bronze tier. Silver
and gold have identical permissions; their badge colors and labels differ.

| Access | Free | Silver | Gold |
| --- | --- | --- | --- |
| Specialties | 1 | No plan count limit | No plan count limit |
| Job titles within a specialty | 1 | Multiple API titles | Multiple API titles |
| Images per specialty | 5 | 20 | 20 |
| Videos per specialty | 1 | No plan count limit | No plan count limit |
| Public gallery | 5 | 20 | 20 |
| Awards | 20 | 20 | 20 |
| Apply to calls | By organizer invitation | Yes | Yes |
| My Jobs | Invited calls | Invitations and submitted requests | Invitations and submitted requests |
| Projects/groups navigation | Hidden; direct route shows dashboard | Visible | Visible |

For the current API-driven specialty form, field formats and file capacities
follow the supplied API definitions (`options.max`) for every plan. The old
specialty image/video rows above describe the legacy media fields only. See
[the specialty API contract](SPECIALTY_API.md). Public gallery/awards limits
and call permissions are unchanged.

Source: `app.js` (`applyPlan`, `limitOf`, `route`), `specialties.js`
(`free`, `mediaLimit`, `bind`, `mediaSection`), and `jobs.js`
(`page`, `renderCanvas`, `submitCall`). Prices, billing periods, expiry,
checkout and bronze are absent. Membership, projects and groups pages remain
the reference's work-in-progress design. No unspecified commerce or project/group
workflows have been fabricated.

`internal/membership/plans.json` is the server entitlement catalog. `GET
/api/v1/plans` returns it; authenticated `GET /api/v1/me` returns the saved plan
and its `entitlements`. Next uses those permissions for navigation and upload
controls. Go validates counts on both draft saves and final submissions and
uses the stored plan for requests. An organizer invitation permits a free user
to submit. A request body or browser selector cannot grant paid access.

The prototype plan selector is a demo control; production shows the actual plan
in the same selector, read-only. An operator can assign a plan using:

```bash
cd /opt/castyar-all/castyar
docker compose exec -T api app plan set <local-profile-id> silver
```

Accepted IDs: `free`, `silver`, `gold`. The command locks the profile, records
the prior/new plan in operational logs and increments its version. Refresh the
browser after an assignment. There is no public self-upgrade endpoint or claim
that payment occurred. No real customer's plan is changed by this release.

No plan count limit means no extra membership quota. Existing global storage
budgets (200 stored objects / 1 GiB per account), request-size limits, ownership
checks and per-file size/type rules still apply. A downgrade preserves stored
content; saves over the new quota are rejected until the excess is removed.

Validation: Go policy/boundary/CLI tests; isolated Docker integration exercises
free rejection, forged-plan rejection, invitation access, paid uploads above
five videos, and more than twenty specialties for both paid tiers. The browser
smoke checks each tier using mocked sessions/uploads without SMS or production
data mutations. A local synthetic account also verifies the operator command,
version increments, `/me` changes and rejection of browser self-upgrade.
