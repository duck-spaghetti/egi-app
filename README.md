# EGI

[Italiano](README.it.md) | **English**

**In development** · [Release guide](docs/releasing.md)

EGI helps people find local services and helps editors turn source information into
reviewed service cards. It combines a service map with a separate Community workflow
for preparing, checking and publishing information.

This repository contains the application and introduces the wider EGI project.
The current software is developed and verified locally; production deployment and
publication of service data require their own approval.

## What is available

- A searchable service map with filters, service details and 2D/optional 3D views.
- Source-attributed information, contacts, schedules and location-specific details,
  with missing or uncertain information kept visible.
- Transport and geographic layers when their datasets and configuration are present.
- Personal saved collections and offline copies, with explicit update/withdrawal states.
- Community preparation, editing, interpretation proposals, version history and review.
- Configured moderation, controlled publication and private error-report workflows.

These features have different runtime and database prerequisites. The opt-in local
Community workspace and the ordinary application have different access boundaries;
their availability here does not mean they are enabled on a public service.

The [standalone Community r0.22 preview](community/README.md) has its own local
entrypoints and a [proposed integration roadmap](docs/community/roadmap-r022.md).

## How the project fits together

| Component | Responsibility |
| --- | --- |
| egi-app | Map and Community, application orchestration and presentation. |
| egi-db | Canonical PostgreSQL/PostGIS data and controlled read/write contracts. |
| egi-importer | Source acquisition/transformation, sync, transport and map-data builds. |
| egi-sources-roma | Retained source catalogue and extraction evidence. |
| egi-reviewer | Legacy/manual review and compatibility; Community interpretation now belongs to this app. |

Sources become attributed information; editors review the working data before
publication. The public map reads the selected published information. See
[architecture](docs/architecture.md) for implemented paths and the separately approved
future source-to-EGI/HSDS direction.

## Read next

- [Architecture and component boundaries](docs/architecture.md)
- [Vocabulary](GLOSSARY.md), [adopted taxonomy](docs/taxonomy.md) and [project decisions](docs/adr/project/README.md)
- [Contributor conventions](docs/contributing.md)
- [Feature, development and operations guides](docs/README.md)
- [Instructions for agents](AGENTS.md)

## Current limits

Source evidence, incomplete working information, HSDS readiness and publication are
different states. An address or a point does not prove that a service is active.
The adopted nine-category taxonomy and revised source pipeline are a design direction;
this documentation does not replace existing runtime mappings or schemas.

Private captures, map datasets and database fixtures are separate prerequisites.
Performance acceptance on 10,000 synthetic cards remains deferred (D08); device,
accessibility and live-provider claims retain the limits of their recorded checks.
M2b remains paused. See the [transition guide](docs/documentation-transition.md)
for the status and retained evidence behind the current documentation.

Optional object storage: [private original/extraction reads](docs/community/archive-storage.md).
