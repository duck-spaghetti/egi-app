# Community development and contracts

Owner: App Community. Audience: contributors to preparation, interpretation,
moderation and Map handoff. Database owns persistent contracts, ACL, current heads,
CAS, receipts and publication. App owns composition, provider-neutral interpretation,
worker dispatch and presentation. Reviewer retains legacy/manual uses; its older
library is not the owner of current Community interpretation.

For the proposed single startup, Map entry and operator access, see the
[unified app design](unified-app.md). The current [r0.22 setup](../../community/README.md)
still uses separate visitor and operator entry points.

## Find the owned boundary

| Responsibility | Maintained reference |
| --- | --- |
| Entry/navigation, shell, provider actions, selected site, recovery display | [Navigation](navigation.md) |
| Original acquisitions, source views, landing and native editing | [Native catalogue](native-catalogue.md) |
| Preparation library, local sessions and optional composition | [Library](../preparation-library.md) |
| Site bindings and private history/recovery | [Sites](../preparation-sites.md), [history](../preparation-history.md) |
| Card/field editor, CSV/JSON worksheet and transport | [Editor](preparation-editor.md), [HTTP](preparation-http.md) |
| Proposals and durable jobs | [Candidate editor](interpretation-editor.md), [worker](interpretation-worker.md) |
| Plans, choices, groups and selective review | [Plans](workbench-plans.md), [proposals](workbench-proposals.md), [groups](workbench-groups.md), [interpretations](workbench-interpretations.md) |
| Submission, selective acceptance and offering review | [Submission](submission-review.md), [local composition](local-composition.md) |
| Private viewed-version reports and management | [Reports](../private-item-reports.md), [local management](local-composition.md#private-report-management-b119) |
| Geocoding and address reads | [Geocoder](geocoder.md), [address catalogue](address-catalogue.md) |
| Controlled feature/provider verification | [Workbench checks](workbench-checks.md), [browser](../development/browser.md), [Integration](../development/integration.md) |

These retained technical contracts preserve their exact capability and integration
limits. Dated evidence does not establish that every optional composition or later
milestone is enabled. M2b remains paused; documentation grants no publication,
provider spend or runtime activation. Geography being available does not imply
editorial acceptance. Viewed version and current version remain distinct.

## Prepare a Map–Community change

1. Identify the selected app/database/importer revisions and assignment scope. Read
   [Map catalogue](../map/catalogue.md), [projection](../map/projections.md) if enabled,
   [navigation](navigation.md) and the affected SQL contract in the owning DB index.
2. Assign ownership: provider owns authorized data/actions, revision and errors;
   Map owns request/adoption/invalidation; presentation owns shared DOM/CSS and
   controlled widgets; Community owns draft/save/leave guards and the return handoff.
   Coordinate `pages/map.js`, `features/services`, `features/community`, templates
   and selectors before overlapping edits. [UI ownership](../development/ui-ownership.md).
3. Preserve explicit service-binding choice, including one site. Cover zero/one/many
   sites in the pertinent changed seam, before/after choice: common/specific facts,
   header/actions/directions, missing points, removed choices, save cancellation,
   errors and return. This is the documented existing contract surface, not adoption
   of the retrospective proposal as a new universal test gate.
4. Use the actual provider payload/native HTTP evidence when claiming integration.
   A presentation fixture or overflow measurement alone proves neither SQL behavior
   nor visual acceptance. Choose pertinent checks from the [verification guide](../development/checks.md)
   and retain source/provenance of synthetic versus real Rome inputs.

[Project ADR 0014](../adr/project/0014-prepare-in-app-interpret-in-reviewer-with-durable-jobs.md)
retains the ownership amendment. DB documentation owner is `duck-spaghetti/egi-db`,
local accepted revision `1183323002e627e1a23c3569bb04d7400c832f8a`; Reviewer disposition
is `duck-spaghetti/egi-reviewer`, local accepted revision
`b5e58c5036c6e1e26f2371be8b13158512fb18ae`, `docs/transition.md`.
Actual runtime pins remain assignment/configuration facts, not these documentation identities.
