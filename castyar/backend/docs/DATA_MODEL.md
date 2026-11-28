# Database ownership and normalized storage

The application and the optional legacy identity adapter have independently deployable PostgreSQL databases. There is no
cross-database SQL, shared password table, application-side auth fallback, or
foreign key into the identity service. API JSON is only the browser contract;
application identity, ownership and relationships are stored in typed columns
and foreign-key-backed tables. Dynamic forms also use validated, bounded JSONB.

Deployment note (2026-11-28): the current SMS-only provider is external Actyar
over HTTPS. Provider access/refresh tokens remain encrypted in the backend's
session vault; no provider credentials or tokens are returned to the browser.
The gRPC diagram below documents the optional legacy adapter, not the currently
active login transport. Both adapters enforce server-side sessions.

```mermaid
flowchart LR
    Browser -->|HTTP /api/v1| Castyar[Go / Chi backend]
    Castyar --> AppDB[(Castyar PostgreSQL)]
    Castyar -->|authenticated gRPC| Identity[Independent Go identity service]
    Other[Another application] -->|authenticated gRPC| Identity
    Identity --> UsersDB[(Identity PostgreSQL)]
    Identity --> AuthRedis[(Identity Redis)]
    Castyar --> Storage[(MinIO)]
```

The stable global key is `profiles.identity_user_id` (UUID). `profiles.id` is an
internal Castyar profile key used by its foreign keys, not a shared account ID.
Other applications use the global UUID and their own domain data.

| Castyar table | Data |
| --- | --- |
| `profiles` | Global identity UUID, Castyar plan, optimistic version, timestamps |
| `profile_preferences` | Validated light/dark theme per profile; independent of profile form saves |
| `profile_accounts` | Castyar display names, gender, Jalali birth components, location, contact email and links |
| `profile_details` | Biography, custom language text, special appearance text/status, national ID draft, saved flags |
| `profile_appearance` | Height, weight, hair and eyes |
| `profile_languages` | One ordered language per row |
| `profile_personal_skills` | One ordered personal skill per row |
| `media` | Gallery/award/specialty file owner, object key, kind, name, MIME type, size, timestamp; avatars excluded |
| `profile_media` | Ordered gallery/award references to existing owned media |
| `specialties` | Owner, group, draft/submitted status, review status, step, experience, resume and travel availability |
| `specialty_details` | Specialty-specific text fields and saved flags |
| `specialty_appearance` | Specialty appearance snapshot |
| `specialty_languages` | Ordered specialty languages |
| `specialty_personal_skills` | Ordered specialty personal skills |
| `specialty_roles` | Ordered selected job roles |
| `specialty_abilities` | Ordered acting abilities |
| `specialty_experiences` | Ordered activity categories |
| `specialty_media` | Ordered image/video and actor-profile media references, with a project title per reference |
| `job_calls` | Published opportunities with group, type, city, gender, experience, cover path, closing date and sample flag |
| `job_call_age_groups` | One allowed age group per call and row, linked by foreign key |
| `notifications` | Owner profile, title, read flag and timestamp |

Identity's registration names describe the global account; Castyar display names,
birth, appearance, social links and contact email belong to its artist profile.
Editing that contact email does not silently change the shared login address.
Plans and application identity-verification workflow remain Castyar concerns.

With the current central HTTPS provider, Castyar profile photos are application
media with ownership/revision checks, referenced by `central_profile_avatars`.
They are not automatically shared with another consumer of the external provider.
The following paragraph documents the optional legacy gRPC avatar adapter.

In the legacy adapter, the global profile photo belongs to identity's **`avatar`** table: UUID, user UUID,
JPEG/PNG bytes (`bytea`), MIME type, size, SHA-256 and modification timestamp.
`AvatarService.SetAvatar/GetAvatar/DeleteAvatar` transfer it over authenticated
gRPC. `User.avatar` contains metadata, so another registered application reads
the same image. Writes require a live session scoped to the calling service;
revision IDs prevent concurrent overwrite or deletion. Normal replacement and
deletion remove old bytes. There is no Castyar avatar column, object, numeric
media reference or specialty snapshot. Database backups of identity include
avatar bytes; transferring that standalone project and its database is sufficient.

Media foreign keys pair `media_id` with `profile_id`, so a relationship cannot
attach a file belonging to a different profile. Collections have unique keys,
explicit sort positions, and indexed ownership. Profile and specialty writes
lock the owner and commit all scalar fields and relationships in one transaction.
Profile updates reject stale versions with 409. Deleting an attached file is
blocked by actual foreign-key-backed relationships, without searching JSON text.
Reads use repeatable-read transactions so a response cannot mix revisions.

## Existing data

`00002_normalize_and_external_identity.sql` migrates the former account/profile
and specialty JSON documents into these tables, preserving IDs and ordering.
The original users table temporarily becomes `legacy_users` solely as the
credential-import source. Fresh installs remove this empty table immediately.

The one-off `migrate-legacy-identity` scripts take an explicitly selected external
identity checkout, back up the original application database, apply normalization,
run the independent user importer, and call `app identity-finalize`. Normal start
scripts deploy only Castyar and do not access the identity source or private configuration.
The importer preserves canonical email and bcrypt hashes, and records a stable
UUID mapping in `legacy_imports`. The finalizer verifies every identity through
gRPC before removing `legacy_users` and old `castyar:session:*` /
`castyar:auth:*` Redis keys. Application startup refuses an unfinished migration.
Password storage stays outside the application database. Later migrations add
bounded JSONB for catalog answers, projects, forms and CMS settings, and an
encrypted external-provider token vault. Infrastructure still uses its normal
`goose_db_version` migration table.

The old session cookies require a fresh login after this boundary change; user
passwords and profile/media data are retained. Normalization and credential
separation are intentionally irreversible via `migrate down`; recovery uses the
pre-migration dump and the matching application version. Never delete the identity
database to reset application content, or delete its volumes when stopping Castyar.

`00003_external_avatar.sql` inventories pre-existing avatars in the temporary
`legacy_avatar_media` table and removes their application references. Application
startup refuses to serve while this table exists. `app avatar-migrate` copies
current and unused older avatar files through the privileged `ImportAvatar` RPC,
verifies destination bytes with SHA-256, then deletes only verified source files
and rows. Progress is resumable; source-reference imports are idempotent. On
completion the staging table is dropped and the no-avatar constraint validated.
Fresh installations have no staging table. See [avatar migration](AVATAR_MIGRATION.md).

Current additions: `specialty_categories` stores the self-referencing tree;
`specialty_category_links` references selected IDs with composite ownership
foreign keys; `specialty_taxonomy_details` stores the four retained text fields
and work links. `specialties.version` rejects stale edits. Runtime can read
category definitions but cannot edit them. Imported source rows remain preserved.

Membership display data is read from `site_settings.public_design.PLAN_DATA`.
The same validated server contract feeds `/public/membership` and `/public/config`.
It supplies finite prices, canonical ordering and computed discount percentages.
Entitlements are derived from Go policy, never from editable feature descriptions.

`00005_profile_catalog.sql` stores answers to the catalog API. `profile_catalog`
holds one profile type with its subtype IDs and field values (JSON keyed by the
API field key), plus one specialty group with its jobs and schema choices keyed
by section position. `profile_catalog_media` links files used by catalog fields,
so referenced files cannot be deleted. `specialties.filters` stores schema
choices per specialty. Definitions are not copied into tables; they are served
from `internal/catalog/data`, byte-for-byte copies of the catalog API.

`00006_opportunities_and_specialty_media.sql` adds opportunity tables and their
discovery index, `specialties.review_status`, and
`specialty_media.project_title`. Existing specialties start in `review` and
existing media references keep empty titles. It adds the ZIP's 35 fictional
calls with `is_sample=true`; their closing dates are initialized relative to
the migration date and then expire normally. No existing profile, specialty,
identity, or media data is removed by applying this migration. The rollback
removes only these new tables and columns, including any data added to them.

`00007_job_details_and_applications.sql` adds organizer, description and
requirements to each call and `job_applications`. Each application references
the local profile and call, records its creation time, and has a unique
`(call_id,profile_id)` constraint. A profile index supports looking up a user's
applications. Only the ZIP's sample calls receive illustrative detail text.
Other existing calls retain empty optional detail fields. Rolling back removes
these detail columns and the application records, leaving the calls intact.
