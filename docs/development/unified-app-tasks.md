# Milestone 1 · Local implementation record

[Approved specification and acceptance criteria](unified-app-foundations.md#acceptance-and-evidence)
· EGI App · `ms/unified-app` · base `c5b45af`

**Outcome.** One local command starts a complete, verified canonical Map from
either local files or a read-only storage origin. Existing preview and minimal
launches still work. The database redesign and Community migration are separate
work. The end-to-end check stays with the app.

[Local results and open prerequisite](#implementation-evidence)

## Execution agreement

- **Scope.** F1–F8 are the approved local tasks for EGI App. The checkout
  is the dedicated `egi-unified-app/egi_app` worktree on `ms/unified-app`.
- **Execution.** Run the whole set locally and review the result together.
  Continue independent work if a provider prerequisite is missing. A blocked
  storage trial leaves the milestone open.
- **Delivery.** Local commits only. No tracker publication, push, pull request,
  merge, deployment, provider publication or changes to retained environments.

## Work and dependencies

The order below favors a runnable local Map early. Only prerequisites in the
third column block a task. Provider requirements and read access are described
[below](#storage-coordination).

| Ref | Outcome and type | Direct prerequisites | Coverage |
| --- | --- | --- | --- |
| F1 | Reproduce the current install with Poetry · refactor | Existing verified wheel to create the first lock | A1 |
| F2 | Validate one explicit environment file · feature | None | A2, A3 |
| F3 | Fail safely when the requested complete Map is unavailable · feature | F2 supplies typed per-instance settings | A2, A3, A4 |
| F4 | Verify locked installs and package identity in CI · refactor | F1 supplies the lock and F2 supplies the public template | A1, A7 |
| F5 | Demonstrate the complete local Map · feature | F1 and F3 supply the reproducible startup | A3, A4, A5 |
| F6 | Verify the optional storage and archive libraries without running the importer · refactor | F4 supplies install checks. Requires a reproducible full importer wheel accessible to CI | A1, A3, A7 |
| F7 | Bind a trusted tile receipt to the canonical runtime · feature | F3 supplies lifespan validation. Use an injected reader for synthetic tests | A2, A3, A6 |
| F8 | Prove local and storage parity on the final candidate · feature | F5 supplies the comparison, F6 the installed reader and F7 the integration. Requires an authorized read-only target | A1–A7 |

### F1 · Reproduce the current install with Poetry

Keep the current optional archive pin during the initial conversion. Use
[project metadata](../../pyproject.toml) and the existing verified wheel to
create `poetry.lock` without changing build backend or dynamic version.
Generate the pip compatibility snapshot from a clean main-only installation.
Preserve the development include.

**Accept when** a fresh Python 3.12 install without the wheel reproduces the
31 pinned versions, a repeat install leaves the lock unchanged, and the
current extra can be installed from the verified artifact in a separate
environment. Record both installation paths and the expected missing-wheel
warning in [Setup](setup.md).

### F2 · Validate one explicit environment file

Add `.env.example` and typed [configuration](../../app/backend/config.py).
Cover local files and storage, explicit DSNs, layer roots, cache bounds and
the separation of storage profiles. Load only an explicitly selected file.
Leave the current default launchers and territory YAML intact.

**Accept when** a CLI test proves process precedence and rejection of a
missing file. Extend the configuration and instance tests for placeholders,
invalid combinations, redaction, two different roots and preview isolation.
Document both examples and the complete command in [Setup](setup.md).

### F3 · Validate resources before serving a complete Map

In [resource construction](../../app/backend/dependencies.py) and the
[application lifespan](../../app/backend/main.py), check the directory and
ANNCSU readers, each of the four independent layer sources, and the active
3D version. Use the existing readers. Release partially constructed resources
on every failure. Preserve optional availability in ordinary runs.

**Accept when** removing one required input at a time prevents readiness
with a safe error. Include an invalid role, unreadable asset, truncated file
and missing bridge plan. Prove successful restart, client cleanup and unchanged
minimal, synthetic and retained preview behavior. Extend `test_app_instances`,
`test_directory_config` and `test_map3d`. Document failures in [Setup](setup.md).

### F4 · Verify the actual installed environment

Update [CI](../../.github/workflows/checks.yml) and [input tracking](../../scripts/devchecks/inputs.py).
Build and verify the private wheel before enabling the extra. Install from
the committed lock. Keep all existing browser and provider stages.

**Accept when** Python 3.13 reproduces the expected versions and package
identity. The worker help command runs outside the checkout. Verify templates,
assets and extraction scripts in the built package. Exercise additions,
modifications and deletion of the lock and public template in
`test_effective_inputs`. Changing a private `.env` must leave the fingerprint
unchanged. Update [Checks](checks.md) and [Integration](integration.md).

### F5 · Demonstrate the complete local Map

Use the documented command in an isolated environment with local PMTiles,
a disposable canonical fixture and ANNCSU reads. Capture the reference and
candidate against the same inputs, host and viewport. Keep the two reader
roles separate. No migration or dedicated new database schema is needed.

**Accept when** the [native checks](integration.md) compare published IDs,
territory, sites and categories, including missing and stale address cases.
Run the [browser journey](../map-environment-checks.md) for all A5 features.
Record visible results, dataset versions, cold and warm timings for readiness
and first usable Map. Distinguish synthetic evidence from full Rome evidence.
Document how to reproduce the comparison without borrowing a live preview.

### F6 · Verify the optional libraries without running the importer

Validate the complete `egi-importer[storage,sync]` 0.7.1 wheel in isolation.
Use the existing `archive` extra. Rebuild twice from the exact selected revision
and compare digests. Keep package metadata, wheel policy, builder, installer,
lock and CI inputs aligned in one change. Never combine overlapping distributions.

**Accept when** identical-version artifact substitution is refused, installed
module paths and bytes match the verified wheel and no sibling checkout is
imported by the runtime. Verify the installed storage and archive libraries
outside the source tree. Limit `importers.source_archive` checks to the
isolated source-adapter tests. Exercise synthetic ranges and the native
archive suite before adopting the pin. Verify the clean base install still
works. Rehearse return to the previous matched environment and policy.

Test the [importer boundary](unified-app-foundations.md#importer-boundary)
with the full extra installed and no producer running. In an isolated test
process, fail on attempted pipeline imports, CLI launches or job submissions
during startup, Map reads, existing Community archive flows and missing-input
handling. Keep editorial file parsing and authorized archive operations working.
Use disposable fixtures to verify that application roles cannot write
importer-owned products.

Update [archive guidance](../community/archive-storage.md) and Integration.

### F7 · Connect the configured storage reader

Compose the existing [tile reader](../../app/backend/api/map3d/tiles.py) with
the selected settings. Validate the original version manifest, active
metadata, receipt, exact prefix and origin ETags. Retain the GET precondition
on every object read. Probe a bounded range for each listed tile file.
Keep other assets local and scope caches to the application instance.

**Accept when** `test_map3d_storage` and `test_map3d_range_cache` cover the A6
matrix with an injected reader, including refusal of a writable profile,
mismatched receipt, changed origin and partial reads. Verify no origin call
from the local path, no credentials in responses and no silent fallback.
Document how to provision the original manifest and receipt in Setup.

### F8 · Verify the integrated candidate and rollback

Use the installed distribution on the final tree. Repeat the local and storage
journeys on the same release. Compare first, middle and last byte ranges for
every listed tile, cache enabled and disabled. Measure requests, bytes and cold
and warm timings. Confirm that the browser only contacts EGI for these files.
Rehearse return to the matching complete local version in a separate process.

**Accept when** A1–A7 pass together, with actual authorized origin evidence,
[Quick, Complete and Integration](checks.md) reports and the browser comparison.
Recheck the installed package and native archive behavior on the final pins.
Run the journey with the producer offline and its credentials absent.
Report prerequisite failures separately. Redact evidence before sharing.
Review the complete diff, update the operating guides and present the set
for human acceptance.

## Implementation evidence

30 December 2026 · **Ready for local review, with the shared storage upgrade open.**
The tested app revision is `683bd7b` on `ms/unified-app`. The reference is
`c5b45af`. The [setup command](setup.md#complete-canonical-map) starts the
complete local Map. Keep the existing archive dependency on 0.6.0 until the
exact 0.7.1 source is available to CI. The real storage trial used the full
candidate in isolation. No distribution or provider revision was published.

### Reproduction and isolation

- **F1, F2, F4.** Poetry 2.5.4, Python 3.12 and 3.13, Node 24.
  A main-only install without the wheel reproduced all 31 versions. A second
  install preserved the lock. The expected missing-path warning went away
  once the verified extra was staged. The installed package, assets and worker
  help passed outside source imports. Use the [version contract](version.md)
  when testing a packaged web server. The ordinary CI worker build lacks
  `app/_release.json`. The separate installed web trial used an isolated export
  with the matching development identity, including the candidate's dirty flag.
- **F3, F7.** Startup and HTTP tests exercised rejected parameters, lost
  permissions, missing layers after a successful run, incomplete bridge
  pairs, wrong receipt or scope, changed object, partial read, process restart,
  independent caches and release of owned clients. Synthetic tests covered
  full reads, stale validators and failed origin responses. The real CLI
  exited before opening a listener when the scheduled rail root was missing
  or the shared 0.6.0 environment explicitly requested storage.
- **F6.** The full 0.7.1 wheel built twice with identical bytes from
  `50a610b8b6eb340312e484df9526554f59d63503`. SHA-256 was
  `4556ce3d60ef21d609187bb7069e2c153168d88c62872365f882cf5a23f84195`.
  Installed module inventory, origin, source and wheel bytes matched.
  A modified artifact failed verification. All 18 native archive tests passed,
  including guarded Community reads, revocation and restore. The installed
  libraries worked with no running importer dependency. The source commit
  could not be resolved on GitHub. Adoption still requires CI access to
  that exact source and one coordinated policy, metadata and lock update.
- **F8.** Quick passed 329 checks, Complete 333 and Integration 333 on
  the committed 0.6.0 configuration. Integration reported 730 cases with no
  skips. The database and Reviewer checks passed after selecting the pinned
  Reviewer build tools. Complete included 45 Map, 83 general browser, two
  offline and two PDF passes. The retained inventory case is separate from
  the complete canonical Rome run. The checks ran locally. CI itself,
  delivery and independent review remain separate.

The committed lock has SHA-256
`1432328be4133ed9ae9454c3be997f08104b339a5f71611ddb015c674e739a99`.
The isolated candidate used
`cb66e42172206e584ce563e554eabaee2b8deaddc6eabd22c35189dfdcb3b7b3`.
The latter is local evidence only.

### Map comparison · F5 and F8

Use two isolated source checkouts and new loopback processes on free ports.
Give them the same private environment file with absolute paths. Start the
reference in canonical mode and require completeness on the candidate. Keep
the importer offline and exclude producer credentials. For native reproduction,
use the [selected providers](integration.md) and disposable fixtures from
[the directory suite](../../tests/test_directory_native.py) and
[the ANNCSU suite](../../tests/test_geocoder_anncsu_native.py). These checks
do not need a running preview. Never restore fixtures into an existing database.

1. With the same two read-only logins compare service IDs, place and placement,
   categories, selected detail and territory via `/api/public`. Use a street
   suggestion's own snapshot and street ID for `address` and `map-point`.
   Both revisions agreed on the disposable fixture, including the catalogued
   suffix. A stale snapshot returned 409. Swapping the reader roles or omitting
   catalogue activation prevented complete startup. The login roles had no
   table write privileges on the checked source, governance or address schemas.
2. Repeat on the authorized Rome data. All 594 published services, the 11
   categories, territory, selected detail and the pinned address and map
   point agreed across launches. A zoom 16 viewport from (12.46, 41.88) to
   (12.53, 41.92) returned 792 transport features with all three sources
   available and 411 cycleway features.
3. Use a fresh Chromium context, Italian, 1100 × 770, reduced motion. Open
   `/map?vista=3d&lang=it` twice, then inspect Ponte Sant’Angelo at
   (12.46665, 41.9016), zoom 17.1 and pitch 52°. Verify buildings, street
   detail, names, bridge and attribution. Toggle transport and cycleways,
   then open the 2D view. Check category filtering, save one favorite, reopen
   it on the map and return to the list. The `mangiare` filter returned
   62 services.
   The canonical contribution link still opened `/contribuisci` with HTTP 200.
   Multi-site association and return behavior also ran in the synthetic
   [Map journey](../map-environment-checks.md).
4. Repeat with the isolated full candidate, first local, then storage. Restart
   using the original 0.6.0 environment and complete local release for rollback.
   The 2D, 3D and layer screenshots matched byte for byte across these
   three runs. Browser PMTiles requests stayed on the EGI origin. The 2D
   renderer used its existing public OpenStreetMap tile service.

The following single observations are in seconds. Readiness measures process
launch to the first successful health response on two launches. Usability
measures navigation to a loaded 3D renderer, service count and visible markers
on first and repeat navigation in one context. Concurrent verification work
and OS caches affect the samples. They establish functional availability only.

| App and source | First start | Restart | First Map | Repeat Map |
| --- | ---: | ---: | ---: | ---: |
| Reference · 0.6.0 local | 5.821 | 7.301 | 4.749 | 4.844 |
| Branch · 0.6.0 local | 6.707 | 8.164 | 4.650 | 5.327 |
| Candidate · 0.7.1 local | 7.676 | 7.556 | 5.781 | 5.747 |
| Candidate · 0.7.1 storage | 10.251 | 10.535 | 5.584 | 4.472 |
| Rollback · 0.6.0 local | 6.359 | — | 5.108 | 5.356 |

### Pinned storage trial

The 3D release was `20261201T011256Z`. The layer version prefixes were
`bffd56617ca8` for transit, `02d379f44651` for scheduled rail,
`53ff1e1c706c` for OSM rail and `6ce93d776976` for cycleways. All 543
local file sizes and SHA-256 digests matched. The installed storage test used
a separate root with the original manifest, active metadata, 536 non-tile
assets and no PMTiles. It used the authorized read-only profile through an
in-memory resolver. Production configuration uses the provider's private
profile loader. The trial allowed only conditional byte ranges on the seven
receipt keys. No credential, bucket locator or reader DSN belongs in reports.

Each start probed seven 127-byte headers (889 bytes). For each object take
127 bytes starting at offsets 0, floor(size / 2) and size − 127. Compare
against the corresponding local bytes, with a matching `If-Range`, HTTP 206,
exact content range and SHA-256 ETag. Check 404 for a stale version and 416
for a start at EOF. All 21 intervals matched on both passes at both budgets.

| Cache | Pass | Origin requests | Origin bytes | Seconds |
| --- | --- | ---: | ---: | ---: |
| Disabled | First | 21 | 2,667 | 3.177 |
| Disabled | Repeat | 21 | 2,667 | 3.256 |
| 16 MiB | First | 21 | 582,680 | 3.311 |
| 16 MiB | Repeat | 0 | 0 | 0.090 |

The cache fetches aligned blocks, explaining the larger first transfer.
The separate browser run, including startup, made 49 conditional
origin requests for 2,258,974 bytes. Full object responses and deliberate
origin faults were exercised only on synthetic data.

## Storage coordination

**Confirmed selection.** Use the full `egi-importer[storage,sync]` 0.7.1
candidate from the [approved revision](unified-app-foundations.md#storage-decision).
Retain 0.6.0 until the candidate can be built reproducibly, the exact source
is accessible to CI and all compatibility checks pass. If any condition fails,
keep the current pin, record the failure and continue the independent work.
A different provider requires a new decision.

[App #66](https://github.com/duck-spaghetti/egi-app/issues/66) has a distinct
candidate on `ms/risorse-s1` at `b35210b`. Its dedicated `egi-storage` wheel
excludes the importer pipelines. Keep its ownership and review separate. Use
its artifact substitution, provenance and rollback cases as references for F6.
Verify Poetry's installation metadata and the full package inventory against
the complete wheel. The dedicated wheel's digest and test result cannot
establish that evidence. Coordinate overlapping changes to the archive extra,
builder and CI before integrating either branch. No merge is implied.

[App #71](https://github.com/duck-spaghetti/egi-app/issues/71) owns delivery
across release changes. F7 wires the existing pinned reader to one launch.
F8 compares one pinned version using both sources. These checks do not prove
that a browser on an older version survives a live switch. Leave that behavior,
[shared rendering](https://github.com/duck-spaghetti/egi-app/issues/72) and
[failover](https://github.com/duck-spaghetti/egi-app/issues/73) with their
existing issues. Preserve their owners and prerequisites.

Before the real trial, identify the permitted read-only profile, pinned
release, receipt and matching local copy. Keep all private locators outside
the repository. Without that scope, continue local and synthetic work and
report A6 and the final comparison as outstanding.
