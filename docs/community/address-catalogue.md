# Local Rome address catalogue API

The canonical map consumes this catalogue through a dedicated reader, independent
of its service directory database. Derived builds add display_label/display_address
while retaining original label/address/point semantics; the display spelling is
prepared by the importer and attributed to the active build's normalization version.

POST `/api/address-catalog/v1/map-point` accepts exactly the address request model.
It returns the attributable address result and a separate map_point: null or named
latitude/longitude with crs EPSG:4326 and source_crs EPSG:6706. Original point/kind,
method, membership, snapshot and build metadata remain unchanged. The restricted
database map_address operation resolves and transforms in a single pinned read
transaction. Existing body limits, no-store, safe errors and privilege limits apply.
No arbitrary SRID, provider or SQL is accepted. An absent point stays absent;
transformation failure is not a no-match.

## Canonical map search

The origin catalogue feature owns the attached accessible combobox and literal
inline completion. General search starts at three trimmed characters after 220 ms;
choosing a street allows civic refinement from its first digit. Tab/Right accepts
only a literal suffix at the caret end; fuzzy suggestions remain explicit choices.
Selection uses pinned catalogue IDs, never a formatted label. Enter submits a
selected address; a street-only submission explicitly requests an indicative point.
Civic interpolation is not enabled by this map UI. Missing coordinates and failures
retain the previous reference; stale snapshots require renewed selection.

The canonical address flow makes no external geocoding call or fallback. Manual
map choice and geolocation remain available when the catalogue is unavailable.
The reference coordinates and source/indicative description use the existing
one-use same-tab handoff on 2D/3D switches. Suggestions and their typed query are
not persisted. Both map modes use the same selected point for distances/walking.

The anonymous read-only API uses only the independently configured PostgreSQL
ANNCSU catalogue. Set `EGI_ADDRESS_CATALOG_DATABASE_URL` to a dedicated login in
`egi_catalog_reader`. Do not reuse the owner, loader, editorial or directory login.
The deployment owner creates/grants that login separately; application startup
performs no schema or role changes. Without this setting both operations return
503. Existing authenticated Geocoder routes retain their access requirements.

POST `/api/address-catalog/v1/suggest` with JSON `{"query":"ostiense"}`. Optional
fields: `street_id`, `snapshot_id`, `input_revision`,
`allow_approximate_coordinates` (boolean, default false). A selected street refines
civics from their first digit; general search requires three trimmed characters.
Names, types, abbreviations, complete addresses and tolerated typos share the
same database ranking. Results contain at most ten suggestions; selection remains
with the caller. Echoed `input_revision` lets callers discard obsolete responses.

POST `/api/address-catalog/v1/address` with `street_id` and `snapshot_id`, plus
optional `civic`, `input_revision` and the same approximation flag. A free civic
remains free; it is never inserted into ANNCSU. A stale snapshot returns 409 and
requires renewed selection. Identifiers are strings, snapshot identifiers UUIDs.
Closed JSON objects, text up to 200 characters and a 16 KiB streaming body bound
are enforced. URL query parameters, duplicate keys and coercion are rejected.

Coordinates are classified independently of membership: `source_civic`,
`interpolated_civic`, `street_representative` or `absent`. CRS is EPSG:6706
(RDN2008/ETRF2000), not silently relabelled WGS84. Approximation uses database-owned
same-street/same-parity surrounding plain numeric anchors at most 200 m apart in
EPSG:7792. No extrapolation or suffix interpolation occurs. The representative
street point is an existing source access near the access-distribution centroid.
Neither kind promises entrance accuracy. See the database address catalogue guide
for provenance, method and refusal fields; ANNCSU supplies no postal code here.

HTTP 200 includes found, no-match and insufficient-input outcomes. Errors use
`schema_version`, safe `code` and opaque `request_id`: 404 missing street,
409 snapshot changed, 413 body too large, 422 invalid input, 503 unavailable local
catalogue/database, 500 unexpected application failure. Every response is
`Cache-Control: no-store`. The API does not retain searches, log request bodies,
cache results or invoke an external geocoder. Uvicorn access logging remains off.
Deploying behind a proxy requires the same no-address/no-IP logging policy.

The adapter opens one dedicated read-only transaction per request, with a 3 s
connection timeout and 3 s statement timeout. JIT compilation is disabled locally
for these short interactive transactions to avoid per-request compilation cost. It has no connection pool or query
cache; synchronous DB calls run in Starlette's bounded worker pool. All snapshots,
ranking, civic equivalence and point classification remain database responsibilities.

The full Rome acceptance measurements and their limits are recorded in the
[performance report](address-catalogue-performance.md).

The location sheet can expand using the shared sheet handle. Canonical-map
suggestions now occupy their own layout space and are limited to five displayed
candidates; the API limit remains ten. Remaining manual reference controls follow
the results in the scrollable body rather than being covered by a floating menu.

The five-result menu shares the address input's grid column and starts flush below
it. Actual wrapped row heights determine its size; the surrounding sheet scrolls
when viewport/keyboard space is insufficient. Result counts are announced through
the visually hidden live status rather than displayed between field and results.
Errors and action-required messages remain visible. Ranking, the API's ten-result
limit and ambiguity checks over the complete response are unchanged.


During replacement searches, the last result set is inert and the location panel
retains its largest recent size. After two seconds without replacement results it
can shrink; current results determine natural height once that interval ends.
Escape, explicit selection and dismissal release the reservation immediately.
Viewport/keyboard resizing clamps the held size. Manual reference buttons retain
space below the scrollable results when available; very short viewports scroll
the body so those actions remain reachable. Actionable errors stay visible.
