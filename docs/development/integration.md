> Owner: App development and operations. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Identified cross-repository Integration

Run `python scripts/check.py --profile integration --json` using the selected
app environment and native PostgreSQL18/PostGIS/Sqitch prerequisites. Complete
remains a separate required profile; neither one substitutes for the other.

`.checks/integration.json` identifies the comparison base, database provider and
Community native-schema revision. The runner verifies clean checkout identities
before importing native tests or executing provider commands. Manifest environment
variables can select another checkout at the same revision.

The app runs the owning database integration command, validates its source,
profile, stages and exit status and retains the report under `.local/integration/`.
The app owns the interpretation protocols and exercises their fixtures with the
worker and mock provider. CI installs the app wheel and loads the worker from a
separate directory. Integration uses the app-owned resource lifecycle for native
fixtures.

## Historical transport replay

The private pilot launcher starts [its own HTTP child](../../checks/pilot_http.py)
on the pre-bound loopback socket. Its transport readers use noon in Rome on
27 November 2026, a service day covered by the retained GTFS. Using the
runner's date can hide all buses and trams even while metro service remains.
The same calendar filters and zoom limits apply. A separate regression checks
that a schedule outside its validity still returns no features. Server deadlines,
ordinary previews and the deployed application keep their usual clocks.

## Applicability

The specification makes native, retained-pilot and sibling checks mandatory when
their contracts change or they are explicitly requested. The app manifest/base
and actual changed paths determine the selected domains. Uncommitted tracked
changes are included when checking a candidate.

- Canonical/Community native suites and the owning database checks are
  required for this integration. Missing selected prerequisites block the profile.
- The historical315-record live preview suite is named as unselected when its
  source/transport/cycleway APIs have not changed. Supplying `EGI_APP_BASE_URL`
  explicitly selects it; changing those contracts makes the URL mandatory. It is
  not run against an arbitrary current canonical demo or replaced by synthetic data.
- The private sibling importer byte-drift case is optional for unchanged transport
  payload fixtures/network contracts and remains named with its prerequisite reason.
  A changed transport contract requires the exact clean importer checkout pinned in
  `importer_fixture`; `EGI_IMPORTER_REPO` selects its location for both the orchestrator
  and actual byte-drift test. Its fixture is required instead of waiving it.
  Importer/source enforcement is outside this milestone's initial repository scope.
- Every other unexpected skip in a selected suite still blocks. No historical
  skip count, blanket test exception or permissive mock replaces native properties.

The shared Python observer accepts these explicit caller selections without
embedding app-domain policy in provider repositories. Existing provider callers
retain their original default behavior. Fixtures prove unselected live setup is
not imported, unknown selected skips block, and actual provider child errors,
source mismatches and exit/report disagreements propagate to the app boundary.

## Delivery and CI

Commit-msg, pre-push and CI invoke the same canonical title policy. Shared check,
configuration, workflow, native fixture/test and provider-orchestrator changes require Integration as well as Complete
before push. App profile results are retained at `.local/checks/<profile>.json`,
including failures captured by a hook; stdout and exit semantics remain unchanged.
The owning app command clears inherited `GIT_*` routing variables
before checking its explicit root, so hooks cannot redirect disposable test repositories
or the report source identity. CI uses identified checkout revisions and preserves reports/artifacts.
Required-check settings and controlled negative/positive remote evidence are recorded
in the workspace execution record. Native Save PDF remains separate acceptance;
CI does not manufacture a native-dialog result or authorize final merge/deployment.

The app workflow checks out the exact database provider and schema sources from the
manifest under ignored `.local/providers/` paths. It builds and verifies the
private wheel first. Poetry 2.5.4 checks the lock,
installs the base, compares the pip snapshot and installs the archive extra.
CI builds the app with setuptools 75.1.0 and wheel 0.43.0, checks installed
metadata, assets and worker help outside source imports, then runs npm ci.
For local reproduction, select a Reviewer interpreter with the same build
tools via `EGI_REVIEWER_PYTHON`. The main-only app environment does not
provide those tools. Chromium comes from the selected Playwright version.
PostgreSQL18/PostGIS and Sqitch run against disposable owned fixtures. Reports,
provider output, browser traces and PDFs are retained with the PR head identity.
These automatic checks need no API keys and do not dispatch paid model requests.

The hook-routing regression uses two real disposable Git repositories and verifies
that a fixture identity write affects only the checked fixture. A foreign repository
configuration must remain byte-identical when inherited GIT_DIR/GIT_WORK_TREE point
to it. Synthetic identities never configure the shared application repository.

## Rome ANNCSU composition

The catalogue milestone consumes the exact ANNCSU database worktree/revision in
`.checks/integration.json`; native tests and the provider's Integration command use
the same source. The transport fixture also follows the clean selected importer
revision. The legacy Reviewer still consumes its explicitly pinned accepted tool
checkout (`providers[].devtools`) without changing its code or weakening clean
source/source-revision checks. The current app and ANNCSU database consume the
user-approved descriptive-title policy; no inherited commit is rewritten.

`checks/address_catalogue.py --help` documents the separately invoked real-Rome
acceptance check. Supply exact clean provider revisions, an installed importer,
its selected Python, an app wheel and its separate installed target, the retained
prepared Rome package, and an evidence destination. It owns a socket-only database
and loopback HTTP child, loads the full package through the actual importer CLI,
checks restricted reader privileges and installed wheel bytes, then measures at
least 1000 complete HTTP responses with ten concurrent in-flight requests. It
retains source identities, build hash, data counts, corpus, cold observations,
warm-up conditions, category percentiles, errors, throughput and settings. The
retained native SQL comparison also measures JIT on/off outside the HTTP sample.
Run the performance check without other verification suites concurrently.

The check subsequently builds a separately attributed synthetic snapshot only in
that disposable cluster. It copies the real Rome data, hides one plain numeric
interior civic coordinate on each of 200 deterministic distinct streets, activates
the copy through the real catalogue function, and calls the installed API with
and without approximation. `holdouts.json` records estimates, refusal diagnoses,
anchor distances and errors against withheld source coordinates. It also verifies
that a failed activation leaves subsequent HTTP results unchanged. This measures
agreement with ANNCSU, not entrance ground truth, and does not change the 200 m
anchor-separation threshold. The original source catalogue is benchmarked first.

## Integrated Map field evidence

Integration selects the exact database provider for the Map SQL/HTTP consumer test
through `EGI_MAP_CONTRACT_DATABASE`. The existing `checks/map_native_contract.py`
creates its own disposable provider copy and pinned tools, builds the actual
field/source fixture, and calls the production HTTP assertions. No retained DSN is
required or adopted. A missing provider or failed native assertion cannot become a
successful skip. The historical Community native schema remains separate for its
compatibility tests; `catalogue_schema` selects the integrated catalogue/geography
suites.

The Community/Consulta interface and preparation navigation suites are additional
consumer acceptance checks, using `checks/interface.playwright.cjs` and
`checks/preparation-shell.playwright.cjs`. Their synthetic origins must be free;
preparation navigation's network guard follows the configured origin and rejects
external requests. They are distinct from the Complete browser project.
