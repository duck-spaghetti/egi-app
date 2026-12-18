# EGI application instructions

This repository owns EGI's application and the common agent baseline
**EGI-DOCS-1**, adopted here on 2026-12-18. These instructions are sufficient in a
standalone checkout. The baseline's [adoption record](docs/agents/baseline.md)
distinguishes this adoption from other repositories' effective local rules.

## Authority and scope

Follow the user's approved specification, task set, execution mode and delivery
grant. Preserve unrelated work, retained source evidence and existing environments.
Within that scope, implement internal details, verify and correct issues, and update
affected documentation. Return new dependencies, architecture/public API/schema
changes, expanded scope and weaker acceptance criteria to the user for a decision.
Reuse decisions already given for the same scope.

Feature work follows the [development cycle](docs/agents/workflow.md). Each phase
ends at a user gate; completing a phase does not authorize the next. Choose mode
once per milestone when its tickets are approved: whole-set with one final in-depth
review by default, stepwise for large or risky sets. Preserve existing agreements.

Push, PR/MR publication, merge, deployment and destructive operations require
explicit authorization for the assignment. Keep the delivery grant distinct from
implementation approval. Ordinary local commits follow Conventional Commits;
checks establish readiness, not a local pre-deploy commit gate. Use the user's Git
identity without AI co-author trailers or generated-by attribution.

## Read when relevant

- To understand EGI, read [README](README.md), [architecture](docs/architecture.md)
  and the [glossary](GLOSSARY.md). For a domain or architecture change, consult the
  [project decisions](docs/adr/project/README.md) and relevant local ADRs.
- Before proposing a feature, entering a cycle phase, verifying completion or
  preparing delivery, read [workflow](docs/agents/workflow.md).
- Before the first edit, resuming a task or coordinating contributors, read
  [planning and collaboration](docs/agents/planning-and-collaboration.md).
- Before designing, implementing or reviewing code, read
  [standards](docs/agents/standards.md) and the human conventions it identifies.
- Before creating or updating tracker records, read
  [tracker conventions](docs/agents/issue-tracker.md).
- Before maintaining or moving documentation, read
  [documentation ownership](docs/agents/documentation.md).
- Before selecting a runtime or verification environment, read the
  [current context](docs/agents/context.md) and the relevant feature/runbook links.
  Existing previews and databases retain their own ownership and authorization.

## Completion

Establish acceptance evidence for the actual changed state, run pertinent configured
checks and update affected documentation. Report missing checks, unresolved decisions
and limitations. Configuration alone does not prove a check passes. Agent-policy
changes require independent review before user acceptance. The assignment's agreed
review grouping governs other work; never imply that self-review was independent.
