# Milestone 1 · Reproducible setup and the complete EGI Map

**Approved technical specification** · 29 December 2026 · EGI App `c5b45af`

A developer with provisioned read access and versioned map files can install the
locked dependencies, fill in one local configuration file and start the complete
canonical Map with one command. The same application serves local PMTiles or
reads them from EGI storage. It reports a missing prerequisite before serving a
Map requested as complete. Existing minimal and preview configurations retain
their behavior.

This is the foundation for the [unified app design](../community/unified-app.md).
The [current setup](setup.md) still applies. Community routing, the menu change,
operator sessions, database migration, directory moves and removal of standalone
launchers belong to later milestones. No new HTTP endpoint, SQL contract,
background import, paid provider or deployment is part of this milestone.

The [implementation plan](unified-app-tasks.md) maps the acceptance criteria
onto proposed app tasks. The selected candidate is the complete importer
distribution.

## Developer workflow

The following commands describe the target after implementation. Use a fresh
project environment and Poetry 2.5.4 installed separately from the app. Preserve
existing virtual environments. Support the project's Python range and exercise
3.12 locally and 3.13 in CI. Use Node 24 and `npm ci` for development checks.

```sh
poetry check --lock
poetry install --only main --no-root
cp -n .env.example .env
```

Fill the placeholders with authorized local values. After provisioning the
verified optional wheel, storage users install with
`poetry install --only main --extras archive --no-root`. Installing the extra
alone grants no access and enables no archive operation.

Start from the repository root on a free loopback port. The explicit requirement
on the command line prevents an incomplete environment file from selecting the
default preview by accident.

```sh
EGI_MAP_REQUIRE_COMPLETE=1 poetry run python -m uvicorn app.backend.main:app \
  --env-file .env --host 127.0.0.1 --port 8000 --workers 1 \
  --no-proxy-headers --no-access-log
```

Open `/map` and switch between 2D and 3D. The same command works for both tile
sources. It starts only the web process. PostgreSQL, published directory data,
ANNCSU and importer artifacts must already be available. The retained
[preview launcher](../../scripts/start.sh) has separate database lifecycle
behavior and remains available to its current users.

## Configuration contract

Use Uvicorn's explicit environment file loading with the existing locked
`python-dotenv`. Process variables win. No implicit file discovery at module
import, in tests or in the preview controller. Ship a tracked `.env.example`
and keep `.env` ignored. Use non-secret placeholders, comment out optional
capabilities and never overwrite an existing file.

Complete local example, with paths relative to the repository root.
Each data root points to the directory containing its own `active.json`.

```dotenv
EGI_DATA_MODE=canonical
EGI_DATABASE_URL=<directory-reader-dsn>
EGI_ADDRESS_CATALOG_DATABASE_URL=<address-reader-dsn>
EGI_LOCAL_LAYERS=1
EGI_TRANSPORT_ROOT=.local/data/transport
EGI_RAIL_ROOT=.local/data/rail
EGI_OSM_RAIL_ROOT=.local/data/osm-rail
EGI_CYCLEWAYS_ROOT=.local/data/cycleways
EGI_MAP3D_ROOT=.local/data/map3d
EGI_MAP3D_SOURCE=local
```

For the storage variant, replace the source line and add these settings.
Keep the local 3D root for the manifest, glyphs, models and other non-tile assets.

```dotenv
EGI_MAP3D_SOURCE=storage
EGI_STORAGE=s3://<bucket>?profile=<read-profile>
EGI_MAP3D_RECEIPT=.local/data/tiles.json
EGI_PMTILES_CACHE_MIB=16
```

| Setting | Contract |
| --- | --- |
| `EGI_MAP_REQUIRE_COMPLETE` (new) | `0` by default preserves existing availability rules. `1` requires canonical mode, both explicit DSNs, local layers enabled, four layer roots and the 3D root. Reject other values. |
| `EGI_MAP3D_SOURCE` (new) | `local` by default uses the filesystem. Explicit `storage` selects the read-only PMTiles provider for canonical Rome. Reject unknown sources and attempts to enable storage on a preview. |
| `EGI_STORAGE` and `EGI_MAP3D_RECEIPT` | Required for storage. Use the provider's S3 profile URI and a trusted receipt path. The app reads credentials through the selected profile. No raw keys in the template, command or browser. |
| `EGI_PMTILES_CACHE_MIB` | In storage mode use an integer from 0 to 128, default 16. Zero disables the range cache. Reject invalid budgets before allocation. |
| `EGI_APP_CONFIG` | Preserve the existing YAML territory profile and default. Keep connection secrets outside the profile. |
| Optional integrations | Preserve `EGI_INTAKE_DATABASE_URL` for contextual reports and `EGI_EDITORIAL_DATABASE_URL` with its existing cookie settings for moderation. Neither is required to read the Map. |

The receipt path is new to the app. `EGI_STORAGE` and the cache budget come
from a separate trial. In local mode do not resolve a storage profile,
open a receipt or require an optional wheel for the Map. Leave existing
Community and worker settings with their current entry points.

## Startup and failure behavior

1. Extend [`Configuration.load`](../../app/backend/config.py) with typed Map
   settings. Preserve injected configurations and
   [resource overrides](../../app/backend/dependencies.py).
   Resolve relative paths against the launch directory. Reject missing, blank
   or template values for required inputs. Report the failing capability and
   variable names without values, connection strings or provider exceptions.
2. Build the readers once per [application lifespan](../../app/backend/main.py).
   For a complete run, use the existing bounded read-only directory snapshot and
   a fixed non-personal ANNCSU suggestion probe. Check the returned contract and
   territory. A valid empty suggestion result is allowed. No external geocoding,
   database discovery or inferred credentials. A failure must never become an
   empty successful directory.
3. For a complete run, validate the transport, scheduled rail, OSM rail and
   cycleway manifests and load each selected network with its existing reader.
   Preserve calendar selection, freshness and attribution. A stale live feed
   retains its existing status. Check each layer separately because a combined
   response may succeed with only one available source.
4. Require the existing [3D manifest](../../app/backend/api/map3d/service.py)
   format, version directory and required names for complete or storage runs.
   For every listed local asset check containment, readability and declared
   length. Check the bridge indexes and their declared plans when present.
   Verify full file digests during dataset preparation and parity testing.
   Startup must not download all PMTiles to validate them.
5. On prerequisite failure exit nonzero before accepting traffic. Close every
   resource already created, including after a partial startup. On shutdown
   stop owned tasks and release clients and caches. Two app instances must
   never share configuration, credentials or tile cache state.

Outside the complete profile, preserve the existing preview default and optional
canonical layers. Without a usable local manifest, `/map3d/active` can still
report `unavailable` and 2D remains usable. Explicit storage selection always
validates its own requirements. Keep `/health` scoped to the selected directory
reader. Verify other capabilities through their actual endpoints.

## Importer boundary

The importer independently produces the resources described in
[ADR 0002](../adr/project/0002-consolidate-source-work-in-importer.md)
and [ADR 0005](../adr/project/0005-sources-importers-sync.md). Map and
Community read authorized database projections, address data and versioned
artifacts through their own clients. They have no importer control interface,
producer credentials or write access to importer outputs.

- App startup, request handlers and workers must never call acquisition,
  transformation, rebuild or canonical sync pipelines. This excludes Python
  calls, subprocesses, remote commands and indirect requests through a queue
  or database. No health probe depends on a running importer.
- For missing or stale products, follow the selected reader's existing
  availability and freshness rules. A failed required check stops complete
  startup. No automatic import, rebuild or refresh request follows a failure.
- Keep authorized editorial actions on Community's own resources. The existing
  [preparation archive](../../app/backend/api/preparations/archive.py) uses
  `sync.archive_flows` and `sync.archive_registry` for workspace files and
  policy changes under editorial authorization. These library operations
  grant no permission to run canonical synchronization.

The full optional wheel includes pipeline code and CLI entry points. Package
selection alone cannot enforce this boundary. Restrict runtime interfaces to
the storage and archive libraries, keep producer permissions separate, and
test that no import is requested. Package inspection and source-adapter
fixtures belong to the isolated test environment.

## Storage decision

**Conditionally approved dependency change.** Use the complete
`egi-importer[storage,sync]` distribution for both Python interfaces. The
existing [archive pin](../../.checks/storage-integration.json) is 0.6.0 and
lacks `egi_archive.storage`. The separate 0.7.0 trial distribution installs
overlapping `egi_archive` and `sync` files. Never install both in one environment.

The candidate is `egi-importer` 0.7.1 at
`50a610b8b6eb340312e484df9526554f59d63503` on local `ms/risorse-s1`.
Its `docs/contracts/archive-storage.md` defines operational object access.
Source inspection found `Storage.open(byte_range=…)` and the existing archive
modules. Before changing the pin, require an approved revision available to
CI, a reproducible wheel and digest, range tests and the existing native archive
suite. If this candidate cannot be adopted, retain 0.6.0 for the local path and
return the provider choice for review. Storage acceptance stays open.

**Runtime isolation.** The candidate contract separates operational storage
from the legacy archive profile. Reject storage-backed Map startup with
`EGI_STORAGE_ENABLED=1` or conflicting legacy profile or bucket selections.
Preserve existing editorial archive operation with local Map files. Simultaneous
operational and legacy storage access requires a separate provider decision.

For storage mode, compose [`Map3d`](../../app/backend/api/map3d/service.py) with
[`TileSource`](../../app/backend/api/map3d/tiles.py) through `Resources.create`.
Keep browser requests on the EGI origin as required by
[ADR 0012](../adr/project/0012-build-3d-map-data-as-a-versioned-self-hosted-set.md).

- Verify the trusted receipt's bucket, exact `public/maps/roma/versions/{version}/`
  prefix and version. During provisioning include the original
  `versions/{version}/manifest.json` in the new storage-backed root. Compare
  `manifest_sha256` to the SHA-256 digest of those exact bytes. Compare the
  parsed manifest with `active.json` excluding the latter's `activated_at`
  field. Never hash `active.json` as a substitute or reconstruct evidence from
  a serialization.
  Match the full PMTiles set by name, byte length and SHA-256. Require an origin
  ETag for every object. Reject ambiguous paths, extra keys and writable profiles.
- Use the provider's `Storage.from_env` with `read_only=True`, the exact prefix
  and an explicit profile resolver. Preserve the trial's origin `If-Match` check
  on every object GET. Use a bounded range probe per tile file before readiness.
  An ETag is an origin precondition, distinct from the receipt's SHA-256.
- Preserve the existing HTTP contract. Serve full reads and valid ranges with
  200 and 206 respectively. Return 404 for unlisted or stale paths and 416 for
  unsatisfiable ranges. On a failed precondition, truncation or origin failure,
  return 503 with `no-store` and discard incomplete bytes. Never retry against
  another dataset. Do not mix a changed manifest with an old receipt.

## Dependencies and repository changes

| Owner | Implementation decision |
| --- | --- |
| App packaging | Keep [PEP 621 metadata](../../pyproject.toml), setuptools, dynamic `app._version`, optional extras and package data. Use Poetry `package-mode = false` and commit `poetry.lock`. Constrain the first resolution to the current 31 runtime pins, remove temporary constraints, check the installed versions and review any platform-specific additions. |
| App compatibility | Keep [the runtime lock](../../requirements.lock.txt) as a generated compatibility snapshot for existing pip consumers and the development include unchanged. Generate from a clean locked main-only install using installed metadata. Exclude bootstrap tools. CI compares normalized names and versions on the reference platform. Future dependency changes start in `pyproject.toml`. |
| App build and CI | Keep the private wheel optional at its relative ignored path in Poetry metadata. Preserve the versioned extra in built package metadata. Align [wheel policy](../../.checks/storage-integration.json), [builder](../../checks/build_storage_wheel.py), lock and [CI](../../.github/workflows/checks.yml) in one change for any approved provider revision. Never resolve a private package by public name. |
| App verification | Track `poetry.lock` in [effective check inputs](../../scripts/devchecks/inputs.py). Include the public template explicitly while excluding all private environment files. Test changes, deletion and secret exclusion. Update setup, checks and integration instructions with the implemented behavior. |
| Database | Consume the existing public directory and ANNCSU functions through separate reader DSNs. They can target the same database or separate databases. Keep roles independent. No DDL, role changes, reloading or migration required here. |
| Importer | Consume immutable layer sets, the active 3D version, original manifest and the selected wheel. The owner supplies a reproducible, accessible revision. No change to running jobs or source acquisition. |

**Build order.** Install pinned Poetry outside the application environment.
Build and verify the selected private wheel with the policy's exact build tools
before resolving a lock or enabling the extra. In authorized CI, install from
the committed lock, build the app with its current backend and run the installed
worker help check outside the checkout. Retain the Python, Node, browser and
provider stages. Verify [release identity](version.md) and packaged templates,
static files and extraction scripts. Never regenerate the lock during installation.

A base checkout without the private artifact must still install and run local
Map tests. The known absent-path warning is acceptable only for that case.
Missing or mismatched private inputs block the selected storage and integration
checks. Existing provider pins for unrelated suites stay independent.

## Acceptance and evidence

Use an isolated installation, disposable native fixtures and a free port.
Record the app revision, lock and provider identities, dataset versions,
selected mode and outcomes without secrets. Compare the same inputs against
the base. A healthy directory alone cannot establish complete Map parity.

| ID | Required observation |
| --- | --- |
| A1 · Reproduction | Fresh main-only installation works without the private wheel, preserves the 31 runtime versions and leaves the lock unchanged on repeat. The verified extra installs both required Python interfaces. Missing or altered wheel fails the extra check. |
| A2 · Configuration | Process precedence, missing file, placeholder DSNs, wrong role, unknown source, invalid cache budget and a missing layer are exercised. Complete startup fails safely on invalid inputs. No secrets appear in logs, pages or check reports. |
| A3 · Compatibility | Default preview, synthetic app and minimal canonical mode retain their current routes and availability behavior. Two application instances use different roots without cross-talk. Failed startup and stop/restart leave no owned task, socket or client behind. Exercise startup, reads and missing inputs with the importer process stopped and assert zero attempts to invoke or schedule it. |
| A4 · Native reads | On the same published fixture, compare service IDs, selected site details, categories and territory via `/api/public`. Test ANNCSU `suggest`, `address` and `map-point` with a pinned street and civic. Test a missing catalogue and a stale snapshot. Verify read-only access. |
| A5 · Map journey | In a browser check 2D and 3D, names, buildings, roads, bridges, attribution, transport, both rail sources and cycleways at applicable zooms. Verify filters, multi-site cards, favorites, return navigation and existing contribution links. Record visual evidence and distinguish synthetic from real Rome inputs. |
| A6 · Storage parity | For every pinned PMTiles file compare first, middle and last byte ranges against the local version. Check lengths, ETags, `If-Range`, 404, 416, 503, rejection of a writable test profile, changed receipt, wrong prefix, bad origin ETag and interrupted reads. Exercise cache enabled and disabled. No browser requests to storage. |
| A7 · Delivery checks | Run Quick, Complete and Integration with the [configured checks](checks.md) and [identified providers](integration.md). Include the [Map journey](../map-environment-checks.md), installed-package smoke test and archive regression tests. Report blocked prerequisites separately. |

Compare time to readiness and first usable Map on the same host and inputs.
Report cold and warm runs separately, including origin requests and bytes for
the storage path. Keep synthetic range tests separate from an authorized
read-only trial against the pinned origin. Both tile sources must pass before
claiming the complete milestone.

**Rollback.** Keep the previous checkout, locked environment and dataset
available. Switch a new process back to local mode only with the matching
complete local version. For a packaging regression resume the previous
environment and configuration as a unit. Never rewrite a retained preview,
restore a database or delete an artifact as part of this rollback.

## Evidence available at specification time

- A disposable Poetry 2.5.4 trial on Python 3.12 preserved all 31 runtime pins
  with the current 0.6.0 extra. The base install completed without the private
  wheel and emitted the path warning. The extra installed with the verified
  wheel. The candidate provider still needs its own build and compatibility
  tests.
- Read-only comparison of one Rome version verified all 543 local file sizes
  and digests, the 536 staged non-tile files and the seven PMTiles entries in
  the receipt. The original manifest matched its receipt. The staged trial
  contains `active.json` and omits the original version manifest. Provision
  the latter from the verified source for a new run. No remote objects were
  read in this comparison. These counts describe the sample only.

**Approval.** The complete Map startup contract and conditional provider
change are approved. Validate any candidate in isolation before updating
the shared pin. The [storage coordination plan](unified-app-tasks.md#storage-coordination)
records the confirmed choice of the full importer wheel.
