# EGI App Unification · Technical specification

30 December 2026 · Accepted target · Local implementation in progress

**Outcome.** From a provisioned local installation a person starts EGI once,
opens Map, signs in through Community, creates and resumes a preparation,
reviews it, publishes it and handles a correction. Changes survive process
restarts. The two public views use the same release and current protections.
The [implementation plan](app-unification-plan.md) names the work, evidence,
provider revisions and open contracts. This document describes the target.
The [earlier proposal](app-unification-proposal.md) records exploration.

## 1. Scope and ownership

One milestone, one IDE checkout, one candidate, one persistent work database.
There is no transfer of working data between Map, Community and the importer.
Reconciliation resolves which source items support a listing in a catalogue.
Disposable verification clusters hold synthetic records and are never merged
into the working data. No migration of old Community preparations is requested.
Preserve existing data, jobs, previews, historical evidence and M2b status.

| Decision | App implementation | External responsibility |
| --- | --- | --- |
| One origin | Compose routers in `app.backend.main:create_app` via `mount_selected`. One FastAPI lifespan owns the enabled capabilities. | The operator provisions service profiles, resources and permissions before launch. |
| One editing experience | Preserve the r0.22 worksheet, wording, order, choices, shortcuts, visibility, undo and recovery. Bring unique canonical capabilities into that workflow. | Database owns identities, versioned data, authorization, publication and durable history. |
| One public projection | Resolve language, catalogue and current release once per read. Map and Community use the same filters, service/site representation and policy checks. | The DB provider defines `api.*`. The importer independently prepares and commits sources, references, transport and geographic products. |
| Background work | App interprets authorized work and runs its own workers. It consumes verified receipts and products. | Operator services own the independent register, backup, maintenance and recovery. Only an authorized writer can commit original bytes. |

Extract factories from `community/main.py` and `community/sheets/api.py`.
Mounting the standalone ASGI apps would duplicate root routes, static mounts,
lifecycle and implicit operator access. Rebuilding the UI from the older
canonical editors would make it harder to preserve the measured interactions.
Use the actual standalone as a comparison harness until replacements pass.
Port the handlers behind the final provider interfaces from the first slice.
A missing provider capability blocks the operation and its acceptance.

Follow [project ADRs](../adr/project/README.md) 0002/0005, 0007–0015 with their
amendments, [saved collections](../adr/0001-local-offline-favorites.md),
[adopted terminology](../taxonomy.md) and [UI ownership](ui-ownership.md).
The [foundation criteria](unified-app-foundations.md) and their
[task record](unified-app-tasks.md) remain applicable. The unified profile
replaces legacy database selection with the single attested catalogue below.

## 2. Start and configuration

After provisioning, the full profile should start with the following command.
This is the acceptance target. It is not yet a unified launcher on the input branch.

```sh
EGI_MAP_REQUIRE_COMPLETE=1 EGI_COMMUNITY_MODE=full poetry run python -m uvicorn app.backend.main:app \
  --env-file .env --host 127.0.0.1 --port 8000 --workers 1 \
  --no-proxy-headers --no-access-log
```

Open `http://127.0.0.1:8000/` on this example port. Keep one ignored `.env`
and a commented `.env.example` with placeholders. Process settings win.
`Configuration.load` parses once per instance. No import-time discovery or
automatic setup. Keep the existing preview and minimal Map tests isolated.
No older schema or parallel write path in the unified app.

| Proposed setting or group | Contract |
| --- | --- |
| `EGI_COMMUNITY_MODE` | `off` preserves existing isolated Map-only use. `public` adds catalogue reads and visitor intake. `full` adds the protected desk and local geographic processing. Enabled modes require canonical data. Unrecognized or incompatible combinations fail startup. |
| `EGI_DATA_MODE=canonical`, `EGI_APP_CONFIG` | Retain territory and display policy in YAML. The wizard supplies an explicit catalogue UUID. A configured default for non-interactive callers must be an explicit, current, authorized UUID. Never infer one from a city, the first row or an overlapping area. |
| `PGSERVICEFILE`, proposed `EGI_CATALOGUE_DATABASE`, `EGI_CATALOGUE_SOCKET`, `EGI_CATALOGUE_PORT` | Absolute service file and socket, expected physical database and port supplied independently. Use fixed service names, reject other libpq overrides and legacy DSNs for the unified profile. Do not mix the historical directory, ANNCSU or editorial databases into this runtime. |
| `EGI_EDITORIAL_COOKIE_SECRET`, `EGI_EDITORIAL_SECURE_COOKIE` | In full mode use the existing protected cookie policy and a private secret of at least 32 characters. Secure by default. Only explicit loopback development over HTTP may disable Secure. |
| Map, addresses and storage | Preserve M1 local layers, transport/rail/OSM/cycleway roots, local 3D manifest, local or read-only storage tile source, trusted receipt and bounded range cache. Keep local matching resources, fonts and attribution. Validate required tools and indexes before their capability is available. |
| Workers | Own one local geography consumer per configured work queue, prevent duplicate claims, stop and join cleanly. The durable AI worker has its own command and role. AI and paid dispatch stay disabled for ordinary local operation. No worker starts importer work. |

`Resources.create` composes only enabled capabilities. Enter resources
incrementally and unwind in reverse order on every error and shutdown.
Test two instances without shared clients, tasks, secrets, cache or accidental
double work. Verify packaged data and public/private route inventories before
serving. Keep `/health` compatible. Required capability failure is fatal with
a redacted cause. A valid empty catalogue list is successful. A failure to
read the list is unavailable. Neither case authorizes seeding records.

Keep full `egi-importer[storage,sync]` 0.7.1 conditional on M1 F6. Align
Poetry, wheel provenance, build policy and CI together only after verification
and within the delivery grant. Use only approved library interfaces. Do not
import pipeline modules, start a process, submit a queue item, request a
producer refresh, store a producer credential or trigger work through SQL.
Exercise failure paths with the importer offline. Keep the web process out
of archive administration and the browser out of direct storage access.

## 3. Routing, navigation and compatibility

| Owner and surface | Behavior and checks |
| --- | --- |
| EGI `GET /` and `/map` | Every fresh root visit opens language then catalogue. Populate from `api.catalogues()` through the public reader. Include unscoped, overlapping and published empty catalogues. Exclude inactive and unpublished entries. With no choices, explain and show “Apri EGI Community”. A valid direct link or return retains its context. |
| Map navigation | In enabled modes replace “Aggiungere un luogo” with “EGI Community”. Retain exit confirmation and open a new tab. Do not rewrite the generic menu action into a report when a card is selected. Keep the contextual reporting action separate. |
| Public Community | `GET /community` leads to `/community/cataloghi`. Retain list, detail, entities, places, `/community/cataloghi/{cid}`, its `/mappa` and `/erogazioni.csv` children, and `/api/cataloghi/{cid}`. Keep CSV GET and selection POST read-only. Use named URLs with explicit catalogue and language. |
| Visitor requests | `GET /community/segnala`, `POST /api/community/segnalazioni`. Proposed `POST /api/community/segnalazioni/stato` accepts a private code in the body and returns one status only. Apply CSRF/origin, limits and no-store. Preserve scoped Map card entry, current version, site and language. |
| Protected area | Expose the sign-in entry initially only in Community. Reuse the moderation login under `/moderazione`. In full mode mount `/moderazione/community` with `preparazioni`, `preparazioni/{uid}/foglio`, `coda`, `cataloghi`, `ia` and scoped `/moderazione/community/api/` operations. Protect direct requests, originals, exports, jobs and administrative actions individually. |
| Static and old routes | EGI owns `/static`, translations, 2D and 3D assets. Allowlist Community-only files below `/community/assets/`. Remove hardcoded origin, port, path-index parsing and implicit actor. Preserve each supported old capability until its matrix successor passes. No cross-audience write redirects. |

`entry.js` and `pages/map.js` carry `lang` and `catalogue_id` independently
from optional territory and legacy `city_id`. A missing interactive choice
returns to the wizard. Reject an unknown explicit catalogue or mismatched
territory without silently selecting another. On a valid return preserve
2D/3D mode, centre, zoom, filters, query, selected listing and site. Keep
the original Map tab intact. An explicit return to another map uses that
catalogue and its validated public state. Recheck on tab focus, history
restoration and release change. On withdrawal discard prohibited details
and explain the changed selection. Accept only same-origin return targets.
Do not put operator tokens, visitor secrets or private drafts in links.

Map prioritizes mobile. Community prioritizes desktop editing and moderation.
Both support narrow screens, keyboard navigation, translations, empty and
error states and leave guards. Retain the single shared card renderer and
canonical icons, marker styles, fonts and vendor libraries after comparison.
Keep public and private rendering inputs separate. Label response data mode
explicitly via `X-EGI-Data-Status`. No private preview may inherit public approval.

## 4. Database identity and authorization

Pin the reviewed provider Git revision in the [plan](app-unification-plan.md).
Require exactly one row of three ordered PostgreSQL `text` columns from
`SELECT * FROM api.adapter_baseline()` in a fresh read-only transaction.

| project | terminal_change | change_id |
| --- | --- | --- |
| egi_catalogue | 016_visitor_contributions | 1d3502181654b935a7c12d9d74713369f36e1748 |

Use `app/backend/db/catalogue.py:Target` from the port. Check socket, port,
physical database, null server address, matching current and session user
`dev_<profile>`, one direct matching group, all signatures with defaults
and results and the exact EXECUTE set. Check the actual connection before
use and recheck all six on reopening. Commit the preflight before beginning
the operation on the same connection. No cached or alternative attestation,
owner, `SET ROLE`, private tables, fallback credentials or operator profile.
Require a clean connection at checkout and release. A bounded transport
pool must retain these properties across reuse, timeouts and replacement.

| Profile | EXECUTE | Responsibility |
| --- | ---: | --- |
| `session_broker` | 7 | Credential verification, single-use invitation, verified password/factor or OIDC issuer and subject, open/close only. |
| `app_editor` | 113 | Call `verify_session` first in every transaction. Bind one digest, purpose and scope. Writes use READ COMMITTED. Editorial reads use REPEATABLE READ with writes permitted for binding. Geography binds the resource and item. |
| `map_reader` | 18 | Public catalogue, locations and reference data in REPEATABLE READ READ ONLY. Never elevate a public URL for a signed-in visitor. |
| `intake` | 6 | Policy, submission and private status. No queue read or editorial action. |
| `ai_worker` | 6 | Claims, dispatch, failure, heartbeat and completion under a separate registered identity. |
| `transport_reader` | 4 | Exact edition, departures and patterns. No timetable writes. |

Use the real local `debug` moderator with a private compliant password and
scoped source, preparation, catalogue, review and publication grants. Keep
a separate verified administrator with a second factor for password login
and a restricted second operator. An authorized administrator creates the
first catalogue, admits sources and assigns grants. No bootstrap at app start,
default admin, checked-in password or fake login. Use a short local sign-in
path without weakening policy. Store only session digests in SQL. Enforce
HttpOnly, SameSite, path scope, expiry, logout, CSRF, origin, CSP and no-store.
Recheck on every request. Test concurrent invitations, single redemption,
disabled accounts, last-admin refusal, revoked grants, purpose changes and
no identity leakage between transactions.

Grant arrays replace a complete set. For protected losses first obtain the
independent operator's pending head and nonce. Use `registry_begin` and the
authorized mutation in the editor transaction. The operator reconciles,
publishes, rereads and acknowledges, including after an aborted mutation.
During recovery all six refuse with `42501`. Fresh sessions require verified
physical copies, register, confirmation, audit and operator release.
Old sessions and receipt codes must fail. Preserve later revocations.

## 5. The editorial lifecycle

### Create, import and resume

1. Call `preparation_create` with a unique request UUID and title. Revision
   zero and empty freeze are valid. Keep empty, originals-only, organization,
   partial, held, suspended, ready and trash states. Library summaries derive
   from the same authorized history as the worksheet. Preserve last sheet,
   progress, display name, trash, restore and original downloads across restart.
2. Keep the r0.22 file picker and supported formats. Separate a manual file,
   a previously committed importer acquisition and a manually entered service.
   For an original require a committed, authorized acquisition with verified
   bytes, size, digest, member metadata and provenance. The writer commits
   intent before storage I/O and verifies the object before finishing.
   Existing acquisitions can be linked immediately with both permissions.
   Manual input requires an approved independent transfer contract, listed
   as G2 in the plan. No silent local-only substitute or server launch of
   the importer. Direct manual service proposals go to the catalogue's
   protected Segnalazioni intake. Creating an empty worksheet sends nothing.
3. For the same authorized upload and context return to the same sheet without
   losing corrections. Keep companion files and exact edition identity.
   Distinct preparations can link the same acquisition without inheriting
   permissions. Use `preparation_link`, `preparation_run`, `preparation_ingest`
   and exact edition receipts. Keep original-only records and failed parsing
   recoverable. Verify CSV quoting, delimiters, offsets, JSON typed paths,
   recipe and extraction pins, exact quotations and reference rights.
4. Retain Schede EGI, Copia di lavoro, read-only Originale, column mapping,
   eye-only preview from the grid, evidence anchors, recipes, proposals,
   confirmation impact, classification, filters, multi-edit, defer and undo.
   `preparation_save` uses stable keys, expected item versions and a fresh
   request per intent. Distinguish omission, explicit clear and authored
   replacement. One atomic batch, no silent overwrite. Preserve field
   origin through history, compare, freeze and recovery. Recovery preview
   expires in 15 minutes and is bound to the same actor and item head.
5. Keep original address, precision, attribution, method and reference build.
   Compare local normalization, no-match, conversion and stop proximity
   against the pinned references. For changed sites request and observe again.
   Only human `position_review` validates an observation. Preserve protected
   locations, immutable bindings, provider/host distinctions and shared sites.
6. Retain display-name changes and history independently of immutable source
   identity. Reject stale, busy or unauthorized changes. Support authorized
   trash and restoration within the provider window. A previous catalogue
   adoption remains until explicit detachment. G1 and G3 in the plan identify
   required provider support for full standalone parity.

### Adopt and reconcile

Freeze the exact workspace revision. Select exact versions with independent
language, vocabulary, territory and calendar pins in each catalogue. Stage,
preview, resolve or cancel, then apply adoptions under current grants. Omitted
pins, an explicit empty set and detachment have different meanings. Work on
the selected subset. Never auto-merge. Include ready records only and retain
the rest in the sheet. Private activation updates the working selection.

Prove North and South can use different versions of the same preparation.
Reconcile A and B into R, then add C. Choose per-field winners and retain
ignored and conflicting assertions only for authorized reviewers. Test two
competing survivors, all supporting item IDs, the target listing and other
heads, prior distinct decisions, no disconnected matches, loss of support,
alias chains and detachment. Require a new comparison on stale tokens,
changed input or lost rights. Preserve translations and exact predecessors
for reviewed AI proposals. A source change opens review everywhere affected.

### Review, publish and reverse

Use `release_freeze` against the current work revision and prior public ID
(null for the first publication). Compare listing, eligibility, support,
language, area, site, verification and policy changes. Require a separate
`release_review` decision and `release_activate` against the latest approval
and previous pointer. One person with all three authorizations can perform
these as separate commands. Check source admission, held work, policy,
approval and current grants each time. Re-read state after an uncertain
commit. Only one competing activation can win.

Withdraw, reinstate or restrict only with current scoped rights. Preserve
each hold ID including shared contact components. Immediately invalidate
both projections and cached exports. Restore earlier permissible content
through new work, freeze, review and activation. No direct pointer rewind
or restoration of suppressed fields. Operational rollback is a separate
isolated exercise under APP-07.

## 6. Public projection and visitor reports

Centralize snapshot creation, queries, normalization, filters and policy in
the directory service. Replace duplicate projections from `queries/public.yaml`,
the local Community composition and `community/catalogues.py`. One public
request uses one transaction and one `catalogue_snapshot` for header, paged
rows, facets, detail, opening, supplements and export. Use `working`, `trial`,
`preview` and `history` only in the authorized editor context. Never trust a
client token as a grant. For reuse check identity, scope, purpose, permission,
catalogue, release, version, policy, territory, preparation, filters, page,
language, effective instant and counters. Reacquire on `catalogue_check`
failure or stale version, discarding the whole response. Private fragments
stay out of shared caches and offline favorites. Keep the public offline
copy scoped to its catalogue and stable identity. An offline browser
cannot learn a withdrawal until it reconnects. Remove details on confirmed
withdrawal and reject stale refreshes that could restore them.

Test combined filters against a single binding, remote services, zero sites,
hidden coordinates, linked contacts, multilingual fallback, calendar exceptions,
midnight and unknown opening hours. Filter by stable term IDs. Render translated
labels with original wording fallback. Export only the authorized service,
version and binding triples with CSV escaping. Page HSDS relationships and
check exclusions and references. Recheck old URLs, cached selections and
signed-in public exports after every rights and release change.

### Submission and review

- Optional browser draft for at most 24 hours. Explicit discard and clear on
  successful submission. No database or file writes while typing, anonymous
  AI or automatic URL fetch. Escape user input. Keep private contacts separate
  with affirmative consent. Respect the current per-catalogue switches.
- Use `visitor_submit` for tracked `new_service`, `listing` and `general`.
  One request UUID and an independent 256-bit private code per intent. Preserve
  the pair across a lost response. SQL receives only the code digest. Keep
  code and digest out of links, analytics and logs. A duplicate returns the
  same receipt. Changed content under the key conflicts. Validate actual
  bytes before parsing, a 128 KiB form limit, current quotas, coordinates
  and exact visible listing version and optional binding.
- `visitor_status` returns only Ricevuta, In valutazione, Accolta or Archiviata.
  Expired and unknown codes receive an identical generic response. Staff
  review through `report_inbox`, `report_detail` and revision-checked actions.
  Include general fallback, all covering areas, relocation, one linked child,
  `listing_changed`, expiring contact access, reversible deferral, dismissal,
  reopening, correction and explicit acceptance. Never retarget stale reports
  without review. The private destination and evidence must be recoverable
  from Preparazioni after acceptance. Verify G3 before claiming parity.
- Keep attachments disabled pending VC-IMP-01, policy, scanner, quarantine,
  privacy and recovery evidence. Enforce at most five PDF, JPEG, PNG or WebP
  files of 5 MiB each and 15 MiB combined, or lower catalogue limits.
  Verify actual types, bytes, clean verdict and availability before atomic
  submission. No silent dropping or raising the text limit. Check grants on
  each inspection and admission. No implicit public or AI permission.
  Test stale slots, deduplication without rights reuse, suppression, hold,
  verified disposal and lost objects. A failed scanner cannot mark a file clean.

### Editorial AI

Keep local interpretation, consumption, reservations and monthly budget
visible with AI disabled. An explicit authorized request needs admitted,
public, AI-eligible evidence. Redact inputs. Check concurrency and integer
micro-USD accounting. Claim with a short lease and heartbeat, commit dispatch
and reservation before sending, charge once on identical completion, reject
conflicting replay. Reconcile uncertain outcomes separately without automatic
resend. A human selection creates a held draft only. The test may replace
only the external model for the specified contract check. No paid calls.

### Failures

| Condition | Required behavior |
| --- | --- |
| Missing authentication, denied scope or `42501` | Require sign-in or deny. Conceal private object existence where applicable. No operator data in public errors. |
| `40001` or stale revision | For a user edit return a conflict with refresh and comparison. For a read discard the snapshot. Check for an already committed outcome before retrying an idempotent request. |
| Invalid input, excess bytes or quota | Preserve user corrections. Reject malformed or incompatible data, oversized bodies and throttled requests distinctly. No partial submission. |
| Incompatible database, missing mandatory product or unverified storage | Stop readiness or return scoped unavailability. No fabricated empty data or producer request. Log only safe diagnostic classes. |

## 7. Map and scheduled departures

Preserve M1 2D and 3D parity, address lookup, attribution, buildings,
roads and bridges, cycling, rail, public transport and offline collections.
Validate local files and remote receipts using the exact original manifest.
Compare all seven PMTiles at beginning, middle and end with cache on and off,
ETag, If-Range, origin changes and HTTP 200/206/404/416/503. Keep the 3D
profile read-only. File archive authorization is independent.

For each feed root read `active.json`, `pending.json` and `network.json` as
a consistent selection. A pending edition wins only when due with service
in its own calendar. Use Europe/Rome today and yesterday including midnight
and DST. Validate `transport_version` for that exact feed and edition, digest,
format and counts. Keep format 6 and SQLite for parity and reversible trials.
Missing version or `P0002` makes that root unavailable. A verified edition
with zero rows succeeds. Preserve absent versus empty filters and partial
feed errors. No newest-row lookup.

Propagate feed, version, root and generation through stop indexes, pattern
lookups, realtime, alerts, UI and caches. Equal file timestamps and reused
trip IDs prove no provenance. Ignore unattributable predictions, retain
scheduled times and show freshness correctly. Keep in-flight selections
consistent across promotion and rollback. Validate the single reader and
the two-reader experiment under the [load plan](app-unification-plan.md).
D5 and D8 stay open until the required measurements and decisions.

## 8. Acceptance contract

The following IDs identify the agreed browser exercise. Run it from a new
shell on an isolated candidate with real profiles and synthetic editorial
records. Use separate visitor and operator sessions plus the signed-in
operator's public view. Preserve screenshots, HTTP effects and redacted
record comparisons. No SQL edits to advance the journey and no seeded
first public release. A blank start repeats P02 after P09.

| ID | Actions and observable result |
| --- | --- |
| P01 | Enter via the language/catalogue wizard with zero, empty published and overlapping catalogues. Reach Community without inventing a catalogue. |
| P02 | Open Community from 2D and 3D. Return to the original viewport and authorized selection. Check contextual reporting separately. |
| P03 | Sign in as `debug`, create and reopen a private revision-zero preparation. Verify denied direct access and first-catalogue administration. |
| P04 | Upload the four-row Rome CSV. Compare the worksheet, original, working copy, columns, eye preview and evidence. |
| P05 | Confirm Mensa Aurora and Centro Blu, anchor a passage, correct the first address to Via del Corso 22, verify support, defer and undo. Two ready, two pending. |
| P06 | Save and restart. Compare downloaded SHA-256, re-upload, resume the same ID, rename, trash, restore and test stale edits. |
| P07 | Compare additional sources, choose fields, merge, undo, keep separate and link one source to two offerings. Verify independent North and South decisions. |
| P08 | Privately adopt only the two ready deliveries. They remain unavailable publicly including direct links and downloads. |
| P09 | Freeze, review and activate the first release. Two public deliveries, one after filtering for Centro Blu. Compare Map, Community, CSV and HSDS. |
| P10 | Change Tuesday hours from 09–12 to 09–13. Private V2 shows 09–13. Until activation both public views and exports stay at V1 09–12, including after approval. After activation both show 09–13. |
| P11 | Submit a general message, new service and contextual correction with and without coordinates. Check retry, conflict, private status and code expiry. |
| P12 | Route, review, defer, resume, accept, decline and reopen. Resume the resulting private preparation with evidence, correct and explicitly publish again. |
| P13 | Revoke, withdraw and restore through a fresh approved release. Old links, filters and exports retain only allowed data. Check both a visible and a revoked site. |

Repeat all 16 r0.22 journeys and unexercised variants, the complete
foundation checks and every APP, IMP and VC criterion on the integrated
state. Compare browser, direct HTTP, roles, persistence and exported bytes.
The [plan](app-unification-plan.md) defines evidence, dependency order,
transition, outstanding contracts and delivery boundaries. No completion
by mock, configuration, skipped mandatory check or unaccepted dependency.
