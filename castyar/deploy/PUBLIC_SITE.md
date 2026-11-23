# Public website

The public website uses Next.js server components and the Go `/api/v1/public` API. The private dashboard is at `/dashboard`; its existing routes stay available. Authentication uses the existing real SMS provider.

No example artists, testimonials, workshops, articles or statistics are imported. Empty directories are expected until real content is published. The supplied photos are decorative assets, not claims about registered artists. Payments are disabled both in the UI and Go API until a real gateway is implemented.

## Publication and privacy

Users manage publication consent in **Profile → انتشار در سایت کست‌یار**. A submitted specialty must also be approved. Artistic groups additionally require an approved group and an active silver/gold membership. Contacts require explicit owner consent and an active gold membership for the viewer. Public media access is checked against current publication and approval on every request; application attachments and PDFs are excluded.

Operator review, using the administrative CLI service:

```sh
docker compose --project-directory /opt/castyar-all/castyar run --rm --no-deps cli app site review specialty SPECIALTY_ID active
docker compose --project-directory /opt/castyar-all/castyar run --rm --no-deps cli app site review group PROFILE_ID approved
```

Use `revision` to return a record for changes. Approval does not enable owner consent automatically.

## Editorial content

Runtime API roles cannot write `site_content`. Import only real reviewed content through the operator CLI. Supply a JSON array; every record accepts `kind` (`article`, `workshop`, `testimonial`, `config`), `slug`, `title`, `summary`, `image`, `data`, `published`, `startsAt` (RFC3339 or null), `capacity`, `price` (toman), and `version`. Omitted version is zero for new records; use the current version when updating. There is no example-data seed command.

`data.blocks` contains `{ "heading": "…", "text": "…" }` records; text is escaped by React, never executed as HTML. Workshop data can include `host`, `city` and `type`; article data can include `category` and `readMinutes`; testimonials require the actual consenting author's `name`, `role` and `text`. Images are same-origin `/site/` assets. Published workshops require a future start date and a positive capacity. Free registrations are persistent, capacity-checked and idempotent. Paid registrations remain disabled.

Copy the reviewed file into a temporary CLI container with `docker cp`, then run `app site import /tmp/content.json`. Do not place private editorial files or access tokens in the repository. `app site list` prints current versions. `app site messages` reads the private support inbox; `app site registrations` lists real workshop registrations. These commands require the administrative DB role, never the serving API role.

## Release and checks

Migration 15 is additive and opt-in. Apply it with the administrative `cli` service, not the serving API. Preserve `.env`, runtime database grants, identity configuration, storage volumes and existing membership expiry dates.

`test-public-site-ubuntu.py` runs the public consent, privacy, casting, examples, registration and payment checks against a disposable PostgreSQL database. `release-public-site-ubuntu.py` verifies packaged hashes and test receipts, backs up the application database and prior runtime images, builds from installed patched images, applies the migration and restarts only API/frontend. The identity stack and SSH login settings are not modified.
