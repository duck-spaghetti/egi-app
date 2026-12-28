# Common agent baseline and adoption

**Identifier:** EGI-DOCS-1, 2026-12-18. **Owner:** EGI app.

This revision consolidates existing EGI rules and the documentation organization
approved in the documentation assignment. It introduces no automatic integration
preflight, benchmark exemption, two-attempt stop threshold or environment cleanup.
Those retrospective proposals require their own decisions.

## Effective content

The shared entrypoint is [AGENTS](../../AGENTS.md). Its conditional guides are
[workflow](workflow.md), [collaboration](planning-and-collaboration.md),
[tracker](issue-tracker.md), [standards](standards.md) and
[documentation ownership](documentation.md). [Context](context.md) specializes
application navigation. Human technical standards are [contributor conventions](../contributing.md).

| Repository | Accepted local documentation adoption before final M5 review |
| --- | --- |
| App | EGI-DOCS-1 introduced at `da2986a17c308f50e9431880e7c38b74d8982ca2`; final guides on the same task branch. |
| Database | EGI-DOCS-1, local `1183323002e627e1a23c3569bb04d7400c832f8a`. |
| Importer | EGI-DOCS-1, local `e7508bbd5632050a75aa4013487484cb81c5c2d7`. |
| Sources | EGI-DOCS-1 preserving EGI-GOV-1 protections, local `330ca506089c52d759de2cab332aa1333e07e1bb`. |
| Reviewer | EGI-DOCS-1 maintenance/transition specialization, local `b5e58c5036c6e1e26f2371be8b13158512fb18ae`. |

These are accepted local task-branch revisions, not merged or published commits.
Primary checkouts and other assignments keep their selected local instructions.
Common workflow/collaboration/tracker copies are unchanged from the M1 source;
this navigation update does not silently synchronize new policy into other copies.

## Updating the baseline

Identify the affected baseline sections and repository copies. Obtain the user's
decision for changes to permissions, checkpoints, retention or acceptance rules.
Review each affected adoption, recording the baseline revision and any component
exception. A change here does not silently change another repository's effective
rules; a sibling/parent path and a personal skill installation are not an adoption.
Keep essential authority rules visible in each local entrypoint.

## Decision provenance and first-adoption checkpoint (2026-12-18)

The controlling source is Marco's documentation chat: Q1–Q10, specification r0.1,
DOC-01–DOC-20 and five whole-set milestones approved; Q11–Q13 define execution and
delivery. At this checkpoint only milestone 1 had been started; the assignment execution
record owns subsequent task state. Local documentation edits, checks,
worktree preparation and commits are authorized; push, PR, merge and Linear writes
are not. Pause at milestone review for user acceptance.

Earlier decisions retained here: development cycle, repository-scoped tickets and
whole-set default (2026-11-25); Conventional Commits and local checkpoint commits
(2026-12-06); no AI attribution (2026-11-19). Their old workspace records remain
retained evidence, not a required clone layout. This adoption changes documentation
ownership and portability, not product architecture or installed enforcement.

## Tracker adoption — 2026-12-18

The user approved replacing Linear with GitHub Issues and one private Project EGI,
including private egi-planning for workspace/private planning. This local adoption
updates tracker, workflow and collaboration references together; earlier baseline
checkpoints above remain historical. See [tracker conventions](issue-tracker.md).
Phase gates, task ownership, pauses, acceptance and delivery authority are unchanged.
