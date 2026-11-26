# Iran administrative locations

Source: https://github.com/sajaddp/list-of-cities-in-Iran
Release: 3.1.2. Official source year: 1404. Retrieved: 2026-11-21.
License: GPL-3.0; full upstream license is included in LICENSE.

`provinces.json`, `cities.json`, and `manifest.json` are unmodified upstream
files from `dist/json/` and `dist/manifest.json`.

`locations.json` is a derived lookup for the project form: all 31 provinces,
all 1,672 city records (including the source's urban-zone records), grouped
using explicit province_id. Two identical names within the same province are
deduplicated, leaving 1,670 selectable names. This is a city list, not a county
or village list. Names are not manually added or shortened. The backend embeds
an identical copy to validate province/city combinations.

The upstream source workbook hash and generation metadata are in manifest.json.
Coverage is through the end of 1404, not a claim to include later changes.

The public artist city filter uses the upstream `cities-filtered.json` from
the same v3.1.2 release: 1,481 source records, imported with explicit province
names into PostgreSQL by migration 19. It excludes numbered urban zones; cities
with the same normalized name appear once with all their provinces listed.
The city search endpoint pages and searches this database directory.
The source's filtered file still contains 20 numbered zones and Yazd's historic
zone. Migration 19 excludes those 21 entries only after finding their base city
in the same province, leaving 1,460 city records. User addresses stay intact.
SHA256 of the upstream file:
`75f4d297a03b8c6a76cdee7c51706bc585495035d5ef1e9d8a115205e5805457`.
The original project address lookup remains source-complete for compatibility.
