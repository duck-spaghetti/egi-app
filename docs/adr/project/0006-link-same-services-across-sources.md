# Link the same service across sources instead of mixing their fields

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Current direction, 2026-12-13: [ADR 0015](0015-map-sources-to-egi-before-hsds-and-editorial-resolution.md)
supersedes conflicting pipeline and value-composition decisions below for the
revised catalogue. This historical record and existing implementations are retained.

Status: accepted by the user, 2026-11-22. Its sync part (sync detects and holds possible
duplicates until `egi-sync link`) is superseded by
[ADR 0010](0010-share-locations-reviewer-proposes-moderation-decides.md); the link itself stays.

When two sources describe the same service, each sync writes only its own service and a
reviewed link states that they are the same. One of them is published; the app can later
show the other's access criteria and contacts with their provenance (EGI-17). We
considered writing one service with fields chosen from both, which is more complete at
once, and keeping only one source, which is simpler.

Mixing would make every sync read the other source, make a rollback touch both and leave
"the source prevails" ambiguous. Keeping one would lose access criteria in 10 of the 13
duplicates measured on 2026-11-22. Linking keeps sync, rollback and moderation
independent and can be undone.

Consequences: the database holds both descriptions while the public sees one. When the
published one is no longer observed, the linked one is published in the same confirmed
operation: the only effect of one source's sync on another, limited to visibility.
