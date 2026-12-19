# Map refinements — binding cards, discovery and rendering

Owner: App Map. This guide describes the approved EGI-276–291 continuation on
`ms/egi-map`; implementation/acceptance state remains on the owning Linear tickets.
Milestone A is locally verified and in human review. B is locally verified and in human review; C is in progress.
No remote Git delivery or retained-target migration is authorized by this guide.

The preceding approved association-card scope remains in [local catalogue](../live-catalogue.md).
Each explicit service-at-location has its own card and count, with an explicit
no-binding card exception. Map selection and shared links retain the exact binding;
common/specific facts and explicit empty overrides remain distinct.

Documentation navigation follows the accepted EGI-DOCS-1 reorganization at app
`e849f8c3d3ab3f1ec0cc67c4dfd7522fc6947d83`: Map owns discovery/cards/lifecycle,
rendering owns engine/marker interaction, and database owns persistent SQL contracts.
The task branch preserves its product commits without integrating that documentation
branch automatically. The provider refinement contract is owned by
`duck-spaghetti/egi-db`, `docs/contracts/map-refinement-facts.md`; its local code
checkpoint is 76b694c. This consumer guide does not redefine SQL permissions.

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

Desktop exposes a bottom camera row beside Filters:
2D/3D, a horizontal left/right rotation pill, then the graphical compass. Mobile
hides explicit zoom/rotation controls and keeps touch gestures, 2D/3D and north.
Compass, perspective and Filter pills have the same 48px dimensions in both layouts.
The shared camera owner binds/unbinds the current engine; 2D/3D changes MapLibre
pitch, never renderer. Zoom uses mouse-wheel/touch gestures in both engines; renderer selection is in the menu.

North changes bearing only. Tilt changes pitch only between zero and the fixed
55-degree ON view. The compass uses map bearing, never device orientation. At north
it remains visible for 300ms, fades for 180ms, then hides. Reduced motion omits the
fade; renewed rotation cancels pending removal. Timers/listeners dispose with the owner.
Camera controls have independent keyboard targets, translated labels and focus return.

## Map refinements B03 — EGI-283

The location button acquires a device fix only when no position has been chosen.
GPS, map selection and address selection update one active position, shown as one
blue dot and used as both distance origin and recenter target. Later navigation
clicks recenter without acquiring again or closing the card. Explicit GPS acquisition
replaces the chosen point; newer manual intent cancels pending acquisition. Denied,
outside, disposed or late callbacks cannot invent or overwrite a position.

Filled/outline state is computed from projection into the actual map viewport:
within 16 CSS pixels of center is filled, farther away is outline. Camera movement,
zoom, bearing and pitch are observed; no degree-based distance proxy is used.
The latest selected position is shared across renderer switches and restored from
tab/territory sessionStorage after reload. No tracking/history is added.

Real Leaflet/MapLibre tests use synthetic positions only. They verify manual
selection as the recenter target without GPS, one blue marker, reload restoration,
subsequent explicit GPS acquisition and renderer round trips. Focused module tests
cover inclusive 16 px, denied/coarse fallback, bounds, stale callbacks and cancellation.

## Map refinements B04 — EGI-284

Both engines use deterministic screen-footprint grouping at every zoom, including
coincident points at their maximum zoom. Only actual circular target-footprint
overlap merges markers: 44px for a site, the actual count-symbol diameter for an
aggregate (up to 48px). The 48px neighbour grid is a search bound, not a proximity
clustering threshold. Nearby targets with no overlap remain separate. Site/card identities
and authoritative coordinates stay intact; only a group's display anchor averages
its members. Input order does not alter membership, and camera/resize changes
reconcile stable surviving nodes using the current projection.

Count symbols represent distinct readable cards, including already-readable
same-site siblings outside current filters. Multiple observation anchors do not
count a card twice. Activating a geographic cluster of distinct site markers zooms
in by two levels around its display anchor, capped at the engine maximum, without
opening a group sheet. Only a single site containing several services opens the
existing service chooser with each card's site/address and outside-filter state.
A single multiservice site always keeps its special icon and count badge, even
when its services share one category. Its sheet has no frame-group button. Selecting
a member highlights its containing group. No cluster cutoff or automatic marker displacement is used. At the maximum engine
zoom, or earlier when public maximum-zoom projections conservatively prove the
whole group stays overlapped, activation fans its exact site markers out in display
space with connecting legs. Coincident coordinates need no projection forecast.
Uncertain or separable groups keep the normal zoom action. Original coordinates, binding
identities and single-site chooser semantics remain unchanged. Escape, map movement
or an outside click collapses the fan; Escape returns focus to the cluster. The unused Leaflet markercluster
runtime imports were removed; no package/dependency was added.

Tests exercise reversed input order, rotation,2,000 coincident cards, exact binding
choices and source-coordinate invariance. Real Leaflet/MapLibre browser cases cover
coincident and close different sites at maximum zoom, three-card counts, selection
highlight, optional framing and exact binding in shared links. The selected desktop
MapLibre view was visually inspected. These are display/interaction checks, not a
new geographic identity or phone-performance acceptance.


## Map refinements B05 — EGI-285

The integrated synthetic browser journey rotates/flattens the Map, acquires one
controlled device fix, filters a crowded three-card group, chooses the exact Via Y
binding, then changes engine four times. It retains document identity, the selected
binding's hours, query/category/count, device dot and restored GL bearing. Separate
cases cover direct lightweight assets, startup recovery, narrow/enlarged/RTL controls
geometry and all coincident/nearby cards at maximum zoom. GL source initialization
errors and context loss expose explicit lightweight recovery, with disposed guards.

A comparison against B's base 8d967b2 on Apple M4 / Node 26.13.1 uses unchanged production
renderer modules with strict mock DOM,100 camera move-end events and identical points.
At 600 mostly offscreen points, marker count stays 3 and median/p95 CPU is 0.032/0.256 ms
before versus 0.045/0.218 ms after. At 2,000 dense viewport points, counts change 2,000 → 20
and CPU 14.07/27.25 → 7.08/8.82 ms. Neither run reformats service descriptions on pan.
These are CPU/layout-seam measurements, excluding real DOM/GPU/network/phone behavior.

Actual desktop Chromium on two isolated loopback synthetic shells, identical 3 cards,
retained map assets and reduced motion measured 8 alternating engine changes and 10
card-options opens. Median light→complete:561 → 392 ms; complete→light:519 → 1,728 ms;
options popup 31.85 → 31.61 ms (p95 38.79 → 45.34 ms). The lightweight transition is slower
in this probe; no overall performance improvement or phone acceptance is claimed.
The DOM-ready metric includes click/polling overhead, not first painted GPU frame;
small samples and concurrent verification limit its generality. No new threshold
or automatic switch policy is introduced. Temporary comparison servers are stopped.

A first comparison launcher incorrectly reused local-session initialization and
invalidated the owned Map HTTP session. It was stopped, 55130 was restarted with its
existing composition, and the final comparison used no database/session provider.
No report, source/catalogue record or schema was changed on the retained clone.

Whole-milestone independent Standards and Spec reviews of the captured B state
found no remaining actionable issues after asynchronous GL recovery was corrected.
Configured Complete passed all JavaScript/lint/browser 83 / offline 2 / PDF 2 checks;
its Python fixture had one startup failure. A separate unchanged-input Python rerun
passed 641 tests (157 explicit optional skips). The original Complete result remains
failed; the subsequent Python result is separate evidence.
The historical Integration manifest remains blocked by its missing pinned sibling,
as recorded for A; the owned Map task suite and native A provider checks are separate
evidence. Human acceptance and physical-phone checks remain open on the tickets.

## Map refinements C02 — EGI-287

The Map reads compact field associations for the exact viewed item/version/binding
through `/api/community/catalogo/{item}/fonti`, using the existing authenticated RR
catalogue snapshot. The database owns this contract in `docs/contracts/map-field-evidence.md`
(migration 123); the app does not reconstruct source associations from display text.

Each source identity receives one card-local number, reused beside the fields it
supports. Row-specific references attach to their actual retained occurrences;
collection-level references attach to their heading. A source-field summary remains
available when no inline anchor exists. An explicit site override cannot inherit a
common citation. Source numbers are not observation counts or catalogue row numbers.

Opening a number loads one bounded quotation. Multiple retained passages for that
field/source are selectable within the same popup. It identifies the source, date,
readable page/character locator, original HTTP(S) link and assertion, interpretation
or alternative kind. Unavailable fragments, stale snapshots and revoked permissions
are explicit. No local artifact paths, raw assertion dossier or fabricated copy link
is exposed. The selected card remains behind the popup; Escape/close returns focus.

Evidence reads have local failure handling: they do not clear the catalogue or choose
another card. Selection/language changes and disposal abort old reads and remove the
popup. The source protocol is optional on older compositions: absence yields an
unavailable-source note, with no dummy reference. The retained Rome schema is not
modified by this work. For the user-authorized follow-up preview alignment, a
separate owned copy of that catalogue installs existing migrations 122–124; exact
source/catalogue/editorial fingerprints match before and after deployment. The
updated Map backend uses this copy while the original Rome database and 55128
preview remain unchanged. Actual HTTP reads return field references and quoted
fragments from this real copied catalogue, without synthetic source injection.

Actual owned PostgreSQL → B101 → HTTP checks pass for exact quoted content, private
and published separation, stale/foreign/invalid targets, unknown reference, missing
cookie and unchanged revision/publication/report counts. Browser fixtures pass shared
source numbers across fields, lazy fragments, alternatives, 403/409 handling, focus
return and late old-card responses. Italian 629 px and Arabic 320 px / 200% text
views were visually inspected; the narrow title/close layout was corrected.

Quick passed 311 checks and failed two old test scopes missing the real Lifecycle
interface. Both fixtures were corrected and their focused reruns passed, alongside
service detail, trial presentation, live catalogue and lint checks. The original
Quick result is retained; whole-milestone Complete/review remains C06 work.

## Contextual moderation transport (C04)

Migration 124 is optional and is never installed by the app. `/segnalazioni/campi-mappa`
reads exact current item/version/binding targets; `/segnalazioni/contestuali` submits
one bounded intent to the existing private queue. Missing provider returns 503 rather
than splitting a report through the legacy single-field writer. B101, Origin/token
and the existing read/edit/moderate capabilities remain authoritative.

The queue and management page read both original 114/119 reports and grouped reports.
Each grouped entry shows its retained displayed value, proposal, optional safe source
link/text and sanitized server snapshot. Its independent outcome is an append-only
moderation act; accepting a proposal does not apply or publish it or close its report.
Entry histories load five initial acts, with bounded pagination. The grouped detail
has a 4 MiB application byte cap for 32 entries and bounded recent/overall history;
legacy responses keep their original bound.

Entry decisions retain the same frozen request/key after uncertain failures, and
check receipt identity before confirming success. Conflicting state requires reload.
No automatic resubmission or reviewer invocation occurs. Actual owned PostgreSQL →
B101 → HTTP checks pass submission/retry, exact targets, independent outcomes,
escaping, one queue row, legacy compatibility, stale CAS, revoked session and unchanged
revision/publication counts. A browser check passes frozen retry and sibling isolation.

## In-map proposal popup (C05)

The report action opens a native modal over the exact readable card. It lists
server-offered present/missing fields, labels common/site/card scope, and retains
visible field text independently from the server's sanitized structured snapshot.
Users select up to 32 entries with a problem explanation and/or correction, optionally
source URL/text, then review the entire proposal before explicit submission.

Opening, editing, reviewing and cancelling never submit. Dirty close asks before
loss; uncertain submission retains the exact payload and request key, disables editing
and offers manual retry. A confirmed receipt must match preparation/item/viewed
version/binding and entry count. Stale/foreign targets retain the proposal but stop
new submission. Context changes invalidate the old draft without moving it to a new
card. Missing provider/permission is explicit; no anonymous or alternate writer is
inferred for public/read-only compositions. Existing legacy direct forms remain
compatible. No report is sent to the reviewer agent.

The action is a button so the Map's outbound-link guard cannot intercept it. Five
existing UI languages have popup translations. Browser cases pass cancellation without
sending, dirty-close refusal, two-field review, identical uncertain retry, truthful
receipt and a stale target retaining the visible proposal/card. Whole-set native
browser composition and final checks/review follow in C06.

## Milestone C integrated acceptance and review (C06)

The owned native composition runs the production Map shell, B101 sessions, field
reader, report writer, queue and moderation handlers against disposable PostgreSQL18.
Its browser journey opens the selected binding's retained source quotation, reviews
corrections to description/provider, submits once, observes one queue row, then records
accepted/rejected outcomes independently. The report stays open. Native before/after
checks prove unchanged canonical revisions, publications and private work versions.
The server/cluster are released after the check; no retained Rome report or migration
is created.

Two independent review axes found source-archive resolution crossing the item boundary,
popup disposal skipping cleanup, reports reading another card's retained DOM, published
field-code omissions and common citations surviving site aliases/overrides. Corrections
resolve explicit source identities only within the item's retained sources, normalize
actual writer codes before applying overrides and check published component visibility.
Report values are rendered from their own selected card; close/dispose share cancellation
and unload cleanup. Focused native/browser regressions cover these cases.

On Apple M4 / PostgreSQL18 Unix socket / Python3.13 TestClient, 25 alternating samples
on the identical card measured ordinary detail median/p95 12.723/14.353 ms, versus
27.044/31.945 ms for detail plus the added compact reference read. The unchanged
ordinary detail path represents the prior workflow; the added authorization/read has
an observable cost. Lazy single-fragment reads were 14.006/16.320 ms. In real Chromium
with loopback HTTP and that native provider, 15 report-popup openings measured
62.328/69.613 ms median/p95 including click/poll overhead. There was no equivalent
popup in the base, so that last measurement is not a speedup claim. These small-fixture
desktop measurements establish neither physical-phone acceptance nor GPU/paint timing.

Reporting currently uses authorized working preparations. Public/read-only/older
compositions show unavailability rather than invent anonymous authority or fall back
to another writer. C never invokes the independent reviewer agent. Historical configured
Integration remains blocked by its missing pinned sibling checkout; these dedicated
native integrated checks are separate evidence and do not make that profile green.

A further Spec review correction keeps classification citations on their actual
public taxonomy axis: offer supports prestations, audience/access supports conditions,
and need supports category. Explicit conditions overrides suppress audience/access
citations; different classification decisions retain distinct reference IDs even if
they share one source assertion. Native checks exercise the actual audience assignment,
selected-site conditions `[]`, and lazy resolution of every returned reference.


Final verification also exposed a PDF fixture race: the initial lists page could
refresh some random-ID seeded copies before interception was installed, turning them
into legitimate unavailable entries. The failing trace records early 404s; the PDF
prints those unavailable cards rather than dropping attributions. Interception now
starts before navigation/seeding and exempts only the exact seed service. The test
still requires eight source attributions. No product printing behavior was changed.
The report popup uses wrapping type choices and vertically stacked actions at narrow
widths; Arabic 320 px / 200% text passes the no-overflow check and visual inspection.

Final configured checks on the reviewed C state: app Complete 318 passed, database
Complete 5 passed, app Quick 315 passed. The earlier failed executions are retained
in the local execution record; the final PDF stage passes with the fixture ordering
corrected. The broad task Map run passed 36/37; its unchanged location-tolerance case
passed on a focused rerun, as did the later popup/disposal/narrow-layout regressions.
Historical Integration is still blocked at preflight by its absent pinned sibling;
the owned native end-to-end checks remain separately identified evidence. Both final
review axes have no remaining actionable findings. Acceptance and any delivery beyond
local commits remain with the user.

## Review follow-up verification

The approved follow-up restores the standalone 2D/3D shortcut and graphical north
reset above Filters, tightens the fan, reserves numeric clusters for overlapping
site markers, removes group framing and spaces the disabled management action.
Camera values remain independent; MapLibre stays mounted during perspective changes.
The management placeholder has an opaque pale-gray disabled treatment.

## Compass and evidence presentation follow-up

The compass has a graduated dial, a red north indicator and a fixed central
cardinal/intercardinal heading. Only the dial rotates; it remains a north-reset
action and hides at north. Camera commands use equal angular spacing and radius.

The latest selected position (GPS, map or address) is retained in sessionStorage
for this tab and territory and restored as one blue marker after reload. Restoring
it requests no new device access. Navigation uses the existing 16 CSS pixel
centering tolerance; manual input is equivalent for selection and recentering,
without being represented as a device acquisition.

Source badges share the field references' stable source-number map. Badges without
field evidence remain unnumbered. Contact links and their source buttons are
separate interactive targets inside one visual enclosure. The evidence dialog
shows the original source name/number, highlighted retained quotation and original
link. Multiple retained passages keep a compact selector; technical locators,
dates, assertion-kind labels and repeated card/field context are omitted. Missing
retained passages and stale/forbidden reads remain explicit; quotations are not
inferred from display text.

## Position selection clarification

Marco clarified that selecting a point on the map sets the user's position,
equivalent to choosing GPS. This supersedes the earlier separate manual-reference
model. GPS, map clicks and address selection now update one active position, shown
as one blue marker. The latest explicit selection is the distance origin and
recenter target, is restored in the same tab, and requires no GPS call to recenter.
An explicit subsequent GPS acquisition replaces the selected point. Late canceled
fixes still cannot overwrite newer manual intent. No location source is inferred
from labels and no device permission is requested by restoration.

## Map annotation follow-up — 2026-12-19

The active point is consistently called “La mia posizione” in Italian. Choosing a
map point, address or GPS updates that same position. Source/evidence references
retain their separate terminology.

Visible map labels show a place name, otherwise the service name when it is the
only service, otherwise the address. Visible names no longer append the address; accessible button descriptions and
service cards retain it to distinguish same-named sites. Normal
service selection adds no colored ring; keyboard focus retains its visible outline.

Same-site group rows compute distance from the active position when the ordinary
list-only cached distance is absent. Updating the position also refreshes an open
group. Missing fixed coordinates or remote-only entries still have no distance.

The 2026-12-19 desktop camera row replaces the earlier camera-command fan layout.

Removing “La mia posizione” clears its marker, navigation target and tab restoration value.

## Overlap fan and label spacing refinement

Two sites open as a V on the same side of the anchor; three to eight sites use one
regular circle; larger groups use a deterministic spiral with separate 44px targets.
A short 240ms opening animation follows the connecting legs and is omitted under
reduced motion. Early activation does not change clustering or source coordinates.

The early-expansion predicate uses Leaflet's public maximum-zoom projection and
MapLibre's existing MercatorCoordinate conversion. It accepts exact coincidence
or a maximum-zoom footprint bound with a 4px safety margin and a conservative
viewport-based perspective allowance for the existing default GL camera. It does
not reposition the live camera to predict, add a hidden renderer, or assume every
current cluster is inseparable.

Labels keep physical left text alignment. Their cached width is measured from
rendered text ranges rather than unused wrapping-box space, so left/right labels
have the same 8px gap from the 30px icon. The selected label uses that same ink
measurement for centering.


## Card presentation and focus follow-up

Pointer/touch-driven focus transfers do not draw keyboard rings on markers or sheet
controls. Keyboard interaction restores visible focus, including Escape return from
an expanded overlap group. Opening a member's chooser/detail recenters its displayed pin while retaining the
fan and current zoom. The camera owner distinguishes this programmatic pan from
user movement; ordinary map movement, outside dismissal and Escape still close it.

Description references follow the description text. Timetable references follow
rendered timetable values, preserving all contributing schedule occurrence indexes.
A merged value has one control per source; its popup retains every original passage.
Structured weekly hours appear once, with today's civil weekday and slots first;
weekly runs of four or more adjacent days use a compact range. Equal weekday sets
share their time ranges. A literal restatement is removed only when its explicit
weekday/time set matches the structured facts; remaining prose stays as a note
below. Unmatched or differently scoped text remains visible. Raw facts and retained
source quotations are not edited. The today label is “Oggi, <weekday>”. Days without slots are shown closed only
when all supplied schedules form an unqualified normalized service/delivery week.
Unresolved, contact-only, appointment or otherwise partial scopes remain unknown.
Overnight carry from the previous day is retained before inferring closure.

Scope alerts have a yellow indicator with an orange border. Opening one reveals
its explanation below the field in normal flow, inside the drawer scroll area.
The generic publisher gratuità review note is kept there; the price label remains
“Gratuito”. Concrete price qualifications remain in the value. Desktop +/− controls
are removed; rotation, compass, 2D/3D and native zoom gestures are retained.

When a source has both quoted passages and associations without a retained excerpt,
the evidence popup starts with an available passage. All associations remain in
the selector; entries without an excerpt are explicitly marked. Opening one still
reports the missing excerpt rather than fabricating a quotation or treating it as
a permissions failure. No provider, source archive or stored evidence is changed.


## Readable retained quotations

Map evidence popups highlight the retained citation with semantic mark elements.
Plain passages keep their literal text and line breaks. Structured JSON excerpts
are presented as their own readable names, descriptions and labelled values;
source-provided language variants are selected when available, with Italian/English
fallback. IDs, locators and translation dictionaries are not displayed as prose.
No surrounding paragraph is reconstructed, and the original source link remains.
An excerpt with no readable content reports that explicitly. Content is escaped,
not inserted as source HTML. This is a consumer display change: the bounded exact-
card provider contract, authorized quotation and source archives are unchanged.
