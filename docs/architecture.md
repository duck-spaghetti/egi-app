# EGI architecture

This guide describes application boundaries observed at app base 17998ff on
2026-12-18. Product behavior is not re-tested by this documentation change. Historical
ADR status describes its dated decision; implemented behavior is established by the
owning current contract and its evidence.

## Components and information flow

| Component | Owns | Relationship |
| --- | --- | --- |
| Sources | Retained catalogue, source assessment and source-only extraction evidence. | Supplies attributed source material; preserved outputs require their private assets. |
| Importer | Acquisition, source transformation, canonical import packages, sync, transport and cartographic builders. | Sync uses database writer contracts; map/transport artifacts have their own app consumer contracts. |
| Database | Canonical revisions, evidence, authorization, editorial preparation and publication contracts. | PostgreSQL is authoritative and PostGIS handles spatial operations; Sqitch owns structure, not data approval. |
| App | Map, Community, public journeys, configured moderation, interpretation and worker orchestration. | Calls selected read/write interfaces according to the runtime's capabilities. |
| Reviewer | Standalone legacy/manual review and previous compatibility interfaces. | Community interpretation moved into the app; historical Reviewer contracts do not create a second current owner. |

For the installed source path, importer extraction preserves source content,
transformation prepares an attributed package, and sync uses the database's scoped
writer. The application reads configured canonical information or retained preview
evidence according to its selected composition. Editorial drafts and publication
remain distinct. Component-owned contracts define exact versions and transactional
behavior; this overview does not replace them.

The repositories are [app](https://github.com/duck-spaghetti/egi-app),
[database](https://github.com/duck-spaghetti/egi-db),
[importer](https://github.com/duck-spaghetti/egi-importer),
[sources](https://github.com/duck-spaghetti/egi-sources-roma) and
[Reviewer](https://github.com/duck-spaghetti/egi-reviewer). These are repository
identities, not a promise of anonymous access. Local sibling paths and fixtures are
not required instruction dependencies for a standalone app checkout.

## Application composition

The backend uses FastAPI, Jinja templates and selected reader/resource objects.
`app/backend/main.py` composes endpoint families; its lifespan validates
configuration, constructs selected dependencies and closes owned resources.
Ordinary app composition distinguishes canonical mode from the retained source
preview. Configured editorial access is separate from public read capabilities.

The opt-in local Community composition in `app/backend/api/community/local.py`
mounts selected preparation/catalogue features explicitly. Its localhost development
access model must not be inferred to be an ordinary public deployment model.
See [live catalogue](live-catalogue.md), [Map–Community boundary](interface-community.md)
and [private map projections](map-projections.md).

The frontend separates page composition, map engines, service presentation,
filters, reference-position interaction and saved collections. Map page modules
coordinate actions; feature modules own their private state/rendering. Leaflet
provides 2D and MapLibre provides the optional 3D mode. Transport and geographic
artifacts are versioned inputs, not services inferred from a map layer.

## Community and editorial work

Preparations retain original material, named capabilities and versioned working
information. Interpretation produces proposals and evidence; it does not publish.
The app owns interpretation contracts and its separate
[durable worker](community/interpretation-worker.md). Jobs, leases, accounting and
application of results are scoped by database contracts and explicit configuration.
Documentation or local verification never authorizes a paid dispatch.

Library bindings, source observations, item versions, location bindings, recovery,
private reports and actual publications are separate concepts. Read their owning
[Community guides](documentation-transition.md#community) rather than treating
acceptance of one stage as authority for the next. Public-map reads, editorial
writes and explicitly mounted local capabilities remain distinct boundaries.

## Adopted direction and current implementation

[Project ADR 0015](adr/project/0015-map-sources-to-egi-before-hsds-and-editorial-resolution.md)
adopts: retained source → EGI standard → EGI canonical → validated HSDS → editorial
identity resolution → translation → export/publication. A canonical record can be
incomplete; HSDS validity is not publication approval. The
[nine-category taxonomy](taxonomy.md) is the accepted domain reference.

These decisions supersede conflicting earlier design directions. They do not prove
that the revised fields, mappings or identity pipeline are installed. Private
normalization/deduplication prototypes remain separate from product database/API
contracts. Current implementations and compatibility fixtures remain intact until
an approved implementation/migration changes them. Preserve explicit multi-site
service identity where supplied; do not infer identity merely from shared addresses.

## Configuration and verification boundaries

Declared dependencies and versions live in the project manifests/lockfiles.
[Integration verification](integration-verification.md) and its selected provider
configuration identify exact compatibility inputs. A composed fixture can intentionally
use historical providers; that pin is not a statement that all development checkouts
use the same revision. Missing mandatory private fixtures remain prerequisites.

[Browser verification](browser-verification.md) and native checks prove different
properties. Historical measurements retain their source/fixture/environment limits;
D08 remains deferred. Existing Rome previews are owned resources, not disposable
test inputs for this documentation work. See the [guide index](documentation-transition.md)
for development, operations and retained history.
