# Milestone 1 · Local implementation record

[Approved specification and acceptance criteria](unified-app-foundations.md#acceptance-and-evidence)
· EGI App · `ms/unified-app` · base `c5b45af`

**Outcome.** One local command starts a complete, verified canonical Map from
either local files or a read-only storage origin. Existing preview and minimal
launches still work. The database redesign and Community migration are separate
work. The end-to-end check stays with the app.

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
