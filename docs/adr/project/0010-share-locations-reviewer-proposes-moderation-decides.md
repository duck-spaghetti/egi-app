# Share locations across sources; the Reviewer proposes, moderation decides

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Current direction, 2026-12-13: [ADR 0015](0015-map-sources-to-egi-before-hsds-and-editorial-resolution.md)
supersedes conflicting intake, cross-source identity and automatic public-update
decisions below for the revised pipeline. Existing implementations remain unchanged.

Status: accepted design decision, 2026-11-25 (B3 grilling, Q21–Q31); implementation
not authorized. Supersedes the sync part of [ADR 0006](0006-link-same-services-across-sources.md).

EGI keeps one location registry for all sources. Each source contributes location
observations; services of any source attach to the same location. Sync no longer
detects or holds possible duplicates: it publishes updates of already public services
and writes new services and locations as drafts. The deterministic and agentic
Reviewer proposes "same location", "service at this location", "same service" and
interpretations into the moderation queue, where moderators accept them one by one
or in bulk. Nothing is accepted automatically.

We considered keeping locations per source with a reviewed "same location" link, the
current arrangement, and leaving duplicate detection in sync. Per-source locations
keep each sync fully independent, but the same building appears once per source and
a duplicate is only visible after comparing addresses. Detection in sync forces an
operator to decide on the command line, at sync time, before the service exists.

Consequences:

- A changed address in a source is always a move of that one service, to a new draft
  location or, by proposal, an existing one. Sync never alters a shared location;
  location data changes only through moderation. Moving a service never affects the
  other services at the location, and what is known about a location serves them all.
- Location: site name, address and point, entrance notes, physical accessibility,
  parent location, and contacts the source attributes to the site. Service: need,
  hours, contacts, access conditions, cost, description.
- Same-service links (ADR 0006) remain the dedup mechanism for cross-source,
  same-source and human-created services; a moderator accepts them instead of
  `egi-sync link`, which stays as an admin fallback recording decisions the same way.
- New services become public later, after moderation; updates of known services keep
  the source's authority, with a queue notice when they replace a moderator's correction.
- Existing per-source locations migrate by Reviewer proposals on identical accepted
  precise addresses ([ADR 0004](0004-reuse-accepted-address-positions.md)), not by an
  automatic merge.
- The Reviewer reads the canonical database read-only and writes only proposals,
  through its own insert-only login; it never publishes.
