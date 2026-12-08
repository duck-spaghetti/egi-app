# Search and service drawer — local preview

User decision, 2026-12-02: implement directly without a new specification, using a
bottom sheet on both desktop and mobile. The initial local implementation grant
was followed by an explicit request to save the complete accepted state with a
Conventional Commit and push it to dev. Runtime databases, retained fixtures and
local dependency links remain outside Git.

The map stays mounted while a persistent search bar expands into the existing
service list. Search, menu, Back and X share one row when open, with navigation
adjacent at the end and no visible List title. Closed corners are fully rounded;
map controls and the bar use translucent backgrounds with an opaque fallback for
reduced-transparency preferences. Open-list, utility, service and transport grips share a 48×4px rounded bar in the same muted ink color, 8px from the top edge. Resizable sheets retain a 44px handle target; Back/Close retain their separate 44px targets and top clearance. The handle supports click, drag, Arrow Up/Down, Home/End and Escape.
Three stops provide a compact bar, a 55% sheet and an expanded sheet. Enter in
search expands the list. Open results have a back arrow (one height lower) and an
X (collapse completely without clearing the query). Service headers and place
choosers use icon buttons in place of text Close. Service Back retraces related
services/place choices, then returns to the underlying map/list. The page owns
a bounded 20-step in-memory trail; closing and starting another selection resets it. Closed results are inert; only an open list constructs
service rows. Search, filters, saved collections, bookmarks and details keep their
existing owners and one shared search input. The menu dots sit beside that input.
Moving between the two open heights preserves the rows without a catalogue refresh.

On mobile, controls sit above the bar: left, 2D/3D then filters; right, layers,
position settings and a device-location arrow. On desktop (960px and wider), the
420px-wide bar and results stay at the lower left, with filters alongside. Layers,
position and recenter form a compact upper-right group, with 2D/3D beneath it.
The closed bar is about 70px tall at 100% text, with 16px bottom clearance (26px on
narrow phones for attribution), and 12px on desktop. Text enlargement can increase
the measured bar height. The arrow is filled when the camera is at
the last detected device point, and outlined after movement. Recentring restores
that point even after selecting an address or manual reference. Device coordinates
remain page-local and are never added to a URL or saved by this feature.

Location requests remain explicit user actions. Pending clicks are deduplicated.
A failed precise fix retries once with coarse accuracy; denial never retries.
Denied permission, unavailable provider, timeout, unsupported browser, insecure
context and outside-territory results have separate visible messages. Existing
reference points survive failed requests. The browser and OS must still provide
a fix: error handling does not establish a working physical location provider.

Place discs and glyphs are 50% larger (30/18px compact, 66/42px selected), retaining
source anchors and at least 44px targets. A single activation opens the existing
service card or multi-service chooser. On narrow screens a service starts at half
height, then the first scroll into its content expands it before the body scrolls.
The handle can collapse it again. Scroll gestures can start over the quick
actions. The expanded sheet uses a larger title from the start. The title and
quick actions stay together and scroll with the content. The section navigation
sticks to the top of the scroll area once it reaches it. The search clear button
works at every drawer stop. The chooser opens
expanded, shows the shared place name and address where available, and fits service
choices into a single vertical list. On desktop the
sheet opens expanded at the side. The selected circular head
rises above a stem ending on the exact original ground foot; its name sits below
the point. The former floating pill/card is removed. Focus alone does not open a
preview; Enter activates and Escape dismisses it. Both engines centre the point
in the visible area beside/above the sheet. The detail handle expands to 85% height.
The preview is nonmodal and leaves the map interactive; closing clears selection
and restores the underlying search/list state. The logo is 70% of its former size at 75% opacity. Detailed road paint, edges
and STOP words fade continuously between zoom 16 and 18; source geometry is unchanged.
New interface messages are provided in Italian, English, French, Arabic and Catalan.

Structured hours show the territory-local day and all its intervals. The full week
is available through a keyboard-operable disclosure. Course schedules and
unstructured source hours retain their original presentation. Canonical cards
keep their existing verification and exception caveats.

The menu uses the same row style for emergency numbers and remote services.
Text zoom keeps its existing controls and preference. The GitHub row links to the
app repository. On both map modes, Menu → Preferiti opens Favorites and named
lists from the existing local store. Historical-source copies are saved from the
loaded catalogue, use independent keys and are available in the map interface.
The canonical offline shell and its refresh contract still use canonical copies.

The map overlays the preview version in a glass pill. The header's left wordmark and the menu footer use the
approved outlined Fraunces `eg` plus original-cat/red-pin master at
`/static/assets/icons/egi-wordmark.svg`. The SVG is retained byte-for-byte from the
approved design; CSS sets only its height (40px header, existing 70px footer), with
automatic width preserving the full logo proportions. Both images have `alt="EGI"`;
the entry-page logo remains on its existing asset.

The map groups the city selector
with the licences and data entry in a second pill. The menu footer credits
[duck-spaghetti](https://github.com/duck-spaghetti). The data status remains visible in that panel. Narrow detail sheets can
expand immediately below the header. Structured opening hours show the weekday
in the territory's timezone and put the weekly disclosure above today's hours.

Preferences store the walking pace on this device at 2, 3, 4 (default), 5, or 6 km/h.
The in-app route uses its calculated length. Nearby stops still estimate a
walking distance at 1.3 times the straight-line distance. The setting updates
the displayed durations without rebuilding the route or requesting new data.

### Overlapping place pins

Canonical services share a marker and sheet when they have the same location ID.
Source previews use the source group and its position, or an exact match of the
stated organisation, address and position for separately listed fixed services. When distinct
individual place targets overlap, clicking a pin opens a fan around its screen
position, with a connector to each original map anchor. Geographic clusters
continue to zoom at wider scales. At close zoom, Leaflet and MapLibre use the
same pixel layout, with 44 px targets and room reserved for map controls. The fan
closes on selection, outside tap, Escape or camera movement.

## Local operation

Worktree `.scratch/worktrees/egi_app-bottom-sheet`, branch `ms/map-bottom-sheet`.
The successful origin/dev fetch resolved a75bd0e; the selected accepted map base
is local dev cf52b7a, which contains that remote base. Previous worktrees and the
4348 preview remain intact. The candidate runs at
`http://127.0.0.1:4349/map?lang=it&vista=3d`, using the persistent map-preview database
and the accepted flat-bridge dataset. Existing pinned Node/Reviewer/Python runtimes
are reused; no dependencies were installed.

## Verification

Focused origin tests exercise browser denial, coarse fallback, deduplication,
manual/device separation, territory bounds and stale callbacks. Browser journeys
exercise desktop/mobile search, three stops, drag and keyboard, focus return,
unchanged map dimensions, recentering after movement and visible denial/retry.
The existing bookmark, offline, print and marker journeys remain selected.
Actual configured results and native captures are recorded in the workspace
`.scratch/map-bottom-sheet/execution.md`. Responsive viewport and synthetic
geolocation checks are not physical-phone or live location-provider acceptance.

The 2026-12-02 follow-up explicitly requested the minimal bar, desktop landscape
placement, X and back controls. These refine the same local assignment.

## Data and licences

All map sheets use icon Close controls with translated accessible names. The menu
contains Data and licences, including active renderer attribution, OSM/ODbL,
Protomaps, modified CTRN building geometry, transport-source licensing limits and
per-service provenance. Unknown source licences remain explicitly unresolved.
Native attribution is visible for the first five seconds of page startup, then
collapses into a small map info button; the same summary is available in the menu.
No source attribution metadata is removed from the renderer.

This presentation follows the interactive-map collapse mechanism described by
[OSMF](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines). The summary
retains credit, licence links and the geometry modification notice required by
[CC BY4.0](https://creativecommons.org/licenses/by/4.0/). Protomaps basemap data
remains [OSM-derived](https://docs.protomaps.com/basemaps/downloads).

The follow-up supersedes the earlier two-stage place pill interaction. Vehicle
popup placement still uses its existing shared cardPosition helper; no vehicle
interaction was changed. Checks and runtime evidence remain in the execution record.

## Utility-panel consistency follow-up

The compact search and menu are vertically centred inside the capsule; its grip
occupies an absolute top strip without shifting the row. Utility sheets share
rounded, clipped frames, title typography and adjacent Back/Close actions. Desktop
panels use a 420px frame: Position and Layers sit on the right, the other utility
panels on the left. Back restores the previous utility panel and focus; within the
menu it first returns from a preferences subpage. Closing dismisses this history.
The service-card selection history remains separate.

Position now pairs the current status with geolocation, uses one compact address
row and retains map-point selection and reference clearing. The two requested
explanatory paragraphs and origin-nearby-transit section were removed. The service
transport details and data/licence summary remain available. No origin-transit
request is made when its removed panel is absent; the existing transport API is
unchanged. Hidden sheets no longer leave a visible strip below detached panels.

## Transport sheets and responsive fixes

The page supplies the existing transport layers with a shared sheet presenter.
Both map engines keep their current stop/route content, departure query, timetable,
real-time distinction, accessibility notes and source metadata. Stops, entrances
and routes open a nonmodal sheet (half height on mobile, expanded on desktop),
expandable to 85dvh with Back/X,
instead of a native map popup. Request identity is retained while content updates;
closing invalidates the presenter so late replies cannot reopen it. The standalone
layer's optional native popup path remains compatible with its existing consumers.
Live vehicle popups belong to their separate feature and remain unchanged.

Selected service pins use a thin translucent white border, stem and ground outline.
Renderer zoom/rotate/tilt controls are hidden below 960px, leaving map gestures and
the product's side controls. Service-header controls stay in normal flow while
compact, with wrapping for large text. Header and content share one scroll surface;
the compact header becomes sticky after scrolling. Hidden sheets
remain invisible after closing, preventing a second strip below the search bar.

Station labels use measured full text widths rather than the previous 190/110px
caps and ellipsis. Collision placement tries alternate sides; a name that cannot
fit is hidden completely while the original symbol stays operable. Cached widths
are measured when text changes, and unchanged camera refreshes reuse them.

## Sheet gestures and mobile toolbar

The half/full service and transport sheets share one gesture owner. A 44px handle
supports click, keyboard and pointer drag; a 32px directional drag changes the stop.
Service-header and content scroll together, retaining a sticky compact header.
Trackpad wheel input over a fixed transport header forwards to its content area;
any remaining wheel distance continues after an oversized header reaches its edge. A cancelled drag restores its
previous stop and disposal removes all gesture state/listeners.

The result drawer now interpolates its compact 35px radius to the open radius and
animates the navigation width with the search field. Dragging a compact drawer
reveals the results immediately rather than stretching an empty capsule. Resize
observations do not interrupt active drags. A deliberate 48px swipe advances a stop
when the nearest-height calculation would otherwise leave it closed.

The credits info action sits inside the city-name capsule, retaining its menu
entry and startup attribution behavior. The three right-side map actions share
the same grouped surface on mobile and desktop.

Compact metro line-code badges use the route colour with white lettering:
A orange, B/B1 blue and C green. This CSS presentation applies to both engines;
rail plaques and the separate physical metro signs retain their existing styling.

## Navigation row and desktop opening

Back and Close now share the grip row; category, bookmark and title remain below.
The retained service controls are bound once by the shell and preserve service /
place-chooser history. Utility and transport sheets use the same top-row layout,
with titles below it. The resize handle keeps at least 44px width/height and has a
separate hit area from Back/Close.

Selecting a service or transport card on desktop (960px+) opens it directly in
the expanded state at the left side: 420px wide and 85dvh high, 24px from the left
and 12px from the bottom. The handle can reduce it to the preceding map-side half
sheet. Navigation has 8px of top padding above its 44px controls. Mobile selection still opens at half height and expands to 85dvh.
This changes the existing sheet's initial size and CSS frame; map/content remain
mounted and existing request and navigation contracts are reused.


The menu's Data and licences entry follows GitHub as a standard settings row,
with the existing document icon, translated description and navigation arrow.
The redundant Helpinet coverage link was removed from the menu; its underlying
page and the detailed source/licence summary remain available.

Open result drawers reserve 20px for the 4px grip, giving 8px above and below it.
The search row starts below that area; compact closed-bar spacing stays unchanged.

Delivery verification on 2026-12-02: configured Complete profile182 passed,
0 failed/blocked/skipped, including30 browser journeys, offline and PDF stages.
The full local report is retained outside Git in
`.local/bottom-sheet/delivery-complete.json`. Physical-phone and live location
provider acceptance remain separate from this developer verification.


## Service preview actions — 2026-12-03

The preview leads with the name, then directions and one contact kind,
choosing a telephone number, email and website in that order. One active usable
contact per kind is selected, preferring service contacts over place fallbacks;
missing contacts never produce a dead quick action. Opening status, available
reference distance, category and source follow the actions. Service kind/address
remain as supporting text, with full hours, contacts and provenance below.

The persistent footer contains collection choice (+), a quick Favorites toggle,
and a native disclosure with directions, phone, email, website, report problem
and disabled Add photo / Coming soon. Unavailable contact kinds are omitted from
the complete menu. Collection choice reuses the saved-list picker and cached
copies; the footer bookmark operates on Favorites alone, independently of other
list memberships. Existing list-row bookmarks keep their collection picker.
Directions on both surfaces retain Google Maps and in-app walking; Escape closes
the options disclosure first and returns focus to its trigger. No photo upload
endpoint, dependency or data schema was added. Labels cover all five app languages.

Validation: Complete passed182/182 checks (86.535s, exit0), including31 browser journeys, offline and PDF stages. A focused mobile menu test additionally checks expanded directions remain inside the half card.


Screenshot clarification, 2026-12-03: header metadata now forms four labelled
summary cells (Hours, Distance, Category, Source), switching to two columns below
361px. The opening value is concise with its full transition in the title; timed
refreshes use the same presentation helper. Uncomputed reference distance is omitted.
Report error moves from the options menu to the end of the scrollable content,
using the existing contribution URL. Manage this service is a disabled Coming
soon option in the three-dot menu; no ownership/authentication flow is implied.


Action refinements, 2026-12-03: category badge/icon again leads the title, with
service kind as a small subtitle below it. Quick actions alternate dark and
outlined surfaces. Directions has a disclosure chevron and an absolutely
positioned adjacent menu, preserving summary layout (a single-action row uses an
overlay below the button). The footer uses icon-only collection add, quick
Favorites, Share and options. Accessible action names remain present. Share uses
native Web Share when available, otherwise clipboard with a success notice; an
unavailable clipboard falls back to a selectable public link in a dialog. Shared
links contain only /map, language and public service id, without camera, query,
reference position or list state. Cancelling native share is silent.


Footer/dialog styling, 2026-12-03: the four controls share one centered capsule
at intrinsic width; its surrounding footer has no full-width border or separate
surface. The plus has no individual border. The existing native list selector
keeps its keyboard and change semantics, styled with the shared paper/line tokens,
rounded fields, down-open icon, Fraunces heading and dark primary action. The same
dialog styling applies to the manual-share fallback. No picker behavior changed.
Three existing browser journeys passed (10.1s), along with presentation unit,
ESLint and diff whitespace checks. Mobile/tablet screenshots inspected.


Mobile summary and scrolled identity, 2026-12-03: summary cells center their labels
and values. Only one preferred contact is prominent, always on a light surface;
remaining usable contacts stay in options. The toolbar is approximately178×46px
(previously216×58px) with44px touch targets. Initial service previews measure the
space through the summary plus navigation/footer, using at least half the viewport
and at most85%; a ResizeObserver tracks header/font/width changes. Transport sheets
retain their existing sizing. Expanded-scrolled service headers retain category,
subtitle and summary; quick actions/address collapse while content remains scrollable.
The preview still supports drag/click/keyboard expansion and restores its size on
cancel. At very large text sizes, the existing85% cap preserves a scrollable surface.

Final validation of the mobile summary/scrolled-header state: Complete182/182 passed,0failed/blocked/skipped,93.237s,exit0, including33 browser journeys plus offline and PDF stages.


Taxonomy/address refinement, 2026-12-03: service kind appears beside the category
badge as a taxonomy continuation (without duplicating an identical category or
facility name). Address sits immediately below the facility title and before the
quick actions. Both remain available in the scrolled header. Summary distance
resets legacy auto margins so its value is centered like the other cells. In the
two-column narrow layout, a single final cell spans the full row and is centered.
Focused browser coverage includes an actual geolocation-derived distance,
three-cell narrow orphan centering and the address/action order.


## Retained-map navigation boundary — 2026-12-03

The Rome 3D basemap was extracted for12.234,41.655–12.856,42.141, while the
territory fallback exposes11.5,41.0–13.7,42.7. Its PMTiles header retains world
bounds and cannot identify the extract's true coverage. The style owns the retained
basemap extent; camera maxBounds intersects it with the selected territory.
A synchronous Mercator viewport guard also constrains tilted/rotated corners,
adjusting center/zoom before paint and on resize, with bounded recursion and owned
listeners. All catalogue services and counts remain unchanged. The global 2D tile
map retains its existing territory constraint.

The decision on out-of-coverage services is tracked in
[EGI-222](https://linear.app/aquaradja/issue/EGI-222/decide-how-services-outside-the-served-map-area-affect-coverage-and): expand coverage, exclude them from current-map counts, or serve them through
another map. No choice or data exclusion is implemented here. A future different
3D data set must provide its matching coverage extent rather than reuse Rome's.

Validation:182 Quick checks passed (20.691s,exit0). Real vendored MapLibre on the
local4349 preview passed324 edge/zoom/pitch/bearing combinations at996×741,
675×741 and390×667; every visible ground bound stayed in the retained extent.
The local harness is retained under `.local/bottom-sheet/camera-boundary-check.cjs`.

## Browser regression alignment — 6 December 2026

The current behavior described near the top of this document supersedes the
historical 3 December notes about a sticky compact service header. Integrated
`a71cc00` keeps the full title and quick actions in the content scroll;
`adeca05` pins the separate section navigation. Browser coverage now checks the
actual scrolling and pinned geometry on three mobile widths, plus restoration
of the original header/summary when returning to the top. Startup credits use a
controlled browser clock for their existing five-second collapse. These are test
corrections against the integrated UI; no map product behavior was changed.

### Canonical browser corrections (EGI-231–236)

The location sheet reuses the shared half/full resize handle. Its autocomplete
occupies space in the scrollable body and shows at most five suggestions; manual
reference actions follow the results and are never covered. The API still returns
at most ten candidates. Visual-viewport resizing keeps the sheet above a keyboard.

An unpositioned map opens over Piazza Venezia at zoom 13 in both renderers. Explicit
reference points, service links and the one-use view handoff retain precedence.
Back reduces an expanded standalone service to its preview; a service opened from
a list/site chooser returns to that recorded origin. Close dismisses the sheet.

Canonical place IDs still group services authoritatively. The r0.15 visual fallback
also groups published in-person or itinerant meeting points by the same complete
address in the selected area, across names/providers/coordinates. Postal codes and
punctuation do not distinguish an otherwise identical address; civic numbers and
municipality remain part of the key. Protected, remote/directory and unlocated
records cannot acquire an address-based group. IDs, source coordinates and database
records remain unchanged. Markers use a stable existing sibling's point. Distinct
addresses continue to have distinct fan targets even at identical coordinates.

Transport mode hierarchy applies to eligible stops within 500 m: metro, rail,
tram, bus. Within each mode, nearer stops come first. Beyond that common window,
the existing 130% distance preference remains. This replaces the earlier 300 m
metro-only floor following the user's visual review.

Changed-path measurements on the retained 594-service catalogue (Apple M4, local,
100 warmup +1,000 measured iterations, no concurrent suite) compare accepted
app d227db5 with 19e4e31. Shared site reset+grouping p95 changed from 0.504 ms to 1.467 ms
(578 authoritative groups → 418 conservative visual groups). Grouping/ranking the
25 line rows near Vittorio changed p95 from 0.030 ms to 0.039 ms and correctly selected
metro at 74 m ahead of bus at 19 m. These are pure-module timings, not browser frame-rate or
end-to-end HTTP measurements. Retained raw samples/reports live outside Git under
`.local/map-browser-corrections/` in the workspace.

## Card and preview refinements (EGI-237–244, 6 December 2026)

The summary replaces the repeated category with at most two nearby stops of different
modes, retaining backend priority. Each row uses the shared mode-only transport chip and readable stop name;
line codes and walk estimates remain in transport details. It reuses the detail request and
ignores replies for detached service panels. A named public `organizer` relationship
supplies the optional organizer cell; missing links produce no cell. Source details
remain under Sources. The two generic publication/calendar advice paragraphs are
removed without changing opening calculations or retained verification facts.

The latest user clarification keeps the card and top navigation opaque paper.
The lower toolbar container is opaque in reduced mode, masking the section anchors,
and transparent in expanded mode; its inner toolbar retains the original surface.
The scroll surface keeps initial/end padding so all text remains reachable. No glass or fade remains.
Sticky tabs remain below the navigation controls. Summary cells align vertically.
Map controls are hidden while a sheet is open and restored on close.

Fan membership uses the collapsed 30px visible glyph at its original projected
foot, independently of the 44px touch target and raised selected head. Captions are
always visible; their measured size participates in collision/edge/control clearance
and pagination. Fan pins have no extra outer disk or shadow: the ordinary30px symbol
sits inside a transparent44px hit target. The pagination button keeps its readable surface.
While a service detail is open, only siblings in its actual overlap
group are hidden and made inert; unrelated nearby pins remain interactive. Closing
or disposing the detail restores the original targets.

Metro chips share one rule with station markers: white M on red, white A on orange,
B/B1 on blue and C on green, retaining accessible mode/line text. Focused-transit
and walking previews share a return control below the global header (docked into
an open sheet when needed). Return or Escape cancels active preview work and restores
the first preceding navigation camera, including 3D inclination. Nested previews
retain that camera until the last owner releases it; 2D stays 2D. No reload or
forced timeout occurs, and discovery/reference/list state remains owned by the page.


## Visual review corrections (6 December 2026)

Site choices reuse the normal service-list renderer (including Fraunces titles,
opening state, transport badges and favorite control), adding up to three existing
access conditions with uncertainty labels. The shared address sits below the main
site title; the count is aligned at the reading end beside that identity block.
Individual addresses remain on rows when the site has no common address.
No source fact or organizer is inferred.
Transport headings stay centred; directions and explicit departure lists align to the reading edge, one time per
row, with real-time and scheduled lists kept distinct. Delay annotations stay with
their arrival. The first upward touch/wheel gesture expands a transport sheet;
subsequent gestures scroll its body like service details.


## Shared transport groups (r0.6)

`features/transport/badges.js` owns mode names, palette, group rendering, busy-group
disclosures and line chips; `transport-badges.css` owns their visual treatment.
Legend, regular/saved/site service rows, service stop summaries, nearby/origin
stops, transport headings and departure identifiers consume it. A direction uses
the line subcomponent while its sheet heading groups the mode once.

Every mode has a separate filled mode box. Metro lines retain filled own-color
boxes; train/tram/bus lines have white boxes with colored text and borders. Current
rail colors are unverified preview conventions (including Metromare blue and
Roma–Viterbo brown from the importer); shared chips and path styles use train green
instead. This does not rewrite source captures or importer outputs. Tram uses T or
Tram, Metro uses M or Metro, never a repeated symbol plus name.

Cards and lists display every line up to three per mode. Above three, an inline
button shows the total and expands/collapses the complete set; it never chooses an
arbitrary subset. Native buttons support Enter/Space and expose aria-expanded;
delegated handling is tied to the transport lifecycle. Service-list transport groups
are siblings of the selection button, so expanding lines does not open a service
and interactive controls are not nested. Hidden lines retain their route identities.

Map symbols use only the shared mode box at every zoom, including highlighted,
hovered and focused markers. There are no route-code labels along selected paths;
paths remain visible/selectable and stop names remain available. Native physical3D
paline remain scene objects; accessible overlays show the mode only. Map density is
independent of how many lines serve a stop.

The bulk `GET /api/preview/transit/places` retains its existing fields and adds
per-place `mode_groups`: the first ranked represented stop for each mode, with
`mode`, `stop_name`, `stop_ids`, `distance_m`, `walk_min`, and all known `lines` at
that represented stop. Line projection keeps `route_id`, `mode`, `code`,
`display_code`, `color`, `night`, and `untimed`. Lines from other stops are not
merged into that stop. Empty input yields an empty array. Existing ranking,
calendar/source availability and the two-distinct-stop header limit are retained.
One spatial scan retains calendar-qualified stop calls alongside legacy nearest-route
rows. Group enrichment uses those calls only for already represented physical stops,
so a route is not lost when it also serves a nearer stop elsewhere. The internal call
collection is stripped before HTTP serialization; origin departures also cover these
represented-stop memberships. Rows do not trigger individual
HTTP requests. Older summary payloads retain a representative-line fallback.


### Legend and transport-card corrections (r0.7–r0.8)

Each legend row has a native named checkbox beside its shared colored mode badge,
with no repeated visible label, route codes/counts or technical zoom/detail text.
Only map overlays use compact symbols: M and local SVG train/tram/bus pictograms.
Elsewhere, train/tram/bus show icon+name inside the colored mode box; Metro shows
Metro alone. Original readable route-label sizes are restored (the40% trial is
superseded), retaining2px gaps,26px mouse and44px coarse-pointer targets.

The transport sheet moves the provided public stop code below the centered stop
name, with no redundant Fermata label. Entrance-specific provenance is retained.
Green live dots sit inline beside each actual live arrival; scheduled rows keep the
same readable size and all existing values, without a scheduled-times heading.
Source/realtime footnotes, calculations and live/scheduled distinctions remain.

Only metro/rail appear in the service-header nearby-stop summary, one represented
stop per mode, at most two, including both modes of a mixed interchange before a
farther duplicate. Bus/tram remain in full access details and other complete lists.
The empty summary has an accurate metro/rail-specific message in all five locales;
it does not claim that surface transport is absent. Native3D physical signs remain.


### Useful scroll expansion (r0.9)

Transport cards expand on upward content gestures only when the body or heading
has content remaining below its current position (one pixel of geometry tolerance).
Overflow is read on each gesture, so async arrivals and opened alert/line disclosures
are considered. Fitting/empty cards retain native wheel/touch behavior. Explicit
handle, keyboard and drag controls remain available; their sizing/reset logic and
other sheet variants retain the existing capability flag. The optional content
predicate belongs to the transport sheet and is applied only to automatic gestures.

### Compact service results (r0.10)

The legend restores A/B/B1/C together beside Metro using the shared line renderer
and palette; this fixed key does not collapse four entries into a count. Other
legend modes still have no example route codes. Checkbox behavior is unchanged.

Ordinary, saved and site service rows reuse one compact left-aligned layout. At
wide widths, nearby metro/rail metadata sits beside the service identity; below
520px it wraps beneath it without a separate transport section. The same summary
projection serves header and list, at most one stop per metro/rail mode, no surface
transport or walking estimates. Bus/tram remain in full access details. This changes
presentation only; the complete bulk projection, source identities and request count
are unchanged. Shared chips and busy-group disclosures retain their normal behavior.

Unknown opening status is hidden in rows and header cells, including timed refreshes;
known open/closed state and actual schedule evidence remain. Empty hours sections
and their anchors are omitted. Nearby-summary cells appear only with known eligible
stops. Empty transport timetable placeholders are omitted while stop/line identity,
alerts, provenance and explicit loading failures remain visible. Missing timetable
information never implies a closed service or absence of transport.

### Icons and category browsing (r0.11)

Transport overlays retain only shared compact mode icons at every zoom. The scheduled
transport owner no longer creates physical stop signs in either the custom scene or
native extrusion fallback, and no longer fetches the entrance-sign snapshot. Station
platform grouping, source coordinates, names, routes, keyboard selection and departure
sheets remain; the independent shared live-vehicle scene remains available. Leaflet
icons also retain their normal centered anchor without decorative stems.

The compact list header stays visible while results scroll and contains the result count and one horizontally scrollable row of
category badges. Multiple categories share the existing union filter with the full
Filtri panel. Esplora/Explore clears categories and their associated offer, meal and
level refinements; independent search, source and other filters remain. Both category
surfaces reuse one renderer and filter state, with native pressed buttons and normal
keyboard focus. Reconciliation retains surviving focused controls and horizontal
scroll position. Narrow and RTL views keep the strip inside the panel.

The ordinary Servizi heading remains an accessible, visually hidden focus target;
saved-list names and return controls retain visible context. Sorting, reference-point
selection and active-filter status are in Filtri, reached from the existing map button.
The header has no duplicate filter button, ordering toolbar or empty status prose.

### Category states and shared row actions (r0.12)

Category color fills the entire choice button. With a category subset selected,
excluded choices invert to white with category-colored border, label and SVG-mask
icon; selected choices retain white contents on category color. Esplora keeps the
all-category filled view and existing independent multi-select/reset semantics.

Service rows omit the duplicate Oggi intervals and source-name boilerplate, while
retaining known opening state, organizer information and saved-copy notices. Sources
and full schedules remain in service details. Metro/rail metadata sits at the start
beneath the address at every width, with disclosures outside the selection button.

Rows reuse the detail toolbar renderer in compact mode: add to a list, independent
quick favorite, and the same options menu; no Share. Bookmark IDs remain unique by
surface, favorite membership is synchronized, and the collection picker preserves
independent list membership. Delegated actions survive row reconciliation. Row menu contents are rendered on first opening through the shared options renderer, avoiding one full contact/menu subtree per result. Compact
menus open within the scrollable list, remain keyboard-accessible and retain the
existing contact/directions and unavailable-action behavior. Coarse-pointer targets
remain44px. The full detail toolbar is unchanged and retains sharing.

Retained copies in any named collection can supply row options and quick favorites
when absent from the current public catalogue. Resolve them through the same saved
projection as their visible row; unknown opening status stays unknown. Quick-favorite
changes rerender a visible saved library and preserve independent named-list copies.
Favorite controls await that asynchronous render before restoring keyboard focus to
the replacement control, or to a surviving saved-row control when a quick row disappears.

### Subcategories, modal actions and multi-service symbols (r0.13)

Exactly one chosen category exposes a second, smaller horizontal row of its existing
offer/prestation choices. Tutte/All is initially selected; choosing one offer excludes
the others in that category, further choices combine by union, and Tutte restores
the whole offer set. Removing the last included offer also restores Tutte. This uses
the same exclusion state as full Filtri, including its existing unclassified-service
behavior. With multiple categories the subordinate row is hidden; refinements remain
available in Filtri and reappear when one category remains. Esplora still clears them.
The row is omitted when no applicable offer choices exist. Independent filters remain.

The compact row capsule is vertical at the logical end and centered against the entire
row, including its nearby metadata. Full detail actions remain horizontal. Options
from both surfaces open one native modal styled like the collection picker, with a
service name, explicit close and shared directions/contact/unavailable actions. Modal
contents render on demand; keyboard trapping, Escape and focus return use the native
dialog. Directions disclosures retain their own first Escape; in-app walking closes
the modal before navigation. Published and retained-copy lookups remain shared.

A place with multiple services uses its category icon/color when every complete
sibling shares one category; mixed categories use the approved counters icon and
continuous rainbow frame. Both retain their total service count and the ordinary
highlight/shadow. Filtering one category out cannot recolor a genuinely mixed place.
Shared 2D/3D/fan markup uses the complete siblings (r0.15).

### Colorful service-place markers and concise rows (r0.14)

The approved multi-service glyph is one shared charcoal roof/base over three
red/yellow/blue counters with white openings, retained as a simple local SVG. Its
neutral circle and classic continuous rainbow frame reuse the ordinary marker
highlight and shadow, source anchor, expansion geometry and dynamic total count.
It replaces the earlier overlapping-panels glyph without changing site grouping.

The category stripe spans the entire compact row, including its transport metadata.
Requirement/access-condition tags are omitted from ordinary/saved/site-chooser rows;
full facts remain in service details and out-of-filter sibling context remains visible.
Opening boundary labels use weekday and time without numeric date, retaining civil
today/tomorrow, timezone/DST and expiry rules; complete schedules/provenance dates
remain unchanged. Shared nearby summaries use M for metro and the train icon for
rail, separate line chips and bold stop names, without a visible Fermate vicine
heading. Accessible group labels remain; full access/transport cards/legend keep
their expanded mode names and missing metadata still produces no empty block.

### Shared addresses and compact interactions (r0.15)

The chooser uses a title shared by all facilities, otherwise their common published
address as the title (without repeating it below). The count follows that title and
wraps naturally. Shared metro/rail metadata appears once beneath the heading, never
on each chooser row; late bulk summaries update it without recreating the choices.
Each service retains its own title, contacts, schedules and detail navigation.

Options modal actions show the actual dial number, email or web URL, retaining the
same safe targets and preferred contact selection. Preview quick actions are unchanged.
Wrapped rail mode/line groups are centered within service summary cells. Closed
summaries show a red dot; open summaries use brighter green text and a green dot.

A vertical wheel/upward swipe over half-height results reveals the full drawer only
when hidden results remain. Horizontal category gestures, full-height result scrolling,
keyboard/handle controls and empty lists retain their behavior.

### Clean browsing rows (r0.16)

Main result rows and place chooser rows omit the vertical action capsule entirely,
releasing its grid column. Selecting a row still opens the single-service card,
which retains collection choice, quick favorite, Share and modal options. Dedicated
saved-library management rows retain their controls and membership behavior.

Single-category browse chips, including Tutte and excluded choices, never use
strikethrough. Their existing pressed state, filled/outlined color and filter/reset
semantics are unchanged. This supersedes r0.13–r0.15 browsing-row capsule styling;
no taxonomy or data-contract change is implied.

When resettable filters are active, Clear filters floats immediately above the
compact/half drawer, centered on its width. Full results and other sheets conceal the floating
control. It uses the existing reset policy (including query and category refinements,
retaining the selected source), restores handle focus and hides once reset. Labels
are localized in all five interface languages. No new filter state is introduced.

### Translucent map reset (r0.17)

The floating reset reuses the map control surface (background alpha0.76), keeping
text opaque and the44px target. Full-height results contain no reset button;
the former inline duplicate/count-row layout was removed. Reducing the drawer
restores the floating control when resettable filters remain active. This supersedes
the r0.16 full-height inline presentation without changing reset policy or labels.
