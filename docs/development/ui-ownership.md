# UI ownership and verification map

Owner: App; paths are relative to the selected app checkout. Verify actual modules
before editing; historical feature-branch references are not integration authority.

| Responsibility | Owned location |
| --- | --- |
| Map composition and lifecycle | `app/frontend/static/js/pages/map.js`, `pages/shell.js` |
| Results/detail loading and rendering | `features/services/index.js`, `presentation.js`, `loader.js`; service-panel templates |
| Saved state, groups and offline copies | `features/favorites/` store, collections, controls, panel, picker, offline and worker |
| Community shell, catalogue display and controlled site/history widgets | `features/community/`, shared templates/CSS |
| Preparation fields, drafts and async leave guards | `features/preparations/` and composition adapters |
| Authorized catalogue/HTTP/SQL adaptation | backend Community provider modules; owning database contracts |

Rows from `features/` share the JavaScript root above. Find actual files in the
selected checkout instead of copying another branch's feature implementation.
The [Community boundary](../community/README.md#prepare-a-mapcommunity-change) names
provider, loader and presentation responsibilities, explicit site selection and return.

Use equivalent content and measured viewports for prototype/preparation/moderation
comparisons: organization names/roles, original/interpreted categories, unresolved
facts and quotations. Verify visible entry, primary actions, zero/empty/error cases,
return, keyboard behavior and shared saved state as pertinent to the change.
A viewport overflow number does not establish visual acceptance. Synthetic
presentation fixtures do not establish integrated SQL/access behavior. These are
existing verification distinctions, not the retrospective proposal for a universal
new browser matrix. Record actual observed limits and the selected provider revision.
