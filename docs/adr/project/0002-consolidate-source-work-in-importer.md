# Consolidate source work and canonical synchronization inside the importer

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted target direction, 2026-11-22; migration design and execution pending.
Layout and sync behavior refined by [ADR 0005](0005-sources-importers-sync.md).

The user selects `egi-importer` as the owner of the source inventory, source-specific
pipelines and an internal `egi-sync` module. The importer absorbs the responsibilities
now split with `egi_sources`, keeping root-level `sources/` and `importers/` as the
requested logical organization. This groups the source-to-database path within one
component instead of retaining sources as an independent target component or creating
a separate sync repository; it requires explicit internal interfaces and migration
of existing ownership/documentation.

The user also selects public and private importer repository versions for material
that cannot yet be shown. Exact repository identities and selective-transfer/build
mechanics remain to design; a private branch in a public repository is not a private
version. Existing confidentiality, rights and artifact-publication requirements
continue to apply. Approval of selected service data does not publish full captures.

This partially supersedes [ADR 0001](0001-retain-coordinated-component-repositories.md).
Retain existing histories, source originals, governance work and active C2 worktree;
the target decision neither executes migration nor accepts pending task checkpoints.
Detailed scope and Linear reconciliation are tracked in the
MVP planning record (retained workspace evidence: `.scratch/mvp/plan.md`, anchor `architecture-planning-clarification--2026-11-22`).
