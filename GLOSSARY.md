# EGI vocabulary

General product and editorial vocabulary, including saved information. Component-specific
terms remain with their owning component. Adopted terms describe meanings, not proof
that every revised product contract is already installed.

## Language

**Cibo**:
The EGI need for obtaining prepared meals or food supplies, including meals on
site, takeaway meals, groceries and food parcels. Former discussion label: Mangiare.
_Avoid_: Only on-site meals, generic financial support

**Dormire**:
The EGI need for obtaining an actual bed or accommodation. It is distinct from
assistance with finding or retaining a home.
_Avoid_: Housing advice alone, daytime-only facility

**Housing support**:
Assistance with finding or retaining a home. In the current taxonomy, housing
guidance belongs to Ascolto e orientamento and tenancy/legal assistance to Supporto
legale e documenti; it is not a standalone need category.
_Avoid_: Available bed, accommodation admission guarantee, standalone Casa category

**EGI standard**:
A progressively mapped representation of retained source information. It may
contain only original content, with no known name, entity kind, place or category.
_Avoid_: Canonical service, validated HSDS

**EGI canonical**:
A representation whose present values have defined meanings and normalized forms,
while retaining source lineage. It can still be incomplete, unresolved or unpublished.
_Avoid_: Automatically verified information, necessarily HSDS-valid information

**Local service delivery**:
A service offered at a particular location, with information specific to that
delivery. It corresponds to the HSDS service_at_location concept.
_Avoid_: Location, organization

**Prestation**:
A specific offering within a service, such as a shower, hygiene kit or legal
consultation. A service may provide several prestations. Original course/activity
clauses can describe the details of an offering without defining another service.
_Avoid_: Automatically separate service, category, source text block

**Service timetable**:
The schedule applying to a service or to its delivery at a location. An unlabeled
timetable defaults to that delivery, or to the service when there is no location.
Explicit enrolment, contact and prestation schedules keep their own purposes.
_Avoid_: Automatically verified current opening, mandatory explicit source label

**Working catalogue**:
The private collection of source descriptions admitted for editorial work, including
incomplete records and observations whose shared identity has not yet been resolved.
_Avoid_: Published directory, deduplicated catalogue

**HSDS readiness**:
The ability to produce valid HSDS objects with their required fields and relationships.
It does not establish factual verification, active operation or publication approval.
_Avoid_: Publication approval, normalization completeness

**Remote service**:
A service explicitly offered through remote channels, such as telephone or online
delivery. A missing physical address alone does not establish remote provision.
_Avoid_: Organization website, unknown service location

**Organization directory entry**:
Information about an organization and its contact channels, without asserting a
particular service or its delivery at that organization's address.
_Avoid_: Local service delivery, service-map point

The accepted contract and insertion direction is
[ADR 0015](docs/adr/project/0015-map-sources-to-egi-before-hsds-and-editorial-resolution.md).

**Service workspace**:
The editorial view of an existing service, bringing together its published revision,
working draft, evidence and proposed corrections, whether or not a visitor has
submitted a contribution.
_Avoid_: Service dashboard, public service detail

**Working draft**:
A saved candidate revision of a service that is available for editorial work and
has not become its published revision.
_Avoid_: Published change, temporary public update

**Publication**:
The editorial act that makes an approved service revision publicly visible.
Saving a working draft or approving a candidate does not itself constitute publication.
_Avoid_: Saving, accepting

**Visitor contribution**:
An error report, new-service proposal or dated still-valid signal submitted for
editorial review. It carries no authority to change published service information.
_Avoid_: Published correction, verification


**Reviewer agent**:
An automated reader of a service card and its source evidence that proposes
corrections, improvements or interpretations for human editorial review.
_Avoid_: Moderator, automatic publisher

**Moderator**:
A named human editorial operator authorized to assess contributions and perform
the permitted changes and publications on service information.
_Avoid_: Reviewer agent, anonymous contributor

**Location observation**:
What one source states about a location (name, address, point, notes). Several
observations can be attached to the same location; attaching one is a proposal.
_Avoid_: Source location, per-source place

**Proposal**:
One suggested change to a service or location, from a visitor, the Reviewer agent or
a sync notice, decided individually or in bulk by a moderator. Accepting a proposal
changes a working draft; it does not publish.
_Avoid_: Automatic correction, suggestion applied

**Preparation workspace**:
An operator-owned space for assembling source material and candidate service
information before submitting it for editorial processing. Its contents are
private unless the owner explicitly shares them.
_Avoid_: Service workspace, canonical working draft, submitted contribution

**Preparation owner**:
The operator who controls access to a preparation workspace. Being an Admin or
moderator does not by itself grant access to another operator's private preparation.
_Avoid_: Source owner, organization owner, automatic administrator access

**Preparation confirmation**:
The operator's classification that a prepared item is ready to be submitted for
editorial processing. It is neither canonical approval nor publication.
_Avoid_: Published service, approved revision, automatic acceptance

**Preparation trash**:
A recoverable exclusion of a prepared item from submission. It does not remove a
canonical service, a submitted proposal or its retained source evidence.
_Avoid_: Canonical deletion, rejected contribution, evidence deletion

**Source registration**:
Recording the identity and provenance metadata of a source. Registration alone
does not authorize publication of its data or transmission of material to an AI provider.
_Avoid_: Source approval, publication permission, AI eligibility

## Saved information

**Favorite**:
A public service selected by a visitor and kept in their personal list on a device.
_Avoid_: Subscription, account bookmark

**Saved card**:
The copy of a favorite service's public information at its last successful update.
It is not a claim that the service is currently available.

**Unavailable favorite**:
An entry whose service is no longer publicly readable after a successful check;
its old service details have been removed from the device.

- **Collection / lista**: a named local set of public service copies, independently
  managed from quick favorites and other collections. “Le tue liste” is its UI.
- **Membership / appartenenza**: one deduplicated service copy inside a collection;
  its saved timestamp/language and withdrawal state remain explicit.

- **Service-at-location binding**: the reader's explicit association between one
  service/item and one site. Its binding ID is not a service, site or address ID.
- **Map card**: one readable binding, or one existing remote/unlocated service
  with no binding. Cards count separately even when they share a service or point.
- **Parent item**: the logical catalogue item supplying a binding card; its identity
  remains authoritative for HTTP detail and Community handoff.
