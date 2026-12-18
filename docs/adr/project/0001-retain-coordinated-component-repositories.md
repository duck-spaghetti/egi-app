# Retain four coordinated EGI component repositories

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Update, 2026-11-22: the separate sources/importer target is superseded by
[ADR 0002](0002-consolidate-source-work-in-importer.md). The original decision
below remains historical evidence; preservation and reviewed-transfer requirements
remain applicable. No physical migration follows from the target change.

Status: accepted design decision, 2026-11-21. The user selected Q1 C and confirmed
the other interview recommendations. EGI retains separate app, importer, canonical
database and sources repositories in one coordinated workspace. This preserves
existing histories, component autonomy and accepted governance work, accepting
explicit cross-component compatibility and documentation coordination instead of
the migration required by either proposed monorepo arrangement.

Public-safe generic development stays public; confidential source work stays
private and reaches public components only through reviewed selective transfer.
Captures, full extractions, logs and editorial notes remain private by default,
with explicit artifact-level exceptions. Existing public history requires assessment;
this decision neither removes prior copies nor authorizes history rewriting.

The user owns ambiguous eligibility and rights decisions; agents gather evidence
and apply approved rules. Stage 1 delivers decisions, inventory and a reconciled
governance/migration plan; physical configuration remains stage 4. Repository
setup, commits and external delivery require their own scoped authority.

References: interview (retained workspace evidence: `.scratch/mvp/stage-1-interview.md`),
bounded plan (retained workspace evidence: `.scratch/mvp/stage-1-plan.md`).
