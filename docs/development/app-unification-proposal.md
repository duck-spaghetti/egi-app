# Map and Community unification proposal

30 December 2026 · Planning and parity review · App owns the end-to-end result

**Exploration record.** The [technical specification](app-unification.md)
and [implementation plan](app-unification-plan.md) incorporate round six
and supersede the coordination snapshot below. The newer DB and importer
revisions are recorded there. Historical checks retain their original scope.

Bring the [Map foundations](unified-app-foundations.md) and the catalogue
adapters onto one reviewable App branch. Give the user a single launch,
a working Map and a route to public Community and the protected desk.
Retain the [M1 agreement and evidence](unified-app-tasks.md). The
[previous design](../community/unified-app.md) describes the intent.
The catalogue port now supplies the proposed database contracts.

This is a proposal for the [development cycle](../agents/workflow.md).
The U numbers group outcomes for discussion. They create no new execution,
commit, delivery or infrastructure grant.

## Integration boundary

At discovery, `origin/dev` and the merge base were `c5b45af`.
`ms/unified-app@e402470` has 10 exclusive commits and
`ms/database-baseline@b30bad0` has 6. Only the development index
overlaps in their committed path sets. Preserve its two additions.
The port branch owns `docs/development/catalogue-port.md`,
`catalogue-callers.md` and `catalogue-adapter.md`. Read them there
until both histories are reachable.

After approval, coordinate outstanding IDE edits with their owners,
refresh dev and both tips, and recompute ancestry and changed paths.
Propose creating `ms/app-unification` in the IDE from the verified dev
tip. With explicit permission for both local merges and their commits,
merge M1 first and the port second, preserving both parents at each step.
Keep the source branches intact. Compare each exclusive path to its
source blob, explain every resolution and verify both source tips are
ancestors. A later change of inputs calls for a new comparison.

Keep launch, dependency and data changes out of those merges. The M1
storage package, the candidate full 0.7.1 wheel and the importer SQL
handoff have distinct source identities. Verify the selected wheel twice,
its digest, replacement checks and CI availability. Keep the existing
Integration profile and the 016 rehearsal isolated. Preserve prior
evidence and record the results on the new tree separately.

## Proposed ownership

| Boundary | Responsibility | Acceptance |
| --- | --- | --- |
| App factory | One FastAPI instance, explicit configuration, resource ownership and lifespan. Select router factories per capability. | One command, one origin, unique routes and static mounts, cleanup on partial failure, isolated instances, existing minimal and preview profiles preserved. |
| Map and public Community | Single public reader for one explicit catalogue, publication, version and current restrictions. Shared renderer and assets. | Full 2D and 3D Map. Menu opens EGI Community. A selected service keeps a separate contextual action. Return preserves permitted state. Detail, map, counts, filters, CSV and HSDS agree after publication and revocation. |
| Visitor contributions | Browser draft for up to 24 hours, explicit submission and private status lookup via intake. | No anonymous AI. Keep files disabled until verified storage, quarantine, scanning, per-file admission and recovery pass. |
| Desk and workers | Separate authentication through session_broker from transaction-bound app_editor permissions. Keep durable AI work under ai_worker with explicit operational ownership. | Direct requests, downloads and jobs enforce current rights. Empty preparations, evidence, reconciliation, moderation and reversible publication pass across two catalogues. |
| Transport | Resolve active, due pending and network metadata per root. Carry feed and version through readers, realtime and caches. | Europe/Rome today and yesterday, unavailable versus empty, parity, bounded pool, mixed and grouped load trials. D5 and D8 remain open. |
| External owners | Database owns SQL and authorization. Importer independently acquires and publishes versioned products. Recovery operators own the independent register. | No producer credentials, process invocation, pipeline imports or scheduling by App. Retain all boundary tests. |

Extract route factories from the standalone reference incrementally.
Mounting that entire application would retain competing root routes,
static mounts and implicit identity. Keep it available separately until
each integrated journey passes with the same rights and data. Consolidate
templates, icons, scripts and services one owner at a time after checking
the installed package, callers, parity and rollback.

## Evidence and scheduling

The 016 recovery exercise covered App `1b93a0e`, Database `916132c`
and Importer `a033260`. Remote objects were substituted in that trial.
APP-01 remains open for external storage, lock contention and full
acceptance. The provider branch moved to `4d739f0` with documentation
changes. The earlier checkout is detached at the tested pin. The App
preflight checks both branch and revision. Agree a reproducible isolated
source with the provider before rerunning it. Keep the reviewed pin and
fresh live attestation mandatory.

Use the Database consumer plan at `487bdb6`, reconciled with 016 and
the visitor amendment. Each ticket retains its existing acceptance tests.

| Group | Start and dependencies | Exit |
| --- | --- | --- |
| U0 · shared history | After Git approval. Independent of later importer deliveries. | Both histories verified, regressions classified, original profiles and separate adapter results recorded with blockers. |
| U1 · architecture | After U0 for the affected surface. Run independent APP-01 work alongside. | Explicit resources, router ownership, capabilities and lifecycle tests. |
| U2 · integrated experience | Start per U1 interface. Use the final reader and session boundaries from the start. | Browser and HTTP parity on real contracts. Authentication needs APP-01, desk actions APP-02…04 and shared reads APP-05. |
| U3 · catalogue convergence | Overlap U1 and U2. Complete APP-01 with IMP-01/03. APP-02 also needs IMP-02/03/04. APP-03 needs APP-02 and IMP-04/05. APP-04 needs APP-03 and IMP-03/05. APP-05 needs APP-03/04 and IMP-04. | Include VC-DB-07 → VC-IMP-01 → VC-APP-01/02. In parallel APP-06 needs APP-01 and IMP-01/06. Prove real integrations and performance. |
| U4 · acceptance | Capture reference cases from U0. Execute APP-07 after U2, U3 and all required App and importer tickets. | Retire obsolete surfaces only after parity and a reversible trial. Repeat the full exercise on the final candidate. |

On an isolated target record previous and candidate revisions, selected
products, paired pointers, permissions, sessions and writes. Rehearse
cutover, failure, coordinated rollback and forward switch. Verify all
C1–C7, M1–M5 and I1–I6 journeys, including late failures and current
restrictions after restore. A missing dependency or skipped required
case keeps the relevant gate open. Review against refreshed dev before
requesting a dedicated App PR.

## Community behavior to preserve

The user selected full editorial coverage, from a private preparation
through public release, reports, moderation and subsequent updates.
The [standalone Community](../../community/README.md) at App
`e402470da253bffb2ab82032a975a0c0a7d1efcd` is the behavioral reference.
Use its existing operator worksheet as the single integrated editing
experience. Retain its interaction decisions, terminology, field-level
evidence, filters, progress, safeguards, reversals and outcomes.
Preserve existing canonical capabilities, including empty preparations,
within this workflow. The new catalogue is the sole application database.
Target a persistent local installation with real authentication and an
authorized local development account. Keep existing credential policies.

### Reference checks on 30 December 2026

The rehearsal used both r0.22 ASGI profiles on loopback with isolated
PostgreSQL 18/PostGIS, the historical plan through 167 at `09abbfa`,
a separate test database and synthetic editorial content. The checks
covered all 33 operator and 13 visitor method/path pairs in the configured
OpenAPI descriptions, including the wordmark and basemap. The visitor
origin returned 404 for all 20 operator-only operations. Eight standalone
tests passed. The library unit test substitutes storage. The corresponding
rename, trash and restore actions also ran in Chromium against PostgreSQL.

| Journey | Observable behavior to compare on the integrated candidate |
| --- | --- |
| Start and resume | Open the library, import the original, see per-sheet progress and reopen the same sheet on a duplicate upload. Retain original bytes, history, display name, trash and restoration. |
| Worksheet | Switch between EGI cards, working copy and read-only original. Only the eye opens the card from the grid. Inspect source and recipe, anchor an exact passage, edit, defer, undo and recheck changed addresses. |
| Source interpretation | Check mappings, attribution and classification impact before applying. Preserve source-only records, protected locations and incompatible companion rejection. Keep the local rules and cost ledger usable with AI disabled. |
| Identity and support | Compare candidate pairs, choose conflicting fields, undo a merge and keep separate offerings. Attribute one original to multiple independent services without copying unrelated hours or contacts. |
| Private activation | Select ready cards, examine the diff and warning for unsupported data, then activate privately. Two of four CSV rows were ready. The other two remained in the sheet. |
| Public reads | Compare cards, table, entities, locations, search, filters, map, detail and filtered CSV per service and location. Check both direct links and navigation at narrow and desktop widths. |
| Reports and review | Preview and submit a report, retain the receipt, inspect the general queue, locate and reassign the report, then accept into a private sheet. Preserve evidence, inline comparisons, deferral, resumption, acceptance and rejection. |
| Visibility | After a private change to one opening time, the operator saw version 2 and 09–13. A visitor to the same catalogue still saw version 1 and 09–12. Repeat with signed-in public URLs, current restrictions and both public renderers. |

The initial public version was seeded in the disposable database. Private
activation does not authorize public release. The target must additionally
prove explicit publication, withdrawal and rollback on the new provider.
The historical server topology, local implicit actor and legacy SQL must
stay outside the integrated runtime. Recheck all unexercised variants,
including exact paired source editions, before retiring any reference.
Static mounts and individual input branches are outside the route count.
No App or importer ticket is closed by this historical exercise.

## Decisions through the fifth planning round

The entry wizard selects language and then a public catalogue by stable
identifier. Use the current public list, including overlapping territories
and catalogues with no results. A city is not a catalogue or a release.
Prefer a prepared Rome catalogue when available. Starting without public
content must still allow the first preparation. No historical editorial
data migration is in scope. Preserve the reference environment and sources.

Map is mobile-first. Community prioritizes desktop editing and moderation.
Both remain responsive. The Map menu replaces “Aggiungere un luogo” with
“EGI Community” and opens a new tab. Keep reporting from a selected listing
as a distinct action. Carry language and catalogue across the boundary.
On return keep the map mode, centre, zoom, filters and selection where
still valid. Recheck publication and access before restoring a selection.
The only initial login entry belongs to Community.

Use one persistent work database for all three consumers. The coordinated
adapter remains read-only for App until its owner confirms suitability and
writes are authorized. Disposable clusters for automated writes, recovery
and transition trials use synthetic records. Their contents never need
merging into the work database. Use the real broker and scoped editor
sessions for the local debug moderator, a separate administrator and a
restricted second operator. Keep secrets out of the repository and reports.
Support manual Community input and already published importer products.
Verify both local files and authorized external storage.

The intended execution mode is one task set with coherent local checkpoints,
a resumable evidence record and one in-depth final review. Once authorized,
work through independent tasks while recording blocked integrations and
provider requests separately. Revisit material scope, contract, dependency,
cost, data risk or acceptance changes with the user. The specification and
task set still need approval before switching branches, merging locally
or implementing. Tracker updates, push, PR, merge to dev and deployment
remain outside this planning assignment.

## Proposed acceptance exercise

In an isolated installation, use the UI to create both an empty preparation
and the four-row Rome worksheet. Correct two records, document their sources
and rights, restart the process and resume without duplicates. Reconcile
across sources independently for two catalogues. Activate only the two ready
records privately. Publish the first release through the actual freeze,
review and activation steps. Seeding the first public version would skip
the behavior under test.

Change Centro Blu's Tuesday hours from 09–12 to 09–13 privately. Both public
surfaces and exports must still show 09–12, including for a signed-in user.
After explicit publication both show 09–13. Check old links and caches
after revocation. Restore the earlier content through a newly reviewed
release under current restrictions. Exercise visitor reporting, private
status and moderation into a preparation, then repeat publication.

Compare all standalone journeys and denials against the candidate, including
untested recipe variants. The exercise complements the full foundation,
adapter, storage, transport and cutover criteria above. A successful
editorial demonstration alone cannot close U4.
