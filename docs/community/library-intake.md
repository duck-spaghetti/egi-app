# Scoped manual intake and Foglio

The explicit local Community composition mounts manual entry at
`/community/preparazioni/{id}/inserimento`, its private submission queue at
`/community/preparazioni/{id}/inserimenti`, and Foglio at
`/community/preparazioni/{id}/foglio`. Legacy insertion/worksheet links redirect
to a freshly authorized preparation; old global intake writers remain blocked.

Manual entry retains all supplied literal fields and original text. Name and
address also form the initial native card. Declared category, organization,
contacts, hours, access and source remain literal evidence; no taxonomy,
organization identity, contact parsing, geocoding or publication is inferred.
The client previews these values and confirms one request key. An uncertain
response keeps the exact request for retry before allowing edits. Session
reconnection preserves the form. A private native contribution is submitted to
exactly the chosen preparation's queue; no public head or canonical service is
created. The existing configured `community_r2` source must be present. This
consumer does not activate or register sources.

Database B140 bridges one library preparation to a native private workspace.
The local login gains no generic editorial identity or native preparation API.
Only the allowlisted gateway enters native authority during its transaction;
all methods recheck the selected library scope and permissions. Original bytes,
row versions, field mappings, fact locators and submission receipts use existing
native contracts. Foglio uses the existing controls with an injected scoped base
and token header. CSV/JSON originals are limited by the existing parser to 5 MiB,
1000 records and 256 columns. Source-complete declarations and AI remain outside
this local consumer. Mapping does not automatically submit rows to moderation.

The preparation list shows working cards before archives and the secondary union form.
Recovering an existing union attempt opens that section automatically, including
its receipt or reconnect error after a reload. Creation is
explicitly the library registration date; historical creator is unknown unless
recorded. Current ownership is not substituted for authorship. Pipeline states
reflect new intake activity and pending contributions; old working/archived state
is not presented as a historical pipeline phase. Archive access stays read-only.

The Roma preview adds an independent read-only wrapper, disables confirmation
and editing, and refuses business mutations at HTTP and database levels. Test
creation, submission, upload and correction use only new owned synthetic targets.

`tests.test_library_intake_native` is registered in the existing library CI and
Integration discovery groups. It exercises actual non-editorial DB-role access,
revert/redeploy on a new empty fixture, scoped queues, original bytes, exact JSON
numbers, replay/conflict, CSRF, read-only grants and native worksheet row CAS.

## Existing preparation rows in Foglio

The primary preparation viewer reuses the retained complete `sheet.mjs` controller,
with its column manager, search, filters, sorting, selection, full-value inspection
and processing toolbar. Processing actions that change data or invoke providers
are visible but disabled. Read-only action dispatch is enforced before the legacy
selection editor; row data is frozen. Presentation changes remain in memory.

The host does not mount the prototype application, storage factory or live providers:
there is no IndexedDB dataset, autosave, imported replacement or provider call.
The scoped `/api/community/preparazioni/{id}/foglio/dati` reader batches at most100
existing authorized item/version reads per request, in a repeatable-read transaction.
It exposes the union of every retained original/source key, working detail plus saved
edits, draft metadata and item references. Structured cells preserve complete JSON
and decimal text. The client loads all pages before presenting the complete grid;
load failures or changed totals/revisions do not present partial data as complete.
Rows are virtualized using the existing worksheet implementation; no column cap
or import-parser row limit is applied to an already registered preparation.

The compact paginated summary remains an expandable fallback. Native input-file
editions, mapping and row correction stay in their separately named section and
retain their existing scoped write permissions outside read-only previews. Viewing
Roma needs no upload, workspace creation, reimport or data reassignment.

The preparation worksheet occupies the available viewport below Community navigation,
without the ordinary page width cap. Its retained phase order (work sheet, contract,
taxonomy, duplicates, review, report) provides read-only lenses over relevant saved
columns; it does not reconstruct the prototype's missing contract/mapping history,
run pipelines or assert completed phases. All columns remain available in the work
sheet and column manager. Phase-specific presentation preferences remain in memory.
Compact disclosure menus retain selection, transformation and column tools above
the remaining-height grid. The summary table and native file tools remain below
the workspace and are reachable from its additional-views link.
