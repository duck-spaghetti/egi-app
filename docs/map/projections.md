> Owner: App Map. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Private Map projection transport (B121)

The local `build(catalogue=True,map_projection=True)` composition explicitly opts
into B121. Ordinary compositions/endpoints remain unchanged. The Map bootstrap
advertises only the version/relative endpoint of the mounted transport.

## Requests and authority

- `POST /api/community/map-projections`, closed body `{language}`, requires the
  existing same-origin B101 token and read capability, not edit. Context and full
  expected snapshot use the existing bounded private headers.
- `GET /{job_id}` rechecks current B101 epoch, preparation capability, B catalogue
  revision and A094 geographic revision before returning actual building/ready state.
- `GET /{job_id}/chunks?offset=0&limit=50` uses aligned50-row offsets and50/100/150/200
  limits, retaining512KiB per50. The entire projection must be ready before any block
  can be served. All reads recheck authorization/revisions in fresh RR transactions.
- `DELETE /{job_id}` requires token/Origin and the opaque `X-EGI-Map-Lease` returned
  by prepare. It releases that consumer; another tab using the shared job continues.
  A ready result stays bounded in cache after its read leases are released.

Opaque IDs are bound to actor/epoch/instance plus the actual signed browser-session
digest, context, complete snapshot and language. Neither scope/digest nor cookies are
returned. Current snapshot checks use B121's authorized SECDEF wrapper; the old
private comparator and A journals receive no new grants. No request accepts an actor.

## Cache and lifecycle

Cache retains only serialized allowlisted metadata/rows with byte accounting for
metadata, row separators/brackets and bounded leases. Limit32MiB, TTL300s from initial
admission, one build at a time and at most two ready jobs. Different-language prepares
return busy while another build runs without interrupting it; once ready, language
results occupy separate slots. At most128 active consumer leases per job are accounted
and refused explicitly if exhausted. At most two failed records are retained, with
only fixed status/code tuples: no exception, traceback, builder or private frame.
A new explicit prepare retries an errored identity; there is no automatic retry.

A build owns one verified RR, registers its actual SQL cancellation callback and
closes the transaction before becoming ready. Idle expiry runs in the app lifespan;
shutdown cancels and joins owned workers. Revocation/staleness invalidates the job
before serving bytes. Missing/expired jobs return409 `map_projection_expired`, and
permission refusals provide no reload action. Cancellation never writes domain data.

## Complete adoption and details

The thin wire schema is explicitly `projection_schema_version=1`. All blocks must
match context/catalogue revision, job ID, total, identity digest, ordered-ID digest,
coverage offsets/limits/complete flag and row count. The loader reconstructs ordinary
`place`/`places` aliases only in memory. Explicit addresses and zero-site common offer
identities remain available. Full six-field details, sources/actions and selected-site
facts stay on the ordinary lazy detail reader. No dossier/raw source HTML is cached.

The loader adapts all rows before calling the sole READY seam. Preparation progress
shows zero browser-received rows; then block receipt increments progress. A server
build count is not presented as already received browser data. The ready read lease
is released immediately after complete validation/adaptation, not five minutes later.
The bounded cancellation-only fetch intentionally outlives an aborted page request
scope; it cannot fetch or adopt any data. Failed loads never fall back to another
catalogue or return a successful empty/partial Map.

Prepare responses expose normal `cache_reused`, job ID, build start/ready timestamps
and expiry metadata. D08 records this evidence for every relevant sample. Fresh browser
is not labelled cold server cache. A complete empty-cache construction precedes timed
series; failed/slow samples are retained. Client-only search and lazy detail samples
record that no projection request occurred rather than claiming a cache hit.

## Evidence and limits

Nine cache/lifecycle units passed, including transient error/manual recovery, bounded
failed records, strict domain limits, cancellation before complete data, two same-cookie
tabs and second-language admission. Actual JS loader tests cover complete blocks,
identity/order digests, inconsistent totals/coverage,0/multisite addresses, remote
common offers, immediate lease release and ordinary-loader compatibility.

Four production HTTP tests passed on an owned B121c676631/A095 fixture with actual
B101: token/Origin/closed payload, current revision invalidation, foreign browser cookie,
epoch revocation and SQL role93 read-only preparation without edit. Root ordinary
counts/order and domain-write invariants match. The initial read-only403 came from a
direct private comparator call and was corrected with the narrow B121 wrapper.

Configured Quick passed265checks25.474s on the final checkpoint state, including
the new cache/lifecycle and loader suites. Independent A095/native/Sqitch and full integrated browser/D08
are separate evidence. No3s performance claim, Rome change, publication or merge is
made by this implementation checkpoint.


The full local composition also explicitly recognizes only the exact B121 route
segment in its modern-route dispatch. A10-row frozen-composition repro exposed a503
before the gateway because the old operation adapter intercepted this new path.
HTTP regression now includes the real operation.install middleware: four failures
before the one-line path fix, then4/4passed0.408s with all B101 checks preserved.
No generic private-route bypass or expanded privilege was added. The original10k
run and minimal reproduction remain failed evidence, not performance samples.


## Empty-code transitions

An explicitly mounted B121 application no longer scans source/target taxonomies
when the carried state has no category, positive/excluded offer, access, audience,
meal or course-level codes to map. It still uses the real protected B101 read
transaction, current source/target authorization, and catalogue_map_check for the
expected source snapshot before normalizing state and issuing the same opaque
receipt. No client-supplied vocabulary or cache-derived authorization is used.
Nonempty codes retain both semantic-vocabulary reads. Older non-B121 compositions
keep their previous reader/schema path. Unsupported capabilities still produce
explicit removal reasons; malformed state remains rejected by the normalizer.

Two new route tests reproduced unnecessary taxonomy reads before the fix. All17
transition unit tests passed afterward. Five real HTTP/native tests passed0.488s
on a disposable B121/A095 database, including Origin/token/stale-source negatives,
no editorial writes, and both same-context and cross-context transitions by actual
read-only actor93. These functional checks do not claim a new browser switch time.
