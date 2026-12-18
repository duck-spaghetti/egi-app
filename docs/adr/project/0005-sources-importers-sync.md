# Organize the importer as sources, importers and sync

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted by the user, 2026-11-22; implementation pending.

`egi-importer` has three responsibilities, visible at its root. `sources/` is the
inventory: it commits documentation only and keeps local captures that Git ignores. `importers/<source>/` extracts one source
and transforms it into the canonical package, including that source's mapping. `sync/`
is the only writer to the database. Shared code is limited to what both importers use,
in `importers/common`. Transport stays separate and other sources wait in a temporary
`legacy/`. The `egi_importer` package disappears.

Sync keeps an independent version per source. It can create drafts or write the new
version as active. Replacement is transactional and the previous version remains for
rollback. A service no longer observed leaves the active version and is not declared
closed. Possible duplicates across sources are held, never merged automatically; confirmed ones
are linked (ADR 0006).

This refines ADR 0002 and replaces the common-processing namespace and shared-Module
layout of the importer Module design r0.2. The first delivery of EGI-45 followed that
layout: it wrapped the existing processors, left the canonical mapping outside the
importers and had no sync, and the user rejected it as chaotic. The trade-off accepted
here is temporary duplication between `legacy/` and the two migrated sources, in
exchange for importers that can be read on their own.

The current database cannot withdraw a publication and requires a delivery mode even
for drafts. Both are handled as decisions in the
milestone plan r0.3 (retained workspace evidence: `.scratch/mvp/pipelines-m1-plan.md`); this record authorizes
no SQL, data write or publication.
