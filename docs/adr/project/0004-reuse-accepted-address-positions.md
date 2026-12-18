# Reuse accepted address positions across source refreshes

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted capability direction, 2026-11-22; precise-address quality rule
selected; rules and storage closed the same day as decisions D2 and D4 of the
milestone plan (retained workspace evidence: `.scratch/mvp/pipelines-m1-plan.md`, anchor `5-decisions`).

The user requires source pipelines to remain usable on new extractions, retain
coherent record comparisons and reuse coordinates already accepted for an
unchanged physical address, including when a new service uses that address. Keep
a persistent accepted-address resolution record distinct from cached geocoder
responses: cached HTTP results alone do not preserve an accepted location choice.

Automatic acceptance requires a coherent street, civic number and municipality,
with no relevant ambiguity/conflicting evidence. Lower-precision estimates remain
distinct. Accepted building/address positions can be reused across services;
different entrances or contradictory evidence need reconciliation.

Address-position reuse does not merge services or establish their operational
verification. Source claims, geographic derivation, acceptance context and prior
decisions remain distinguishable. Detailed normalization/context rules and the
execution agreement are being settled in the
milestone interview (retained workspace evidence: `.scratch/mvp/pipelines-m1-interview.md`); storage format,
implementation and database effects are not selected by this capability direction.
