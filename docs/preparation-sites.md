# Scoped preparation site transport

`local.build(sites=True)` explicitly mounts the private site reader/writer. The
ordinary app and existing compositions keep the opt-in disabled. B101 supplies
identity, per-operation scope, Origin/token verification and revocation; no actor
or role is accepted from a request body.

GET `/api/community/preparazioni/{preparation}/schede/{item}/sedi` accepts an
optional exact `version`. The reader uses RR and B115 membership checks, adding
current A095 factual geography in the same transaction. Historical versions never
receive current geography. A malformed/failed provider is an error, not a missing
point. Only factual display fields pass to Map/Community. Per-binding Geo actions
require the mounted factory's `site_review_version == 1`, the DB reader and actual
edit capability.

POST on the same path accepts only `expected_item_version`, `operations`, `reason`,
and `request_key`, with a 256 KiB transport ceiling. B115 owns the closed operation
grammar, membership, CAS, receipt and single version write. Reading or choosing a
site does not save. New addresses have no inherited point. Root binding versions
follow the service revision; site versions/proofs remain unchanged for untouched
sites. No public lookup receives a private item/place identifier.

Community uses C's selector/facts with an explicit binding. Map expands render-only
clones with `associations[{item_id,binding_id}]`, `site_id` and `site_namespace`;
logical list rows remain unique. A unique clicked marker association can carry
that explicit binding; a generic list click chooses none. Components/styles load
only for the opt-in data. C owns presentation and B owns transport/controller.

Native HTTP tests require `EGI_SITES_HTTP_TEST_DSN` naming a lightweight owned
socket-only B target with B101/B115. They verify real cookies, Origin/token, closed
payloads, CAS/retry, exact history, no inherited point and public invariants.
Browser and full semantic/public-site filter acceptance are tracked separately;
this partial checkpoint does not close M1/M2a or B113.


Selector identity: a view-model option always uses `binding_id`, assigned after
spreading source fields. Published facts also carry an `id` for the physical
site; that value must not overwrite the service/site binding identity. Selection
and marker associations continue to resolve the exact binding, including shared
sites and multiple bindings for a service. This does not change stored IDs.


A selected site's effective contacts and schedules are rendered through a local
header/action POI copy. Generic detail sections retain the unchanged common POI,
so the presentation can label them as common without relabelling selected facts.
An explicit empty contact/schedule override produces no fallback contact or
invented opening state. Header clock refresh retains the selected action view.
This view copy is never serialized into catalogue responses or saved-card data.
