# One EGI application for Map and Community

Working design for discussion · 29 December 2026 · app base `c5b45af`

The agreed goal is one local command, process and origin for the complete Map,
visitor catalogues, reporting and the operator desk. The database redesign proceeds
in `egi-db`. This draft proposes how the app can progress independently. The
[running profiles](../development/setup.md) and [r0.22 launchers](../../community/README.md)
remain unchanged. The [editorial roadmap](roadmap-r022.md) covers reconciliation
of identities, evidence and publication beyond this integration.

The [milestone 1 technical specification](../development/unified-app-foundations.md)
sets out the approved install, complete Map startup and acceptance checks.

## What a user sees

1. **Map → EGI Community.** With Community enabled, replace “Aggiungere un luogo”
   in the Map menu. Link to `/community`, which already redirects to
   `/community/cataloghi`. Retain the exit confirmation, new tab and intact Map
   filters, selection and viewport. “Torna alla mappa” points to `/map` on this
   origin. With Community off, retain the current menu and contribution flow.
2. **Visitors.** Browse an active catalogue as a list or map, view a service and
   export the selected service–site pairs. “Segnala un servizio” leads to
   `/community/segnala`. A report goes to the covering inboxes or the general
   inbox. Retrying the same receipt and payload returns the receipt. Reusing the
   receipt with changed content returns 409. A report about a selected Map card
   retains its existing target, viewed version and intake path.
3. **Operators.** “Area operatore” in full mode opens a protected entry under
   `/moderazione/community`. Use the existing moderation sign-in. From there,
   retain preparations, spreadsheet editing, evidence, comparisons, release
   activation, the review queue, reversible deferrals and the cost ledger. AI
   stays disabled. Return to the visitor view to verify the active public version.

**Example.** Visitors see release A while an authorized operator previews B.
Opening the public URL in the operator's browser still shows A, including its map
and CSV. Adopting B in Community must leave the canonical Map unchanged until
its own publication workflow completes.

## Composition and routing

| Approach | Benefits | Cost or limitation |
| --- | --- | --- |
| **Extract routers and compose them in EGI** (recommended) | One lifespan, identity and origin. Retain r0.22 features and compare both compositions | Requires explicit URLs, request policies and scoped database access |
| Mount the standalone ASGI applications | Smaller initial change to handlers | Root-relative links, global operator mode, competing static paths and separate lifespans still need adaptation |
| Port every screen to the existing editorial modules first | Earlier consolidation of editing and review | Couples launch to evidence migration, identity mapping and feature parity across two different editors |

Keep [`create_app` and `mount_selected`](../../app/backend/main.py) as the single
entry point for the integrated local runtime. Extract router factories
from [`community/main.py`](../../community/main.py). Pass the audience and
instance-owned services explicitly. Retain both standalone entry points as
temporary comparison harnesses sharing the handlers. Avoid importing their
module-level applications to bootstrap EGI.

| Owner | Proposed surface | Rule |
| --- | --- | --- |
| EGI | `/`, `/map`, `/static`, `/translations`, `/map3d`, `/contribuisci`, existing moderation and geocoder routes | Preserve current owners and behavior |
| Community visitors | `/community`, `/community/cataloghi` and children, `/api/cataloghi/{cid}`, `/community/segnala`, `/api/community/segnalazioni` | Public projection only, even when signed in |
| Community desk | `/moderazione/community` with `preparazioni`, `preparazioni/{uid}/foglio`, `coda`, `ia` and `cataloghi` children | Latest authorized version, including private list, map and CSV |
| Desk HTTP | `/moderazione/community/api/` with `worksheet`, `coda` and `cataloghi/{cid}` | Enforce the same scope on every request, including downloads |
| Assets | `/community/assets/` for Community-only files | Reuse canonical renderer, vendor libraries, fonts, icons and marker styles after parity checks |

## Refactoring priorities

- **Route registration.** Comparing canonical routes (local layers and editorial
  enabled) against r0.22 found duplicate `GET /` and `GET /map` plus competing
  `/static` mounts. The older [local composition](local-composition.md) also
  claims Community paths. Keep it isolated. Mark Community responses explicitly
  in `X-EGI-Data-Status` so a local snapshot cannot inherit canonical approval.
- **Navigation.** Give the Map template an explicit entry URL. The old
  `app.state.community` flag also changes `/contribuisci`. In
  [Map navigation](../../app/frontend/static/js/pages/map.js) skip the selected-service
  rewrite for this entry. Cover all interface languages. Supply named URLs and
  preparation IDs to templates and scripts. Remove path index parsing and fixed API
  roots in `operator.mjs` and `community.mjs`. Preserve the standalone paths in
  their harnesses. Never redirect a write to a different audience.
- **Static files.** A byte comparison found 11 identical category SVGs and
  `map-markers.css` in both static trees. Reference the canonical copies first.
  [Community service cards](../../community/static/service-card.mjs) already use
  Map's renderer through `/shared/js`. Resolve those imports through the canonical
  static path and keep Map quick actions out of Community. Retain separate
  templates and expose only allowlisted basemap files.
- **Domain logic.** Keep r0.22 and editorial preparation writes separate until
  identity and history are reconciled. The same applies to the SQLite geocoder
  and ANNCSU search. Measure address and coordinate parity before retiring either.

## Configuration and startup

Proposed local invocation after installing dependencies and provisioning inputs
on a free loopback port (8000 shown as an example).

```sh
poetry run python -m uvicorn app.backend.main:app --env-file .env \
  --host 127.0.0.1 --port 8000 --workers 1 --no-proxy-headers --no-access-log
```

Ship a commented `.env.example` with placeholders. Keep `.env` ignored. Explicit
process variables take precedence. Extend [`Configuration.load`](../../app/backend/config.py)
with typed settings. Read them once per instance. Keep territory policy in the
YAML selected by `EGI_APP_CONFIG`. Never print secrets or start databases,
imports or migrations.

| Area | Configuration and dependency |
| --- | --- |
| Directory | `EGI_DATA_MODE=canonical` and `EGI_DATABASE_URL`. Retain the default preview and synthetic setups in isolation |
| Addresses and card reports | `EGI_ADDRESS_CATALOG_DATABASE_URL` for ANNCSU and `EGI_INTAKE_DATABASE_URL` for the existing intake capability |
| Complete local Map | `EGI_LOCAL_LAYERS=1`, `EGI_TRANSPORT_ROOT`, `EGI_RAIL_ROOT`, `EGI_OSM_RAIL_ROOT`, `EGI_CYCLEWAYS_ROOT` and a complete version under `EGI_MAP3D_ROOT` |
| Community | Proposed `EGI_COMMUNITY_MODE` with `off` (default), `public` or `full`. Public enables visitors and report intake. Full adds the desk and one local worker. Enable only on canonical |
| Community resources | Adapt `COMMUNITY_RESOURCES` for read-only stops, SQLite address index, basemap and fonts. Check `cs2cs` and Node where needed. Keep `COMMUNITY_REFERENCE` exclusive to authorized private trials |
| Full mode | `EGI_EDITORIAL_DATABASE_URL`, `EGI_EDITORIAL_COOKIE_SECRET` (32+ characters), secure cookies by default. Allow an explicit `EGI_EDITORIAL_SECURE_COOKIE=false` only for local HTTP |

Validate the requested capabilities before serving. Identify missing inputs by
setting or capability. Fail an invalid selection without substituting a preview,
owner role, open desk or another dataset. A minimal Map-only run should have no
Community dependency. Keep `/health` compatible and probe the enabled features
separately. Check the [preview controller](../../scripts/preview.py) still
isolates these settings.

## Shared resources and importer autonomy

**Confirmed boundary.** The importer runs independently. It acquires source
data, transforms it and updates the database and versioned files on its own
schedule. The single EGI launch starts Map and the selected Community features.
Neither needs a running importer to read an available release.

```text
Independent importer  ──writes──▶  PostgreSQL and versioned files
                                              │
                              authorized reads by Map and Community
```

Community can create reports, drafts and private originals under its own
permissions. A missing input, a new report or an operator action must never
start or queue an importer run. The
[runtime contract](../development/unified-app-foundations.md#importer-boundary)
specifies the allowed libraries and failure behavior.

## Interface with the database redesign

Target one PostgreSQL database for Map, Community and importer with explicit
access per responsibility. Retain the existing `community` schema boundary while
the provider settles the model. [r0.22 connections](../../community/store.py)
currently inherit libpq settings such as `PGDATABASE`. A shared server alone
does not select the same database. Replace implicit connections in integrated
handlers with injected transaction providers. The app must never inherit importer
credentials. The importer keeps its own lifecycle.

Provider references for this draft are `egi-db` at `a105dbe`,
`docs/design/database-redesign.md` and `docs/database/community.md`. Confirm
against the selected runtime revision before integration.

| App consumer | What the app needs from the provider | Can design and test separately |
| --- | --- | --- |
| Map, ANNCSU and importer outputs | Current public directory, address reads and versioned artifacts, with explicit reader roles | Preserve existing adapters and compare the same fixture before and after the switch |
| Catalogue visitor | Active release, its metadata and allowed fields. `community.visible_releases` selects a snapshot that still requires filtering | Apply one projection to list counts, cards, maps, API and CSV. Reject protected and restricted sites. Keep private trial data out |
| New-service intake | A constrained submit operation with idempotent receipts and PostGIS routing | Test replay, conflict, multiple territories and missing coordinates independently of card corrections |
| Operator | Verified actor and workspace read/edit rights in the same transaction, including audit attribution, original access and version checks | Exercise allowed and denied fixtures. Never infer ownership from a text ID, login or administrator status |
| Local geocoding | Authorized pending work, stale-result rejection and a single writer | Exercise shutdown, retry and concurrent edits with a deterministic local provider |

During transition, distinct explicit connections may serve independent reads.
Keep the final Community connection names and grants open until the provider
defines which operations can share a role. Do not verify an actor in one database
and then use an unrestricted connection to write another. An integrated desk
over real data depends on the authorization contract. For unassigned r0.22
records, propose explicit opt-in assignment to a named operator for a local
trial. Leave them inaccessible until a scope is confirmed.

Preserve repeatable read-only snapshots and serialized amendments while using
r0.22. Retain revision checks, history and receipts.
[`Desk.acting`](../../app/backend/api/moderation/desk.py) verifies the actor
and returns dictionary rows. Standalone queries expect tuples. Adapt results at
the repository boundary. Scope [worksheet state](../../community/sheets/api.py)
**before** loading peer links, duplicate candidates, inboxes, budgets or files.
Keep `community.originals`, preparation inputs and evidence archive acquisitions
distinct. A matching digest grants no right to read another source.

## Request and resource ownership

- The existing [moderation cookie](../../app/backend/api/moderation/service.py)
  already covers `/moderazione` and `/api/geocoder/v1`. Keeping desk URLs under
  moderation avoids broadening its scope. Reuse the existing
  [session and form checks](../../app/backend/api/preparations/http.py).
  Require same-origin JSON for r0.22 POSTs, plus `X-EGI-Form-Token` for private
  mutations. Enforce actual byte limits (32,000 visitor, 30,000,000 desk) before
  parsing. Keep CSP, no-store, bounded validation messages and safe diagnostics.
  No private data in offline favorites or shared browser storage. Scope drafts
  by actor and workspace, honor unsaved changes and invalidate access on logout.
- [Application resources](../../app/backend/dependencies.py) should own the
  catalogue reader, reference cache, stops and geocoder. Remove import-time file
  access, process-wide environment mutation and cross-instance caches. Full mode
  runs one local geocoding loop. Stop scheduling work and await the in-flight
  thread before closing resources, including after partial startup failure.
  Write serialization alone cannot claim work across processes. Keep the
  standalone writer stopped on that target. Paid interpretation stays separate.

## Dependencies and map files

Use Poetry for the environment and `poetry.lock` for resolution. Keep the
[setuptools build and dynamic version](../../pyproject.toml) via Poetry
non-package mode (`package-mode = false`). Seed the first lock from the existing pins.
Update CI and [dependency checks](../../scripts/devchecks/inputs.py) together. Generate any
required compatibility lockfiles from a single source until consumers switch.

A disposable Poetry 2.5.4 experiment preserved all 31 runtime pins. A clean
base install succeeded with a warning about the absent optional wheel. The
`archive` extra installed with the verified private wheel. Re-locking needs
that artifact. Stage it at a predictable ignored path using the
[pinned build](../../checks/build_storage_wheel.py) and check its digest. Build
this wheel before CI resolves the optional path dependency. Keep Node for
worksheet extraction and browser checks.

Keep Map tiles independent of `EGI_STORAGE_ENABLED`, which selects preparation
archive resources. Propose `EGI_MAP3D_SOURCE` with `local` by default and an
explicit `storage` option. Use the existing [tile reader](../../app/backend/api/map3d/tiles.py)
with a pinned manifest and read-only range access. Keep the local `active.json`
manifest and non-PMTiles files aligned with the selected release in both modes.
The [storage decision](../development/unified-app-foundations.md#storage-decision)
identifies the full optional package and its compatibility checks. Keep the
current preview intact. Require a complete local dataset for local parity.
Never mix versions or switch providers on a failed read. Preserve the remote
reader’s 503 response for incomplete reads.

## Proposed sequence and evidence

The isolated Poetry experiment passed 17 existing tests covering Community,
contribution, instance isolation and 3D assets. The existing Map exit test also
passed with Node VM modules enabled. These are baseline observations. The
following integration checks remain to be run.

1. **Independent of DB changes.** Capture current HTTP, browser and resource
   baselines. Reproduce the install, validate configuration, split router
   registration, consolidate asset paths and exercise the menu on synthetic
   fixtures. Verify route uniqueness, repeated app creation, isolation and
   disabled profiles. Compare both standalone audiences with the same fixtures.
2. **With provider contracts.** Test on a fresh disposable database. Use two
   users and two release versions. Check direct access, revocation, stale edits,
   forged requests, receipt replay, filtered exports, hidden locations and
   shared sites. Verify original bytes, undo, queue decisions and restart
   without duplicate processing. Test public counts explicitly because the
   current [listing](../../community/catalogues.py) counts raw snapshot items
   before detail filtering.
3. **Integrated acceptance.** Start once. Compare 2D and 3D, ANNCSU, layers,
   favorites, filters, service cards and contextual reporting against the same
   pinned inputs. Confirm tile ranges (206/416), ETags and safe storage failure.
   Exercise Map → Community → report → authenticated review → private edit →
   catalogue → Map. Verify the published directory stayed unchanged. Record
   synthetic and authorized real-data results separately.
4. **Reversible cleanup.** Rehearse disabling Community, draining its worker
   and resuming the prior reader and sole writer on a compatible schema. Preserve
   receipts, originals and retained inputs. Retire duplicate launchers, assets or lock
   sources only after consumer inventory, parity and rollback checks. Removing
   the older editorial features requires a separate decision.

**Open Community decisions.** Confirm the desk URL prefix and assignment
policy for existing records. Agree on the role contract with the DB owner.
The draft introduces no schema, dependency, runtime or deployment changes.
