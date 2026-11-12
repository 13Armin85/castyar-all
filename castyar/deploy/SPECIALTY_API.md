# Specialty catalog APIs

The supplied `api.txt` and `api 2.txt` are JSON data, not executable instructions
or remote service locations. Their complete, byte-identical contents are served
by Go without renaming, shortening, translating or synthesizing options:

- `GET /api/v1/catalog/profile-types`: 29 types, 445 subtypes, 104 fields.
- `GET /api/v1/catalog/specialty-groups`: the original `{ "data": [...] }`
  envelope with 29 groups and 230 schema sections.

Next requests both endpoints through `loadCatalog`. Group cards, API icons,
job titles and schema choices come from the second response. Each group's
`profile_type_slug` selects its exact profile-type definition in the first
response. The type's subtypes, fields, option values/labels, required flags,
order, media formats and explicit maximum counts drive the specialty wizard.
Types without a corresponding specialty group still remain fully present in
the profile-type API and public profile classification.

`__LABEL__:` items are rendered as headings rather than selectable values.
Explicitly empty option arrays stay empty; no yes/no choices are fabricated.
No extra per-field file count is added when `options.max` is absent. Global
file-size, account-storage and ownership checks still apply.

The wizard keeps the existing specialty drawer, cards and choice styles:
group/title, API fields/subtypes, API schema, and API files/final submission.
When no file fields are defined, the file step is omitted and the schema step
submits the specialty directly, including when resuming an older file-step draft.
Old hardcoded appearance, abilities, experience/travel and mandatory cover
image questions no longer override the API for new catalog specialties.

Free accounts may save one specialty, including its draft, and select one job
title within it. Silver/gold can select multiple API titles and save additional
specialties. Go checks both free limits using the stored plan and a profile row
lock; request bodies and browser changes cannot bypass them. Field capacities
come from the API regardless of plan. Existing legacy specialty media quotas
remain only for compatibility with pre-catalog records/clients.

`POST /api/v1/specialties` and `PUT /api/v1/specialties/{id}` accept `catalog`
answers (`typeId`, `subtypeIds`, `fields`); group/jobs/filters are canonicalized
from the specialty's root properties. Drafts may omit required fields, while
`?submit=true` validates every required answer. Undefined fields, wrong group
types, invalid subtypes/options and unowned/mismatched media are rejected.

Migration 10 adds nullable `specialties.catalog` and ownership-constrained
`specialty_catalog_media` references. It leaves existing records intact.
Referenced files cannot be deleted. Reading old records stays compatible;
once a specialty has catalog answers, an older client cannot remove them by
omitting `catalog`. Editing existing multi-title free records requires selecting
one title; the deployment does not rewrite those records automatically.

Validation covers all 29 groups, byte-exact API transport, complete title,
subtype, field and schema rendering, empty options, explicit/unset file caps,
required answers, free/paid title selection, persisted answers and protected
media. Disposable integration infrastructure also verifies legacy migration
and original specialty/profile records. Browser sessions/uploads are mocked;
no real SMS or production profile/plan changes are made by acceptance tests.

The release takes a private database dump and source/image backups, applies
the additive migration before switching the API, and verifies both public
catalog hashes. Rollback restores code/images and retains the additive schema
to preserve any newly written answers.
