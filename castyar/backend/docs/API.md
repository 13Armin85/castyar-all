# Frontend API contract

Base path: `/api/v1`. JSON errors are `{ "error": "message" }`.

Job details include `requiresPlan` and the database-backed `workflow`.
Submitting `{payload,version}` requires a server-assigned `silver`/`gold` plan or
an explicit invitation for that account/call. Free accounts without an invitation
receive 403. Existing applications remain visible after a downgrade. Drafts,
material requirements and revision events are described in
[the v4 workflow](../../deploy/REFERENCE_V4.md). Plan purchases remain unavailable.
The frontend uses a same-origin Next.js Route Handler proxy; no CORS setup or frontend
credentials are needed. Every write requires `X-Requested-With: Castyar`.
Requests with a different `Origin` host are rejected.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/catalog/profile-types` | Public; the 29 profile types with subtypes and dynamic fields, exactly as the catalog API supplies them |
| GET | `/catalog/specialty-groups` | Public; `{data:[...]}` specialty groups with jobs and schema sections, exactly as supplied |
| POST | `/auth/register` | `{email,password,first,last}`; create account and session |
| POST | `/auth/login` | `{email,password}`; create session |
| POST | `/auth/logout` | Revoke identity session through gRPC and clear cookie |
| GET | `/me` | `{account,profile,version,plan,loginEmail,nidOk:false}` |
| PUT | `/me` | Legacy combined account/profile save; `{account,profile,version}` |
| PUT | `/me/account` | `{account,nid,version}`; save account independently of public drafts |
| PUT | `/me/profile` | `{profile,version}`; explicit public-profile save; preserves account and national ID. `profile.catalog` `{typeId,subtypeIds,fields,groupId,jobs,filters}` is validated against the catalog (required fields, options, subtypes, jobs, schema items, file formats); omit it to keep the stored answers |
| GET/PUT | `/me/preferences` | `{theme:"light"}` or `{theme:"dark"}`; per-user database preference, independent of profile version |
| POST | `/me/identity` | `501` until an actual verification provider is connected |
| GET | `/jobs` | Authenticated opportunity discovery; six filters, personalized mode and pagination (details below) |
| GET | `/specialties` | Current user's draft and submitted specialties |
| POST | `/specialties` | Save a new draft and return its server-generated ID |
| PUT | `/specialties/{id}` | Save an existing draft |
| POST/PUT | `/specialties[/{id}]?submit=true` | Validate and submit; any catalog group, titles from its jobs, `filters` from its schema; appearance details only for acting |
| POST | `/avatar?expected={uuid}` | Multipart `file`; persist global avatar via gRPC, return `{name,url,done:true}`; empty expected for first upload |
| GET | `/avatar/{uuid}` | Owner-only avatar bytes fetched through gRPC |
| DELETE | `/avatar/{uuid}` | Delete the global avatar through gRPC |
| POST | `/media?kind=gallery/awards/images/videos/catalog` | Multipart field `file`; return `{id,name,url,done:true}`. `catalog` accepts sniffed JPG/PNG (2 MB), PDF (20 MB), video or audio (50 MB) for catalog fields |
| GET | `/media/{id}` | Owner-only image/video stream; supports byte ranges |
| DELETE | `/media/{id}` | Delete an owned, unreferenced object from MinIO and PostgreSQL |
| GET | `/notifications` | Persisted notifications; empty for a new account |
| POST | `/notifications/read` | `{id}` marks one read; `{id:0}` marks all read |

`account` fields: `first`, `last`, `gender`, `birth:{y,m,d}` (Jalali or null),
`province`, `city`, `email` (contact address), `instagram`, `imdb`.
Changing the contact email does not change the login address.

`profile` fields: `avatar`, `langs`, `otherLang`, `appearance:{height,weight,hair,eyes}`,
`personalSkills`, `specialAppearanceStatus`, `specialAppearance`, `biography`,
`profileSaved:{specialAppearance,biography,otherLang}`, `awards`, `gallery`, `nid`.
`avatar` is read-only in `/me` and specialty responses, derived from the identity
service's current `User.avatar`. Omit it from profile writes; use `/avatar` to
change or delete it. An empty response value selects the frontend placeholder.
Profile writes cannot clear or replace a global avatar. Avatar revisions use
UUIDs and are separate from numeric Castyar media IDs. Media lists contain
the upload response objects. A media URL must match its stored ID and owner.
Avatar replacement requires the revision shown in the browser as `expected`;
if another consumer or tab has changed it, the request returns `409`.

Specialties contain `group`, `roles`, `step`, `actor` (profile appearance/languages),
`abilities`, `experience`, `experiences`, `resume`, `resumeSaved`, `travel`,
`images`, `videos`. The server assigns `id`, `saved`, `status` (`draft` or
`submitted`) and `reviewStatus` (`review`, `active`, `revision`). All catalog
groups can be persisted/submitted. Saving an
intermediate step of an already submitted specialty is rejected; its edits are
sent together on final submission.

Specialty image/video objects also accept an optional `projectTitle`: a single
line of at most 80 Unicode characters, trimmed when stored on the specialty's
media reference. Uploading a file does not set this title. Save the specialty
to persist it. Review status is read-only for users; creating or resubmitting a
specialty always sets it to `review`.

`GET /jobs` accepts `group`, `type` (`job`, `invitation`, `competition`,
`experience`), `city`, `gender` (`male`, `female`), `age` (`child`, `teen`,
`young`, `middle`, `senior`), and `experience` (`beginner`, `experienced`). Empty
values mean no restriction; gender-neutral calls match either gender. Group
IDs come from `/catalog/specialty-groups`; legacy `camera` and `manager` map to
`image` and `talent_agent`. Use `limit` (1–100, default 60), `offset` (0–100000,
default 0), and `mode` (`all`, default, or `mine`). Invalid filters return 422.

The response contains `items`, `filters`, `personal`, `options`, `total`,
`hasMore`, and `mode`. Each item includes the title, group, type, city, gender,
age groups, experience, image, `closesOn`, `remainingDays`, `sample`, and
`recommended`. Only published calls whose closing date has not passed in
Asia/Tehran are returned. The closing day has `remainingDays:1`.

`mode=mine` derives filters from the saved account, profile catalog, and
submitted specialties, overriding manual filters. Unknown account fields stay
unrestricted. Without any saved specialty group it returns an empty list.
`personal` includes the derived filters, `groups`, and `incomplete` so the UI
can prompt for missing profile details. The initial 35 calls and their artwork
come from the supplied ZIP prototype; `sample:true` identifies these fictional
examples. Discovery reads PostgreSQL, rather than an in-browser list.

`GET /jobs/{id}` returns the same call fields plus `organizer`, `description`,
`requirements`, and `application` (null, or the current user's `{id,createdAt}`).
Unpublished, expired, missing, and invalid IDs return 404. The detail and personal
recommendation use a consistent database snapshot.

`POST /jobs/{id}/applications` registers an application for the authenticated
profile, with no request body. It returns `{id,createdAt}` with 201 on creation
or 200 for an existing application; retries and concurrent clicks cannot create
duplicates. The call must still be published and open when registering. The
endpoint records interest in PostgreSQL; it does not email an employer.
Applications to `sample:true` calls are explicitly labeled experimental in the UI.
Both endpoints require authentication, and POST requires the usual same-origin
and `X-Requested-With` checks. An application only exposes its owner's state.

Authentication is delegated over authenticated gRPC to the standalone identity
service. Password credentials and authoritative hashed sessions live only in its
separate PostgreSQL database; its own Redis handles authentication limits.
The browser receives a random HttpOnly SameSite=Lax cookie with a seven-day lifetime.
Production uses Secure cookies, HTTPS and gRPC TLS. The application stores only
the global user UUID on its local artist profile. `/me` also returns `userId`.
See [database ownership](DATA_MODEL.md) and [external identity setup](../../../identity-service/README.md).
`plan` and identity verification status cannot be set through profile writes.
Free accounts can save one specialty and five gallery images; other plans allow
20. Awards and specialty images are limited to 20; videos to five. Images must be
real JPEG/PNG, at most 2 MiB, 25 million pixels and 64 MiB decoded memory;
videos at most 50 MiB. The decoded limit accounts for 16-bit PNG expansion. Total
Castyar upload retention is limited to 200 files / 1 GiB per profile. The global
avatar is limited to one current JPEG/PNG, at most 2 MiB / 25 million pixels, and
is stored with the user in the identity database. Uploaded files removed
before a draft is saved may remain unattached; they can be deleted via the media
endpoint. Submitted requests await a future review workflow.

`PUT /me` uses optimistic concurrency: stale versions return `409`, and the
frontend asks the user to reload. `401` means sign in; `403` covers plan limits
and origin/header checks; `404` hides other users' files and specialties; `413`
means an oversized upload; `422` means invalid content; `429` means too many
authentication attempts; `503` indicates unavailable infrastructure. Infrastructure
connection errors stay in backend logs.

The public profile stages text, cropped avatar bytes, gallery/award additions and
removals in browser memory. It sends writes only when Save Changes is pressed.
Gallery objects are uploaded, the public profile is committed transactionally,
and the global avatar is updated through gRPC. Avatar failure after profile
commit is reported explicitly; pending changes remain available for retry.
Account edits are staged in browser memory and committed only with its Save Changes button through the independent account endpoint. Saving either account or public profile cannot publish the other form's draft. National ID validation and identity-check clicks do not auto-save the account.
Theme is read from the server at login and saved separately; no localStorage is
used as its source of truth. GET /me includes preferences.

For already open older browser clients, POST /media?kind=avatar delegates to the
same gRPC avatar handler. If the old client omits expected revision metadata,
the authenticated current user metadata supplies it. New clients send expected
explicitly. All newly built frontend images include content hashes in script
and stylesheet URLs so a refresh loads the matching version.
