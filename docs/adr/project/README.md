# Project decisions

The original project ADR numbers are preserved in this collection. App-local ADRs
remain a separate collection; component contracts establish current implementation.
Historical status and later amendments must be read together.

| ADR | Decision |
| --- | --- |
| 0001 | [Retain four coordinated EGI component repositories](0001-retain-coordinated-component-repositories.md) |
| 0002 | [Consolidate source work and canonical synchronization inside the importer](0002-consolidate-source-work-in-importer.md) |
| 0003 | [Freeze the complete source-processing context for private replay](0003-freeze-source-processing-context.md) |
| 0004 | [Reuse accepted address positions across source refreshes](0004-reuse-accepted-address-positions.md) |
| 0005 | [Organize the importer as sources, importers and sync](0005-sources-importers-sync.md) |
| 0006 | [Link the same service across sources instead of mixing their fields](0006-link-same-services-across-sources.md) |
| 0007 | [Keep only the visitor data the services need](0007-keep-only-necessary-visitor-data.md) |
| 0008 | [Persist contact publication protections independently of source revisions](0008-persist-contact-publication-protections.md) |
| 0009 | [Keep moderation in one application with owned Modules](0009-keep-moderation-in-one-app-with-owned-modules.md) |
| 0010 | [Share locations across sources; the Reviewer proposes, moderation decides](0010-share-locations-reviewer-proposes-moderation-decides.md) |
| 0011 | [Verify moderator sessions in the database, not with one login per person](0011-verify-moderator-sessions-in-the-database.md) |
| 0012 | [Build the 3D map data as a versioned set served by EGI, with no third-party map service](0012-build-3d-map-data-as-a-versioned-self-hosted-set.md) |
| 0013 | [Keep preparations private until explicit sharing](0013-keep-preparations-private-until-explicit-sharing.md) |
| 0014 | [Prepare in the app, interpret in Reviewer, execute as durable jobs](0014-prepare-in-app-interpret-in-reviewer-with-durable-jobs.md) |
| 0015 | [Map sources to EGI before HSDS conversion and editorial resolution](0015-map-sources-to-egi-before-hsds-and-editorial-resolution.md) |

ADR 0001 is partially superseded by 0002/0005. ADR 0006 is amended by 0010;
0015 supersedes conflicting revised-pipeline directions in 0006/0010. ADR 0014
contains the 28 November ownership amendment moving Community interpretation into
the app. These are decision relationships, not claims that a migration is installed.

Relative workspace evidence locators inside the records identify retained external
assignment material. They are intentionally plain locators, not required clone-local
instructions. No private captures or execution logs are transferred with this collection.
