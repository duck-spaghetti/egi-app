# Map and catalogue

Owner: App Map. Audience: contributors changing discovery, cards or catalogue loading.
This describes the retained implementation at product base `17998ff`, not a fresh
runtime or capacity acceptance. Database owns authoritative reads, identities,
site bindings and permissions; importer owns transport/cartographic artifacts.

## Current responsibilities

- Map page composition and service loader own context choice, invalidation, loading,
  lazy detail, filters and full navigation. Presentation consumes provider actions
  and counts; it does not invent destinations, permissions, identities or zero counts.
- Canonical, retained preview and opt-in local trial/published catalogue modes are
  distinct. A failed private read never becomes an empty successful map or a fallback
  to Rome/public. Missing geometry remains a readable list entry.
- Map result cards identify one explicit service/site binding. Community keeps explicit
  site selection, including singleton sites. A reusable site and its service binding
  differ; selected facts respect empty overrides and common attribution.
- Trial/public filters use explicit semantic codes and same-binding conjunctions;
  legacy unknown-offering behavior has its own compatibility branch. A label or
  address alone never proves identity. The selected site's facts must agree in
  filter, facet, marker, header, detail and directions.
- Public collections, contextual trial copies and source dossiers have different
  storage/disclosure boundaries. No private item UUID is sent to a public reader.

| Need | Reference |
| --- | --- |
| Binding cards, evidence and contextual reports | [Map refinements](refinements.md) |
| Coherent refresh, ordinary loading/language races and list lifecycle | [Refresh lifecycle](lifecycle.md) |
| Current local reads, filters, actions, transitions and per-site facts | [Catalogue contract](catalogue.md) |
| Complete bounded Map projection, revisions, leases and cache | [Projection contract](projections.md) |
| Search, drawer, service actions and retained-map extent | [Sheets](sheets.md) |
| Shared filters, address search, transport and opening semantics | [Discovery](discovery.md) |
| Map–Community ownership, selected site and return | [Navigation](../community/navigation.md), [change preparation](../community/README.md#prepare-a-mapcommunity-change) |
| Map engines, overlays and artifact consumer | [Rendering](../rendering/README.md) |
| Saved state | [Collections/offline/print](../saved/README.md) |

## Acceptance boundaries

D08's complete performance series remains deferred; correctness on 10,000 synthetic
cards is distinct from a three-second or percentile claim. Real Rome runs, synthetic
fixtures, provider payload checks and complete browser journeys prove different
properties. Historical measurements retain their conditions. No benchmark or browser
run is started by this guide. EGI-222's out-of-covered-map-area policy remains a
separate decision; retain data/counts and distinguish the basemap extract extent.

Database documentary owner: `duck-spaghetti/egi-db`, local accepted commit
`1183323002e627e1a23c3569bb04d7400c832f8a`, `docs/contracts/` index. Importer documentary
owner: `duck-spaghetti/egi-importer`, local accepted commit
`e7508bbd5632050a75aa4013487484cb81c5c2d7`, `docs/contracts/` and map3d guides.
These are documentation revisions, not the actual runtime provider pins; read
`.checks/integration.json` and the assignment record for the selected composition.
