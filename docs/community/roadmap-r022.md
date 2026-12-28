# Community after r0.22

Planning proposal · 28 December 2026 · no schema change or deployment implied

The baseline is the standalone local composition in [community](../../community/README.md).
The existing canonical application has separate entrypoints. Sharing a renderer or a
PostgreSQL server does not establish a shared editorial identity.

## What actually happens now

| Aspect | Historical trial | Preparation-based catalogues |
| --- | --- | --- |
| Input | Private reference file with summary, original detail, earlier edits and findings | Original bytes, mapping rules, private preparation body and revision history |
| Identity | External service key plus explicit site keys where present | Key of the source row in a snapshot. Projected service ID derives from origin or row key. Projected site ID derives from address and place name |
| Read | `archive` → `current` → `sample` combines the source with saved corrections and expands its sites | `snapshot` → `releases` → `project`. The operator sees the latest version. Visitors see the explicit active public version |
| Change | A decision can update private corrections. The next trial read reflects them | Edit the preparation, compare selected ready rows with an earlier snapshot, confirm its token and append a release |
| Scope | The agent queue only reads archived proposals in the trial or global inbox | A visitor report is assigned spatially to applicable inboxes or the general one. Acceptance creates preparation material |
| Common output | A projected service/site row for the directory, detail and export | The same read shape with different identity and provenance rules |

See [catalogues](../../community/catalogues.py), [moderation](../../community/moderation.py),
[snapshot selection](../../community/sheets/editorial.py) and [activation](../../community/sheets/api.py).
The local schema lives in egi-db changes 166 and 167. The canonical acceptance contract
in egi-db change 020 already separates a draft from review and publication.

Consequences include identity changes after an address correction, accidental identity
collisions at shared addresses and an inability to target a specific delivery across
releases with today's projected IDs. A report of a new service and a correction of a
known service need different resolution paths. A missing address does not establish
remote delivery.

## Proposed contract before implementation

1. **Keep the evidence.** Every import retains its edition, original record, transformation,
   private working versions and field-level evidence. A row can describe several services,
   several sites or only an organization. Preserve unresolved observations.
2. **Resolve identities explicitly.** Reuse the canonical organization, service, location
   and service-at-location contracts where they fit. Bind a source record to zero or
   more targets. Keep source namespace, old key, resolution status, rationale and
   decision history. Similar names and addresses generate candidates only.
3. **Use one editorial revision path.** A logical service can have many deliveries.
   Distinguish shared facts from site-specific hours, contacts, access and geography.
   Preserve explicit remote/mobile modes separately from unresolved locations.
   Store stable identity independently of revisions. Reuse verified canonical writes,
   revision checks and contact protections. Specify missing contracts in egi-db first.
4. **Moderate a precise target.** A proposal identifies its author or agent version,
   target kind and ID, base revision, affected field paths, before/after values,
   evidence, status and scope. Check the current head and authorization on acceptance.
   An outdated proposal requires new review. A decision is idempotent and auditable.
   An accepted correction creates a working revision. A preparation suggestion stays
   private and changes only the working copy. A report without a target first goes
   through intake and resolution. A decision never publishes automatically.
5. **Freeze catalogue membership.** Multiple preparations can contribute to one
   catalogue and one delivery can appear in many catalogues. Pin the exact service,
   location, delivery and display dependencies needed to reproduce a version.
   Distinguish a correction of a shared fact from a catalogue-only inclusion decision.
   Present the impact per catalogue and require explicit adoption per release.
   Public access reads only an approved release through a redacted projection.
6. **Keep one read model.** Consume the same versioned service representation in
   Community, Map, moderation and exports. The sources, proposals, annotations and
   quick actions are independent capabilities. Only the Map application enables
   quick actions. A hidden UI element is never an authorization check.

### Transition and acceptance

Keep both existing readers available during the transition. Start with synthetic
fixtures and one read-only adapter for each input. Compare counts by service, site,
delivery and unresolved record, selected fields, evidence links and visibility.
Record explained differences. Do not copy the displayed flat rows back as evidence.
Use a repeatable import manifest and a legacy-ID mapping. Replaying a migration
must not duplicate rows or decisions. Require explicit review of ambiguous matches.
Switch reads behind a reversible selector after parity checks. Keep a single writer
per target. Preserve prior snapshots and links through cutover. Retire the trial
exception only after reconciliation and rollback rehearsal. Full real-data trials
and end-to-end operational acceptance are deferred to the last milestone.

Acceptance example: two sources describe one service at two sites, one shared with
another service. One delivery is in two catalogues. Changing the first site's hours
should preserve IDs, the other site's schedule, the other service and both public
versions. A stale proposal must be blocked. Adopting a new version for one catalogue
must leave the other unchanged. A private note never appears in visitor data or CSV.

A single adapter over the current JSON structures is cheaper initially and useful
for parity checks. As the long-term write model it would retain two change histories
and two identity policies. Prefer the canonical model with incremental adapters.

## Delivery sequence

Each row names a proposed milestone branch, created from the latest integrated
`origin/dev` at its start. For cross-repository work, use the same slug in each
owning repository, with distinct PRs. Deliver the provider contract before the
consumer. These are planning units, not opened tickets or implementation grants.

| Order | Branch | Deliverable and exit criterion |
| --- | --- | --- |
| 0 | `ms/community-r022` | Baseline in egi-db and egi-app. Check migrations and isolated application behavior. Keep the two runtime profiles separate |
| 1 | `ms/community-model` | Inventory canonical contracts and gaps. Set identity, revision, evidence, targeting, confidentiality and release rules. Agree on synthetic fixtures, migration and compatibility tests |
| 2 | `ms/community-bridge` | Adapt both readers to the agreed model. Show parity and explicit unresolved mappings. Wire a single revision path on synthetic data |
| 3A | `ms/community-preparations` | Priority specification. Import, recoverable progress, blocking reasons, guided next action, bulk corrections, deduplication and undo. Measure time, actions and errors per batch |
| 3B | `ms/community-catalogues` | Dedicated specification for creation, scope, contributions from several preparations, changes, suspensions, comparison, adoption and guest visibility. Define roles and publication states here |
| 3C | `ms/community-moderation` | Group proposals by target, preserve inline evidence, conflicts, deferrals and decisions. Evaluate private agent suggestions on preparations separately |
| 3D | `ms/community-reporting` | Dedicated specification for new submissions, existing-service corrections, duplicate intake, protected addresses, territorial routing and feedback |
| 3E | `ms/community-tools` | Specify worksheet jobs, data eligibility, cancellation, budgets, retry and traceability. Keep deterministic local operations available without an API key |
| 4 | `ms/community-ai`, `ms/community-translations`, `ms/community-geocoder` | Separate tool branches after the shared job interface. AI settings and backend key management, reviewed translations tied to a source revision, geographic candidates and uncertainty using the existing Geocoder plan |
| 4 | `ms/community-taxonomy`, `ms/community-consulta` | Define taxonomy under Moderation, term versions, aliases and impact preview. Apply targeted improvements to the shared card, directory and map after the read contract stabilizes |
| 5 | `ms/community-permissions`, `ms/community-export`, `ms/community-publication` | Enforce role and workspace checks, verify redaction and filtered exports, publish exact versions and support controlled recovery. No external publication until permission and exposure tests pass |
| 6 | `ms/community-home` | Last UI section. Show only quick actions supported by the final workflows and allowed for the current role |
| 7 | `ms/community-validation` | Run the complete operational cycle and real-data trials on authorized editions of Scuole Migranti, Helpinet and DOVE. Reconcile held rows, duplicates, coverage, provenance, conflicts and public/private differences |

## Parallel work rules

- Start specifications for Preparations, Catalogues and Moderation/Reporting alongside
  the model inventory. Start implementation against the agreed contract only.
- Reserve migration order and canonical identifiers for the data lane. The integration
  owner maintains shared DTOs, renderer extension points, navigation and application
  composition. Feature branches add focused modules instead of editing the same
  large worksheet or directory controller concurrently.
- Give each worktree its own database, port and job namespace. Share only immutable
  fixtures. Test the agreed example on every consumer. Recheck a combined candidate
  on a temporary integration branch before merging dependent changes.
- Merge short, independently testable branches into dev. Refresh dependent branches
  after provider integration. Keep unready functionality disabled. Do not run
  simultaneous writers against the historical archive or public release heads.
- Track every unresolved decision with the affected milestone. In particular settle
  shared versus catalogue-specific facts, stable delivery identity when a service
  moves, the exact scope of agent access to private preparations, and the authority
  for taxonomy changes before implementing the corresponding writes.
