# Local Rome address catalogue API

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
