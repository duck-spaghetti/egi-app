# Live local catalogue — M2a

The explicit local composition can enable `build(..., catalogue=True)` using the
existing B101 `LocalSessions` factory. Its default remains false so the available
M1 and geographic consumers continue to work independently. This is a local
read/transition provider; it does not install publication, readiness or restore
operations. The prepared runtime combines exact A and C providers separately;
no repository merge is implied by an isolated composition.

## Context and read transport

`GET /api/community/contesti` returns `context.v1`: authorized trial preparations,
published global/contributor contexts and separate `library_only_entries`.
Context keys are server-owned, not permissions. Explicit URL/header disagreement
or an invalid explicit key never falls back to Rome/public. Default Rome is only
the configured local default; a valid tab preference may choose another offered
context when the URL is not explicit.

`GET /api/community/catalogo`, `/{entry}`, `/tassonomia` and `/facet` use
`X-EGI-Local-Catalogue` plus `X-EGI-Catalogue-Snapshot`. Filters use the bounded
`X-EGI-Catalogue-Filters` object. Snapshot headers contain only identity/revision
fields, avoiding labels, capabilities, form tokens and non-ByteString UI text.
Every response starts RR before its first SQL query, verifies the existing global
B101 catalogue scope, then enforces the requested preparation ACL in the reader.
The request context intentionally has NULL preparation/item to avoid a foreign-key
key-share lock blocking a concurrent preparation mutation. Geographic mutations
retain their exact preparation/item binding and RC transaction.

Pages default to50/max200 and contain compact fields, counts and explicit coverage.
The current Map loads those compact pages with bounded concurrency, checking the
same snapshot on every page before committing a coherent summary model. It has no
5000-row ceiling and never fetches originals/history to populate the Map. Native
page coverage remains separate from the collected-page coverage. Details are lazy,
keyed by context/revision/language/entry and retryable after failure.

Trial rows use preparation-item UUIDs; published rows use canonical service UUIDs.
The adapter preserves access_scope/mode/row_schema_version rather than relabelling
old `private`/`provisional` exports. Registered site identity, not an arbitrary
first source place/address, groups live markers. Missing geometry remains null and
readable in the list. Trial IDs are excluded from public Favorites/intents. Current
opening filtering is unavailable until an appropriate summary provider exists.

Trial details use `catalogue_details` in the UI: allowlisted description, contacts,
prestations, conditions, costs and schedules. Nested evidence, source_refs, reviewer
notes and the retained original dossier are excluded. C owns the renderer and
reuses its display formatters. A's factual geography allowlist remains separate
from B's publication policy. Public rows and details come from real published
heads; live doubt cannot mutate a public snapshot.

## Transitions and navigation

`POST /api/community/contesti/transizione` is an intentional read requiring the
existing Origin/form token, while retaining read authority rather than demanding
an edit grant. A bounded body names the target and private preferences. The server
normalizes filters against the target vocabulary/capabilities and reports removed
filters with reasons. Search/reference/center/zoom remain out of URLs.

A random opaque receipt stores only bounded private transition metadata, scoped
to the verified session/instance epoch and target. The store is bounded128 with a
300-second TTL; it is not an editorial/version store. Expired, wrong-scope and
revoked receipts fail explicitly. A changed target vocabulary requires explicit
recalculation. A full navigation reads fresh data; a saved work version does not
turn a preference receipt into authority for publication or a new actor.

The Map controller owns selection, request/cache invalidation, full navigation and
clearing obsolete markers/details on failure. C consumes the one selector,
`result_counts`, removed-filter labels and UI actions. The transport maps server
`key:reload_context` to C's existing `{code,label}` presentation shape.

Each row/detail emits `actions[{key:open_community,available,href,label}]`. Trial
links name the exact owned item; published contributor contexts open the authorized
preparation without choosing an arbitrary item; global published opens the library.
The generic Map entry uses the selected descriptor's action and never reconstructs
`/community?servizio=<private item UUID>`. Same-tab navigation adds an opaque return
receipt; other browsing contexts retain the authorized destination without autosave.

Community uses `community_destinations.map` for its exact authorized return.
Unavailable destinations do not fall back to Rome. The existing dirty/save guard
also protects returning to `/map`; navigation between Community sections carries
context/receipt only while staying with the same preparation. A different explicit
preparation does not inherit the previous work's map authority.

## Failure and acceptance boundary

Stale reads return409 `catalogue_changed` on every secondary endpoint with a
reload action; absent/broken geographic providers are distinct from a missing
point. Errors do not become successful empty taxonomies/results. Header data status
also distinguishes live trial/published/metadata from the existing public reader.
No-store responses and existing local-session revocation apply throughout.

Evidence includes native B101/RR HTTP reads/transitions, missing-point and private-ID
isolation, all four409 paths, opaque receipt/expiry tests and a10001-row JavaScript
transport/grouping test. The complete Rome copy retains1785 source/canonical
identities, all originals and zero publications. Its SQL/HTTP identity proof is
separate from C's actual browser evidence and the whole-set review.

M1 archive/history gaps, P03 historical-provenance reconciliation, 10000 realistic
performance acceptance, 2D/3D checks, configured full checks and final M2a review
remain separately tracked. M2b stays stepwise and is not started by this provider.

The 17 December working composition passed six C browser paths on the full owned
Rome clone (1,785 distinct rows, 1,592 with a point, 193 without, 959 logical site
markers). A final RR read-only SQL comparison retained the same item hash and
zero published heads. These results belong to the recorded runtime manifest,
not automatically to later source changes. The Map remains a controlled local
preview. Fourteen native M1 consumer regressions also passed on the B112 plan.

The configured Quick run completed its executable suites but was blocked by the
missing worktree-local ESLint installation. The existing pinned C ESLint executable
ran against this worktree's own configuration and all JS/tests successfully;
this is separate evidence, not a passing configured Quick profile. No dependency
installation or Complete/Integration success is inferred.

Live contexts do not have a provider for the legacy preview's per-place transit
associations. Their transport composition explicitly disables that lookup and
shows an unavailable message on located service details. Live item/site UUIDs are
never sent to the public preview place reader. The independent transport map and
visitor reference-point search retain their existing providers. This does not
claim live per-site transit coverage; a dedicated provider would need its own
reviewed contract.

A subsequent configured Quick run passed in24.060s at product revisionfabaf65.
The worktree reuses C's existing ignored node_modules directory through a local
symlink, after verifying the declared and installed Playwright1.65.1 and
ESLint10.15.0 pins match B. No package was installed and no lockfile changed.
Complete/Integration and whole-set acceptance remain separate.

The local trial filter adapter maps CM occurrence codes through the vocabulary's
explicit original_codes/category links to concept keys, deduplicating repeated
occurrences before facet counting. It does not infer a new taxonomy from labels.
Favorites and named lists are available in trial through the same local UI/store,
with an additional context-specific namespace and a strict trial display validator.
Only an explicit save reads a safe lazy detail from the authorized local provider.
Copies retain their viewed item version and display fields, without coordinates,
original payloads, evidence dossiers, session tokens or action URLs. They are never
refreshed through public APIs or exported into the public offline shell. Stored
copies remain snapshots until the user removes/saves again. Public and legacy
preview storage behavior is preserved. Context changes isolate both list names and
memberships; an unavailable local lookup preserves the previous saved copy.


## Published per-site facts (B113 / DB116)

When the private DB116 reader is installed, published detail carries a safe
`site_context` using the same presentation grammar as private preparation sites.
The server removes its internal `published_site_specifics` envelope after projecting
common canonical display values and exact published binding overrides. Explicit
empty arrays clear inherited values. Map cards now identify a binding directly;
the controlled site selector remains part of Community editing.
No working body or current editorial geographic decision enters this projection.

Published filter facts carry released semantic codes and access tags per binding.
The client uses the same matching-site subset for filters, facets, markers and
with/without-point classification. Summary IDs remain logical service IDs; site
IDs and binding associations remain distinct. Current canonical opening remains
independent from the displayed weekly common/site schedule facts.

Tests include `tests/test_public_site_facts.py`, `tests/test_owned_sites.cjs` and
the DB-owned `test_published_sites_native.py` selected explicitly with this app
checkout. These checks do not claim browser transitions, capacity or M2b readiness.


## Explicit Map exits and trial opening summaries

Outgoing HTTP(S) links from Map ask before any new tab or receipt request.
Cancel keeps the current tab untouched. Accept opens a blank tab synchronously,
disconnects its opener, then prepares the existing Community return receipt and
navigates through a noreferrer anchor in that tab. A blocked popup performs no
receipt request; transport refusal closes the blank tab and leaves the original
filters/results intact. Internal map links, view switches and panels bypass this
exit confirmation. Community handoff no longer clears or navigates the original.

The trial schedule adapter consumes only already structured service/delivery CM
intervals and reuses the existing opening-status helper. Prose, ambiguous scope,
appointment-only schedules and unsupported/expired periods remain unknown.
Explicit site selection uses that binding's effective schedules, including empty
overrides. The detail clock refresh reads the rendered binding instead of replacing
it with compact summary-row hours. Published canonical opening is unchanged.


## B113 semantic transitions

The existing private X-EGI-Local-Catalogue and X-EGI-Catalogue-Snapshot headers can
identify the source of a transition. They are a required pair when supplied.
The server verifies source ACL/state and the exact source snapshot in the same RR
as the target vocabulary. A refused, hidden or stale source mints no receipt.
For same-context Community handoff, the already read target snapshot/vocabulary
are reused after the SQL snapshot check. The request body is unchanged.

Compatible filters map only through term identity, semantic code or explicit
original_codes, within one axis and the mapped need. Labels establish no identity.
Ambiguous, missing-source or incompatible values are removed with distinct reasons
for C's presentation. Legacy requests without source headers retain exact-code
compatibility. Missing canonical presentation codes use the term UUID on all axes;
CM access namespaces retain their explicit condition type, without text parsing.
Tests cover alias roundtrip, cross-need/label negatives and actual B101 HTTP source
snapshot/ACL/header-pair denials. Browser trial/public transitions remain separate.


Explicit offer selection (approved B116): private transition/handoff state accepts
`offersSelected`, at most 200 vocabulary codes. Positive codes are authoritative
for their need and must match the same binding as access criteria. An empty set
means no positive constraint; legacy `offersOff` still applies to needs without
positive selections. The one-offer case is intentionally distinct from All.
All/need removal/reset clear both representations for that need; checkbox removal
of the final offer can still express zero matches through legacy exclusions.
Mappings use the existing explicit aliases and report removed positive codes.
`tests/test_offer_selection.cjs` covers singleton conjunction, split-site refusal,
multiple choices, legacy compatibility and 2D/3D handoff; transition tests cover
positive code mapping and bounds. This does not claim completed browser acceptance.

Legacy public browsing retains the exclusion-era treatment of services whose
selected need has no declared offering: choosing a browse chip does not hide that
unknown legacy row. Explicit `offersSelected` remains strict for `trial` and
`published` local catalogue DTOs, including singleton choices and same-site
conjunctions. The compatibility branch does not synthesize offers or change the
private selection transport.


## Map association cards — EGI-268

The Map expands explicit reader binding IDs into separate in-memory result cards.
The card ID is distinct from parent_item_id, which remains the HTTP/editorial item
identity; source pagination and snapshot coverage still count logical source rows.
Each card retains one binding and its point, including null geometry. An existing
service without bindings stays one remote/unlocated card; no association is inferred.
Parent details are shared between bindings, with no detail read during expansion.
card_coverage reports card and source-row totals separately.


### Binding navigation — EGI-269

Map links use servizio=<parent item>&binding=<explicit binding ID>, retaining the
catalogue context. Both values are checked against readable loaded cards. Parent-only
links and old saved entries open a unique binding or the outer chooser; no first-site
fallback is allowed. View switches preserve the same pair. Missing bindings remain
unavailable. Favorites and collection memberships retain their parent UUID and existing
storage format; displaying a saved parent on the map expands its readable bindings.
The saved copy is not silently rewritten into a binding-specific storage record.


### One effective Map detail — EGI-270

The Map does not mount Community's site selector or editorial attribution panels.
Its selected binding feeds one normal set of detail sections, opening/contact actions
and directions from the reader's effective facts. Explicit empty overrides remain empty.
The parent description and sources stay available; editorial common/specific comparison
is still owned by Community. A binding card has no redundant single-site count.


### Association counts — EGI-271

Search, total results, facets and marker associations consume the same binding cards.
Each facet value counts a card once, even if its facts repeat the value. Counts retain
contextual facet behavior (other filters apply, its own selection is omitted). The
Tutte value counts every category-matching card once, including retained category-only
exception cards without typed offers, rather than summing overlapping offer buckets.
The status envelope preserves source_result_counts and logical loaded_coverage while
services_total reports derived Map cards. Site grouping still reports marker groups.


### Counted subcategory choices — EGI-273

Result-drawer subcategories, including Tutte, render one choice per row with an
aligned numeric count. Long labels wrap; bounded vertical scrolling keeps the
result list reachable on short/enlarged layouts. Categories show the same contextual
counts in the drawer and full filter panel. Both surfaces use the shared facet model;
new accessible count labels are translated in it/en/fr/ar/ca.


### Milestone verification — EGI-274 (18 December 2026)

Implemented on `ms/egi-map` from `17998ffee647c1af2e5934dcc31c66979fe8116a`,
with local commits only. Human acceptance is pending. No source/catalogue data,
Community editorial flows, HTTP contracts, dependencies or schema were changed.

The configured `complete` profile passed all 306 check entries (including 493
Python cases, 83 general browser cases, two offline cases and two PDF cases).
After the final review fixes, schedule and binding-filter regressions, ESLint
and `git diff --check` also passed. Two independent whole-branch reviews
(Standards and Spec) have no remaining concrete findings on the final code.
The task-specific Chromium acceptance suite passed nine cases against the owned
Map server: 2D/3D binding identity, effective details, exact sharing round trips,
legacy parent chooser, missing binding refusal, late-response isolation,
vertical/keyboard layouts, 200% text and Arabic, and the live Rome inventory.

The read-only Rome check found 1,785 source rows: 1,688 explicit binding cards
and 97 retained zero-binding cards, giving 1,785 Map results. The live catalogue
contains no multi-binding parent; the two-bindings/one-parent case is covered by
controlled browser and loader fixtures. Antelao retains its declared organization
and 18:00–19:30 hours; Riari retains its missing organization/hours. Those source
omissions were not repaired by this presentation change. The report action remains
available without submitting a report.

Reproduce the additional acceptance suite with the existing Playwright dependency:
`node_modules/.bin/playwright test --config checks/binding-map.playwright.cjs`.
It requires the explicitly owned local server (default `127.0.0.1:55130`, override
`EGI_MAP_ACCEPTANCE_URL`) and the retained Rome catalogue; it starts no server and
performs no data writes. Its JSON report and screenshots are local ignored artifacts
under `.local/binding-map/`.

Performance was measured against an unchanged export of the starting commit with
`node --experimental-vm-modules checks/binding-performance.cjs <base-export>`:
30 warmed samples per scenario, Node v26.13.1 on Apple M4 / macOS arm64.
The fixtures and operations are equal between revisions; the second scenario
intentionally doubles the candidate's displayed cards.

| Scenario / CPU operation | Base median / p95 ms | Candidate median / p95 ms |
| --- | ---: | ---: |
| Rome-shaped 1,785 rows/cards: adaptation | 2.51 / 5.82 | 6.03 / 9.04 |
| Rome-shaped: filtering and fixture DOM refresh | 31.59 / 34.71 | 34.53 / 36.64 |
| Rome-shaped: effective detail sections | 0.106 / 0.159 | 0.305 / 0.379 |
| 1,000 parents, two sites: adaptation | 3.20 / 3.46 | 6.82 / 7.32 |
| Two sites: filtering (1,000 vs 2,000 cards) | 21.98 / 22.76 | 40.18 / 44.22 |
| Two sites: effective detail sections | 0.100 / 0.152 | 0.320 / 0.400 |

These isolate CPU paths using fixture HTTP and a strict DOM fixture. They exclude
real network, browser layout, map/GPU rendering and chooser mounting. The additional
projection has a measurable cost; the two-site filtering increase also includes
rendering twice as many result cards. This is not a full browser latency benchmark.

The configured cross-repository `integration` profile remains **blocked**, not
passed: its retained-preview contract preflight requires explicit
`EGI_APP_BASE_URL` for the older integrated cohort selected by its existing
manifest baseline. The new Rome browser suite does not replace that contract
check. The manifest, acceptance criteria and separate Rome dev server were
preserved. Full cross-repository acceptance therefore remains outstanding.


## Map refinements A01 — EGI-276

The full card-options menu retains all usable effective contacts and their declared
purposes; compact shortcuts still choose one preferred channel. Sharing and saved
list/bookmark actions reuse their existing controllers. Missing opening/provider/
distance summaries are hidden, including periodic clock updates; detailed sections
retain their missing-data explanations. The Community detail shortcut is replaced
by an inactive claim-management placeholder. Territory and full credits remain in
the general menu; native basemap attribution remains visible on the Map.


## Map refinements A02 — EGI-277

Prestation choices are compact wrapping pills with visible label - count text.
Tutte stays first, followed by contextual count descending and localized label ties.
This replaces the earlier full-width vertical-row presentation. Child labels inherit
the button contrast; selected taxonomy colors choose black/white text by luminance.
Category count badges stay inside their pills, and Beni essenziali reuses the
vestiti/coperte icon without changing taxonomy data.

## Map refinements A04–A05 — EGI-279 / EGI-280

“Affina la ricerca” follows the prestation choices and starts closed. Typed
recipient, cost, operating-hours and available category-specific choices use OR
within one group and AND across groups on one binding card. Unknowns enter an
active constraint only through that group's explicit option; known nonmatches do
not become unknown. Source narrative is never classified by the browser.

The optional `refinement` object is supplied by the private Map stream (migration
122), with exact binding overrides, including empty arrays. An older projection
without those facts offers no unsupported extra choices. Canonical published weekly
and calendar facts are distinct from source intervals and contact hours. Chosen
dates/times use service-local civil time, not the browser timezone; ambiguous or
incomplete schedules remain unknown. Reset extra filters preserves text/category.

Same-catalogue transition receipts validate and retain bounded refinement values.
A different catalogue explicitly removes these context-specific extras and reports
the removal rather than treating equal recipient labels as equal concepts.

The category/filter header can be hidden independently of the search input.
Compact category/prestation chips and active extra chips stay removable; the count
and reopen action stay visible. A floating back-to-top button appears after one
list viewport and scrolls that container, respecting reduced motion and retaining
filters/selection. It returns keyboard focus to the list heading. Header height is
bounded to preserve result space on short screens.

Verification combines the real migration-122 PostgreSQL reader, B101 cookie/CSRF,
Map projection job and ordinary HTTP identity comparison, with actual Map browser
composition for same-binding negative matches, reset/collapse/chips, full contacts,
responsive/RTL/enlarged layouts and long-list scrolling. No native migration or
report is sent to the retained Rome clone. Desktop checks do not establish
physical-phone performance or touch acceptance.

The A review corrections retain separate contact labels/purposes/owners/scopes even
when destinations and provenance coincide, reject non-dialable prose, and apply the
same effective-site action projection to lazy options as to the open card. Canonical
refinement preserves operational closures, schedule eligibility/completeness and
unknown outcomes for conflicting schedules, calendar effects or advisory/uninterpreted
calendar changes. These outcomes have dedicated adversarial regressions.

A CPU-only comparison on Apple M4 / Node 26.13.1 (30 samples, same typed fixtures,
base b551782) measured search/facet/list-markup refresh median/p95 34.75/37.11 ms
before and 40.20/41.32 ms after for 1,785 cards; 39.51/40.80 → 46.35/49.07 ms for
2,000 binding cards. Adaptation medians were 6.00 → 5.90 ms and 6.54 → 6.71 ms;
detail-section medians stayed near 0.3 ms. This includes the new refinement choices,
excludes real DOM layout, network and GPU, and is not physical-phone acceptance.
The owned real PostgreSQL-to-HTTP refinement fixture returned four logical rows in
5,399 UTF-8 bytes with exact populated/empty binding facts and distinct contact purposes.

## Map refinements B01 — EGI-281

The general menu changes between complete MapLibre and lightweight Leaflet inside
the existing document. Card options also open that same general menu, with a return
to the underlying exact binding sheet. The shared discovery state, catalogue snapshot,
query/filters, drawer and card DOM remain owned by the page. A renderer session owns
one engine, serializes explicit changes, rejects disposed asynchronous loads, and
releases the departing engine before mounting its replacement.

Camera transfer retains geographic center and useful scale: the 512-pixel GL world
and 256-pixel Leaflet world differ by one zoom level. Leaflet permits quarter-level
zoom and upscales its existing maximum native tiles by one level where needed.
Leaflet is north-up and flat; return to GL restores its previous bearing/pitch.
Engine-specific map previews/layers are disposed and rebound; animated GL bus and
walking controllers are recreated. Static service and transport reads stay shared.
Leaflet's residual container classes/tabindex are explicitly cleaned on disposal.

Direct lightweight entry requests no MapLibre/PMTiles vendor assets. GL startup
failure leaves the catalogue usable and exposes an explicit lightweight recovery
button. A failed later GL load retains the current engine; no performance threshold
forces a mode change. No dependency or basemap provider is added.

## Map refinements B02 — EGI-282

One pill-style launcher below the brand opens camera commands in a lower-right
quarter circle. Commands are zoom in/out, rotate left/right, north and binary tilt.
The shared camera owner binds/unbinds the current engine; native GL camera controls
and the separate renderer/2D–3D shortcut are removed. Leaflet exposes zoom only.

North changes bearing only. Tilt changes pitch only between zero and the fixed
55-degree ON view; opening another card preserves the chosen perspective. A bearing
compass appears away from north, including with the fan closed, and disappears at
north. It uses no orientation sensor. Keyboard Escape closes the fan and returns
focus to its launcher. Existing reduced-motion preference controls camera animation.

Real MapLibre browser tests verify independent camera values, no duplicated controls,
focus and non-overlapping in-viewport targets at629px,320px with200%text and390px RTL.
The narrow enlarged layout was visually inspected. Existing renderer round-trip,
startup recovery and direct-lightweight resource checks also pass with these controls.

## Map refinements B03 — EGI-283

The location button acquires one device fix when none is known, with pending and
failure states. Later clicks recenter on that fix without acquiring again, closing
the card or replacing a manually chosen distance reference. A first fix supplies
the reference only if none is chosen. Explicit new acquisitions still cancel on a
newer reference intent; denied/outside/disposed callbacks cannot invent a location.

Filled/outline state is computed from projection into the actual map viewport:
within16CSSpixels of center is filled, farther away is outline. Camera movement,
zoom, bearing and pitch are observed; no degree-based distance proxy is used.
Device position remains ephemeral shared page state across renderer switches.
A blue device dot and an outlined reference dot distinguish separate points; an
identical initial device/reference point has one dot. No tracking/history is added.

Real Leaflet/MapLibre tests use synthetic positions only. They verify pending,
manual-reference preservation,10px/30px camera offsets, recenter without another
fix and renderer round trips. Focused module tests cover inclusive16px, denied and
coarse fallback, bounds, stale callbacks, cancellation and marker distinctions.
