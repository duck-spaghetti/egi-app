# Community Geocoder

The independent Python `Geocoder` owns address resolution. Its public methods are
`normalize`, `read_coordinates` and asynchronous `resolve`; no HTTP request context
is required. The dedicated router and workers consume this same interface.

## Resolution and evidence

The authorized registry runs before providers. A unique verified civic point ends
resolution with zero provider calls; competing points stop for review. Source
coordinates remain attributed, unverified claims. A conflict with the registry is
visible. Reading an existing point does not launch redundant provider requests.

Outcome, assessment and precision are independent. An exact provider match is a
`reliable_candidate`, never an editorial verification. A building point is not an
entrance. Confirmation and publication use existing Community editorial operations.

The M2 geography endpoint delegates to the class and retains its existing
`verified`/`candidate`/`ambiguous`/`manual` response. Approximate points are not
presented to old clients as precise points. Its retained decoder has no network
fallback. PostgreSQL's actual civic key remains the final equality authority.

## Development checks

Run `python -m unittest -v tests.test_geocoder tests.test_community_geocoding` in
the application environment. Native civic regression uses the composed M1/M2
schema selected explicitly by `EGI_DATABASE_REPO`; fake registry tests do not
establish PostgreSQL behavior. The integration manifest pins that native schema.

Specification and execution: Linear Geocoder technical specification r0.1,
approved C1–C6; EGI-179–186. No live enablement, new dependency, schema change or
remote delivery is implied by these operations.

## Local HTTP operations

Authenticated moderator/admin POSTs to `/api/geocoder/v1/normalize` and
`/api/geocoder/v1/coordinates` use the existing same-Origin and form-token checks.
Bodies are streamed with a 16 KiB bound; unknown outer fields are refused.
Coordinate values are diagnosed separately from invalid request shape.
Login/logout maintain a second narrowly scoped session cookie for this router;
existing sessions need to sign in again to acquire that cookie. No cookie is
expanded to every application path. Private responses use `Cache-Control: no-store`.

## Registry adapters

`EditorialRegistry` opens a freshly verified transaction for each lookup/comparison
and releases it before provider work. `ConnectedRegistry` preserves the retained M2
transactional caller. `AssignedRegistry` accepts a claimed M4 record and its literal
source span; it calls only `preparation.school_civic`, never the unrestricted
lookup. Its request components must match that bound address. The worker connection
must remain in the same active claim transaction and use sync mode. The DB owner
retains all existing permission and literal-source validation rules.

## HTTP transport

Nominatim accepts an injected HTTP or retained-response transport. Both feed the
same decoder. The live-capable transport uses the already adopted `httpx` runtime,
with async streaming and total operation cancellation; no dependency was added.
It limits decoded responses to 512 KiB, uses an eight-second operation deadline,
and performs no implicit retries. A successful empty reply has a one-day TTL;
other successful replies have a 30-day TTL. Failures never become empty results.

Private owner-only files are atomically replaced. Cache identity includes the
provider, full request and caller disclosure scope. A same-host cache lock
coalesces duplicates and bounds cache-file cardinality to 10,000 response keys.
This conservative initial coordinator serializes cache misses even for distinct
queries; performance measurements must account for that. A shared rate file uses
the existing address search format so aggregate starts remain bounded. Rate-limit
cooldown is distinct from result caching. This is not a canonical address registry.

The default application configuration still uses replay/manual-only. Live-capable
code does not authorize live enablement. Multi-host coordination needs a separate
operator decision before running across hosts.

## Fallback

Photon shares the HTTP/replay seam and decodes GeoJSON into the same candidate
values. An exact municipality/street/full-civic match can stop at a unique building
candidate. A competing exact point stops for review. Missing civics and unsupported
suffixes cannot become reliable through provider scoring. Approximate suggestions
are selected only on the requested street and municipality; unrelated points stay
unselected. Lower-precision and failed attempts remain attributable observations.

## Resolution router and confirmation

`POST /api/geocoder/v1/resolve` accepts one `address`, optional source `coordinates`,
and paired optional `row_id`/`input_revision`. A supplied worksheet head is checked
with the existing permission-aware M2 projection before and after provider work.
The registry opens short transactions; a concurrent row edit produces 409 instead
of a stale proposal. Permission revocation is rechecked even for unscoped searches.

Outcome `deferred` uses HTTP 429 with safe retry information; technical failure
without a usable result uses 503. Missing/ambiguous/approximate results use 200.
The two existing M2 browser callers now consume this router. The old geography
route remains a compatibility entry point to the same class for retained clients;
remove it only after those clients have migrated.

A selected proposal includes a per-session signed receipt. Explicit creation of a
location checks that receipt against the actual point and address. An edited point
must clear the receipt and become a new manual observation. The accepted candidate
snapshot (including provider, precision, digest, rule, timestamp when available and
reasons) is retained in existing governance verification evidence, independent of
cache eviction. Native tests establish this round-trip without new DB grants.

Operator settings: `EGI_COMMUNITY_GEOCODERS` selects a bounded provider subset;
`EGI_COMMUNITY_GEOCODER_CACHE` selects retained JSONL. The default is offline replay.
`EGI_COMMUNITY_GEOCODER_LIVE=1` exists only for separately authorized operator
activation; it was not enabled during development or verification. Private live
cache location is `EGI_COMMUNITY_GEOCODER_PRIVATE_CACHE`; the shared rate file is
`EGI_GEOCODER_RATE_FILE`. Do not send confidential addresses to public endpoints.
