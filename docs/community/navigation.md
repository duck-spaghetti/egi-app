> Owner: App Map / Community integration. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Community entry and navigation

The local Community composition has one generic map entry, **EGI Community**.
The ordinary application retains its public contribution entry. Local `/contribuisci`
without a target explains Community and links to the existing single-service editor;
contextual error and still-valid forms retain the verified public intake target,
validation, Origin checks and receipt-only semantics. The menu does not enable
Community routes outside their explicit loopback composition.

New Italian strings use the existing server/client catalog fallback. In-process
checks are in `tests/test_interface_contribute.py`; they substitute public-directory
and intake dependencies and open no database or provider connection. These checks
are not evidence that the originally reported blank runtime page has been reproduced.

## Shared shell and provider binding

`templates/community/nav.html` owns the local navigation list. Lane B passes
`community_destinations` in the render context, with `preparations` and `publication`
entries containing `available` (boolean) and an optional safe `reason` string.
The links use the agreed fixed paths `/community/preparazioni` and
`/community/pubblicazione`. Missing capabilities render explanatory, non-clickable
labels, never fake pages or links to an unmounted provider. This is a private template
seam, not a public endpoint or an access grant. The handlers still enforce access.

The shell can be consumed with the real Preparations page before Publication exists.
That is a usable partial delivery, not completion of M3-T02. Both destinations and
the context handoff must pass integrated checks before the ticket closes.

`features/community/navigation.js` owns only visibility, focus and browser preferences.
Desktop (900 px and wider) and mobile preferences are separate booleans under
`egi.community.navigation.v1`. Storage errors fall back to memory. Following a mobile
link closes the next page's drawer once without overwriting the saved preference.
No content, identity or editorial authority is stored by this module. Without script,
the navigation remains accessible in document flow on mobile.

The map wordmark stacks `map` over its existing displayed version in IBM Plex Sans
700. M4 owns replacing the remaining fixed version with artifact metadata.

## Isolated browser verification

`checks/interface_fixture.py` mounts the real templates with explicit **synthetic**
capabilities; it never implements B's product pages or publication. Run the existing
Playwright Test tool with `checks/interface.playwright.cjs`. It reserves loopback
55130, refuses a preexisting server and uses fresh browser contexts. Set
`EGI_CHECK_PYTHON` to an existing app runtime. When reusing an existing locked tool
installation, `EGI_PLAYWRIGHT_MODULE` may name its `@playwright/test` directory.
The fixture blocks no live data; the browser tests reject every non-loopback request.
Screenshots/results are retained under `.local/egi_lane_c/`.

## Catalog presentation and lane B handoff

The single `#local-catalogue` select now lives in `#catalogue-controls` inside
Filters. `#local-catalogue-summary` stays visible on the map with Filters closed.
The existing legacy selector still works with these IDs. Its rendered label is
mirrored for compatibility until B mounts `context.v1`; legacy views are never
renamed as published views.

B imports `createCataloguePresentation` from
`features/community/catalogue-presentation.js` and passes callbacks:

```js
const display = createCataloguePresentation({root: document, onSelect, onAction, text});
display.contexts(envelope, selectedContextKey);
display.state({context_key, catalogue_revision, result_counts, removed_filters, actions});
// Structured errors from every read, including facets/taxonomy/details:
display.error('catalogue_changed', actions);
```

`envelope` is B's `context.v1` (`schema_version:1`, `items[].context_key`, mode,
label, preparation, revision, availability and `library_only_entries`). Unknown or
duplicate contexts fail visibly. The presentation never chooses a default, loads a
page, reads permissions, writes browser selection or computes filter compatibility.
B owns URL/header consistency, transition receipts, revision invalidation and
clearing obsolete map results. `onSelect` receives only an offered available key;
`onAction` receives a provider action. B must dispose the display on a replaced
page lifecycle. Optional `text` supplies translated labels through existing i18n.

`result_counts` uses the agreed `services_total`, `services_filtered`,
`services_with_point`, `services_without_point`, `markers`, `active_proposals` and
`services_with_active_proposals`. Missing counts are not invented as zero.
Initial descriptor counts are not displayed as fresh filtered counts. Revision
mismatch clears the displayed results and reports an explicit context reload.
Archives without a map view have one library message/link outside the select.

The current browser fixture covers presentation only: it is not the B reader or
transition provider and does not close M3-T03's integrated acceptance. B retains
`local-catalogue.js`, `loader.js` and transport/cache ownership. C retains this DOM,
CSS and renderer. The specific public report link is suppressed on known private,
trial and unreviewed export cards, including an ID identical to a public service;
only B's explicit authorized handoff can open the corresponding editor.

## Geographic presentation handoff

`geography-presentation.js` accepts B's authorized factual projection and returns
escaped warning markup and a non-color marker hint. It does not inspect review,
actor or decision identifiers, change coordinates, infer publication permission or
create a marker for a missing point. Accepted approximate positions retain the
exact banners `approssimazione al civico` and `app. sulla via`; detail guidance
explains that routing follows the approximate real point. Invalidated acceptances
are displayed as requiring verification.

This renderer is independently tested and attached to service rows, headers and
shared pins: B owns the safe projection field and multiple-location adapter.
The integrated proof must cover trial list/detail without a point, public
telephone/online without a point, and approved public approximations. The helper
alone does not establish those data policies or their visibility in the real map.

The presentation now consumes the agreed `geography` allowlist in service headers
and rows, and `places[].geography` when the service projection is null. It never
chooses a first place or combines their coordinates. A container-level availability
error can be passed explicitly to `serviceGeographyPresentation`; an absent value
is not translated to `state=missing`. B retains envelope error handling.
The shared 2D/3D pin markup adds a visible uncertainty symbol and accessible labels
for the actual selected group, including mixed geographic states. It preserves all
real anchor positions. Public and trial use the same presentation; B independently
controls their readable membership and publication predicate.

The mobile fixture renders production header/row functions with two distinct
places; it verifies warnings and no invented route for a null principal point.
Provider integration and actual multi-place marker projection still require M2a.

The offline Favorites shell includes this pure module because its shared service
presentation imports it. Cache v24 refreshes the module graph; no API, private page
or geographic provider response is added to the cache allowlist.

## Preparation navigation and asynchronous leave guards

Preparation detail/archive paths retain the Preparations navigation selection.
Ordinary mobile link clicks close the drawer only in the window bubble phase,
after the production document guards have had a chance to prevent navigation.
Modifier clicks, new tabs and downloads do not arm a transient close. A refused
leave or failed save keeps the drawer and its focused link visible.

For an asynchronous approved departure, B dispatches the private, data-free
`egi:community-navigation-approved` event from the original anchor, with
`bubbles: true`, exactly once after `beforeLeave` succeeds and immediately before
`location.assign`. C listens only on the navigation panel: it records the one-shot
transient close without changing preferences or performing navigation. No event
is emitted on cancellation, failure, modifiers or a new tab. This event grants no
access and carries no preparation/item data.

`checks/preparation_shell_fixture.py` pins B's production preparation template and
assets at an explicit commit while using C's current shared home/navigation files.
Its display data is synthetic and read-only; it mounts no B session/database/write
routes. The matching Playwright config runs only on port55134 with external network
blocked. These tests complement B's native build/browser evidence; they do not
replace it or certify an integrated asynchronous emitter until its exact revision
is consumed. Pubblicazione and the M2a catalogue providers remain separate gates.

## M2a Map presentation handoff

The `open_community` member of `raw.actions[]` is displayed only when the local
catalogue is enabled, the action is uniquely offered with `available:true`, and
its explicit labelled destination is a same-origin Community path. C never
constructs the destination from an entry, source or canonical ID. Trial cards keep
the public report flow suppressed, including homonymous IDs. Missing/unavailable
or ambiguous actions are not replaced with a guessed item link.

`createPresentation().renderGeographySummary(poi)` renders compact factual labels
for the main result row. B owns the call site in `features/services/index.js`
during P04/P05; C retains the presentation method/CSS. This complements header,
chooser and pin warnings. It does not choose a first place, change coordinates,
calculate eligibility, fetch data or grant access. B preserves `geography` and
`places[].geography` in `poi.raw`; source claims remain distinct.

The shared navigation accepts B's optional `community_destinations.map` descriptor.
When present and available, its explicit local `/map` destination is used unchanged
(including the authorized context/transition receipt). When present but unavailable
or malformed, the return is a non-link; it never falls back to default Rome. Only
pages with no map descriptor retain the previous generic Map entry. C does not
construct a context from the preparation ID or unverified query values.

Live trial rows keep their distinct `egi_live_trial` data status. Detail rendering
reads `catalogue_details` (B's sanitized CM record) and reuses the existing CM
information/hours/contact formatters through a presentation-only view. No duplicate
`r2_detail` field is added to the transport or source object. Evidence controls are
not offered because this DTO intentionally carries no dossier/evidence provider.
Description, prestations, conditions, costs, contacts and schedules remain visible;
malformed structured values yield an explicit unavailable detail, not another
source's card. The existing published canonical path is unchanged.

Desktop Filters keeps its own control z-index because its parent uses
`display:contents` at 960px and above. Map marker panes must not intercept the
button. The real Rome acceptance suite compares all list UUIDs with the SQL set,
allows only the authorized opaque return receipt on Community navigation, and
records working composition provenance separately from final committed pins.

## Trial card readability and uncertainty

Map loads the existing shared `community/r2-card.css` so section titles,
subheadings and body keep the same card hierarchy. Live trial costs are a true
subheading followed by their value; the legacy/Community `p strong` cost anchor
stays unchanged for proposal insertion and original evidence remains available.
Only the live trial display removes recognized leading scope-warning prefixes,
retaining the factual text and replacing them with a native keyboard-operable
orange warning disclosure. Retained CM values and source quotations are never
rewritten. Uncertainty badges occupy the opposite side from a pin's service count,
using the shared pin markup in both Leaflet and MapLibre.

A live trial card may additionally display B's unique authorized `report_error`
action next to `open_community`. The same local Community URL validator is reused;
its server-provided context, viewed version and destination remain unchanged. No
form submission occurs while rendering or opening the link. Missing, unavailable
or ambiguous descriptors offer no fallback public report target. Published cards
retain their public reporting path. The private form/queue is owned by B.

When local map layers are explicitly unavailable, the map template renders a final
unavailable message and disables transport mode and cycleway controls. It keeps
mode names visible without waiting for a module that will not mount. This is a
presentation state only: it neither enables data providers nor changes their
availability, routing or permissions. Enabled layer controls retain their existing
module-owned behavior.

## Explicit per-service site choice (multisite preparation)

`features/community/site-selector.js` provides a controlled, shared Map/Community
component. `createSiteSelector({host, onSelect, translate})` accepts authoritative
updates `{sites, selectedId, availability}`; each display site has an opaque `id`,
label, address and factual geography. B's adapter maps `binding_id` to this display
identity, distinct from the reusable `site_id`. Include the companion
`css/components/site-selector.css` at the composition boundary.

No site is selected automatically, including a one-site service. Sites without a
point remain choices. Removed selections are cleared with an explicit message;
duplicate identities close the display as unavailable. Geography is shown for the
selected binding only, with the existing approximation warnings.

`onSelect(id)` requests a choice; the owner applies its draft/navigation guard and
calls `update` after acceptance. The component never fetches, writes or accepts a
binding on behalf of the owner. During an asynchronous guard the control is busy;
rejection preserves the current choice, and a failure restores focus with a status
message. Dispose aborts its event listener. The independent browser fixture covers
keyboard choice, cancellation, failure, stale selection and 320px with 200% text.
The B115 data adapter and integrated Community/Map mounting remain separate work.

`site-facts.js` renders the selected binding's `effective` fields and the reader's
`inherited_keys` attribution, with separately expandable common facts. It does not
fill absent data, concatenate arrays or lend another site's values. Explicit empty
schedules/offerings remain empty even when common facts contain values. The shared
R2 helpers accept optional section IDs so selected/common panels have unique
anchors; their default IDs and Community evidence/cost insertion slots are intact.

## B104 history and recovery display seam

`features/community/version-history.js` contains independent presentation functions
for the authorized history page, a two-version comparison, recovery choices and the
final provider preview. The private view model uses display strings and opaque
field/version keys from B's adapter; it has no routes, fetches or writer. History
metadata is shown only when supplied; genealogy contains authorized entries only.
Changes show explicit before/after presence, including additions/removals per site.
Field choices preserve one origin per field while allowing different fields to
select different versions. Ineligible choices are disabled. The provider preview
shows origins and dependencies; only explicit `valid: true` enables the confirmation
control. This is a presentation affordance, not permission or concurrency validation.
B owns same-item eligibility, digests, CAS, receipt/replay and the single writer.
Include `css/components/version-history.css` at the composition boundary. Current
fixture evidence covers presentation only; pagination requests, full/selective
recovery and real confirmations await B104 provider integration.

## B113 transition explanations and B114 form visibility

Catalogue `removed_filters` display both the provider's `label` and optional
`reason_label` as plain text; the reason code is not translated or inferred in C.
The provider owns compatibility and same-site matching. Independent presentation
checks do not establish canonical populated-catalogue or multisite query semantics.

`static/community/private-reports.css` is scoped to the B-owned
`[data-private-reports-preparation]` page. It preserves native `[hidden]` for the
reconnect action and submitted form, stacks labels/controls, makes the textarea
fluid and keeps keyboard focus and actions readable on mobile. B owns the template
import and real lifecycle; the C fixture changes hidden states without submitting.
This asset is not applied to the live preview by a local commit.

## Explicit multisite marker handoff

B's grouping adapter supplies one display clone per binding with `associations`
(`item_id`, `binding_id`), `site_id`, `site_namespace` and the binding's factual
`geography`. Shared `pins.js` preserves the unique association tuples in `choose()`
while deduplicating chooser items, service IDs and marker counts by item. Marker
identity is the supplied namespace/site pair; neither addresses nor coordinates
join private sites to their parents. Explicit binding geography, including null,
does not borrow a service-level acceptance. Per-clone description caching keeps
hours/status from one site out of another marker for the same service.

The shared marker component is used by both engines. Its independent Node and
browser fixtures prove handoff and count semantics; the B grouping/index adapter,
selected-binding detail and actual map-engine integration remain separate evidence.
`createPresentation.renderSiteCount(poi)` renders only the supplied `site_count`;
B owns its call in the primary result row, and headers include it when present.

`version-recovery.js` adds the callback-only recovery draft controller:
`createVersionRecovery({host,onPreview,onConfirm}).update({currentVersionId,fields,versions})`.
Updates reset the draft/preview; a field selection is limited to the adapter's
available choices, and every change invalidates the previous preview. Complete
recovery and per-field origins produce distinct callback payloads. The adapter maps
these private camelCase view-model keys to B104's internal API; they do not define
an HTTP contract.

`onPreview` returns a display preview with `valid`, matching `currentVersionId`,
`previewId`, `digest`, `changes`, `origins`, `dependencies` and optional message.
Only that matching preview enables confirmation. Pending operations disable the
controls, external updates invalidate stale async responses, and a confirmation
consumes its preview immediately, preventing a second UI request. The confirm
callback receives only current version, preview identity and digest. B still owns
real ACL/CAS, receipt/replay, geographic compatibility and the transactional writer.
Failures require another explicit preview; no application version is advanced by
this component. Dispose detaches handlers and ignores obsolete callback results.

An optional `emptyMessage` is plain display text supplied by B's adapter when an
unchanged value comparison still entails an explicit binding/site detachment.
It replaces the generic empty-diff sentence only when `changes` is empty. The
renderer escapes the text, does not inspect dependency codes and never changes
preview validity or confirmation policy from this message.

### Server expiry and an explicitly uncertain confirmation

B104 previews now require `expiresAt`, mapped from the server's `expires_at`
timestamp. The component never starts its own assumed lifetime. A timer, focus /
visibility refresh and the confirmation click all check the supplied deadline.
Expiration disables confirmation while leaving comparison, origins and preview
visible. Updating, changing the draft or disposing clears the timer. The server
still enforces expiry, authorization and concurrency.

Only an `onConfirm` result `{outcome:'unknown', retryable:true, message}` enables
manual **Ripeti richiesta**. The component retains the exact already-confirmed
current-version / preview / digest tuple and locks choices and new previews. It
never retries automatically. A manual repeat calls the same callback with the same
tuple even after the preview's expiry: B first looks up the authorized receipt,
otherwise a new commit remains subject to expiry. B retains the identical reason,
request key and payload, and locks its inline reason field while uncertain.
`refused`, a generic exception or an unknown outcome without explicit retryability
requires a new preview. The owner should only call `update` while uncertain after
settlement or an explicit revocation/context reset; it is an authoritative reset,
not an ordinary refresh that unlocks an unresolved draft.

### Consumer check against B115's real SQL export

The explicit consumer suite uses a synthetic export produced by the actual owned
B115 SQL reader, never a hand-written approximation of that payload:

```sh
EGI_B115_ENVELOPE=/absolute/path/to/B115-real-envelope-fixture.json \
EGI_CHECK_PYTHON=/path/to/selected/python \
node node_modules/@playwright/test/cli.js test -c checks/multisite-provider.playwright.cjs
```

The export must declare its synthetic scope, schema and database pin. The suite
mounts only the production C components on the lane-C lightweight fixture; it does
not connect PostgreSQL, start a second B service or mount a catalogue API. It
checks explicit selection, binding IDs, site-specific text/offerings/directions,
missing points, switching sites and narrow rendering. Source bytes are hashed and
unchanged; provenance is attached to the result. This is a real SQL-provider → C
payload/render check, not HTTP/Map grouping or A095 integration evidence.

Site facts inherit paragraph size inside their own sections and scale contact
subtitles relatively. This prevents the Community shell's fixed paragraph/small
rules from leaving timetable, contacts and directions at 13px when its surrounding
facts are enlarged. The rule is scoped to `.service-site-facts`; existing Map R2
section sizing and other Community paragraphs are unaffected. A browser regression
compares actual computed sizes at 200% text.

### Expired catalogue return

The presentation treats `transition_expired` separately from denied access and an
invalid context. It clears stale counts and explains that the same catalogue can
be reopened without the expired return's filters. When B supplies `reload_context`,
the Map summary also exposes that action above the closed Filters panel, including
at 320px with enlarged text. The renderer forwards the original action to B; it
never constructs a destination, drops URL parameters or grants access. B owns the
explicit recovery that removes the expired receipt while preserving the selected
catalogue, language and view. No automatic fallback occurs. The summary action is
removed when the presentation changes state; denied or invalid states do not
inherit the expiry message or action.

The published-site consumer fixture accepts a correlated synthetic B116 SQL export
and its app view model through `EGI_B116_ENVELOPE` and `EGI_B116_VIEW_MODEL`:
`node node_modules/@playwright/test/cli.js test -c checks/published-site-provider.playwright.cjs`.
It checks explicit binding selection, common values, specific values and explicit
empty overrides at desktop/mobile sizes. Input hashes and the producer's WIP state
are attached; this is not HTTP integration or final provider-pin evidence. Unknown
geographic state remains null, without inferring editorial acceptance from a point.
For `approved_canonical_local` snapshots, explicit published place geometry states
point availability independently: `geometry: null` shows “Posizione non disponibile”,
while a valid Point does not show a temporary reader-error message or an accepted
badge. The controlled selector reuses the same presentation; an absent geometry
property preserves the previous unknown-state behavior. An explicit selected binding
limits the header summary to that binding, without selecting another site.
Canonical cards with `site_context.common` label their general information,
hours and contacts as common service values. The effective site widget remains
separate. The composition owner supplies a separate header/action POI for selected
site hours and contacts; the general sections continue receiving common values,
so these labels never relabel specific values or remove the original description.
Structured trial/site costs retain their supplied text alongside the status label,
without changing the original evidence or the legacy Community cost insertion slot.

### Map trial header and unobstructed canvas

Trial headers keep the existing organiser, distance and opening-summary cells
visible. A structured `organization_raw` can supply the organiser when the
organisers array is absent; missing values remain explicit rather than being
extracted from descriptions or titles. Distance requires a real reference and
finite coordinates. A multisite record without an explicit selected binding does
not borrow a first-site point or opening status. The header reuses
`sourceOpeningStatus`; B supplies conservative source/site display intervals and
owns periodic refresh from the effective selected POI. `data-opening-persistent`
keeps a trial's unknown opening cell visible during that refresh.

Unresolved marker warnings remain in accessible names and textual cards; their
visual question-mark badge is removed in the shared renderer for both engines.
Service counters, place names and approximation cues remain independent.
Normal catalogue counts stay in Filters. The canvas summary is hidden in the normal
ready state. During B121 projection
loading it remains visible, including scoped received-row progress, until the
provider validates the complete result. It also shows errors, explicit provider
reload actions, expired-return recovery and removed-filter warnings. A removed-filter
warning does not change the provider's
ready state. No normal-state counts stripe is displayed on the map.

### B121 projection display seam

`createCataloguePresentation.progress({context_key,catalogue_revision,loaded,total})`
accepts only the selected context/revision while its state is loading. Progress
clears old counts/actions and describes received rows; even loaded==total stays
loading. Only the provider's final `state(snapshot)` supplies ready counts. Late
progress after ready/error and progress for another snapshot are ignored.
`contexts()` clears prior counts before a new load. Unknown/invalid progress counts
keep a generic loading message. No projection data are adopted by this renderer.

`map_projection_expired` is distinct from an expired contextual return. Error
summaries repeat only a `reload_context` action explicitly supplied by the provider,
so recovery remains visible with Filters closed. A refusal with no supplied action
has no recovery button. B owns job/cache lifecycle, epoch/revision checks, aborts,
complete identity/count validation and all new prepare/status/block transport.
The component never displays cache keys, job IDs or partial result counts.

Category presentation keeps its icon allowlist private to the presentation instance
and resolves the category once per description. It does not cache mutable category
outputs: language/revision changes are read on the next call, and callers cannot
change source categories by editing a returned display category. Source-unit badges
retain their dedicated label when no source category is declared. This removes
repeated allocations without changing catalogue ownership or snapshot isolation.

## Community grouped hamburger navigation — 18 December 2026

The shared navigation uses an icon-only hamburger with a changing accessible
open/close name. Overview stands alone. Preparation and review contains Sources,
Insertion, Preparations and Moderation; Catalogues and data contains Catalogues,
Organizations (labelled Enti), Places and Services; Management contains
Administration. Groups remain expanded when the panel is open.

Existing destination capability checks, contextual Map return, desktop visibility
preferences and mobile focus/leave guards remain in use. Places selects the existing
address view and Services selects the data table. Catalogue collection management
and Administration have no mounted destination and remain explicitly unavailable;
this navigation change does not implement those sections.

## Stacked moderation layout — 18 December 2026

At widths up to 700px the catalogue and selected-service workspace use natural
content height. The desktop viewport-height rule previously left overflowing
filters/results underneath the following service workspace. Browser regressions
at 390, 629 and 700px check that the workspace starts below the list pagination
using the production template/CSS with synthetic rows and no editorial provider.

## Consulta — 19 December 2026

`/community/consulta` is the read-only view of the current catalogue; the navigation's
Services, Organizations (Enti) and Places entries open it with `?vista=servizi|enti|luoghi`.
`/community/organizzazioni` and the editable data grid in Moderation keep their routes; the
page links to the grid with "Modifica dati". `/api/community/consulta` is bound to the
working preparation like `/api/catalogue` and reads the same editorial cards, using a
saved draft name when there is one.

- Services follow the map list row, with offered prestazioni in place of stops.
- Places follow the map popup for a point with several services: title, address only when a
  name exists, nearest stop per mode from `Transport.nearby_transit`, service count, list.
  Places carry no category.
- Organizations come from the card's entity value, repaired where a source left a fragment,
  URL or email. Offices and branches are grouped by name only and are labelled as such.
- Every list is alphabetical, ignoring accents and leading punctuation, with letter
  separators in cards and tables. There is no pagination: a right-hand index sized by entries
  jumps to a letter, marks the current one and magnifies under the pointer using layout
  positions, so it does not jitter.
- Opening an entry shows the map service card (`createPresentation` with `/api/service`),
  a place with its services, or an organization's services grouped by office, with Back
  and Close.

`tests/test_community_consulta.py` covers the projection; the interface fixture serves a
synthetic Consulta for `tests/browser/interface.spec.cjs`.

## Working context ("Lavora su") — 20 December 2026

This section supersedes the "Catalogues and data" group above. The navigation has general
entries (Overview, Insertion, All sources, Preparations) and a **Lavora su** block naming
the verified preparation of the page: the request's legacy binding (`request.state.preparation`,
exposed as `current_preparation` by `template_context`) or a preparation page's own descriptor.
The block carries no capability; handlers still enforce access.

- The context's sections carry `?preparation=`: Overview (the preparation page), Consulta,
  Moderation and History. Only a working `cm_catalogue` preparation offers the last three;
  any other preparation shows Overview only, with the reason.
- The picker reads `/api/community/contesti` when first opened. Catalogues are the published
  contexts and stay unavailable with their reason until publication exists; preparations are
  the working `trial` contexts; archived preparations open their read-only page. Choosing a
  preparation keeps the current context section and view, otherwise it opens the overview.
- Without a known context (the library page) the block invites a choice.
- History and Sources still read the whole retained archive; the Consulta reads only the
  members of the bound preparation.

`tests/test_context_picker.cjs` covers the destination and grouping; the interface fixture
serves a synthetic allowlist for `tests/browser/interface.spec.cjs`.

## Reports, history and overview by context — 20 December 2026

- **Segnalazioni** appears among a working preparation's sections (bound to the
  catalogue or derived). It opens the existing private queue
  `/community/preparazioni/<id>/segnalazioni`; the number of open reports
  (received, open, in progress) comes from
  `GET /api/community/preparazioni/<id>/segnalazioni/riepilogo`, read through the
  scoped management queue. Without management installed or with no open reports
  the entry has no number. Report pages name their preparation in "Lavora su".
- **Cronologia** (`/community/storico`) shows only revisions and identity
  proposals whose cards belong to the verified preparation. New cards (`nuove`)
  are not yet cards of any preparation and stay unfiltered.
- The general **Panoramica** opens with a card for each allowed context:
  catalogues (unavailable with their reason until publication exists),
  working preparations with their counts and open reports, archived ones.
- Sources stay "Tutte le fonti": source captures are not linked to preparation
  members, so they cannot be filtered per preparation yet.
- Composed catalogues, reports cascading from preparations to catalogues and
  publication belong to M2b and remain paused.

## Shared frame and Home from the structure prototype — 20 December 2026

- Every page that works inside a preparation (Panoramica, Consulta, Moderazione,
  Segnalazioni, Cronologia) opens with the same heading,
  `community/context-title.html`: kind and state tags, the preparation's title
  and a subtitle with its counts from the context allowlist. Page titles below it
  are section headings. The heading never names another context than the
  verified one.
- The menu follows the prototype: icons, general entries Home, Segnala un
  servizio, Tutte le fonti and Preparazioni (kept because the library hosts
  derived preparations), and the context sections under "Lavora su".
- The Home is "Su cosa vuoi lavorare?": a name filter and one card per allowed
  context grouped as Cataloghi, Preparazioni and Archivio. Nothing else: the
  work tools moved to the preparation's Panoramica (see Preparation overview).
- The context allowlist is requested once per page and shared by the picker, the
  heading and the Home.

## Preparation overview — 20 December 2026

The first page of a working preparation opens with two panels before its cards:

- **In breve**: active and retained cards, cards with and without a map
  position, active proposals and the cards they touch, open reports, history and
  publication state, each with a link to its section. Counts come from the
  context allowlist (`scope_counts`, `readiness`) and the report summary; a
  missing read keeps a neutral text and never shows another context's counts.
- **Cataloghi che la contengono**: empty until catalogues can be composed from
  ready preparations at publication.

The prototype's Pipeline panel is not shown: phases are not recorded.

The preparation bound to the working catalogue (working, `cm_catalogue`) adds a
third panel, **Strumenti di lavoro**, formerly on the Home:

- Gestisci le informazioni: Deduplicazione, Geocoding (jobs waiting) and
  Organizzazioni (names present), linked within this preparation.
- Contributi: contributions to moderate, recovered drafts and group entry. Their
  pages stay blocked in a verified context (`operation.BLOCKED`, 503), so they are
  named as "Non ancora disponibile" instead of linked.

The counts come from `app.state.preparation_workbench` (mounted by `local.build`)
and cover the whole working catalogue, which is this preparation's scope. The
local Rome smoke check (`tests/community_local_check.py`) reads the panel from the
preparation page and checks that the Home only chooses the context. In breve's
Moderazione link opens the moderation queue.

## History as events — 20 December 2026

`/community/storico` opens on **Eventi**: one row per day, kind and producer, newest
day first, filtered by `tipo` (moderazione, identita, modifiche, segnalazioni,
stato). Rows come from dated facts of the verified preparation's cards only:
agent findings (`payload.created_at`), dated moderation decisions
(`catalogue_events`), identity proposals, card versions (imported and modified),
private report submissions and the preparation's creation. Decisions recorded
only inside a finding's payload carry no date and are not shown. The former lists
stay as the tabs Rilievi, Identità and Nuove schede.

## Moderation queue — 20 December 2026

**Moderazione** opens `/community/catalogo?vista=coda`: on the left, what is left
to evaluate in the verified preparation; on the right, the existing card editor,
unchanged. Decisions are still taken and saved in the editor (`/api/queue/draft`).

- `/api/community/moderazione` returns open agent proposals (`catalogue_queue`,
  pending or deferred) and open private reports (received, open, in progress) of
  the preparation's member cards, with each card's name, entity and places.
- Servizi / Enti / Luoghi regroup the list while it is shown: one group per
  service, per entity (`consulta.organization`) or per place; a service at two
  places appears under both. Filters: all, agent proposals, private reports.
- Choosing an item opens its card; a private report also shows its text above the
  card with a link to its management page.
- The navigation counts the queue on Moderazione. Segnalazioni stays as its own
  entry only where Moderazione is not available (derived preparations).
- **Catalogo e filtri avanzati** shows the former catalogue column with presets,
  subsets and the problem index; the table stays behind "Torna alla tabella".
- Reports reach catalogues only once catalogues are composed from preparations
  (M2b); today the queue reads preparations.

## Shared navigation bar — 20 December2026

The full EGI Community brand is placed next to the menu toggle in one full-width
sticky toolbar. The sidebar begins below that toolbar on desktop and mobile;
its offset follows the measured toolbar bottom after text resizing, wrapping
and scrolling. Mobile focus starts on the panel close button and remains trapped
in the panel until closing.
