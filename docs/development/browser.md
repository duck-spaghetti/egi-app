> Owner: App development and operations. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Browser, offline and print verification

The approved session 2 source base locally integrates saved-list `0566d60` and
Community `3fe17e2` into `ms/development-checks`. Their original branches/previews
are preserved. This is local integration for verification, not acceptance/merge
of either feature into `dev`.

## Reproduce

Activate the app Python environment using the existing runtime/dev/Community
lockfiles, then install the approved locked development tools:

```sh
npm ci
npx playwright install chromium
python scripts/check.py --profile complete --json
```

The current lock selects Playwright Test 1.65.1 and ESLint 10.15.0. PDF inspection
requires the existing `pdfinfo`/`pdftotext` tools (Poppler); missing selected tools
block their stage. Do not install a new PDF library to bypass a prerequisite.
The wrapper selects the current Python for the fixture server; this environment
must provide the existing app dependencies. No provider key or live database is used.

For targeted diagnosis use `python checks/browser.py`, `checks/offline.py` or
`checks/pdf.py`. These are the same required Complete stages. Playwright owns a
synthetic app at loopback origin 4341 by default (`EGI_BROWSER_PORT` selects an
explicit task-owned port, e.g. 55131 for lane C), refuses an existing listener there,
and creates a fresh context per test. It does not reuse the desktop browser's
profile or existing 4328/4335 previews. `checks/fixture_app.py` composes the real app
factory and substitutes a synthetic canonical reader; Community renders the actual
templates/modules with an explicit synthetic moderator session and intercepted
fixture responses. No mock auth/fixture route is mounted by the production entrypoint.

Transport journeys use `localLayersFixture(page)` to ask this isolated fixture's
page dependency for `local_layers=True` through a test-only request header. The
copy is per request: both Jinja disabled controls and the client bootstrap reflect
the same capability. No provider router is mounted and the default fixture stays
disabled. Replacing only the JavaScript flag in HTML is insufficient and must not
be used to bypass disabled server controls.

## Observed boundary

The browser journeys observe menu → empty library → visible exit/focus, result and
detail bookmarks, two independent memberships, one-membership removal, map → lists
→ complete catalog (two distinct services: the unsaved one is excluded in collection
mode and visibly restored on exit), truthful storage/network failures and Community card/field
edits → selective snapshot rendering. They assert controls/content, not an emitted
event alone. A hidden return control makes its visibility assertion fail. The catalog restoration
assertion also rejects an equivalent retained-filter view that conceals the unsaved row. Original
observed focus and stale-membership failures are retained in session evidence.
The fixes preserve the visible menu opener across sheet transitions and rerender
the saved panel after a committed picker change.

Community preserves multiple source names, separate confirmed roles, original
category label and confirmed EGI category across both views and the snapshot page.
An unsent sibling marker is absent from moderation. Fixture transport establishes
the browser/client boundary; actual immutable snapshot/ACL/undo/concurrency claims
still require the native owning checks in milestone Integration.

`strictEnvironment` in the existing Node loader requires declared nodes and rejects
unsupported selectors. The saved-panel integration fixture uses it and demonstrates
missing-node failure plus an explicitly optional absent node. Older focused unit
fakes remain legacy unit-only evidence; they do not establish visible browser paths.
Native-only contribution/moderation suites use `_native.py` names so the existing
discovery selects them for Integration before importing setup; assertions are retained.

Offline coverage opens the actual cached fallback with networking disabled, reads
saved cards, creates/reopens a local collection, and checks that map/API/private
routes are absent from the cache. A failed allowlist fetch prevents a successful
save. The full map, physical mobile and installed PWA remain unverified targets.

PDF tests use actual selected-list presentation/print CSS, generate Chromium A4
artifacts in Italian and Arabic, inspect Unicode, exact source/copy dates, selected
content and pagination, and reject missing/wrong-content files. RTL extraction may
return the date components in visual order; expected day/month/year are retained.
Generated artifacts are independent of native Print/Save dialog acceptance.

Results/traces/screenshots/PDFs live under `.local/browser/`, separated by stage;
the workspace execution record retains source-matched evidence outside temporary
test output. The current eight-card sample spans nine A4 pages in both languages;
page breaks can split source sections. Readability is observed for these fixtures,
not a claim of complete translation or all-print-layout acceptance.

## Representative visual comparison

`node checks/compare_reference.mjs http://127.0.0.1:4317/` captures the retained
prototype at 1440×1000 and 390×844 in a disposable context with the same source,
two organization names, original category wording and uncertain hours. It never
edits the reference files or its normal browser profile. The prototype server is
an explicit prerequisite, not a hidden Complete dependency. CI uses repository
fixtures; the early developer comparison remains separately recorded evidence.

Observed comparison: cream/red palette, serif headings, sidebar, source/card columns
and inline card editing are shared. The integrated editor adds source attestation,
private preparation/card selection, individual roles/resolutions, save state and
selective submission. The prototype has a combined organization field and a simpler
category selection. At 390px the integrated layout stacks source and card vertically;
the extra governance controls make it substantially longer. Moderation includes
the canonical comparison/decision form beyond the editable card. These are visible
differences for final product review, not a declaration of visual equality.

See [owned preview lifecycle](../preview-lifecycle.md) and the separate
[native print acceptance](../native-print-acceptance.md) procedure.

### Preparation shell handoff

The additional C-owned suite is `checks/preparation-shell.playwright.cjs` and
`tests/browser/preparation-shell.spec.cjs`. Use the existing application Python and
Playwright module paths through EGI_CHECK_PYTHON / EGI_PLAYWRIGHT_MODULE, as for the
interface suite. The server owns127.0.0.1:55134 and refuses listener reuse. Its report
and screenshots live under `.local/egi_lane_c/preparation-shell/`.

The fixture reads pinned B template/static bytes without Git integration and uses
only synthetic read-only descriptors. It tests library/detail/archive navigation,
200% text, denied preferences, rejected leaving, failed asynchronous save callbacks
and the private approved-navigation event. Exact producer revisions and any later
integrated-emitter evidence belong in the lane execution record. It mounts no
private database or data mutation route.

The native counterpart uses `checks/preparation-navigation-native.playwright.cjs`
and `tests/browser/preparation-navigation-native.spec.cjs`. Its owned runner is
recorded in the workspace lane-C execution directory; do not launch the config
against an existing database or supply ordinary PostgreSQL defaults. The fixture
requires the exact C export root, database `egi_lane_c_navigation`, resource socket
prefix and port55135 before connecting. HTTP is bound only to127.0.0.1:55136.

This test consumes an exact B application export and selected B SQL, uses production
sessions/editor/writer, and pins C's committed template/CSS/navigation module.
Success saves a real synthetic draft before navigation. Cancellation sends no
mutation; the failure case deliberately omits the token, exercising the real403
boundary without saving the new input. The runner verifies the retained successful
draft and unchanged published heads after the browser tests. Owned resources use
the existing selected acquisition/teardown helper; no other resource is adopted.
Exact revisions and reports are in the lane execution record. This is a targeted
native integration test, not a claim that the full configured Integration profile,
Map catalogue contexts or Publication have passed.

### Real Rome Map acceptance

`checks/catalogue-real.playwright.cjs` attaches only to an explicitly identified
owned loopback preview in the agreed B/C port range. It starts no server or database. Both
EGI_CATALOGUE_REAL_URL (the /map URL) and EGI_CATALOGUE_REAL_PROOF (SQL evidence JSON)
are mandatory; there is no synthetic fallback. Without them the suite refuses to
run. Syntax/lint alone is not evidence that these real tests passed.

The proof records `data_kind:restored_rome`, the verified dump SHA256, trial and
published context keys, `counts.services_total/services_with_point/services_without_point`,
`row_ids_sha256` (SHA256 of sorted distinct entry IDs joined with LF), point/no-point
sample UUIDs, `published_services_total` and the before `published_fingerprint`.
Populate these from the identified owned SQL target, never from a mocked UI label.
The full inventory must remain1785 distinct real cards. The owning runner must
re-read the publication fingerprint after browser tests; attaching the before value
is not proof that publication stayed unchanged. Record producer revisions and any
unmounted originals separately in the lane evidence.

The prepared suite checks complete list identity against SQL, scoped point counts,
point/no-point detail and authorized Community handoff, trial/published return, and
320px/200% text. It permits only the agreed local origin and the existing OSM tile
transport; geocoding providers are not called. A single measured ready time is not
p95 or full D08 acceptance. The real-data suite records screenshots and counts, without authentication traces.
At preparation time the real B P04/P05 transport and the
owned1785 target are still prerequisites; report an actual successful run separately.

Transport heading checks hold the synthetic departure response until the initial station heading has been measured, then verify the same geometry after departure rendering. Read the title and public stop-code rectangles in one DOM task: the departure update replaces the code node, so separate bounding-box reads can sample a detached node. Both phases require visible dimensions, code below the title and centring within the unchanged2px tolerance.
