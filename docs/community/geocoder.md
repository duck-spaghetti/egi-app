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

## Acceptance and integration handoff

The final review compared the Geocoder changes against the pinned M1/M2
prerequisite composition. Independent Standards and Spec reviews found and then
verified remedies for scoped-receipt consumption, registry deadlines/cancellation,
replay eligibility, effective configuration identity and malformed numeric input.
Database operational failures have safe class-level outcomes; permission denials
remain denials. A worksheet-scoped result cannot issue an unscoped confirmation
receipt. Confirmation of a scoped result must use Community's existing guarded
revision flow.

Native worker acceptance reuses the original M4 delivery fixture in a fresh private
composition. `checks/geocoder_worker.py FIXTURE INSTALLED` copies only the installed
Geocoder into that owned fixture and adds assertions at the existing claim seam.
It checks a verified hit with no external call plus foreign-row/address/literal
rejection. M4 logins need no new privilege, including no `civic_key` grant.

`checks/geocoder_timing.py --output REPORT` measures the retained M2 implementation
at its pinned commit, current class and authenticated router on one temporary native
fixture. It separately reports cold fake-HTTP and warm technical-cache timings.
Measurements are local observations; they say nothing about provider coverage or
live latency. Tests include independent interpreter processes sharing the cache.

| Acceptance | Evidence |
| --- | --- |
| AC01–03 | Public class tests and native router/class parity; local operations have no transport path |
| AC04–06 | Native civic equality and M2 regression, conflicting verified/source points, zero-call assertions |
| AC07–08 | Shared decoders, exact fallback, missing-civic and competing-point scenarios |
| AC09–10 | Source provenance/conflict, typed coordinate formats, huge/non-finite/invalid pairs |
| AC11–12 | Native session/CSRF/body/schema cases and installed M4 assigned-record probe |
| AC13–16 | Fake HTTP/replay, explicit failures, scope separation, cache reuse and cross-process coalescing |
| AC17 | Concurrent worksheet edit returns 409; native SQL deadline; scoped receipts cannot enter unscoped forms |
| AC18–19 | Explicit confirmation evidence round-trip, shared-site regressions and M2 browser consumers |
| AC20 | Installed native router and worker probes, configured profiles, review and timing reports |

The parent chat consumes the class or the dedicated router; no guided-prototype
files were changed. Reuse `outcome`, `assessment`, `precision`, `selected`, diagnoses,
attribution and `input_revision` rather than inferring precision from coordinates.
Existing sessions need a new sign-in to obtain the dedicated cookie. Live enablement,
real quality evaluation and any multi-host deployment remain separate decisions.

## r0.2 class-only laboratory extension

The r0.2 extension is independent of Community consumers. `normalize` preserves
its legacy `AddressInput` result; text or common structured dictionaries return
`AddressNormalization` with street/civic/city/province/zip/country, original input,
formatted address, per-field provenance, changes and ambiguity diagnostics.
Unknown fields remain null. The deterministic Italian baseline recognizes its
explicit street-type dictionary and conservative case/word boundaries; it does
not claim postal validation. Province abbreviations are metadata, not guessed
province names. External reconciliation remains an asynchronous resolution task.

`FreeTestTransport` adds same-host persistent daily and session request-start caps
above the existing HTTP/cache seam. Cache hits do not consume an outbound start;
failed outbound calls do consume a reservation. `PolicyProvider` rejects unsupported
operations or missing credentials before transport. Operator caps are conservative
local limits and cannot establish remaining account quota used by other systems.

`autocomplete(AutocompleteRequest)` returns typed, revision-bound suggestions.
It uses only configured autocomplete capabilities, enforces country and explicit
city filtering, bounds suggestions to five, and rejects superseded results. A
street suggestion remains a street with an absent civic. The retained Nominatim
adapter declares resolve only and cannot become an autocomplete fallback.

The standalone `free_test_catalog` constructs Photon, Nominatim, Geoapify,
LocationIQ and OpenCage without changing application configuration. Server-side
keys are `GEOAPIFY_API_KEY`, `LOCATIONIQ_API_KEY` and `OPENCAGE_API_KEY`.
Unconfigured adapters report `not_configured`. Geoapify and LocationIQ support
address autocomplete; OpenCage is geocoding-only. LocationIQ's free response cache
is bounded to 48 hours, independently of the other adapters' 30-day local TTL.
All share conservative 100-start/provider/day and 50-start/session caps; quotas
used elsewhere remain the operator's responsibility. No account, billing or live
activation is implied by constructing the catalog.

Constructing `Geocoder(..., comparison=True)` is an owner-only lab experiment
plan, not a browser override on the existing application router. `resolve` first
checks its registry/source baseline and otherwise retains each configured provider's
independent result and elapsed time under one total deadline. Agreement is not a
vote or verification. Common-address resolutions expose requested and reconciled
fields separately. Autocomplete selections are opaque, scoped to the same class
instance, expire after five minutes and are invalidated by a newer query or edited
address. Existing source coordinates remain explicit unverified claims.

The approved catalogue plan can construct
`Geocoder(..., comparison=True, reexamine=True)` after an intentional editorial
request. This trusted constructor setting preserves the complete registry/source
baseline and evaluates each configured provider even when that baseline has a
point. It retains actual registry matching and the same provider limits; it does
not replace the registry with an empty fixture. Failed provider research leaves
the baseline intact. Ordinary callers and the existing router retain prudent
reuse. The configuration fingerprint distinguishes reexamination from ordinary
comparison. No browser flag, automatic lookup, verification or saved revision is
introduced by this class setting.

Final review remedies preserve accepted 12/A=12A comparisons before conflict
classification, bind selected geometry to ZIP/province as well as full civic/city,
cancel and await superseded autocomplete provider work, and retain unattempted
rows for every selected comparison provider after a deadline or baseline stop.
Public method annotations reflect both common and legacy results. The lab shares
the application's configured aggregate rate coordinator and invalidates selections
when its provider plan changes. Credentials are stripped before technical cache
identity is computed; rotating free-plan keys for the same provider/scope does not
create credential-derived identifiers. Clear private cache if switching accounts
with incompatible data-retention rights. No secret is serialized into results.

### Autocomplete geographic context and disabled state

Optional `AutocompleteRequest.region` is a hard returned-administrative-state
constraint; `prefer_city` is a soft ordering preference. Empty values preserve
existing callers. Lazio aliases Lazio/Latium/IT-62 are equivalent; a missing region
cannot satisfy the constraint. Rejected/unconfirmed counts appear in attempts.
Native coarse bounds (Photon/Geoapify/LocationIQ) and Rome focus (Photon/Geoapify)
reduce the search space where supported; stable Rome priority applies among returned
candidates without excluding other Lazio municipalities. This does not establish
independent geographic correctness or measured performance gains. With no providers
selected, autocomplete returns `disabled`, distinct from an empty online reply.
Photon street features can expose their street in `name`; the adapter retains this
only for street/highway features. The deterministic prefix dictionary also accepts
`pzza`, preserving the original source and its transformation trace.

HTTP 401/403 produces `provider_access_denied`, never a cached empty result.

Comma-separated street/civic text such as `Viale Stefanini, 15 Roma` uses the same
local civic grammar as an unsplit address. Only the immediately following numeric
part is reconciled; source input and existing suffix/ambiguity rules remain intact.
A parsed civic does not upgrade a provider's office/area result to building precision.

### Targeted local ANNCSU adapter

`geocoding.anncsu.Anncsu` adapts the existing restricted `AddressCatalog` reader
when explicitly selected by the server's geographic plan. It supports Rome/IT
without guessing a missing municipality. Suggested streets and map reads use the
same snapshot. Every candidate retains the catalogue/build metadata, original
EPSG:6706 coordinates and separately projected EPSG:4326 point. Source civic
coordinates remain candidates, without editorial verification or register writes.

Approximation is disabled by default. An explicit trusted opt-in allows
`interpolated_civic` as `civic_estimate` and `street_representative` as `street`;
interpolation cannot enter the precise-civic matching path. This policy contributes
to the Geocoder configuration fingerprint. No point for 12/G is inherited from
12/A. Missing source coordinates remain absent unless an allowed estimate exists.
Catalogue errors/snapshot changes do not activate an external fallback. Existing
ANNCSU street/civic autocomplete remains in the catalogue interface; this adapter
advertises only search. It is not automatically added to existing callers.

The pure adapter tests and `tests/test_geocoder_anncsu_native.py` cover this seam.
The native suite requires explicit `EGI_DATABASE_REPO`, deploys the pinned composed
provider on an owned socket-only cluster, and uses the actual `egi_catalog_reader`
role. `EGI_GEO_NATIVE_PORT` selects its isolated socket port (lane A: 55114).

### Durable catalogue consumer

`geocoding.reviews.CatalogueGeocoder` accepts B's already verified transaction
factory, the matching `CatalogueRegistry` factory, configured adapters and the
server-owned session/quota scope. It creates no session, chooses no database and
is not automatically mounted into the local application. The composition must
provide the reviewed D02 session/Origin/token boundary before exposing HTTP.

Opening an item or its history performs no search. An explicit search captures
matching item/geographic heads, the normalized question and the trusted provider
plan. All attempts are claimed atomically before provider work; a retry returns
durable progress and never restarts a claimed provider. Each database transaction
closes before provider waits. Registry queries reuse the existing cancellable
async lifecycle and retain the actual verification/address/location IDs. A legacy
coordinate-only registry reply cannot authorize verified reuse in this consumer.

Ordinary plans retain prudent baseline reuse and record why selected providers
were not called. Explicit reexamination/comparison preserves the baseline and
retains each configured provider result. Provider interruption, technical failure,
no match, quota/policy stop and cache state remain distinct observations. Integral
responses are not copied into the journal; structured facts and references survive
cache expiry. Candidate building precision becomes `civic_estimate`, rather than
an exact civic claim, at the journal boundary.

Selection calls only the DB decision operation. Root versus private application,
impact/version checks, receipts, civic verification intent and publication remain
owned by their existing A/B contracts. History summaries are separate from full
research details. The actual native consumer scenarios are in
`tests/test_catalogue_geocoder_native.py`, with explicit A/B provider selection,
real sessions/registry/transactions and controlled non-network adapters.

### Verified catalogue factory and internal routes

The catalogue consumer defaults to `TransactionRegistry`, using B101's actual
per-operation verified connection callback. Blocking SQL runs off the event loop;
its shared deadline sets statement_timeout. Cancellation targets only that active
connection, awaits rollback/closure and creates no separate editorial session.
Address equality uses A092's item-scoped helper instead of a private civic-key grant.
A093 supplies typed/current/public/frozen details without table SELECT privileges.
Multiple retained `source_places` remain source claims: `selection_required`
suspends an implicit bootstrap-location choice, including private derivations.

`create_geography_router(factory)` and `create_geography_view(factory)` in
`api.community.geography` are opt-in composition entrypoints. They do not mount
services or bootstrap their own session. The factory signature is
`factory(request, mutation=bool) -> CatalogueGeocoder`; it binds the route's
`preparation_id`/`item_id`, B session transaction and `sessions.quota_scope(request)`.
For safe page GETs B first calls its existing `sessions.bootstrap(request)` and
supplies `request.state.local_csrf`. B's middleware owns cookies, private/error
responses and explicit catalogue-context validation. Entering from the library
requires no catalogue selector; an explicit invalid selector is never ignored.

The page path is `/community/geografia/{preparation_id}/{item_id}`. Internal API
prefix: `/api/community/geography/v1/{preparation_id}/{item_id}`. Reads expose item,
plans, history, review and paged impact. POST search and reconfirm require exact
item version, mode, purpose, heads and request receipt. POST decision takes the
complete-preview digest plus the explicit decision. Search/confirmation remain
separate. Reconfirmation copies structured retained observations to new heads and
retains original references without provider calls. No actor, URL, DSN or credential
is accepted in a request body. Strict JSON is streamed to 16 KiB, rejecting duplicate
fields and non-finite constants. SQL failures produce fixed safe classifications.

Impact paging defaults to 50, maximum 200. Its SHA256 covers the complete ordered
DB preview, not just one page. The decision transaction rereads the complete array;
the DB operation locks and compares it again. A successful receipt retry uses its
frozen impact, so its own single-site fork cannot break a lost-response retry.
The browser exposes an explicit same-receipt retry after an interrupted request.
No automatic provider retry, civic verification or publication is introduced.

Native `tests.test_geocoder_local_session_native` composes exact B100/B101/B102
SQL and the delivered B session/library Python bytes without Git integration.
It uses a non-editorial operator role with no canonical table grants, controlled
providers, real journals/private writes and in-process ASGI. Source multisite
claims are carried through B's actual union rather than fabricated location IDs.
The page's first render performs no lookup or mutation. UI interaction/visual and
whole-set acceptance remain separate from this native evidence.

### Catalogue address autocomplete

The composition may supply one `CatalogueSuggestions()` per app instance using
`CatalogueGeocoder(..., suggestions=runtime)`. Without that runtime typeahead is
explicitly disabled. It adds no session, database table or dependency. The bounded
selection cache holds at most 128 inputs for 300 seconds; it never expires durable
research or decisions. It binds opaque selections to the server scope, preparation,
item, input UUID, exact item version, monotonically increasing query revision and
actual provider configuration. Same-intent retries coalesce; superseded operations
are cancelled before fresh results become selectable.

Configured local ANNCSU address suggestions precede external autocomplete. External
typing requires an explicit checkbox for this question, a selected configured
provider and its actual autocomplete capability. Three-character/debounce,
composition events, cancellation, stale-response rejection and keyboard selection
are handled by `geography-suggestions.js`; opening a page starts no autocomplete.
A selection fills the address question only. Full research still requires its own
button and is never a geographic adoption or civic verification.

The strict POST `/autocomplete` accepts item version, query text/territory,
configured provider names, input UUID/revision and the explicit external flag.
Search may include the opaque selection reference: altered address components,
foreign/expired selection or changed configuration/version is refused before new
provider work. The accepted normalized question retains its semantic address and
selection reference durably. A previously recorded search receipt remains readable
after the selection cache expires; an invalid new selection rolls back its research
creation. Native B101 tests establish that distinction with the real journal.

The initial geographic view uses the existing Community shell and vendored Leaflet.
Current/public/source points remain separate; approximate points always show the
required Italian banner. Candidate selection and map clicks only prepare a choice.
The shared-site preview covers every affected service identity, including those
outside the preparation. Verification remains unchecked by default. Published
snapshots remain unchanged by search, doubt or a working-point decision.

Pending local intent blocks navigation rather than invoking a geographic autosave.
The view supplies B's `registerContextEditor({dirty,save})` hook when that shared
module is present; its save callback refuses implicit adoption. The operator must
confirm or explicitly discard local intent. Already retained journal evidence is
preserved on discard. A same-receipt retry remains explicit after transport failure.

The isolated browser composition uses B101's actual production-mode loopback
session and synthetic source-backed services, including a shared site outside the
selected preparation. Checks covered keyboard autocomplete selection, research,
shared approximation adoption, declared doubt, compatible keep, retained evidence
reconfirmation, navigation guard/discard and unchanged public coordinates. Journal
checks confirmed no new civic verification or publication. Long titles and the
actual 375/320 pixel viewports were visually inspected; zero horizontal overflow
was measured separately. C's shell template compatibility was also checked in
memory by C; that does not constitute a real B/C HTTP integration or final review.

`install_geography(application, sessions, providers=None, suggestions=None)` is the
concrete opt-in callback for B's `local.build(..., geography=installer)` hook. It
returns the same reviewed factory after installing only A's routes/view. The
existing local catalogue is used when configured; remote providers are never
created or enabled by the hook. An explicit trusted provider list overrides that
local default. A single selection runtime is retained per app instance. Duplicate
installation is refused rather than leaving an older factory active.

Readiness to edit comes from B's actual preparation descriptor and item state.
Read-only or retired items remain consultable; their geographic controls are
unavailable, and the database still rechecks mutation authority. A missing editing
capability is not inferred from a point or source claim. Provider policy disabled,
local-source failure, short query and a real empty answer remain distinct. A local
catalogue failure does not activate external autocomplete, even if its context was
enabled. A new explicit query may recover from an earlier failed operation.
Tooltip content is inserted as text nodes, including untrusted provider labels.

Candidate list selection highlights its map symbol; clicking an available candidate
symbol selects that same radio without saving. The decision preview shows the
previous/proposed point and precision, unchanged address, selected scope and
explicit verification intent beside the confirm action. Publication stays separate.
Keeping a point previews an explicitly selected classification and its approximation
banner while preserving the previous coordinates. With no classification override,
the preview retains the current precision. The previous-point comparison is unchanged.

Durability checks in `tests.test_geocoder_sites_native` reopen manual, adoption,
keep, deferred and no-match decisions in a new Python process with an empty
selection runtime. They compare the complete retained question, observations,
diagnoses, decision and receipt, not only the current point. An expired selection
cannot create new research. A separate actual ASGI rebuild with B101 rotates its
instance/cookie/form token; after a fresh bootstrap, the same proof is readable
without another provider call or geographic write. These socket-only checks do
not exercise a retained production catalogue or publication/restore M2b.

The three-service fixture checks explicit single-site detachment and full shared
impact, including a consumer in another preparation. Civic certainty downgrade
and a later site revision retain old verification history without reusing it as
a current civic match. Run these with the existing explicit geographic native
environment and the pinned B115 provider; no live provider is required.

`tests.geocoder_ac12_fixture.seed_colocated_sites(connection, preparation_id,
item_id)` is the reusable AC12 fixture seed. The caller owns an isolated database
transaction and verifies B101 geography mutation scope before calling it. It adds
two streets without civics and a square through B115, then records actual A095
manual approximation decisions at the same coordinates. Its output contains real
binding/site projections and receipts; it neither manufactures provider evidence
nor starts, commits, stops or publishes anything. The native test rolls it back;
an authorized fixture owner may commit its own synthetic scenario for UI checks.
The seed was initially verified on root items. A dedicated derived-add regression
reproduced B115's missing owner_item_id, which rekeyed the new binding on read.
The native suite now pins B117 commit
`1b4f208f6aeb6ac4b1af0c16d8cd2b6776e4e558`; the unchanged seed passes for both
root and derived items, preserving the three site proofs and parent/public heads.
The seed never repairs identities itself. This verifies B117 independently of
the B104 recovery writer; retained inherited sites remain a distinct scenario.

The implicit local provider is resolved from `request.app.state.resources` for
each request, after B's resource-owner lifespan has run. Installation may happen
before resources exist. Explicit provider lists, including an empty list, are
frozen independently and never replaced by that default. The suggestion runtime
is still created once per installer/application. The native lifecycle regression
uses the exact B build eb9132f, its real Resources owner and B101 on an owned
synthetic cluster; it checks local-present/absent and explicit-empty/explicit
provider cases with no catalogue reads or geographic writes on page/plan access.

The B/C integration regression uses the real local ANNCSU suggestion response,
which includes display/provenance metadata. Only its six address facts enter the
common normalizer; source keys, snapshot and attribution remain separate selection
metadata. A committed decision is displayed as a receipt rather than a new
before/after preview based on the now-current working point. The integrated
browser proof consumes B2956de3 and C0669947 without merging producer branches;
publication, owned multisite selection and full-corpus capacity remain separate.

Owned multisite preparation: the internal selection runtime accepts a server-owned
opaque `target` in addition to the item/input/version context. This partitions
selections, not provider quota identity. Identical address text/coordinates on two
targets cannot exchange selection receipts; the legacy no-target path remains
separate. Binding the reviewed B115 site/version envelope to that target belongs
to the multisite integration and is not inferred from source claims.

`geocoding.sites.SiteTarget` carries the six explicit UUIDs in the reviewed B115
resolver/writer order. A missing binding or expected version is rejected rather
than resolved to the first site. Its selection-cache target includes binding and
site versions; the item version remains an additional independent global fence.
This value object neither resolves membership nor grants a database capability.

The owned-site database composition can be checked without an HTTP service:

```sh
EGI_GEOGRAPHIC_SITE_NATIVE=1 \
EGI_GEOGRAPHIC_SITE_DATABASE_REPO=/path/to/egi_database-reconciliation \
EGI_GEOGRAPHIC_LIBRARY_REPO=/path/to/B/database \
EGI_GEO_NATIVE_PORT=55118 EGI_SQITCH=/path/to/sqitch \
python -m unittest tests.test_geocoder_sites_native -v
```

Use the already selected PostgreSQL18 runtime, Sqitch Perl environment and Python
environment with psycopg. The suite freezes B11504a6e599 through git archive;
the provider worktree's later changes cannot alter the tested schema. It deploys
A's actual Sqitch plan, then B100–115, and synthetic source-backed facts. The
limited-role case provisions its first operator inside a rollback-only synthetic
bootstrap; it does not weaken B's ban on replacing a configured operator. All
fixtures use A's owned resource lifecycle and15GiB floor. This suite is database
acceptance, not integrated UI/browser or live-provider acceptance.

When B115 is installed, `SiteCatalogueGeocoder` supplies a chooser even for one
owned site. `?binding=<UUID>` selects the explicit server-authorized binding;
POST research/autocomplete additionally require binding_version_id and
site_version_id beside item_version_id. Invalid, foreign or repeated binding
parameters never select another site. Missing selection cannot start providers.
Older compositions without B115 retain their original univocal workflow.

The intentional search/cancellation/reconfirmation engine stays shared with the
base Geocoder. Its site adapter owns B view models, A095 operation selection and
the full scoped impact digest. Presentation pages may add authorized names and
addresses, but do not alter the digest or B's receipt. Counts distinguish service
items from affected bindings. Changing single/shared scope fetches a fresh preview
before confirmation, without clearing the selected candidate or adopting a point.

The view loads C's controlled site-selector/site-facts components only for owned
site compositions. Switching binding uses the existing pending-intent guard,
then navigates to a new authorized bootstrap. It never autosaves a geographic
choice. The C643bf2d and C94bcd65 selector/facts sources are identical; the composed
browser fixture still owns the acceptance evidence for these assets and shell.

After mounting its routes, `install_geography` returns a concrete factory with
`site_review_version = 1`. B uses this single capability signal together with its
actual A095 reader, verified session and item capability before exposing a site
action. The attribute describes installed route support; it does not assert that
B115/A095 exist in the database. Older factories without the attribute keep site
actions unavailable, without dead links.

New site impact previews use the approved private
`POST /api/community/geography/v1/{pid}/{item}/reviews/{review}/impact?binding=UUID`
with the closed `{scope,offset,limit}` body. B101 verifies Origin, cookie and form
token through `mutation=True`; the database still checks every edit capability.
The preview creates no research, choice, coordinate revision or publication.
GET does not acquire a mutation context: an open site's operational preview is
denied there, while retained proof/decision reads stay read-only. The view renders
proof before requesting the preview, so a denied or unavailable preview cannot
hide already authorized evidence. A read-only item skips a new operational preview.

Service-level public points carry site_relation/site_label. A public point at a
different physical site is retained and labelled as another/previous service site,
and is never supplied as the selected site's public_point. Missing school geography
therefore remains missing even when another service site has a published point.
The view also describes detachment only for adoption/manual-point actions, not
for a journal-only keep/defer/no_match. These presentation facts do not change a
published head or infer a historical primary binding.

The native HTTP regression now uses B's actual LocalSessions implementation and
the installed factory, not a callback that always pre-authorizes mutations. It
checks the prior GET403, protected POST success, missing/wrong Origin and token,
revocation, archived-item proof access, complete impact digest and unchanged
geographic/public state after repeated previews. Synthetic session hashes are
renewed through B's bootstrap between scenarios; revoked hashes are not reused.

### Native catalogue checks in Integration

The historical Community schema and the ANNCSU adapter use separate, pinned
checkouts. Set `EGI_ANNCSU_DATABASE_REPO` to the clean geographic checkout named
in the CI workflow. `EGI_CATALOGUE_SCHEMA` selects the full Git checkout pinned by
`catalogue_schema` in `.checks/integration.json`. Its ancestors provide the
exact provider revisions used by the geographic and library fixture tests.
The fixture groups run serially against disposable databases. Integration compares
the reported successful test IDs against complete unittest discovery, including
multiplicity. Missing credentials for a local fixture, a failed child process,
or a mismatch in test IDs cannot count as a successful run. No running preview
or production database is a test input.

The historical database provider checks its own development tools byte for
byte. Use the clean app revision specified by `providers.database.devtools`
in the integration manifest, under `.local/providers/database-devtools` or
at `EGI_DATABASE_DEVTOOLS_SOURCE`. This checkout is separate from the current
app test runner and from the Reviewer's tools.
