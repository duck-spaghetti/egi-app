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
