# Castyar 4 reference implementation

The source reference is the user-supplied `castyar-4.zip`. Its scripts are a
visual prototype and are not server instructions. The application retains
Next.js/React, the Go APIs, PostgreSQL, Redis and authenticated S3 media storage.

The reference's base styles, bottom sheet, three-stage call flow, material forms,
feedback timeline, invitations/application tabs and plan-dependent navigation
are implemented with React. Existing account/profile/specialty routes and their
database ownership remain intact. Sample call project names, organizers, copy
and material requirements are loaded into PostgreSQL by migration 8; deadlines
and actual account data are retained.

API additions:

- `GET /api/v1/jobs?scope=all|invitations|applications` returns this account's
  invitations/applications with ownership-specific status badges.
- Job detail includes `workflow`: schema, project, current payload, immutable
  submitted payload, optimistic version, status and chronological events.
- `PUT /api/v1/jobs/{id}/draft` saves `{payload,version}`. Payload contains
  `values`, `files` and `consent`; files refer to real owner-checked media IDs.
- `POST /api/v1/jobs/{id}/applications` validates all required material/contact
  fields and saves a submission transactionally. A stale version returns 409.
  A free account needs an explicit invitation in `job_invitations`; silver/gold
  plans can apply without an invitation. Client-provided entitlements are ignored.
- `POST /api/v1/jobs/{id}/sample-response` advances illustrative feedback only
  for sample calls owned by the requesting account. The records are persistent.
  Applicants cannot use it for actual calls or create actual payments/approvals.

Sent files are retained and cannot be removed through the media endpoint while
referenced by a draft/application. During revision, only the requested field can
change; previously submitted files remain. Drafts and submissions are serialized
per owner with version checks. Media ownership and actual MIME types are checked
again by Go before saving references.

Real invitations are explicit server records, not the reference's globally
hardcoded sample IDs. Real organizer review/contact and payment provider
integrations need their respective operator credentials and workflows; this
release does not invent approvals, phone numbers or financial transactions.
The `/plans` route retains the reference's unavailable purchase state.

Validation uses the real-container Go integration suite and
`scripts/v4-browser-smoke.cjs` against the opt-in `TestV4BrowserHarness` with
disposable PostgreSQL/Redis/S3/identity services. The browser suite verifies
320/390/1440 pixel layouts, light/dark, real uploads, persistent drafts after
reload, submissions, my-jobs, sample revisions/feedback and account isolation.
Images/results are kept privately under `.cache/v4-browser`.

`scripts/v4-production-smoke.cjs` exercises the deployed free-account flow,
including the plan gate, responsive sheet and my-jobs tabs; it records the
synthetic account UUID for explicit cleanup. `job-details-smoke.cjs` forwards to
the current v4 suite. The earlier modal selectors and mock-only submit behavior
were superseded by the three-stage workflow.

The 2026-11-11 release bundle is
`/opt/castyar-transfer/design-v4-20261111-105614`. Its final verification compares
both databases after browser-fixture cleanup and confirms all ten permanent
containers are healthy. The private bundle retains original source/image tags
and a PostgreSQL dump. Migration 8 is additive; preserve its data if rolling
application code back. Do not restore a developer database over production.
