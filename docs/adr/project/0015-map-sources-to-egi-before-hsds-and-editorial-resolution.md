# Map sources to EGI before HSDS conversion and editorial resolution

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted direction, 2026-12-13. Marco confirmed the field comparison and
catalogue insertion process in this chat, then requested: “si confermo. qual è la
direzione? fissa questa decisione.” This records product and domain decisions;
it does not authorize implementation, migrations, new dependencies or delivery.

## Direction

Preserve original source material, map it into flexible EGI standard information,
normalize it into EGI canonical information, and validate an HSDS projection.
Insert source descriptions into a private working catalogue before editorial
deduplication, translation and publication. This separates progressive acquisition
from decisions about shared identity and public values.

```text
Retained source → EGI standard → EGI canonical → validated HSDS
                → editorial deduplication → translation → export/publication
```

EGI standard and EGI canonical share one logical field inventory. They differ in
structure and normalization, rather than maintaining unrelated lists of content.
HSDS 3.3.1 is the reference inspected for this direction; this decision establishes
no new schema identifier or installed runtime contract.

## Information and completeness

- An EGI standard draft may contain only original content or a retained artifact
  reference. Name, entity kind, place, category and all other descriptive fields
  are optional and added progressively. The system manages identity and history.
- Original text, structured data and documents remain recoverable. A URL retained
  as content does not establish that its target page was acquired.
- Canonical means normalized, not necessarily complete, deduplicated, verified,
  HSDS-valid or published. A present canonical value has an explicit type and
  meaning. Missing or unresolved information remains visible.
- Source values, interpretations and manual corrections remain distinguishable.
  Alternatives and contradictions survive selection; normalization never rewrites
  the retained original. Values retain their source and applicability.
- HSDS readiness is a separate check. Missing required information produces
  diagnostics, not invented names, organizations, statuses or address components.
- Canonical information retains links to original details even when HSDS cannot
  represent those details structurally. Conversion reports distinguish structured,
  descriptive and retained-only information.

## Shared field inventory

All descriptive fields are optional in EGI standard and may remain missing in
EGI canonical. Component identities and relationships are required when declaring
that component complete. System-assigned identifiers are distinct from source IDs.

| Information | EGI standard | EGI canonical | HSDS destination |
| --- | --- | --- | --- |
| Service name/title | Literal and alternatives | Selected text; one name/title field initially | service.name |
| Description | Original text | Selected or composed text with provenance | service.description |
| Operational status | Original statement/signals | Explicit normalized state, including unknown | service.status; unknown blocks service conversion |
| Need/category | Native classification or absent | EGI term reference or unresolved classification | attribute and taxonomy_term |
| Offering/subcategory | Native types/prestations | One or more EGI term references | attribute and taxonomy_term |
| Service languages | Original declarations | Codes and explicit purpose | language |
| Place | Literal or unresolved location information | Identified location and type | location |
| Place name | Original name | Name distinct from the service name | location.name |
| Address | Original text/components | Normalized components plus uncertainty and original | address |
| Coordinates | Source values | Selected pair with provenance, method and precision | location.latitude/longitude |
| Local delivery | Proposed or unresolved service/place relationship | Explicit service and location references | service_at_location |
| Local description | Source-scoped text | Text specific to this delivery | service_at_location.description |
| Accessibility | Source declarations | Place-scoped information | accessibility |
| Hours | Text, tables and intervals | Days, intervals, validity, exceptions and unresolved parts | schedule |
| Hours applicability | Possibly uncertain | Explicit service/place/delivery/intake/contact scope | Appropriate supported owner; other detail retained |
| Phone | Literal string | Normalized number where possible, literal and purpose | phone |
| Email/site | Original values | Checked values with explicit owner | Appropriate email/URL/contact fields |
| Contact person/office | Original statement | Name, role, department and channels | contact |
| Booking/access process | Text and source flags | Explicit instructions and conditions | application_process and related service information |
| Audience/eligibility | Original statements | Audience distinct from actual requirements | eligibility_description, ages and attributes |
| Required documents | Original text | List with conditions | required_document |
| Cost | Text, flags and amounts | State, amount, currency, conditions and validity | fees_description and cost_option |
| Provider | Organization mention, possibly unresolved | Identified organization with explicit role | organization and service relationship |
| Provider details | Original name/description/site/contacts | Selected normalized organization information | organization |
| Provenance | Original content/reference and available origin | Value-level lineage and transformations | Selected metadata; full evidence retained in EGI |
| Source arrival guidance | Original instructions | Attributed place information | location.transportation |
| Computed arrival guidance | Usually absent | PostGIS comparison with transport layers; method/version retained | Optional derived description; no mandatory HSDS object |

HSDS JSON required fields inspected: service has id/name/status; location has
id/location_type; service_at_location has id. EGI requires both service and location
references for a complete local delivery. HSDS tabular additionally requires
service.organization_id and service_at_location.service_id/location_id. Optional
nested objects have their own requirements: organization requires id/name/description;
address requires id/address_1/city/state_province/postal_code/country/address_type.
HSDS compliance alone does not establish EGI publication or map eligibility.

## Service, location and map

Later clarification in the same discussion: the catalogue distinguishes local
services for the map, remote services, and organizations/contact information for
a directory. A directory entry does not assert a local service at its address;
remote provision requires evidence beyond the absence of an address. This extends
the catalogue's destinations without changing the map's service requirement.
See the annotated source-selection register (retained workspace evidence: `docs/source-selection.md`).

- Model service, location and service_at_location separately. Distinct services per
  delivery place are acceptable and permit independent hours, booking and access.
  Preserve an explicitly evidenced multi-location service when a source supplies it;
  do not infer shared service identity merely from similar names or prestations.
- A location may have its own name. Location-only evidence remains in the source
  preparation; it does not create an autonomous entry in the service map/catalogue
  under this direction. Retain the evidence rather than inventing a service.
- The public map selects locations with at least one active, published service.
  One visible service opens its local service card directly; several open a location
  card listing the available local deliveries. Count services within the current
  visibility/filter context.
- The card presents category, prestation, service name, optional place name, address,
  description, local hours, contacts, access information and arrival guidance.
- Debug inspection can display EGI standard, EGI canonical and validated HSDS,
  identifying the representation and unresolved information. Unknown operational
  status is not automatically active; records without usable coordinates remain
  inspectable without invented map points.
- Reuse available geocoding results for the same normalized address and geographic
  context before requesting new geocoding. A shared address or coordinate does not
  automatically establish location identity. Exact geocoding timing remains open.

## Catalogue insertion and subsequent updates

For Helpinet, Marco explicitly confirmed retaining the directory API and map
GeoJSON as complementary attributed resources: structured service details from
the former, websites and organization data from the latter. This records the
acquisition direction, not an installed crosswalk or new acquisition job.

1. Retain an immutable acquisition and map source observations into EGI standard.
   Preserve stable source bindings. Repeated intake recognizes prior outcomes and
   does not overwrite manual corrections or create duplicates from identical input.
2. Normalize within the source preparation. Identify entities, preserve scope,
   propose classifications and reuse eligible coordinate results.
3. Preview counts, missing/conflicting information, HSDS readiness and debug-map
   eligibility before confirmation.
4. Confirm exact selected versions into the private working catalogue, retaining
   service, location, local delivery, details, provenance and conversion outcomes.
   Incomplete records remain reachable. Successful intake, HSDS validity and public
   publication are separate states. This specifies logical results, not SQL or
   transaction boundaries.
5. Resolve organization, location and service/delivery identity separately through
   explicit editorial decisions. Link retained observations to selected editorial
   identities; select or compose values while preserving alternatives and reasons.
6. Review, translate and revalidate the resulting version, then export/publish under
   explicit approval. Later acquisitions create working updates; they leave the
   approved public revision unchanged until the update is accepted and published.

## Relationship to earlier decisions and remaining work

This direction takes precedence over conflicting parts of
[ADR 0006](0006-link-same-services-across-sources.md) and
[ADR 0010](0010-share-locations-reviewer-proposes-moderation-decides.md) for the
revised pipeline: intake does not itself settle cross-source identity, source
updates do not automatically replace public content, and editorial value composition
is permitted with lineage. Existing implementation and historical contracts remain
intact pending an approved specification and migration/implementation scope.

The December 12 exchange r0.2 record (retained workspace evidence: `.scratch/proposals/egi-source-exchange-r02/proposal.md`)
remains historical approved evidence; its schema and mapping bytes are unchanged.
Do not silently treat that schema as the implementation of this new direction.

Need names, hierarchy, subcategories and source-to-EGI equivalences are reopened;
this confirmation adopts no revised taxonomy or mapping. Exact JSON field names,
normalization rules, identity/replay protocol, conversion profile, storage/APIs,
geocoding timing and EGI publication completeness criteria still need specification.
No product changes, schema execution, ticket creation, push, PR, merge or deployment
are authorized by recording this direction.

HSDS references: [service](https://raw.githubusercontent.com/openreferral/specification/v3.3.1/schema/service.json),
[location](https://raw.githubusercontent.com/openreferral/specification/v3.3.1/schema/location.json),
[service_at_location](https://raw.githubusercontent.com/openreferral/specification/v3.3.1/schema/service_at_location.json),
[address](https://raw.githubusercontent.com/openreferral/specification/v3.3.1/schema/address.json),
[organization](https://raw.githubusercontent.com/openreferral/specification/v3.3.1/schema/organization.json).
