# EGI Community r0.22

Standalone local ASGI composition. This package runs separately from the existing
application and Map. See the [proposed roadmap](../docs/community/roadmap-r022.md)
for the transition to the shared editorial model.

## Local setup

Use the project's Python environment and Node for worksheet extraction. Configure
PGHOST, PGPORT, PGDATABASE and PGUSER for a dedicated PostgreSQL/PostGIS database
with the egi-db Sqitch plan through 167. The tested provider is
`09abbfa17f2aad715d146101b3e7e430cc47f800`. From the app repository run each
profile in a separate terminal.

```sh
python -m uvicorn community.main:app --host 127.0.0.1 --port 56426 --no-proxy-headers
python -m uvicorn community.main:desk --host 127.0.0.1 --port 56425 --no-proxy-headers
```

- The sidebar links to /map. In standalone mode this redirects to the canonical
  Map at http://127.0.0.1:4348/map by default. Set COMMUNITY_MAP_URL for a different origin.
- Moderation compares whole labels for prestations and whole rows for schedules.
  Free text retains word-level highlighting.
- Visitors can browse active releases selected by public_version at
  /community/cataloghi and submit at /community/segnala. PostGIS assigns reports
  to covering inboxes or the general inbox.
- The local operator uses /community/preparazioni to retain originals and revisions.
  The eye button opens a card. Clicking an ordinary cell does not. Activating a
  catalogue appends a local version. /community/moderazione records decisions and
  private corrections. Deferrals are reversible. /community/ia shows the monthly
  ledger with AI disabled.
- Community uses Map's service renderer without Map's quick actions, including in
  the catalogue map. Sources and proposals depend on the viewing context.
- Filtered CSV includes one row per selected service/site pair with a location ID.
  Derived IDs are local. This is a partial export, not an HSDS distribution.

COMMUNITY_RESOURCES points to read-only data/stops.json, data/anncsu-index.sqlite3
and static/egi/basemap assets. The local ANNCSU adapter uses cs2cs for coordinate
conversion. COMMUNITY_REFERENCE optionally points to a private fixture of historical
trial records and proposals. Keep all workspace data and private inputs out of Git.

Use a trusted local session only. Do not proxy or expose either profile externally.
The operator has no production authentication or role management. Activating a
local version does not publish to the canonical application.

Run `python -m unittest community.test_community`. Write tests require a **fresh
disposable** database named community_r022_test, PostGIS and migrations through
167. The optional private fixture enables the historical review and export cases.
Never run write tests on a retained workspace.
