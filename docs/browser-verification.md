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
synthetic app at fixed loopback origin 4341, refuses an existing listener there,
and creates a fresh context per test. It does not reuse the desktop browser's
profile or existing 4328/4335 previews. `checks/fixture_app.py` composes the real app
factory and substitutes a synthetic canonical reader; Community renders the actual
templates/modules with an explicit synthetic moderator session and intercepted
fixture responses. No mock auth/fixture route is mounted by the production entrypoint.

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

See [owned preview lifecycle](preview-lifecycle.md) and the separate
[native print acceptance](native-print-acceptance.md) procedure.

## Overlapping Leaflet places

The browser project includes two synthetic services with distinct place IDs and
identical coordinates. Real drawer controls focus the map at individual-pin zoom;
a pointer click opens the fan, and a second pointer click selects the explicitly
named second service. The test checks the fan is removed, the correct title and
service ID are shown, and the detail sheet remains open after rendering settles.
It uses the actual Leaflet map and production marker/fan modules, with public API
fixture replies and external network requests blocked. No live Rome data is needed.

Failure sensitivity was checked by intercepting only the fan JS response in an
isolated browser run and removing the selection click's `stopPropagation` call.
The sheet lost `shown` and the test failed. The unmodified code passes. The injected
response and temporary test changes were not retained in the product or suite.

## Startup credits and current service scroll contract

The credits journey uses Playwright's controlled clock to advance the shell's
five-second startup timer after the catalogue is ready. This avoids racing that
timer against the default five-second assertion timeout. Initial attribution must
be visible, then hidden, while both the info action and menu still expose credits.

The short mobile journey follows the current contract in `map-bottom-sheet.md`:
title and quick actions scroll with content; the section navigation sticks to the
scroll area's top. It checks actual scroll distance, clipped header/actions, pinned
navigation geometry, and restoration of title, taxonomy, actions and summary on
return to the top at 320, 390 and 675px. The former `compact` class assertion
predated the integrated `a71cc00` / `adeca05` behavior and is no longer applicable.

Browser-correction regressions cover location expansion and five-result layout at
320×568,390×844,470×662; standalone versus list/site return behavior; conservative
visual grouping across distinct canonical IDs; and transport headings for metro,
rail, tram and bus. Actual canonical4348 checks complement the synthetic browser
fixtures; they do not establish entrance accuracy or current transport operation.

## Initial card refinements — EGI-237–244 (visual acceptance rejected)

The r0.2 follow-up adds actual browser assertions for two-stop/organizer summaries,
shared red-M/orange-A badges, the two removed advice paragraphs, glass navigation,
flush five-row menus (including wrapped labels at 320/390/470 px), and first-click
Close while suggestions are open. The fan regression adds a separately located
nearby target: only the two overlapping targets enter the labelled fan, the selected
service remains open, its sibling becomes inert, and the unrelated target stays
visible. Closure restores the hidden sibling. Focus can exit from a full service
drawer and through Escape without changing the engine or losing the search state.
Node regressions cover diagonal circle gaps, caption clearance/pagination geometry,
nested preview cameras, cancellation/disposal, 2D return and detached async summaries.

Actual retained 4348 inspection at 470×663 checked Casa Africa's nearby stops, hidden
missing organizer, glass row, metro focus exit and a 350 m walking route. Both exits
restored the preceding inclined view; walking retained the reference and query.
ANNCSU showed five flush rows with 0 px inter-row margins and 293.5 px total menu
height, using body scrolling when the viewport cannot show the full list and actions.

Against f2884bc, 1000 warmed Node iterations measured 600-target membership mean
0.0047→0.0150ms (p95 0.0068→0.0155ms), and the original unlabeled vs caption-reserving
layout 0.0009→0.0203ms (p95 0.0025→0.0467ms). 100 warmed Python projections of 594
synthetic services measured 5.079→5.198ms mean (p95 13.453→13.508ms). These are local
CPU measurements, excluding database/HTTP, actual DOM layout and GPU/blur cost;
they establish no new device performance threshold. Raw measurements are retained
locally under `.local/map-card-refinements/`.

A read-only comparison on the same 594-service public snapshot verified all existing
card fields identical to the base after removing only the approved additive
`organizers` field. No current service has a published organizer link. The catalogue,
source coordinates, opening/verification values and database/importer code are unchanged.

Final product commit 13d3dee: Complete 209 passed in  116.546s (all 53 browser tests),
composed Integration 210 passed in  205.558s; both 0 failed/blocked/skipped. Independent
Standards and Spec reviews, including the final dismissal delta, have 0 unresolved
findings. Subsequent changes only record this evidence in documentation.


## Earlier corrections after user visual review (r0.3)

The correction baseline is 1317cb1. Regressions now require the original opaque sheet
and footer, transparent control overlays above the opaque card, vertically aligned summary cells, at most
two distinct transport modes with no line/walk metadata, and the 500 m hierarchy.
The location-panel test uses a controlled browser clock to check stable size during
replacement, inert obsolete choices and shrink after two quiet seconds. Existing
320/390/470 px cases verify both manual buttons remain in the viewport. The site
chooser fixture requires offering, opening and access text. All four transport
modes require three vertically separated departures and first-wheel expansion.
A real-time unit regression keeps delay text inside its arrival rather than splitting
it into another list item.

Actual retained 4348 inspection at 675×662 checked S. Rocco all'Augusteo: opaque full
sheet and lower surface, no map-control overlap, and compact BUS
Ripetta/Ara Pacis / METRO Spagna rows. ANNCSU inspection measured the action row
at y 583.8–630.7 inside the viewport, with results ending at 573.8 and no overlap.


The r0.3 clarification removed the interim fade entirely: the whole card
remains opaque, while the top navigation row and bottom toolbar container are
transparent overlays. The scroll surface extends to the card edges, with measured
padding at the initial/end positions so controls do not make text unreachable.
The inner toolbar retains its own original surface. This supersedes the earlier
restoration-only/fade interpretation, which the user did not accept.

CPU measurements against 1317cb1 (100 warmups, 1,000 iterations): ranking 28 grouped
stops mean 0.0590→0.0958ms, p95 0.0650→0.1035ms; rendering 8 directions with 3 departures
mean 0.0103→0.0140ms, p95 0.0098→0.0150ms. Measurements exclude HTTP/DB, actual DOM
layout and GPU; no new performance threshold is asserted. Raw reports remain under
`.local/map-review-corrections/`.


Correction product commit c1721f9: Complete 209 passed in  119.09s (all 54 browser
tests); composed Integration 210 passed in 206.942s. Both 0 failed/blocked/skipped.
Independent Standards and Spec reviews have 0 unresolved findings after stale
completion and manual-tab-offset corrections. The final documentation-only commit
records these results; user visual acceptance remains pending.

## List and sheet review corrections (r0.4)

The nine new annotations against a8ad7b8 supersede the earlier top/footer treatment
and centred departure rows. The top navigation is solid paper. The footer container
is solid in reduced mode (covering anchors) and transparent in expanded mode, while
the inner toolbar stays unchanged. Transport headings stay centred; departure cards
and individual arrival rows align to the reading edge, preserving separate live and
scheduled lists. Nearby-stop summaries use the shared mode-only chips, retaining
the two-mode cap without route codes or walking estimates.

The site chooser reuses normal service-list rows, title typography and favorites,
retaining access uncertainty. Its shared address is below the main title and its
count sits beside the identity block. Browser checks cover320/675/1024px, return
from a selected service, and actual flex layout rather than font assertions alone.
The Leaflet fan regression also checks ordinary30px symbols within transparent44px
click targets, with no added outer disk/shadow. Existing caption, selection and
unrelated-marker checks remain in force.

Checks and visual inspection for this correction are recorded separately under
`.local/map-list-refinements/`; prior r0.3 results above are historical.

Actual 4348 inspection at 675×662 checked Community Center IV Novembre: shared
title/address/count heading, ordinary list rows with Fraunces titles and retained
access facts, readable mode-only summary chips, solid top navigation while scrolled,
and opaque reduced versus transparent expanded footer. A missing category stripe
in map-derived site rows was corrected by resolving the embedded category color.

The actual site-chooser module on the same two public cards was measured against
a8ad7b8 (100 warmups and 1,000 iterations): mean 0.0960→0.1258ms,
p95 0.1683→0.1408ms. Output increased from 1,518 to 2,280 characters as the shared
row includes more detail. These are Node/HTML timings with a lightweight DOM
fixture; they exclude browser layout, HTTP/DB and GPU, and assert no new threshold.


Final r0.4 correction state after a8ad7b8: Complete 209 passed in 120.484s
(all 54 browser tests); composed Integration 210 passed in 209.079s. Both have
zero failed/blocked/skipped checks. Integration covers the pinned provider path;
the browser/offline/PDF evidence comes from Complete. Independent Standards and
Spec reviews report zero findings. User visual acceptance remains pending; no merge.


## Compact transport standard (r0.6)

User-approved correction after27bd3f3: mode-only map symbols at every zoom; separate
mode and line boxes for all modes; all lines visible through three, otherwise an
expandable complete count. Rail/tram/bus line boxes are white with colored borders
and text; Metro retains filled line colors. Current unverified rail palette values
use train green in both chips and paths. Complete line groups arrive in one bulk
request; source/calendar/ranking and the two-mode service-header cap remain.

New browser regressions use twelve lines in Italian470px and Arabic320px layouts.
They verify Enter/Space expansion/collapse, every line retained, no service detail
navigation or extra detail HTTP call on expansion, no nested buttons, and no row
horizontal overflow. Existing four-mode transport-sheet tests now assert zero map
line-chip elements. Python covers a shared hub whose route has a nearer different
stop: all active hub memberships remain, inactive/unrelated routes stay out, and
legacy nearest-route rows do not change. Internal complete stop calls are stripped
from public summary/detail/origin responses.

Actual4348 inspection checked CasaAfrica with14 bus lines: compact total,
keyboard-accessible complete expansion, separate Metro/Bus boxes, and zero map
line chips after opening the service in3D. Health and ANNCSU readers are ready.
The code snapshot is retained in .local/transport-standard/review-r06-final;
independent Standards and Spec reviews both have zero unresolved findings after
correcting membership completeness and reusing the shared mode order.

Final Complete:210 passed,0 failed/blocked/skipped,122.040s, including all56 browser
journeys. This records the actual changed product state before its local commit;
adding this evidence paragraph does not change product inputs. User visual acceptance
remains pending. Delivery is local only: no push, PR update or merge.

Measured spatial-scan+summary against27bd3f3 on the real Roma network for6December,
point12.5/41.9,20 warmups and100 calls: mean0.228→0.727ms, p95 0.263→0.769ms.
This adds complete memberships and excludes HTTP/DB/layout/GPU. Real4348 bulk data
for580 located places measured780,191 bytes; reconstructed legacy shape without
the additive mode_groups field is306,563 bytes (not a second live baseline server).
Five warm local HTTP requests after one warmup: mean384.51ms, maximum531.46ms.
These measurements establish the increased cost of complete data; no new performance
threshold or improvement claim is made. Reports live in .local/transport-standard/.

Composed Integration on that same product state: 211 passed,0 failed/blocked/skipped, 206.949s. The retained-provider and isolated PostgreSQL path passed; browser/offline/PDF evidence remains the Complete result above. The authoritative integration report was copied from .local/ci-integration.json before other checks could replace it.


## Readable transport cards and legend (r0.8)

The approved local correction after116cc64 combines native checkbox controls beside
mode-only legend badges, shared SVG mode icons, and a metro/rail-only service-header
summary. Latest annotations restore original readable line sizes and use expanded
icon+name badges outside map overlays (Metro word alone), without zoom/detail prose.
Public stop codes sit below the centered stop title. Each live arrival has an inline
green dot; scheduled arrivals keep equal text size and all values without a heading.
The mixed metro/rail interchange regression preserves both eligible modes before a
farther duplicate. Surface options remain in full access views; empty summary copy
is accurate in all five locales.

Complete on the final product files:210 passed,0 failed/blocked/skipped,128.701s,
including all58 browser journeys, offline and generated-PDF checks. New/updated
browser checks cover four mode headings, public-code placement, named native mode
checkboxes and actual viewport mode requests, no legend routes/counts/zoom prose,
original label size and44px touch targets at320px, mixed interchanges, and2 live plus
3 scheduled arrivals with per-row dots/equal16px type. Existing58 include the
Italian/Arabic twelve-line disclosures and preserved selection/preview journeys.
Independent Standards0 and Spec0 unresolved; snapshots/hashes retained under
.local/transport-standard/r08/review. The final evidence-only documentation append
is self-checked and changes no product inputs. User visual acceptance is pending.

Backend/provider/check configuration files are byte-unchanged from116cc64. The prior
composed Integration211passed/206.949s remains evidence for that unchanged isolated
PostgreSQL/provider path; Integration was not rerun for these frontend-only fixes.
No database/importer/API/schema/dependency change was introduced.

Measured actual renderers vs116cc64,100 warmups and1000 iterations: four modes and
18 lines, mean0.0187→0.0176ms,p95 0.0260→0.0211ms;2live+3scheduled arrivals,
mean0.0027→0.0027ms,p95 0.0035→0.0030ms. HTML sizes2929→4892 and887→1035 chars
include vector icons/expanded names and per-arrival markup. These are HTML-only
Node timings, excluding DOM/layout/GPU/HTTP, with no improvement claim or threshold.
Delivery is local4348/localcommit only; no push, PR update or merge.


## Useful transport scrolling (r0.9)

Reduced transport cards ignore automatic wheel/swipe expansion when no content
remains below the current position. Header/body geometry is checked on the actual
expansion decision with one-pixel tolerance and negative-overscroll clamping. Manual
handle/keyboard/drag sizing and other sheet variants retain their prior behavior.
A browser regression uses an empty-departure card that fits, verifies no wheel
expansion and working explicit expansion, then opens a long alert and verifies that
wheel expansion becomes available. The four existing mode-heading/long-card checks
remain. Unit regressions cover touch content shrinking or growing between start and
threshold; isolated old/fixed module probes reproduce both stale-gate failures and
their corrections. No new observer, timer or request was added.

Complete on the final product files: 210 passed,0 failed/blocked/skipped,129.932s, including all59 browser journeys, offline and generated-PDF checks.
Independent Standards0/Spec0 unresolved; reviewed file hashes match. Evidence:
.local/transport-standard/r09/, final review-final snapshot. This final evidence-only
append is self-checked. Backend/provider/config are unchanged fromc4a5885; prior
Integration evidence for that path is reused, not rerun for this frontend correction.

Actual handlers measured againstc4a5885 in a lightweight DOM fixture, short-card
wheel plus explicit Home reset,100 warmups/1000iterations: mean5.054→2.369us,
p95 7.584→2.375us. This excludes real layout/native input/GPU/HTTP and is not an
end-user performance claim. Local commit/4348 only, no push/PR update/merge; Linear
reporting explicitly authorized. User visual acceptance remains pending.

### Compact service results and missing metadata — r0.10

Verified 7 December2026 against local base6f113d6. Complete passed210 checks,
zero failed/blocked/skipped,130.850s; all62 browser journeys passed with no skips,
unexpected results or retries. Report: `.local/transport-standard/r010/complete-final.json`.
The focused320px Arabic/675px Italian/1024px English result journeys render and
capture actually visible rows, verify containment, left/start alignment, side metadata,
unknown-status omission and absence of an empty hours section/anchor. Full bus access
remains present. Existing scroll journeys now explicitly supply known weekly hours,
rather than depend on the previously rendered empty calendar. Known/unknown/closed
refreshes are verified through the actual service module. Legend checks cover all
four Metro colors/codes, existing checkboxes and readable touch targets.

Independent final Standards and Spec reviews have zero unresolved findings. Two
initial Spec findings (seven unknown canonical days, missing origin departure text)
were corrected before final checks. The captured review target is in
`.local/transport-standard/r010/review-final`; final evidence-only documentation was
self-checked afterwards. In-app4348 inspection confirmed the real594-service list:
compact A Buon Diritto/A Casa di Ornella rows, metro/rail metadata only, unknown
opening status absent. This developer verification does not imply user visual acceptance.

Actual bulk-summary HTML renderer microbenchmark, same four-mode synthetic fixture,
200 warmups and2000 batches of594: base mean10.594ms/p9513.646ms, current
mean2.224ms/p952.710ms; per-row HTML5117→1429bytes. This measures string rendering,
not browser layout, network, GPU or end-user latency. Report:
`.local/transport-standard/r010/renderer-performance.json`.

No backend/provider/dependency/schema change. Composed Integration was not rerun;
prior211-pass evidence still applies to unchanged provider inputs. Local commit and
owned4348 update only; no push, PR update or merge.

### Mode icons, category browsing and compact row actions — r0.11/r0.12

Verified 8 December2026 against local base cba4108. The final combined working
state passes Complete:210 checks,0 failed/blocked/skipped,138.124s, including all67
browser journeys without skips, unexpected results or retries. Report:
`.local/transport-standard/r012/complete-final.json`. Coverage includes horizontal
multi-category browsing at320px Arabic/675px Italian/1024px English, shared full-filter
state, independent query preservation, Esplora reset, full/inverted category colors,
under-address metro/rail metadata, omission of duplicate intervals/source boilerplate,
and the shared compact add/quick-favorite/options capsule without Share. Saved-copy
menus and independent collection membership remain available outside the public
catalogue. The retained-copy keyboard regression fails before the focus correction
and passes afterwards for addition and removal, after the library has rerendered.

Independent final Standards and Spec reviews have0 unresolved findings against
`.local/transport-standard/r012/review-focus-final`; all25 captured file hashes match.
Initial retained-copy lookup, library refresh and asynchronous focus findings were
resolved before final checks. This evidence-only append is self-checked. In-app4348
inspection confirmed the real594-service list and filtered22 Dormire rows: complete
category fills, white/color excluded choices, metadata beneath the address, compact
toolbar and usable contact/directions menu with Escape dismissal. Developer inspection
does not imply user visual acceptance.

Transport overlays use only compact mode icons, without physical signs, entrance-sign
requests or decorative stems. Existing tests verify stable/grouped markers, source
coordinates, routes/departure selection and the independent live-vehicle scene owner.
Actual GL transport reload-loop measurements vs cba4108, controlled fake map/DOM,
10 reloads per run,3 warmup and15 measured processes: mean1.443→0.956ms,
median1.323→0.829ms. Search.update on594 synthetic services/7 needs, controlled DOM
and descriptor fixture,100 warmups/500 alternating category updates: mean0.518→0.592ms,
p950.999→1.313ms; category HTML1328→2827bytes. These measure module/renderer work,
exclude layout/GPU/network and make no end-user speed or search improvement claim.
Reports: `.local/transport-standard/r011/transport-performance.json` and
`.local/transport-standard/r012/search-performance.json`. Row options render lazily
through the shared renderer instead of creating full contact menus for every result.

No backend/provider/dependency/schema change. Composed Integration was not rerun;
prior211-pass evidence applies to unchanged provider inputs. Local commit and owned
4348 update only; Linear reporting authorized. No push, PR update or merge.

### Subcategory browsing, modal options and multi-service symbols — r0.13

Verified 8 December2026 against local base5ad361c. Complete passes210 checks,
0 failed/blocked/skipped,142.859s, including all72 browser journeys without skips,
unexpected results or retries. Report: `.local/transport-standard/r013/complete-final.json`.
The final canonical-module check preserves the preferred phone assertion in the
header and verifies the lazy modal trigger, replacing the obsolete inline-menu
expectation. No product files changed after the final captured reviews.

New browser coverage verifies shared subordinate offer filters, Tutte/All reset,
union selection, retained refinements after multi-category browsing and synchronization
with full Filtri at320px Arabic/675px Italian/1024px English. Existing unclassified
services remain visible under the established exclusion semantics. A failing focus
assertion exposed duplicate reconciliation keys; stable chip IDs corrected it before
the final checks. Further coverage verifies vertical centering, native modal containment,
keyboard trapping/return, retained-copy contacts and independent saved memberships,
and the fixed multi-service icon/frame/total under a single matching category. Shared
pin tests cover multiple categories, same-category siblings and one filtered sibling;
existing 2D/3D/fan/grouping/selection journeys remain passing.

Independent final Standards and Spec reviews have0 unresolved findings against the
24-file `.local/transport-standard/r013/review-docs-final` snapshot; hashes match the
working product/tests/guides. This evidence-only append is self-checked. Actual675×662
in-app4348 inspection confirmed62 Mangiare results and34 after meal-on-site selection,
the subordinate row, vertical actions and modal with service identity/contacts/close.
In-app directions close the modal and enter reference-point selection. The neutral
multi-service icon/frame and total counts are visible. User visual acceptance remains
pending; this is developer verification.

Actual module measurements vs5ad361c use594 synthetic services/7 needs/3 offers each
with a controlled DOM/descriptor fixture: search.update,100 warmups/500 updates,
mean0.499→0.608ms,p951.119→1.334ms; subordinate HTML adds610bytes in this fixture.
Pin generation,100 warmups/1000 batches of594, mean0.261→0.167ms,p950.282→0.182ms.
These exclude browser layout, GPU and network and make no end-user speed claim.
Report: `.local/transport-standard/r013/performance.json`. Options remain rendered
on demand; no new per-service requests or data acquisition were introduced.

No backend/provider/dependency/schema change. Composed Integration was not rerun;
prior211-pass evidence applies to unchanged provider inputs. Local commit and owned
4348 update only; authorized Linear reporting. No push, PR update or merge.

### Approved colorful marker and concise service blocks — r0.14

Verified 8 December2026 against fd8fc69. Complete passes210 checks,
0 failed/blocked/skipped,142.705s, including all72 browser journeys without skips,
unexpected results or retries. Report: `.local/transport-standard/r014/complete-final.json`.
Eight focused browser journeys also pass: full-block stripe geometry at320px Arabic,
675px Italian and1024px English; compact M/train symbols, bold stop names and absent
visible summary heading; chooser access-tag omission; unchanged full details and
shared marker count/filter behavior. Canonical and source opening tests retain
today/tomorrow, timezone/DST, expiry and full-fact checks with weekday-only labels.

Independent Spec0/Standards0 unresolved against the12-file
`.local/transport-standard/r014/review` snapshot; hashes match the final product,
tests and guides. This evidence-only append is self-checked. Actual4348 inspection
of Centro Sociale Vincenziano confirms the approved charcoal shared roof/base and
red/yellow/blue counters, ordinary highlight/shadow, rainbow frame and dynamic count2.
Its chooser has a stripe extending below the compact transit metadata, no compact
access-condition tags, weekday/time without numeric date, M/train icon, bold stop
names and no visible Fermate vicine heading. Full service facts remain available.
Developer verification does not imply user visual acceptance.

Actual shared summary renderer vsfd8fc69, controlled DOM fixture,2 modes/3 lines,
100 warmups/1000 batches of594: mean2.436→2.345ms,p952.532→2.413ms;
summary HTML1560→1474bytes. Opening-boundary evaluation,100 warmups/5000 calls:
mean5.519→5.333µs,p955.917→5.667µs. These exclude layout/GPU/network and make no
end-user latency claim. Report: `.local/transport-standard/r014/performance.json`.

No backend/provider/dependency/schema change. Composed Integration was not rerun;
prior211-pass evidence applies to unchanged provider inputs. Local commit/owned4348
and authorized Linear reporting only; no push, PR update or merge.


## Shared-address places and compact interactions — r0.15 (8 December 2026)

Base3d92fd129d4becfe973eeae85883816fdafd9f94, ms/anncsu-canonical-integration;
local-only, owned4348, no push/PR update/merge. Final Complete passed **210 checks**,
0 failed/blocked/skipped, **146.679 s**, including **74 browser journeys**
(0 unexpected/flaky/skipped), offline and generated-PDF stages. Report retained
at `.local/transport-standard/r015/complete-reviewed.json`. Independent Spec and
Standards review of the same captured final13 files returned0 unresolved findings;
this evidence-only append was self-checked. Product snapshot stayed unchanged.

New regression evidence covers one marker/4services at a shared address across
provider names/IDs; address-title/no duplicate line; count beside title; one common
transport summary and no chooser-row copies; centered wrapped train lines; actual
modal contact destinations; red closed/bright green open dots; vertical wheel/touch
expansion, horizontal gestures and no empty-list expansion. Existing narrow/RTL,
filter, saved/detail and distinct-address fan journeys passed. Unit tests retain
civic/municipality/protected/remote boundaries, ambiguous five-digit civic segments,
numeric streets, original service data, complete-sibling category symbols and
filter stability. Current owned4348 Mazzini and Piazza dei Cinquecento each showed
one group of4 services; Mazzini screenshot retained outside Git. User visual
acceptance remains pending. No new native Integration run for frontend-only changes;
unchanged provider evidence remains historical211-pass evidence.

Controlled actual createSites reset+groups measurement on the same594 retained
public cards,100 warmups/1000 samples: base mean1.083619 ms/p951.169000 ms;
current mean1.298553 ms/p951.398875 ms. Visual groups418→366, Mazzini2→4,
Cinquecento1→4, original IDs unchanged. This measures a broader grouping contract,
not DOM/layout/network/GPU or user latency. Raw reports/scripts remain under
`.local/transport-standard/r015/`.


## Clean result rows and reset action — r0.16 (9 December 2026)

Base1fb65bdcae8cf44f55881c575f84ace55f2d57b7. Main results and place chooser
rows omit action capsules, preserving single-service card and dedicated saved-library
actions. Browse subcategories are never struck. Reset floats above compact/half
results, moves beside count in full results, localizes five languages, follows the
existing reset/source policy, hides when inactive and restores handle focus.

Complete passed210 checks,0 failed/blocked/skipped,148.741s, including75 browser
journeys and the offline/PDF stages (`.local/transport-standard/r016/complete-final.json`).
The first run's offline stage still targeted the removed row save button; both
journeys now save through the internal card and passed. After the narrow2px overlap
was found in review, final reset geometry/focus was rerun on320px Arabic and981px
Italian:2passed,1.6s. The final CSS offset and parameterized geometry test are covered
by that focused rerun; other Complete inputs remain unchanged. Final lint/diff checks
passed. Independent Spec/Standards review of15 captured files:0 unresolved;
this evidence-only append was self-checked. No fresh native Integration run for
frontend-only changes; prior211-pass provider evidence remains historical.

Actual4348 confirmed clean place/results rows, internal toolbar and no-strike chips;
reset restored62→594 results and disappeared. Screenshot retained outsideGit at
`scratch/prototypes/transport-badge-standard/clean-results-reset-4348.jpg` under the
workspace's `.scratch/` directory. User visual acceptance remains pending.

Controlled real result renderer on594 retained public cards,20warmups/100samples:
base mean77.376703ms/p95109.874125ms, current mean65.447363ms/p9599.801666ms;
markup732464→554264bytes. Minimal DOM fixture excludes favorites-store/network,
layout/GPU; this is a row-rendering measurement, not end-user latency or a reset-path
performance claim. Raw script/results under `.local/transport-standard/r016/`.


## Translucent map reset — r0.17 (9 December 2026)

Base1576c9c2b71aff921258a3353a48ad76687d406e. Full-height results no longer
contain an inline reset. Compact/half drawer reset reuses the map control surface
(background alpha0.76, element/text opacity1), retaining the44px target and existing
reset/filter/localization/focus behavior. Full results and other sheets hide it.

Complete passed210 checks,0 failed/blocked/skipped,149.953s, including76 browser
journeys and offline/PDF stages (`.local/transport-standard/r017/complete.json`).
The320px Arabic/981px Italian reset regressions verify alpha/opacity, full-height
absence, reduction/restoration and reset focus. Final lint/diff checks passed.
Independent Spec/Standards review of the same4 captured files returned0 unresolved;
this evidence-only append was self-checked. No fresh native Integration run for
frontend-only template/CSS changes; prior provider211-pass evidence remains historical.

Actual4348 confirmedrgba(251,249,243,0.76),opacity1, zero visible full-height resets
and one restored floating reset after reduction. Screenshot retained outsideGit at
workspace `.scratch/prototypes/transport-badge-standard/translucent-reset-4348.jpg`.
Same Jinja source reset markup count2→1; template25195→25027bytes. This is a surface
size measurement, with no rendering/network/layout latency claim. Raw receipt in
`.local/transport-standard/r017/surface-measurement.json`. User visual acceptance
pending; local-only/no push, PR update or merge.
