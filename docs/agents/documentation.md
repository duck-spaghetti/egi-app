# Documentation ownership and retention

## Audiences and owners

Human documentation explains the product, architecture, contracts, development and
operations. Agent documentation explains how to work: authority, workflow,
coordination, checks and resume. Agents reach technical material through conditional
pointers rather than duplicating contracts and procedures in instruction files.

| Owner | Maintained responsibility |
| --- | --- |
| App | Product introduction and architecture, Map/Community behavior, general vocabulary and common agent baseline. |
| Database | Persistent model, SQL contracts, migrations and related operations. |
| Importer | Acquisition, transformation, sync, transport and cartographic build contracts. |
| Sources | Retained catalogue/assessment and source-only extraction evidence. |
| Reviewer | Legacy/manual review and compatibility/transition documentation; Community interpretation belongs to the app. |
| Each repository | Local development/verification instructions and adopted agent baseline. |

The contract provider owns its authoritative definition. Consumers explain their
usage and identify the owning reference/revision when compatibility matters.
Current Sources responsibilities stay in place; a future physical consolidation
into importer is a separate migration.

## Placement and maintenance

Keep README human-readable and brief: purpose, simple architecture, available
features, key limits and onward links. Keep vision, implemented behavior and roadmap
recognizable. Human guides live under docs; agent guides under docs/agents, reached
from AGENTS. CLAUDE points to the same entrypoint. Glossaries define terms and ADRs
retain consequential trade-offs; create detail only when there is content to own.

The app maintains the common baseline and [project ADR collection](../adr/project/README.md).
Database contracts live in the owning repository's docs/contracts at its adopted
documentation revision. Preserve local ADR collections and project ADR numbers separately.

Maintain affected facts, usage and links in the same scoped change. Read actual
configuration instead of duplicating simple version/command lookups unnecessarily.
Keep each meaning in one authoritative place. Record active constraints in current
guides before moving their historical source to archive. Update incoming references
and preserve an inventory of dispositions; a filename alone never establishes age,
authority or deletion eligibility.

## History, privacy and completion

Archive means preserve the original decisions, approvals, provenance and necessary
evidence after current information is extracted. Keep dated decisions distinct from
new authority. Paused work, including M2b, remains reachable with its owning record.
Frozen source bytes, receipts, outputs and required backups stay retained assets.

Classify every transfer to a public repository. Keep confidential records, captures
and unclassified research in protected locations; a private locator is a prerequisite
or evidence pointer, not a missing clone-local operating rule. Existing published
history is a separate assessment. No deletion, automatic cleanup or recurring job
is introduced by this reorganization.

Verify local paths/anchors, entrypoint reachability, contract fidelity, document
coverage and scope of differences. Report known missing information and its effect;
a gap that prevents correct work blocks the dependent task. Independently review
agent-policy and contract fidelity before acceptance. Use the agreed consultation
scenarios to check that readers can understand EGI, prepare a Map–Community change
and resume an assignment. A recorded command is not evidence of its success.
