# Community and Map port to egi_catalogue

Local engineering record · 30 December 2026 · [SQL callers and route inventory](catalogue-callers.md)

Independent adapters for 016 are under test. See the [rehearsal and results](catalogue-adapter.md).
The running application, installed workers and routes are unchanged. The importer remains a
separate producer. Community and Map can consume its committed outputs but
cannot start a load, enqueue a run or take a writer credential.

## Revision and ownership record

| Input | Actual revision | Interpretation |
| --- | --- | --- |
| Provider `ms/visitor-contributions` | `916132c494006059f679ee4766a9393dad32ac12` | Active pin through `016_visitor_contributions`. Use the 016 inventory and `docs/roles.md`, `docs/contracts/{access,operations,adapter-rehearsal,visitors,moderation}.md`, `tests/clients/recovery.py` and `tests/contract/{13-permissions,16-visitors}.sql`. |
| Intermediate provider `ms/recovery-attestation` | `bc73df4cf915d23283f99c728e0bee138119e940` | 015 fixes recovery operator attestation. Upgrade through this change on disconnected copies only. |
| Previous provider `ms/database-modules` | `44b01d91d94f27ec939429587a4f05fce28900f0` | Historical evidence through `014_adapter_baseline`. Read `docs/contracts/access.md`, `adapter-rehearsal.md`, `sources.md`, `preparation.md`, `ai.md`, `moderation.md`, `operations.md`, `docs/roles.md` and `tests/clients/baseline.py`. |
| Previous provider `ms/database-baseline` | `dd367beb625dbb7e0dd73b5124916bce0a8ff6ce` | `egi_catalogue`, ordered Sqitch source from `001_platform` through `013_operations`. See provider `docs/README.md`, `docs/roles.md`, `docs/contracts/` and `docs/transition/{scenarios,decisions}.md`. |
| Local plan `ms/database-inventory-spec` | `487bdb618aa05b651d76ff75d4df5132767ae72a` | `docs/specs/app-tickets.md` governs APP-01–07 with its SQL appendix and all original tests. Also use `importer-tickets.md`, `database-baseline-performance.md` and `database-baseline-reader.md` there. |
| App input `ms/unified-app` | `e402470da253bffb2ab82032a975a0c0a7d1efcd` | Confirmed 42 unique caller paths in 49 ticket references. M1 and the unified application draft live on this input. |
| App worktree `~/.codex/worktrees/egi-app-catalogue-port/egi_app` | `c5b45af91ab77263c66ae6328595b003a26e6343` | `ms/database-baseline` created from freshly fetched `origin/dev`. Local planning checkpoint `9fb3a811d60d881734c04dc7ab7f313973a0b6d9`, followed by adapter checkpoint `e2c1656c874a56dd057b5e0310a682b56e45da36`. The original checkout was observed detached at the app input during the final checks. It is outside this worktree. |
| Importer main input | `fadb9db4fc5b3d6c952e060c30502ea9f824210e` | Sync and timetable input. Installed jobs remain untouched. |
| Importer development input | `19c8b98fa180e6d5780406c35c89d6b72a22ad68` | Archive, references, library and additional transport behavior. All 21 distinct importer caller paths exist at their designated revisions. |
| Historical importer `ms/database-baseline` code | `1a8875bcbfd72792a01eef36885d401edcbca081` | IMP-01 results supplied. IMP-03 was blocked on closed restore. IMP-04, 02, 05 and 06 outside that handoff. |
| Historical 014 handoff | `712a272339a19ecc9644d63e0ee7c08d571f455f` | Only `docs/app-01-handoff.md` and `docs/baseline-adapter.md` changed. Both consumers reported the same 014 tuple on the shared instance. |
| Importer `ms/database-baseline` 016 handoff | `a033260c9a575f8b33c86f505e694bac4d92c27e` | IMP-01/03 implementation, tests, `docs/app-01-handoff.md` and `docs/baseline-adapter.md` at the same commit. IMP-02/04/05/06 excluded. |

The app pin is ten commits ahead of the fetched base (33 changed paths).
Of the 42 named callers only `app/backend/map_readiness.py` is missing from
the base, affecting APP-06 and APP-07. The other 41 are byte-identical.
Related changes include `main.py` lifespan unwinding, resource ownership,
Map configuration, storage-backed 3D assets, Poetry, startup tests and
`docs/community/unified-app.md`. Plan against M1, retain its cleanup and
complete-mode checks, and resolve the branch alignment with the user before
editing those surfaces. No history was integrated. The existing
`.checks/integration.json` still selects the earlier `09abbfa` database
and `31e60f1` native schema. The storage wheel is a separate legacy contract.
Do not repoint those profiles, use a legacy startup against this database
or infer adapter acceptance from an installed wheel.

Two named importer callers now differ from their inputs. Development adds
ANNCSU and `f0e58fc` adds a profile check to `sync/cli.py`. The 014 handoff adds
pending-head inspection to `sync/archive_registry.py`. The new `sync/baseline.py`,
`baseline_evidence.py` and `baseline_backup.py` implement separate service operations.
The producer's schedule fixture tree is identical on both input pins
and in the app (`a587cf7813986be674cdf1ecd854e89cdb80b67a`). The
development branch also changes realtime polling and adds metro entrances.
A matching timetable fixture cannot establish producer delivery.

## Execution and handoff gates

Use the approved local APP numbering and dependency order. Keep the
[repository phases](../agents/workflow.md) and review the plan before
changing product behavior. The agreed local scope allows independent work
while the importer proceeds. Use one review of this task set at the end,
with explicit stops for missing handoffs or changes to
the approved contracts. This record is a self-check. No tracker work,
external delivery, operational manifest changes, merge or live switch.
The following states all use the exact revisions above.

| Ticket | Direct prerequisites | State and evidence here | Required native module suffix |
| --- | --- | --- | --- |
| APP-01 · C1 C7 | IMP-01, IMP-03 | In progress. Six profiles on shared 016 and recovery denials on private copies verified. IMP-01/03 received. See the [adapter evidence](catalogue-adapter.md) for drill results and missing acceptance coverage. | `identity_ai` |
| APP-02 · C1 C2 C6 C7 | APP-01, IMP-02, IMP-03, IMP-04 | Blocked. Standalone and canonical storage calls mapped. The isolated handoff reads a receipt. Preparation history, recovery and geo acceptance remain open. | `preparation` |
| APP-03 · C3 C4 | APP-02, IMP-04, IMP-05 | Blocked. Compared local identity and selection paths. One intake adoption exercised. No reconciliation or lineage acceptance run. | `reconciliation` |
| APP-04 · C4 C5 M3 M4 | APP-03, IMP-03, IMP-05 | Partial. Private 016 exercises tracked text intake, replay, scoped decisions, status and visibility. Browser, file verification and full publication and rollback acceptance await prerequisites. | `reports_release` |
| APP-05 · C6 M1–M4 | APP-03, APP-04, IMP-04 | Blocked. Compared three existing projection paths and read grants. Map and editor SQL snapshots compared. HTTP and restricted export pending. | `catalogue_readers` |
| APP-06 · M5 | APP-01, IMP-01, IMP-06 | Blocked. SQLite reference captured, three regressions reproduced. No SQL parity, load or performance verdict. D5 and D8 open. | `transport` |
| APP-07 · all 18 | APP-01–06 and IMP-01–06 | Blocked. Static retirement inventory and drill design only. The APP-01 triple is insufficient for cutover. No removal or switch. | `cutover` |

Before each integration re-read the importer task record at the **actual**
delivery commit, verify the SHA and provider pin, inspect the adapter and
its consumer tests, then reproduce the named handoff on isolated synthetic
data. Record any follow-up revisions and withheld cases. An open task,
uncommitted tree, planned module, provider-only result or mock cannot pass
a gate. For APP-01 require real login separation, an authorized and denied
call, scoped grants and revocation, source replay, IMP-03 committed original
and extraction receipts, independent pending head, nonce protocol, aborted
loss, export, acknowledgment and tested recovery. The app consumes the
receipts and coordinates with the independent registry owner. It never
performs archive I/O as the importer or acknowledges the registry itself.

## Findings for the other maintainers

### IMP-01 and IMP-03 · 016 handoff received

The provider resolved the [014 closed-restore failure](catalogue-recovery-handoff.md)
in 015. Only the registered backup login holding the recovery attempt can
attest on a fresh connection during closure. Both adapters require 016.
Neither the older provider pins nor remembered checks are acceptable.

The app reviewed importer `a033260` at the full revision above. The
committed `sync/baseline.py` has the same Git pin, tuple, ordered labels
and text types. The four producer lists in `sync/baseline_permissions.py`
match the database dictionary for importer (46), evidence writer (16),
reference writer (22) and transport loader (5). The operator lists match
for evidence backup (9) and maintenance (10). All twelve lists including
the app match the names in `docs/roles.md`. This was a source comparison.
The importer reports its own four shared read-only checks and two isolated
restores, including lease renewal, missing and corrupt copies, interrupted
release and a second backup. Its tests use local files and encrypted Restic.
Real storage locking, cross-cluster operator reconciliation and visitor
uploads remain separate checks.

Rehearse only with synthetic data. Use the independent operator for
`restore_close`, physical checks, `restore_open`, publication, verification,
acknowledgement and maintenance audit. Keep the destination disconnected
until that operator releases it. Reject old sessions and visitor codes,
recheck all six profiles, start a new human session and recheck restrictions.
The [isolated handoff](catalogue-adapter.md#isolated-handoff) records all
three commits and the recovery result. The application still needs the
complete identity and worker acceptance suite. No live switch is authorized.

### Visitor contributions

The provider's visitor contract and local `M3.3-spec.md` and `M3.3-tickets.md`
supersede the server draft proposal. Existing visitor routes and retained
attachments remain unchanged. The new adapter is internal.

- Keep optional drafts in the browser for at most 24 hours, with discard
  and clearing on success. Wait for explicit submission before any SQL
  or upload. Exclude public AI. Browser and HTTP work remains pending.
- Use tracked submission for new flows. Deliver the code privately.
  Keep code and digest out of URLs, logs and analytics. Escape user text,
  never fetch submitted URLs, enforce CSRF protection, size and rate
  limits and expose only a single public state. Never publish from status.
- The linked review record and listing divergence are for verified staff.
  Do not silently reassign a hidden or stale listing. Never put bytes in
  contact data or drop a supplied attachment to force a text submission.
- The provider reports VC-DB-01–07 complete. VC-APP-01 still needs
  VC-IMP-01, verified private storage, scanning, quarantine and privacy
  checks. VC-APP-02 follows VC-APP-01. No visitor files are enabled.

### IMP-06 · prediction provenance

At `19c8b98`, `transport/realtime.py:poll_realtime` can carry forward a
previous prediction when a subfeed fails. `egi-realtime/1` has no explicit
timetable version. Agree how the producer can establish the applicable
edition during promotion and rollback without changing the format.
A path, matching trip ID, mtime or fresh timestamp alone cannot resolve
a reused ID across versions. Withhold unverified predictions while
continuing to serve the available schedule. Require a producer fixture
that changes edition while retaining the last prediction file.

## Port and acceptance design

Keep the canonical FastAPI `create_app` and lifespan as the single
composition point. Inject scoped repositories into selected handlers.
Mounting the standalone app unchanged would also mount its root, Map,
assets and trusted operator mode. Maintaining parallel readers would
leave counts, filtering and privacy under different policies. Instead,
share the projection for visitor requests, retain separate authorized
editor actions and use the old apps only as isolated comparison targets.
Keep the Map menu journey to Community, the current selection and viewport,
and the direct report's exact target. Review the desk URL and assignment
of legacy records separately. No automatic ownership or publication.

For each ticket add the corresponding real
`python -B -m unittest -v tests.test_egi_baseline_<suffix>` suite named above
and port the tests and guides required by the pinned ticket. These modules
do not yet exist. Use the complete provider rehearsal in the backlog,
native and Sqitch cycles in order on fresh socket-only clusters with
synthetic actors, then independent consumer adapters. The test operator
provisions temporary service profiles. Supply a separate service file per
cluster, require `service=`, reject the persistent target and use no owner
login, role switching or private table queries from app tests. Only the
verified administrator issues resource grants. Test foreign, revoked,
expired and cross-catalogue access on the real server. Missing cases,
skips and failure to initialize are blockers. Keep existing accepted
assertions or record their equivalent replacement in the new suite.

Bind parameters to fixed qualified functions. Use READ COMMITTED for
writes. On `40001` roll back and refresh the comparison. Never replay a
stale decision as new intent. Reject `22023`, deny `42501`, stop on
`55000`, distinguish duplicate or changed content (`23505`) and wrong
isolation (`25001`). Check uncertain commits by receipt before reusing a
permitted identical key. Fail closed without logging tokens, identifiers
from unauthorized resources, provider exceptions or private descriptors.

### APP-01 · identity and AI

- Keep password, TOTP, OIDC issuer/subject, cookie and form checks in
  moderation. Split `moderation/router.py` and `desk.py` calls between
  `session_broker` (invitation, credentials, open/close, digests only)
  and `app_editor` (first operation `api.verify_session` on every
  transaction). Replace `community/session.py` local actor setup and
  `local.py` ambient socket connection. The old bootstrap is operator
  territory. Test a reused connection across two users, purpose changes,
  item-bound geography, concurrent invite replacement, expiry, disabled
  accounts, last admin, revoked live grants and activity visibility.
- Replace standalone budget state and the old job queue with editor
  request, read, cancel and selection plus a separate `ai_worker`.
  Preserve claim → committed dispatch and reservation → send → finish.
  The old finish argument order job/dispatch/lease/result/usage changes
  to job/lease/dispatch/usage/result. Check eligible public evidence,
  competing reservations, stolen and expired leases, heartbeat, redaction,
  revocation, uncertain commit with zero repeat sends, exact versus changed
  finish and one charge. A verified selection yields a held draft with
  conflicts. Only the remote model boundary may be stubbed. Operator
  configuration and reconciliation stay outside app credentials.

### APP-02 · private preparation

- Replace `community/store.py` search path, global advisory lock and
  direct tables with `api.preparation_*` repositories. Distinguish empty
  workspace at revision zero, empty freeze, originals only, partial,
  held, suspended, organization only and ready. Never call save with
  an empty array. Check per-intent UUIDs, current item heads, competing
  editors, exact retries, compared versions, 15-minute recovery previews,
  trash, expiry, registry protection and closed ordinary reads.
- Require distinct workspace and source rights. Test one verified IMP-03
  acquisition linked into two workspaces. Revoke one, then verify access in
  the other. Pin the run, recipe, mapping, extraction, CSV/JSON member,
  typed path and exact quote offsets. Reject wrong and cross-item evidence.
  Carry provider, host, shared location pins, binding UUIDs, inherited
  values and explicit clears through history and export. Pair hints do
  not decide identity. Direct manual service submissions enter Segnalazioni.
- Preserve the local ANNCSU matcher and `stops.json` proximity. Compare
  normalization, no-match, precision, attribution, build and coordinate
  conversion before any switch. Test late response after site replacement,
  affected bindings, rerun and separate human review.

### APP-03 · catalogue decisions

- Replace local editorial decisions and process-local transition receipts
  with catalogue-specific settings, `adoption_stage/preview/resolve/apply`
  and versioned corrections. Select a different subset of one preparation
  for North and South. Test null versus empty pins, an independent
  organization, protected Segnalazioni, stale approvals and unresolved
  comparisons. Apply changes working state only.
- Follow A+B → R, then C, loss of one and all supporters, independent field
  edits, provenance and two-hop aliases. Verify distinct decisions until
  an input changes, disconnected pairs and a third-source bypass. For
  two retained identities pass item UUIDs separately from `p_target` and
  unsupported `target_version` values via `p_other_heads`. Test omitted,
  duplicate and stale heads. Preserve per-field supports, conflicts and
  ignored inputs. Hide private IDs after grant loss, reject preview, exact
  replay and apply, then finish with an authorized reviewer.
- Detach closed inputs only from their installed selection using the
  previous version, null pins, detach true and no pairs. Resolve each
  lost support. Pin calendars, vocabulary, territories and languages
  independently. Require `ai_verified` to cite the exact predecessor
  with matching text, model, language and catalogue, then separate
  verification, review and publication.

### APP-04 · Segnalazioni, moderation and releases

- Replace standalone direct DML and local private-report variants.
  `intake` checks the open destination and submits a receipt. It cannot
  read a queue. Staff bind `app_editor`. Test new-service partial drafts,
  changed-payload replay, exact visible listing or private item version,
  wrong binding, hidden sites, all covering inboxes, fallback, relocation,
  stale concurrent revisions, dismissal, reopen, defer/resume, correction
  and contact expiry. A source change after access loss leaves the event
  and listing visible only within scope. Exclude private and sync IDs.
- Verify eligibility, area, observation, human position review, withdrawal
  and reinstatement independently. Resolve source changes in every affected
  catalogue. Compare and freeze a whole release, decide and activate in
  separate transactions. Race two activations. Confirm only one advances
  pointers and counters. Check missing admission, carried assertions,
  revoked automation and stale approval. Restore via a fresh freeze of the
  old activated content, new review and activation.
- Use the independent pending registry fence when required. Hide address,
  point and phone immediately. Retain every hold on a shared provider and
  service key. Resolve one, then recheck the other on old links, historical
  releases and restored content. Invalidate local and global generations.

### APP-05 · one public reader

- Replace the territory-only queries in `queries/public.yaml`, the
  language/sequence cache in `db/database.py`, Community's local
  `editorial.catalogue_*` contexts and the standalone JSON snapshot.
  The latter counts raw items before filtering protected services or
  sites and synthesizes UUIDs. Use provider identities, header counts and
  one explicit configured catalogue UUID. Require territory agreement.
  Test unscoped, overlapping, missing, unpublished and published-empty
  catalogues. Never infer a unique catalogue from coverage alone.
- Use one REPEATABLE READ transaction per assembled result. Public
  Community and Map use `map_reader` read-only, even for signed-in
  visitors. Working, trial, preview, history and evidence use
  `app_editor` with `read` binding and writes enabled for that binding.
  Acquire `catalogue_snapshot`, page rows, facets, detail, opening,
  supplements and exact export triples. Compare both surfaces at a fixed
  instant for the same release, digest, listing version and policy.
  Key cached results by mode, principal and grants, catalogue, territory,
  preparation, release, version, policy, language, instant, counters,
  filters and page. Check authority and sequence afresh before reuse.
  Reacquire the snapshot and discard the whole result on a stale check.
- Test multi-site filters against one binding, explicit clears, zero sites,
  missing points, remote services, linked contacts, midnight and calendar
  exceptions, unknown hours, translated labels with stable term filters,
  fallback on old pins, aliases and foreign IDs. Recheck suppression on
  old caches, CSV, preview, history, restoration and paged HSDS, including
  dangling references and exclusions. Escape CSV in the app. Show fragments
  only in authorized trials. Verify street and civic reads across build
  changes. Keep private projections out of shared offline storage.

### APP-06 · departures and realtime

- Wait for APP-01, IMP-01 and IMP-06. Keep format 6 and SQLite. Use
  `network.load_active` for each root and the service day in Europe/Rome.
  A due pending edition with service in its own network wins before
  promotion. Otherwise use active. Resolve today and yesterday from the
  same selected network. Probe digest, format and counts via
  `transport_version` as `transport_reader`. Missing metadata or
  `P0002` means unavailable even for empty arrays. Zero matches on a
  committed edition is success. Never choose by SQL order or fall back
  after a selected pair fails. Keep in-flight reads on their original
  pair through promotion and interrupted two-pointer recovery.
- `read_network` already uses root and version. `nearby.stop_index` uses
  version alone, `load_realtime` uses mtime alone and
  `next_departures_all` copies first-root metadata. `transit_origin`
  joins only stop and route. `transit_departures` conflates an empty
  string with an absent filter. Carry feed and exact version through
  network, stops, routes, service days, trips, response and UI joins.
  Bind a verified prediction generation to both. Test equal mtime,
  missing, stale and late files, alerts, failed refresh, invalid mappings
  and overlapping IDs. Report a partial outage per root and return only
  valid data from healthy roots. Keep scheduled service independent.
- Compare full responses for all 36 [Rome reference cases](../../tests/test_departures_oracle.py)
  and compare live and stale predictions separately. Check rail stop
  `1`, trips `J1` and `J2`, route `0083_10083`, blank direction,
  `ROMA TUSCOLANA` and minutes 480 and 1430 with the importer oracle.
  Check empty headsigns, string IDs, trips without boarding, unknown IDs,
  minutes 0, 1441, 1510 and 2879, spring gap and both autumn folds.
- Reproduce provider `compare.py` and `predictions.py` on dedicated
  synthetic clusters. Test the direct libpq two-reader proposal under
  load. For every new or replaced connection and edition, prepare and
  probe metadata and both empty arrays. Use binary results, typed arrays,
  high-level `%b::text[]` trips and `%s::text[]` stops, direct
  `PyFormat.BINARY` for both. One reader for stops and small batches.
  Lease two atomically for 500 sorted distinct IDs. Send both 250-ID
  halves before receiving. Combine only complete success, discard both
  on failure and drain or retire both connections. Test either side
  denied, missing edition, legitimate unknown IDs, replacement, complete
  retry, queue saturation, timeouts and per-root bounds. No holding one
  lease while waiting for the other.
- Compare both feeds on identical 1-stop, 40-stop and 500-trip work.
  Alternate engines, retain every sample. Reproduce the note's 120
  samples per case for mixed (seed 30122026) and grouped orders,
  immediate, after stops, after stops plus 32 other trips, changing
  1/40/500, 40/1/500 and 500/1/40, fixed and rotating warm sets.
  Count the first real prediction even during ingestion and the next
  disjoint batch through mapping assembly. Separate connection, readiness,
  server, driver and SQLite times. Record queueing, peak connections
  and end-to-end HTTP latency under load. Compare median and nearest-rank
  p95 (114/120). A repeatable regression above 20% in either blocks
  acceptance. D5 includes grouped rail single-stop median after 500
  trips (+21.2% and +20.1% in provider evidence) and 40-stop tails.
  D8 remains blocked. No app performance run or exception yet.

### APP-07 · retirement and isolated switch

1. Record new provider, **delivered** importer and **candidate** app SHA
   plus the previous triple and old database identity. Refuse an incomplete
   record. Preserve both databases, originals, legacy test data, SQLite,
   network directories, both pointer files per root including absence,
   and cache generations. Drain jobs without promoting proposals.
2. Remove the [29 method/path registrations](catalogue-callers.md#confirmed-retirements)
   and old standalone mounts from the candidate. Confirm all 27 retired SQL
   references have gone from the new runtime, including indirect dispatch,
   and no supported UI calls them. Check all 23 previously uncertain objects
   against the provider decision table below. Run the existing native and
   browser paths, including `tests/test_community_acceptance.cjs`.
3. Dry-run an isolated target with operator audit, existing native provider
   checks, all six importer adapters, both feeds and North/South reviewed
   fixtures. Compare old/new HTTP output with intentional differences
   recorded. Fail readiness deliberately and prove the prior set stays
   live. Then coordinate writer, Community and Map selectors together,
   invalidate caches and run C1–C7, M1–M5 and I1–I6 through real adapters.
4. Force a late failure. Fence writes, reconcile every accepted request
   and restore the old consumers, DB selector, both pointers per root
   under the producer lock and cache generation. Interrupt between pointer
   updates and resume. Verify today, next service date, pre-existing links
   and all newer restrictions and revocations. Stay closed on any unresolved
   privacy or write discrepancy. Repeat forward and attach actual SHAs,
   logs and row comparisons. No live cutover is authorized.

| Former capabilities in provider `docs/transition/decisions.md` | Required successor evidence |
| --- | --- |
| Service verification, recipe rules, catalogue contributors (3) | Attributed check on exact listing, frozen run recipe, support at selected release |
| Close/reopen, read/set intake, revoke sessions, preparation grants (6) | Reversible case history, catalogue-local setting, revoked session and scoped access denied |
| Retention, acquisition use, geocoding cache (3) | Operator retention evidence, independent acquisition claims, exact input/method/build reuse |
| Calendar, taxonomy fork, language priority (3) | Calendar exceptions, new immutable vocabulary revision, catalogue-specific order and historical fallback |
| Register language, propose, review, publish and list translations (5) | Separate rights and decisions, stale worklist, exact approved wording |
| Identity aliases, match candidates, subject bindings (3) | Two-hop links, reviewed comparisons, unique assignment per catalogue |

## Checks performed

See [016 adapter evidence](catalogue-adapter.md) for reproduction,
login results, isolated SQL journeys and limits. These independent tests
do not complete the named acceptance modules.

- Previous provider source checks `scripts/transition.py --workspace`
  and `scripts/handoff.py --workspace` confirmed 423 historical samples
  and 18 scenario mappings on 013. These checks do not execute the journeys.
- At the app pin in an isolated checkout, `tests.test_departures` passed
  9, `tests.test_transport` 16 and `tests.test_map_readiness` 5. The last
  uses simulated readers. `python -B -m unittest -v tests.test_departures_oracle`
  checks all 36 SQLite reference responses.
- [Isolation probes](../../checks/transport_isolation.py) reproduce
  **three failures** on the unchanged transport code. Run
  `python -B -m unittest -v checks.transport_isolation`. With the same edition key, the second root returns `#AABBCC` instead of `#010203`.
  Equal mtimes return 14 minutes instead of 15 across roots and 14
  instead of 17 on same-root replacement. With one missing root the
  combined reader also reported `available` without identifying the loss.
  Carry the probes into the native APP-06 suite. These failures remain open.
- Complete, Integration, the seven ticket acceptance modules, benchmarks,
  browser cutover and the APP-07 rollback drill have not run for this candidate. No APP
  ticket is accepted.
