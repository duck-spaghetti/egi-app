# Local Community composition and management

The [016 session rehearsal](../development/catalogue-adapter.md#sessions-and-grants)
uses separate broker and editor services on disposable targets. The current
local setup below still requires its original schema.

Owner: App Community. This opt-in composition is separate from ordinary public
startup. It is not a deployment mode for a shared server. Start only within an
approved assignment using its explicit isolated PostgreSQL target and local operator.
`app/backend/api/community/local.py` owns `build`: catalogue, site, history,
report-management and Map projection providers are opt-in, not implied by one another.
Documentation installs no SQL, role, operator, runtime or background worker.

## Provider and access prerequisites

`EGI_LOCAL_OPERATOR_ACTOR` and `EGI_LOCAL_DEFAULT_PREPARATION` must identify the
configured local operator and an authorized working CM default preparation. The
factory verifies that descriptor before mounting; they are not arbitrary actor or
preparation input from a browser. Use the assignment's selected ASGI composition
for optional flags rather than assuming ordinary factory startup enables them.

Read [preparation library](../preparation-library.md) for LocalSessions/access,
[sites](../preparation-sites.md), [history](../preparation-history.md) and
[Map catalogue](../map/catalogue.md) for each selected seam. Use the actual provider
migration/configuration, not an earlier README's minimum schema number. Select
`PGHOST`, `PGPORT`, `PGDATABASE` only for the assignment-owned copy and preserve
private settings. Bind web access to loopback with an available owned port; keep
4420 and the existing Rome preview outside this documentation scope.

`catalogue=True` does not enable `map_projection=True`: the latter needs the
B121 provider and migration121 at the selected compatible revision. Likewise,
`report_management=True` needs B119; without it the earlier B114 form/queue is
independent and management endpoints refuse. The [Integration manifest](../development/integration.md)
may intentionally pin historical fixtures; documentation adoption revisions do
not upgrade them or prove a composed run.

## Interpretation, offering review and publication

App owns interpretation and its [durable worker](interpretation-worker.md), exact
source evidence, draft/editor orchestration and proposal validation. A configured
provider/model is a prerequisite, never spending authorization. The database owns
permissions, leases/accounting, version checks, receipts and the transactional writer.
[Submission and selective review](submission-review.md) keep accepted proposals,
canonical drafts and explicit publication distinct; source admission is separate.

Offering review can retain original schedule proposals, quotations and scoped
source evidence, compare rows/decisions and hand over exact selected revisions and
accepted gaps. It must not infer that a cited timetable has complete source coverage
or turn unknown course association into an ordinary confirmed service interval.
The retained [original offering guide](../archive/app-readme-17998ff.md#offering-review)
records the detailed existing journey. Native/worksheet providers have their own
migration prerequisites and acceptance evidence; this overview creates no new API.

Geographic lookup, evidence and explicit confirmation are documented by the
[Geocoder](geocoder.md) and [address catalogue](address-catalogue.md). Current
private viewed-version reports are distinct from public intake; opening a link or
rendering a form never submits it. M2b, editorial corpus work and publication are
separate paused/approved scopes in their owning assignment records.

## Private report management (B119)

`community.local.build(report_management=True)` explicitly mounts the B119
consumer and its B114 report shell. It does not install or upgrade SQL. With B119
absent the old B114 form and queue remain independent; management endpoints refuse.
New reports offer only field keys and site bindings from the exact viewed version.
The original text, viewed version and submitted classification are immutable.

The private management page adds deliberate classification/priority, self-assignment,
release, resolution with an existing same-item version, dismissal and reopening.
Each action requires current edit and moderation capability, an explicit reason,
report-local sequence CAS and an idempotency key. A report act never creates an item
version or changes publication. Resolution is a retained reference, not a recovery.
Reads, original text and event history remain available to authorized readers without
moderation; no client-supplied actor or permission is accepted.

Internal transport: POST `/api/community/preparazioni/{pid}/segnalazioni/classificate`,
GET `/api/community/preparazioni/{pid}/segnalazioni/{report}`, and POST
`/api/community/preparazioni/{pid}/segnalazioni/{report}/eventi`. All mutations reuse
B101 Origin/token/epoch checks. Forms use POST and stay disabled until JavaScript
binds; there is no GET submission fallback. An uncertain response freezes the exact
payload and offers manual retry with the same key; no automatic send occurs.

Verification: `tests/test_report_management_http_native.py` uses the explicitly
owned native fixture selected by `EGI_REPORT_MANAGEMENT_TEST_DSN`; it is not a
production connection option. Browser acceptance and whole-set review are separate.


The local catalogue loader starts only the vocabulary and first bounded200-row page
in parallel, with the same verified snapshot. It adapts rows after both are available;
subsequent page concurrency remains three. A conflict aborts outstanding loads, and
context cancellation clears pending work. This changes neither response budgets nor
catalogue selection/error policy. Controlled module tests cover delayed vocabulary,
409 and cancellation; capacity/browser timings are recorded separately.


The explicitly selected local `map_projection=True` option adds the bounded B121
private Map projection/cache transport. It is not enabled by ordinary `catalogue=True`
and requires migration121 on an authorized isolated database. See
[private Map projections](../map-projections.md) for session ownership, read leases,
300s/32MiB limits, full-adoption checks and separate D08 acceptance evidence.
