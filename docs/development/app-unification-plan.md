# EGI App Unification · Implementation plan

30 December 2026 · Local implementation in progress · Whole-set review

Read the [specification](app-unification.md) first. The approved user journeys
are P01–P13. This is the implementation decision record and local work
breakdown. Preserve earlier APP and M1 agreements. The user authorized
the two local merges, retention of unrelated edits outside the commits and
scoped local checkpoints. The review covers the whole candidate. All numbered work below
belongs to EGI App. Provider checks are dependencies owned by their teams.

## Inputs to verify again before execution

| Owner and input | Observed Git identity | Interpretation |
| --- | --- | --- |
| App, fetched `origin/dev` and common ancestor | `c5b45af91ab77263c66ae6328595b003a26e6343` | Verified by fetch on 30 December. Re-fetch on entry to U0. |
| App, `ms/unified-app` | `e402470da253bffb2ab82032a975a0c0a7d1efcd` | 10 exclusive commits, 33 changed paths. M1 and the r0.22 comparison candidate. |
| App, `ms/database-baseline` | `b30bad02e7b8cf4956ba1b0c3600786e6580f138` | 6 exclusive commits, 20 changed paths. Independent adapters, inventory, evidence. |
| DB, consumer plan | `487bdb618aa05b651d76ff75d4df5132767ae72a` | `docs/specs/app-tickets.md`, `importer-tickets.md`, `database-baseline-performance.md`, `database-baseline-reader.md`. Retain every test. Reconcile the original 013 references with 016 and the visitor amendment. |
| DB, approved source | `2ff96666f5d74ad798aed4b21a3635f44745f790` | The 020 pin. Read `docs/roles.md`, `docs/contracts/`, `docs/transition/{scenarios,decisions}.md`, inventory, contract and recovery tests here. |
| DB, newer local head | `9ed868454871bbdffc6dc7c5e3bc0257ab00f7d5` | 017 changes visitor authorization, policy and contended admission, adds a departure index and changes attestation. Not an approved replacement. |
| Importer, IMP-01/03 | `a033260c9a575f8b33c86f505e694bac4d92c27e` | Supplied `docs/app-01-handoff.md`, identities, original receipts, register and isolated recovery. External objects and contended locks remain unproved. |
| Importer, IMP-04 | `cd841561bb67d3eea9857d43c1917ea98dc6c988` | References, ANNCSU, vocabulary and calendars. Reproduce synthetic lookups, version changes and required retained-volume checks separately. |
| Importer, IMP-02 | `d3831e4e094207cc5db70c14256ee26f8b28b219` | Exact private sync, selected keys and replay. Verify discrepancies and retained manual changes through the App. |
| Importer, IMP-05 | `42eb1ae07461a6e6543d7baf6e8e558218c116ee` | Reviewed adoptions, North/South, grants and lineage. Verify with human editor sessions and public projections. |
| Importer, IMP-06 and combined candidate | `f3fc3d022619a580d4d52f55709f59ab212d86e7` | Both projections, retained editions and manifest recovery. Rehearse `docs/transport/operations.md`. D5/D8 remain open. |
| Importer, coordinated wheel | `073b11e30b3928811a80234ad9bf5c7020c004db` | Full 0.7.2 wheel. Historical 0.6.0 is reserved for rollback. Require two equal builds, digest, CI availability, replacement refusal, archive and range suites before adopting. |

**Evidence boundary.** The previous recovery rehearsal used App
`1b93a0e82aa404c25530320a437426bdcd45fee3`, DB 916132c and importer a033260.
A disk fixture replaced the external object SDK. The former App harness
pinned a033260. Preserve its [historical regression](coordinated-rehearsal.md#timetables-and-recovery)
in the previous checkout. The coordinated run pins the full 0.7.2 source.
Compare the exact exports, grants and tests, including the changed connection
lifetime in `sync/baseline.py`. Verify all six importer modules at the same
candidate, its source tree, fixture identities and actual executed SHAs.
The table reports inspected deliveries, not consumer acceptance.

## Dependency and decision register

Advance independent work on every row. Do not paper over a missing SQL or
storage capability. Return material changes to the user before adopting them.
The following are source findings. No SQL request was executed for this plan.

The following table describes initial findings. See [the updated
rehearsal](coordinated-rehearsal.md) for the applicable pins, operator
boundary and current checks.

| ID and owner | Minimal reproduction or missing evidence | Exit and affected work |
| --- | --- | --- |
| G0 · DB and App | `checks/catalogue_preflight.py:pinned` checks both branch and SHA. The 016 checkout is detached and `ms/visitor-contributions` advanced to 017. | Agree a reproducible isolated source at the exact 016 branch and SHA with DB. Verify dictionary, role signatures, plan and live attestation. No weakening the check. Blocks new integrated runs that require it, not U0 history or independent tests. |
| G1 · DB | As verified `app_editor`, create `api.preparation_create(:request,'Roma')` then request display name “Roma Nord” at revision 0. Neither inspected inventory exposes a rename operation. Replaying creation with a changed title is a conflicting intent. | Need a supported revision-checked operation preserving ID, original request, source, history, grants, stale refusal and trash/restore. Do not repurpose the source title or browser state. Required by APP-02 and P06. |
| G2 · DB and importer | For a new two-byte manual CSV, `app_editor` can register a source and call `api.preparation_link(:prep,:acquisition,0,:key)` only with an existing acquisition. `api.evidence_begin` and `api.evidence_finish` belong to the separate evidence writer. A descriptor alone cannot prove storage. | Require an authorized transfer route for locally supplied originals, separate from visitor quarantine, including conditional write, verification, stable request, opaque receipt, retrieval, denial and retry. No producer invocation, credentials or sidecar invented by App. Blocks new-file P04–P06, not P03 or verified existing acquisitions. |
| G3 · DB | `intake` calls `api.visitor_submit` for `new_service`. A partial item enters the reserved Segnalazioni preparation. `app_editor` saves and accepts the exact item version. The reserved workspace cannot be trashed, shared or detached. | Demonstrate a supported route to the independently resumable preparation from the accepted report with original, rights and lifecycle, as in r0.22. No duplicate identity, hidden copy or trash of Segnalazioni. Blocks P12 and related P06 parity. |
| G4 · importer and DB | VC-DB-07 supplies SQL. At the observed importer revision permissions and documentation alone do not demonstrate VC-IMP-01. Verify server transfer, actual bytes, policy reduction races, object inspection, scanning, quarantine, expiry, disposal and recovery. | Require VC-IMP-01 → VC-APP-01 → VC-APP-02 and proof of current admission protections. Keep files off. Continue text and policy tests on disposable data. |
| G5 · operators and importer | Separate durable shared working installation, real object access, independent registry lock contention, authorization of resource-specific grants and recovery release. | Confirm target and obtain explicit authority before installing the persistent test account or writing to a shared target. Reproduce APP-01 fencing and loss on dedicated synthetic targets. Verify real authorized assets separately. |
| G6 · DB, importer and App | Exact loaders and reader oracles exist. Reproduce both feeds, the three isolation defects, ingestion costs, grouped and mixed orders, saturation, realtime provenance and D5/D8. | APP-06 and APP-07 need measured results. An index in 017 or a fast individual query does not qualify either. |
| G7 · importer and App | M1 wheel provenance, CI availability, real ranges and native archive behavior, including profile incompatibilities. | F6 and F8 stay open until the selected full distribution and installed candidate pass. Preserve the verified local path in the meantime. |

**Pin policy.** Keep 020 as the sole allowed tuple. A subsequent move requires a
coordinated receipt and a new user decision. Pin one exact successor in both
consumers. Repeat provider upgrade, six App and four producer service checks,
audit, denial, recovery, visitor races, changed grant cases and transport
measurements before acceptance. Keep prior data offline and intact. Never
try two tuples on the same endpoint. Refuse an incompatible instance.
For a missing contract capture the minimal call, role, synthetic input,
actual result and SQLSTATE if executed, expected outcome and affected IDs.
Use an owner handoff, without sending messages or editing their repository.

## Order of work

The first useful checkpoint is P01 and P03 with restart and denial on a
disposable installation. It needs no historical imports, new upload transfer,
published Rome catalogue, attachments or live AI. Retain the complete Map
prerequisites. Additional checkpoints do not create review pauses.

```text
U0.1 history → U0.2 baseline → U1.1 composition → U1.2 routing
          ↘ provider checks     ↘ APP-01 → APP-02 → APP-03 → APP-04 → APP-05
                                  APP-01 → APP-06
                       U2.1 entry → U2.2 worksheet → U2.3 public and review
                       VC-DB-07 → VC-IMP-01 → VC-APP-01 → VC-APP-02
U4 waits for all required paths → APP-07 rehearsal → retirement → final replay
```

The arrows describe dependencies of the integrated results. Start individual
tests, internal interfaces, UI extraction and independent implementations
earlier where the final contract is known. U2 and U3 use the same services.
Never put the new editor on a disposable legacy SQL implementation.

### U0 · Consolidate without changing runtime behavior

1. **U0.1 · Verify and merge.** In the user's App IDE checkout verify root,
   branch ownership, remotes, worktrees, staged, unstaged and untracked paths.
   Fetch `origin/dev` and compare the full source commits, ancestry, changed
   path sets and overlap. At planning time the only committed overlap is
   `docs/development/README.md`. The uncommitted changes include
   `docs/development/unified-app-tasks.md`, which does not exist on the
   development base. Preserve all unrelated changes. Coordinate their
   disposition before switching. Never stash, discard, silently move or
   include them. Keep these planning documents for the candidate.
2. **Only after the execution and local Git grant**, on a clear checkout
   create `ms/app-unification` from the verified `origin/dev`. Perform
   two local `--no-ff` merges, M1 first and the port second. Retain both
   development index entries and each source parent. Compare exclusive
   blobs to their source, document all resolutions, confirm both tips
   via `git merge-base --is-ancestor` and both merge parents via `git show`.
   Keep the source branches intact. Commit planning records separately and
   link them from the integrated index. Do not mix package or runtime edits
   into the merges.
3. **U0.2 · Capture baselines.** Compare clean startup and installed files,
   route ownership, the r0.22 fixtures and denials, M1 capabilities, SQL
   inventory, browser timings and the three known transport failures.
   Separate configured profiles from the 020 checks. Record regressions,
   skipped prerequisites and the exact tool versions before refactoring.
   Record status and evidence in the local execution log.
4. **U0.3 · Qualify providers.** Review G0–G7, the current importer runbook
   and exact SHA chain. Establish which proofs can run now. Repeat affected
   evidence after a provider change. Keep qualification open while other
   tasks proceed. No work on installed importer jobs or operating manifests.

### U1 · Compose once

| Work | Change and files | Verification and documentation |
| --- | --- | --- |
| U1.1 | Extend `app/backend/{main,config,dependencies,map_readiness,map_settings}.py`. Centralize selected services and startup validation. Build a single resource graph, explicit cleanup and per-instance workers. | Start off/public/full and retained preview cases. Remove required inputs one by one, fail mid-start, repeat with two instances and a clean restart. Test `tests/test_producer_boundary.py`. Update setup, resource lifecycle and configuration examples. |
| U1.2 | Extract router factories from `community/main.py` and `community/sheets/api.py`. Bind typed dependencies in `api/community`, `api/moderation` and `api/directory`. Route only the chosen audience. | Enumerate methods, dynamic and static collisions, auth and private error responses on installed App. Compare generated URLs and denied routes. Update architecture and UI ownership. |
| U1.3 | Consolidate package data, translations, icons, shared renderer, fonts and basemap after consumers point to one owner. Verify both local tiles and the conditional full-wheel path at G7. | M1 F1–F8/A1–A7, packaged templates, scripts and wheel identity, archive rollback, seven files × three ranges, browser and cache variants. Update installation and integration guides. |

### U2 · Deliver vertical browser journeys

| Work | Slice and dependencies | Exit, retained reference and guide |
| --- | --- | --- |
| U2.1 | After U1.1/2, connect the wizard and Map entry to the directory service, login to `catalogue_access.Broker`, then library creation/list/read to the authorized APP-02 subset. Include the first administrator and rights flow. | P01–P03, repeat P03 after restart and with access denied. Use real 020 on an isolated target after G0. No automatic demo catalogue. Update navigation and session setup. |
| U2.2 | Reuse `community/templates`, `community/static/operator.mjs`, `community/sheets/` and canonical preparation features in one desk. Use APP-02/03 for evidence, actions, versions, geography and conflict handling. | P04–P08 with G1/G2, duplicate and paired files, history and recovery. Compare the worksheet, fields, multi-edit and decisions. Update library, preparation, geocoder and native catalogue guides. |
| U2.3 | Integrate `community.mjs`, `service-card.mjs`, reporting, status, queue, comparison and release controls with APP-04/05, VC-APP and the common projection. Preserve Map return and direct URLs. | P09–P13 and repeat P02. Staff and visitor contexts, changed publication, old URLs, assets, exports and responsive checks. G3/G4 for full parity. Update submission, navigation and Map guides. |

### U3 · Complete the existing consumer tickets

Each row retains all original caller, SQL, negative and documentation checks
from the pinned backlog and the port branch's `docs/development/catalogue-port.md`,
`catalogue-callers.md` and `catalogue-adapter.md`. The module suffixes below
expand to `tests.test_egi_baseline_<suffix>` and are required additions.
The existing independent `checks/` scripts provide narrower evidence.

| Ticket and initial status | Direct dependencies for acceptance | Implementation, required module and distinguishing proof |
| --- | --- | --- |
| APP-01 · partial, C1 C7 | IMP-01, IMP-03, G0/G5 | Bind `api/moderation/catalogue_access.py` and `db/catalogue.py` to actual HTTP sessions. Port worker, account and grant controls. `identity_ai` exercises the six services, account and invitation races, stale scope, OIDC, AI budget and leases, independent fencing and release after restore. Update access and worker guides. |
| APP-02 · planned, C1 C2 C6 C7 | APP-01, IMP-02/03/04, G1/G2 | Replace standalone persistence behind library, worksheet, evidence and geography with preparation APIs. `preparation` covers zero/empty, originals only, structured receipts, shared input with distinct grants, stale save, field recovery, geographic reassessment, trash and replay. Update preparation/history guides. |
| APP-03 · planned, C3 C4 | APP-02, IMP-04/05 | Replace inferred cross-source identities with exact adoption comparisons and authorized histories. `reconciliation` covers A+B→R, C joining, distinct pairs, detached support, conflicting survivors, North/South, grants and translation predecessors. Update comparison and catalogue guides. |
| APP-04 · partial text adapter, C4 C5 M3 M4 | APP-03, IMP-03/05, G3, integrated visitor scope below | Extend `api/community/catalogue_reports.py` and replace old review and publication queries. `reports_release` covers scoped report cases, all inboxes, decisions, races, source admission, held contacts, withdrawal and reviewed restoration. Update moderation and release guides. |
| APP-05 · planned, C6 M1–M4 | APP-03/04, IMP-04 | Implement a shared reader in `api/directory`. Route Map, Community and exports through it. `catalogue_readers` compares headers, IDs, sites, translations, filters, exports, stale cache, revocation and aliases in HTTP and SQL. Update Map projection and environment guides. |
| APP-06 · oracle only, M5 | APP-01, IMP-01/06, G6 | Rework `api/transport/`, `map_readiness.py` and frontend selection. `transport` covers both feeds, exact edition, outage, realtime, parity and measurements below. Update rendering and Map environment guides. |
| VC-APP-01 · partial text adapter | VC-DB-07, VC-IMP-01, G4 | Implement browser drafts, consent, retry-safe tracked form and private status. Extend native and browser tests with invalid code, stale target, scanner failure, file rejection and replay. Document privacy, quotas and recovery. |
| VC-APP-02 · planned | VC-APP-01 and the review/reader interfaces | Prove report routing and linkage, private inspection and per-file decision, revocation, guarded evidence/AI, Map and HSDS redaction and recovery through the real owners. Document review, disclosure and expiry. |
| APP-07 · inventory only, C1–C7 M1–M5 I1–I6 | APP-01…06, IMP-01…06, both VC-APP results and completed U1/U2 | `cutover` exercises readiness refusal, forward and reverse switches, recovery and legacy removal. Update transition, startup, navigation, workbench, runbook and README. |

Importer dependency order is IMP-01 → IMP-03 → IMP-04 → IMP-02 → IMP-05
for captured originals and typed references. IMP-06 follows IMP-01 in its
own path. Require importer `identities`, `archive`, `references`, `sync`,
`adoption` and `transport` suites at the agreed combined revision. Obtain
provider results or use the designated isolated rehearsal, never the active
job checkout. No circular gate between APP-04 and VC-APP-02. Deliver text
and review functions first, integrate visitor files when permitted, then
replay review and reader acceptance together.

### APP-06 measurement procedure

1. Reproduce `checks/transport_isolation.py` and the nine existing departures
   cases. Compare all 36 complete Rome responses in the APP-06 grid plus
   rail, synthetic GTFS and compressed NeTEx. The shared Rome fixture tree is
   `a587cf7813986be674cdf1ecd854e89cdb80b67a` on the inspected inputs.
   Compute actual version IDs from the original bytes. Compare types, leading
   zeros, empty route filters, direction, headsign, trips without boarding,
   exhausted directions and minutes 0, 1441, 1510 and 2879. Test both DST
   folds and the spring gap, pending selection, alerts and interrupted rollback.
2. Repeat same IDs across roots, identical modification times and same-root
   replacement. Show no prediction leakage after a promotion with an old file.
   Verify exact metadata and both empty-array calls per prepared reader, also
   after replacement or version changes. Use bound parameters, binary results,
   the high-level trip `%b::text[]` and stop `%s::text[]` controls and the
   provider's typed binary bindings in the direct libpq experiment.
3. Reproduce single-reader and pipeline controls. One reader for stops and
   small forecasts. For 500 sorted distinct IDs try acquiring two initialized
   readers together under a bounded pool. Submit two 250-ID halves for one
   verified edition before receiving either. No holding one lease while
   waiting. Reject both halves on failure, drain or replace, then retry the
   whole operation. Bound queue waits and test missing halves, unauthorized
   readers, saturation, replacement and cancellation.
4. Per feed compare 1 and 40 stops and 500 trips to SQLite, 120 samples per
   case. Alternate engines and rotate fixed and changing inputs. Use seed
   30122026 for mixed runs plus grouped 1/40/500, 40/1/500 and 500/1/40.
   Measure the first forecast immediately, after stops and after stops plus
   32 other trips, followed by a disjoint batch. Count first use during
   ingestion. Preserve raw samples, connection/startup, SQL, driver, queue,
   assembly, peak connections and HTTP latency. Report median and nearest-rank
   p95 (114th of 120). A repeatable regression above 20% on either statistic
   blocks acceptance. No absolute-time exception. D8 depends on D5.

### U4 · Rehearse, retire and verify

1. **U4.1 · APP-07 before retirement.** In an isolated environment record
   previous and candidate App/DB/importer SHAs, DB identities, package and
   resource versions, actor grants, cache generations, writes and both
   pointer files per feed, including absences. Preserve SQLite and network
   directories. Rehearse readiness failure with the previous set usable.
   With an authorized operator and clean audit, switch writer, Community
   and Map together. Exercise all 18 scenarios through the actual adapters.
2. **U4.2 · Force late failure.** Stop new writes, account for every accepted
   request and preserve originals and receipts. Under the producer's lock
   restore both consumers, DB selection, cache generation and both pointer
   pairs. Interrupt between active and pending, resume and check the current
   and next service date. Test old links, restrictions, former sessions and
   a protected field after a fresh publication. Stay closed if writes or
   the privacy floor cannot be reconciled. Preserve both targets. Advance again.
3. **U4.3 · Remove duplicates.** Only after parity and a reversible trial,
   match the 23 uncertain capabilities to successors and rescan the 65 files
   and 431 file/name pairs. Verify the 29 method/path pairs and 27 SQL
   references in the port inventory, including dynamic dispatch, templates,
   old routes, downloads and JS. Retire obsolete mounts, implicit access,
   competing editors and duplicate assets from the candidate. Keep reference
   material offline. No deletion of user data, sources or historical evidence.
4. **U4.4 · Final replay.** Repeat cutover, rollback and forward switch on
   the cleaned state, the full product exercise, contract tests, measurements
   and configured suites. Compare against freshly fetched dev. Refresh
   evidence after changed inputs. Perform one in-depth final review and
   distinguish self-review from independent review. Present defects, results
   and remaining limits for user acceptance. No implicit delivery.

## Test and evidence protocol

- Use the existing toolchain. Check Poetry lock, runtime snapshot, clean
  installation, optional dependencies, packaged version and files from
  outside the checkout. Exercise Python 3.12 locally, the 3.13 CI contract
  and Node 24. Preserve the existing Integration manifest and its historical
  inputs. Run catalogue acceptance separately with its own prerequisites.
- For App run `poetry run python scripts/check.py --profile quick --json`,
  repeat for `complete` and `integration` as specified in [checks](checks.md).
  Include native browser and offline cases, `tests/test_community_acceptance.cjs`
  and all applicable configured stages. Missing resources remain explicitly
  blocked. No live provider changes, auto-started previews or paid calls.
- After U0 follow `docs/development/catalogue-adapter.md` for the pinned
  source preflight, `tests.test_catalogue_preflight`, `tests.test_departures_oracle`,
  `checks.catalogue_adapter_native` and `checks.catalogue_handoff`. Require
  isolated PostgreSQL 18/PostGIS, Sqitch and synthetic writes. A 014 restore
  must first verify the original prefix, offline copy and restored ACLs,
  then apply 015 through 020 on the isolated destination and verify again.
- Only a separately authorized read-only preflight may use `egi_adapter`.
  Restrict libpq to `PGSERVICEFILE` and `service=<profile>`. Check the
  coordinated private socket, port 55438, physical DB, null network
  address and identities before work. Never use it for suites, test
  writes, bootstrapping, role changes, migration, reset or rollback.
- For every APP module run `poetry run python -B -m unittest -v tests.test_egi_baseline_<suffix>`
  with the designated isolated harness. Retain the original ticket's SQL
  tests and port its former assertions. A missing, empty or skipped suite
  does not pass. Use the same rule for required IMP and VC outcomes.
- Preserve the 16 standalone journeys, 103 screenshots, 33 operator and
  13 public method/path observations and 20 denials as comparison inputs.
  Map actions to successors by behavior. Include original paired editions,
  DOVE, source-only records, Scuole Migranti, mapping changes, detachment,
  concurrency and failures. Compare at 390 × 844 and 1440 × 940, keyboard
  and physical-device behavior. Record missing originals or devices. No
  passing result based on screen width or a synthetic replacement alone.

## Persistent execution record and authority

Keep a local record in the assignment workspace. For each task record ID,
owner, state (planned, in progress, partial, blocked, failed or verified),
candidate and provider SHAs, environment and input versions, affected files,
test command, results and exclusions, evidence path, remaining dependencies,
next action and last known safe restart. Store protected captures privately.
Never include credentials, codes, raw private records or provider secrets.
Update the record after each coherent checkpoint. Revalidate inputs and
resume the first unfinished independent item after interruption.

After the user accepts the specification, plan, local task breakdown, mode
and Git scope and starts the persistent run, proceed across the approved
set. The intended Git grant covers creation and switch in the IDE, the two
local merges and coherent scoped local Conventional Commits. Internal
refactoring and usability fixes must preserve the agreed behavior. Continue
independent work through external delays. Stop for unresolved authority,
data risk, spend, new services or dependencies, public contract or architecture
changes, weaker criteria, or when no independent action remains. Report the
specific dependency and a reproducible owner request.

No tracker writes, modification of other repositories, operational manifests
or shared services, history rewriting, destructive operations, push, PR,
merge to dev or release. A permanent working target and operator grants
need their own authorization. Deliver a local startup guide, private account
provisioning instructions, verified restart and recovery, per-ticket evidence
and the final review. User acceptance and later delivery remain separate.
