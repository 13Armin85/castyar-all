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
