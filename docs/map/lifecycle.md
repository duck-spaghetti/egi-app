# Catalogue loading and coherent refresh

Owner: App Map composition, service derivation and ordinary loader. This is a
maintained description of the existing implementation at product base `17998ff`;
it introduces no cache, polling interval, acceptance budget or runtime change.

## One refresh owns its derived state

A refresh clones state once and uses one snapshot, clock and matched-ID set for
services, facets, origin, transport and Map. Reentrant invalid-facet repair schedules
another coherent pass. Map/list/search consume the same clock; shell source changes
and list navigation avoid duplicate facet passes.

Service descriptions memoize by stable service ID; ID-less display objects use
object identity. Each new refresh replaces the memo, so data, language, reference
or clock changes cannot reuse old opening descriptions. An explicitly different
clock bypasses an old memo. Disposal clears it; this is not a cross-refresh response
cache and does not change opening/uncertainty rules.

The site sibling index is rebuilt for the refresh, including source siblings outside
current filters. Ordinary canonical sibling grouping uses exact coordinates;
noncanonical grouping uses original source-group identity. Reset handles same-array
mutations and changed catalogue identity; disposal releases references. This ordinary
sibling index must not be used to replace explicit local catalogue site/binding
identity or merge nearby civic addresses. [Local catalogue](catalogue.md) and its
provider-owned grouping retain their distinct authoritative contract.

## Ordinary loading and language generations

The page coalesces periodic reads only within one language generation. The ordinary
loader shares only simultaneous bundles for the same language in its fixed city/API
context; settlement removes promises on failure as well as success. A later fresh
ordinary load performs its existing six reads again. There is no persistent response
cache introduced by this mechanism.

Dictionary preparation has no visible effects; normalization uses its target
translator. Generation checks precede the joint dictionary/catalogue commit and
reject late success/error results. Failure retains the last usable ordinary
catalogue and does not commit the new shell language. Clock refresh still invalidates
presentation after a canonical network failure. The existing 30-second and five-minute
cadences are unchanged.

Ordinary taxonomy loading retains its existing empty-taxonomy fallback. This does
not authorize a successful empty response for local/private catalogue errors:
[local reads/transitions](catalogue.md) and [B121 projection](projections.md) require
explicit failure/invalidation, complete adoption and their own revision/access checks.
Their prepare/job/cache/lease protocol is separate from pending ordinary bundle sharing.

## List, controls and disposal

Rows materialize only in list mode. Returning to Map clears rows and markup memo;
opening list requests a current refresh. Category/offer/select controls and rows
reconcile escaped markup by stable key, retaining surviving nodes, focus and scroll.
Removed focused items fall back to a visible surviving control or view toggle.
Listeners are installed once per page and removed by its AbortSignal. Search disposal
releases snapshots, facet data and markup references.

Rows reuse memoized descriptions; only changed markup is parsed. A WeakMap attaches
last markup to current nodes without retaining detached nodes. Browser-managed
`content-visibility:auto` retains all materialized rows in the DOM/accessibility tree,
with an initial 220px block estimate and measured sizes; it is not pagination or a
detached row cache. Keyboard focus can reveal skipped content. Disposal aborts HTTP,
timers and listeners and clears snapshots, indexes, memoization and request registries.

## Verification and history

Relevant source responsibilities are `pages/map.js`, `features/services/index.js`,
`features/services/loader.js` and the site/search presentation modules under the
app JavaScript root. [UI ownership](../development/ui-ownership.md) and
[checks](../development/checks.md) guide verification of the changed seam.
The [original performance record](../archive/documentation-m5/catalogue-performance.md)
retains exact tests, conditions, matched measurements and old ticket state. Those
measurements establish neither fresh performance nor physical-phone/D08 acceptance.
