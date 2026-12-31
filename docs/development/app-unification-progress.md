# Unified app · Local implementation checkpoint

30 December 2026 · Local branch `ms/app-unification`. This is a working
checkpoint for review. The [approved plan](app-unification-plan.md) and
[acceptance criteria](app-unification.md) remain in force. No ticket owner
has been asked to close a dependency on the strength of these trials.

## Current rehearsal

Use [the coordinated guide](coordinated-rehearsal.md) with DB 020,
Importer 0.7.2 and `checks.unified_demo --uploads --example` for new
synthetic originals. G1 adds rename. G2 adds the separate local operator.
G3 links the queue to the private sheet. G4 visitor attachments and G5
shared provisioning remain closed. G6 uses the direct SQL producer.
Remote access to the exact G7 source remains a delivery prerequisite.

## What to try

The following is the historical seeded checkpoint. Use the [disposable setup](setup.md) with the verified optional environment
and the combined producer checkout. The command for the prepared local
references is `python -B -m checks.unified_demo --samples --layers`.
The operator prepares synthetic data before the server starts. EGI serves
both views at **http://127.0.0.1:55149/**. Choose a language. With no
publication, open Community and sign in as `debug` with the password
chosen at the terminal (at least 12 characters). There is no default
password. Stopping the demo deletes its private database and file buckets.
Restarting only the web process against the same trial preserves its data.

1. Choose **Nuova preparazione**. Create a blank sheet or recognize
   [Roma-demo.csv](../../tests/fixtures/worksheet/Roma-demo.csv).
   Only previously acquired bytes can be recognized. Review the mapping.
2. Open the first two offers with the eye. Check passages, correct the first
   address, give reasons and confirm. Review manual position evidence.
   Defer and undo the other two. Save a version. The original remains intact.
3. Choose Roma in **Cataloghi**. Select the two ready offers. Compare,
   adopt privately, prepare, review and publish. Reopen the wizard from a
   separate browser session. Change the Tuesday hours to 9–13, then repeat.
4. Compare Portico Blu from Elenco.json with Centro Blu. Choose a source
   per field. Cancel the comparison before adoption and keep them separate.
   See the [reconciliation trial](catalogue-adapter.md#reconcile-two-documentary-offers).
5. In Map, use the menu to enter the full renderer. Switch perspective
   and open **EGI Community** in its own tab. The selected catalogue and
   language follow sign-in. The original tab retains its view.

## Revisions and scope

The implementation through `06c7ab76d24fae96745cc3ef5f3b2aef3012ca24`
contains local merges `0f7a9ad` and `c73dd10`. Both approved heads
`e402470da253bffb2ab82032a975a0c0a7d1efcd` and
`b30bad02e7b8cf4956ba1b0c3600786e6580f138` are ancestors.
The refreshed reference is `origin/dev@c5b45af91ab77263c66ae6328595b003a26e6343`.
The unrelated working-tree changes remain outside the commits.

| Input | Exact revision or identity |
| --- | --- |
| App ticket plan | `487bdb618aa05b651d76ff75d4df5132767ae72a` |
| Provider for every integrated trial | `916132c494006059f679ee4766a9393dad32ac12` |
| Only accepted App attestation | `egi_catalogue / 016_visitor_contributions / 1d3502181654b935a7c12d9d74713369f36e1748` |
| IMP-01/03 regression | `a033260c9a575f8b33c86f505e694bac4d92c27e` |
| Combined importer for all six modules | `f3fc3d022619a580d4d52f55709f59ab212d86e7` |
| Full wheel 0.7.1, separate distribution trial | `50a610b8b6eb340312e484df9526554f59d63503` |
| Separate DB experiment only | `e9e5caa7758ed937ba63fa34079809d4679e07b7` |

The isolated checkout of 016 reproduced 124 ticket signatures and six grant
sets against 163 API routines. Read-only preflight on `egi_adapter` verified
the exact 016 row, physical destination and six profiles. Counts were 7
for session_broker, 113 for app_editor, 6 for ai_worker, 6 for intake,
18 for map_reader and 4 for transport_reader. No shared grant, data change,
operational rollback or migration was attempted. The separate 018 probe
accepted its own new signatures and rejected the ordinary 016 client.
That App checkout accepted only 016.

## Status per consumer ticket

Read each row against the revisions above. The tests use disposable
PostgreSQL clusters, real app credentials generated per trial, independent
producer processes and synthetic data. File buckets are local test stores.
The seven local cartography files are real read-only references. The
[adapter guide](catalogue-adapter.md) records the rehearsals and limitations.

| Ticket and evidence | Working result | Remaining dependency or gap |
| --- | --- | --- |
| APP-01 · partial · `identity_ai` | Broker, bound editorial sessions, six preflights, rights, AI contracts, both producer handoffs, recovery fence, revocation and reopening after audited authorization. | G5, full account and grant UI, real object service, independent operational lock contention and full worker lifecycle. |
| APP-02 · partial · `preparation` | Empty sheets, links, literal CSV/JSON records, rights, authenticated downloads, human review, versions, position, trash, compare and recovery. | APP-01, G1/G2. Need coordinated rename, independent receipt for new bytes, further source sharing, editing and geography parity. |
| APP-03 · partial · `reconciliation` | Selected pins, private adoption, cancellation, stale tokens, distinct pairs, source choices and two independent catalogues. | APP-02, IMP-04/05 acceptance. Larger groups, detached support, conflicting survivors and translations remain. |
| APP-04 · partial · `reports_release` and `reconciliation` | Text intake, corrections, manual proposals, queue, Segnalazioni, review, activation and guarded restoration. | APP-03, G3/G4. 018 report preparation needs coordinated handoff. Full inbox, reassignment, physical proposals and attachment flows remain. |
| APP-05 · partial · `catalogue_readers` and `preparation` | Shared release and version pins, unchanged binding, privacy, CSV, HSDS and Map selection. | APP-03/04, remaining legacy parity, aliases, offline caches, translated disclosures and full Map return scenarios. |
| APP-06 · performance gate failed · `transport` | Two converters, SQL readers, exact selections, 36 synthetic comparisons, Rome calendar, missing versus empty and bounded concurrency. | APP-01 and IMP-06 acceptance. Repeated rail p95 and median regressions exceed 20%. D5 and D8 stay open. Require real editions and feed-scoped realtime. |
| VC-APP-01/02 · partial | Local browser draft expiry, consent, retry after lost acknowledgement, private status code, no anonymous AI. | VC-IMP-01, authorized transfer, quarantine, scanning, per-file admission, policy change and recovery. Files stay disabled. |
| APP-07 · prerequisite trial only · `cutover` | Two feed pairs, real producer lock, interrupted second rename, resume, second switch, immutable prior projections and retained withdrawal. | APP-01–06, IMP-01–06 and VC. Still need previous and candidate sets, a reconciled DB and writer transition, all 18 cases and final route retirement. |

## Verification boundary

Run the [configured checks](checks.md), the [dedicated commands](app-unification-plan.md#test-and-evidence-protocol)
and both browser modes. The historical Integration profile stopped on
its missing pinned native checkout `egi_database-rome-anncsu-autocomplete`.
The retained 315-record preview has no selected authorized URL here.
Do not substitute the private demo or update those historical manifests.
The main environment matched 31 locked versions on Python 3.12 and 3.13.
The full candidate wheel was reproducible in isolation. The repository
still selects the earlier optional 0.6.0 distribution pending CI availability.
The current app never invokes the importer. It has no production writer key.

The 16 standalone journeys and full P01–P13 matrix remain the acceptance
standard. Reference-only routes and files remain available for comparison
until parity and reversible switching are proven. This checkpoint has
self-review only. No push, merge into dev, tracker change or release.
