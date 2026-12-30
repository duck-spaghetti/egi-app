# Durable interpretation worker

The [014 worker adapter rehearsal](../development/catalogue-adapter.md#worker-and-segnalazioni)
uses a separate `ai_worker` login. Its lease and cost tests run independently
of the installed worker described below.

EGI-109 supplies a separate Python process. It claims through the isolated
`egi_preparation_worker` login; it has no editorial session or general input reader.
The database grants only job lifecycle functions and rechecks access, current input,
public attestation and contact protection before dispatch. Only the assigned eligible
payload reaches the Community protocol and adapter; metadata identifiers and unrelated rows
are not added by Python. No URL acquisition or external tools are exposed.

## Installation and configuration

Install the normal runtime lock. The app wheel includes extraction, field and evidence
validation, catalogue matching, workbench classification and grouping in
`app.backend.api.preparations.interpretation`. The existing `community` extra
is accepted by installers. CI builds and installs the app and loads the worker
from outside the checkout.

The frozen provider configuration supplies the default `model`. Its optional
`operation_models` object maps `extract_text`, `classify_cards` or `group_labels`
to a model. For example, `{"operation_models":{"classify_cards":"fixture-alternate"}}`
selects a different model only for classification. The stored job task and immutable
configuration version identify the model used for that dispatch, including on replay.
The worker passes the resolved settings to its adapter. The current production adapter
implements the OpenAI Responses exchange. Dictionary, evidence and result validation
stay in Community. Each approved model must fit the frozen configuration's token
bounds and tariff. The current DB ledger stores one tariff per configuration.

WorkerSettings reads `EGI_PREPARATION_WORKER_DATABASE_URL` and `OPENAI_API_KEY`
from the environment or the application's ignored `.env`. Keep that file private;
never place either secret in Git or a supervision plist. Missing settings produce a
safe configuration code. `--help` reads no key and makes no connection.

Before live operation the environment owner must provide a separate unprivileged
login with direct membership only in `egi_preparation_worker` and explicitly seed a
verified immutable `preparation.ai_configurations` row, enabling it through
`ai_settings`. The worker creates no role, schema or model configuration. The frozen
provider_config shape is:

```
{
  "provider": "openai", "api": "responses", "model": "APPROVED_SNAPSHOT",
  "store": false, "live_authorized": true,
  "language_version": "APPROVED_VERSION", "taxonomy_version": "APPROVED_VERSION",
  "timeout_seconds": 120
}
```

Optional `reasoning_effort` must be supported by that actual model. Timeout is
5–300 seconds. Every other key is refused. Token ceilings, three verified rates,
price reference and verification date are the adjacent database columns. No real
model/rate or live grant is seeded by installation. Creating a key does not approve
model choice, corpus eligibility, data-retention policy or spending. The monthly
USD10 cap and pessimistic reservations remain authoritative in PostgreSQL.

## Dispatch and accounting

```
.venv/bin/python -m app.backend.api.preparations.worker --once
.venv/bin/python -m app.backend.api.preparations.worker
```

Each queue call has a fresh short transaction/connection. A dispatch reservation
commits before HTTP; no canonical transaction spans provider I/O. A separate thread
renews its lease every 20 seconds. It stops on refusal/connectivity loss; late usage
still goes through database eligibility checks. A crash before dispatch can recover
its expired lease. A committed dispatch becomes uncertain on expiry and is never
automatically called again. Process signals stop after the current bounded exchange.
The launchd plist is an uninstalled template, not authorization to install a job.

The adapter uses the existing httpx runtime with one POST to the fixed OpenAI
Responses endpoint, redirects/proxy inheritance disabled, no hidden retries,
`store:false`, no tools and a strict closed JSON schema. Unknown optional facts use
null in the provider schema and become absent fields before independent Community
validation. The schema is generated from the Community field dictionary, excluding
canonical IDs and public-contact permissions. Quotes/offsets are never repaired.

Input preflight bounds the serialized UTF-8 body plus a 1,024-token framing margin
against the configured token ceiling, conservatively using the selected modern
byte-fallback tokenizer assumption. This estimate and actual token usage must be
checked for the approved model before live acceptance; it does not prove future
models' tokenizer behavior. Responses are bounded at 2 MiB. Output and reasoning
are bounded by the frozen maximum output tokens. Actual usage is independently
validated/settled by PostgreSQL; an over-bound/unknown outcome remains conservative.

An adapter instance retains safe usage independently of semantic validation.
Refusal, invalid quotes/schema or cancellation cannot erase known usage. Local
preflight refusal has known zero usage. HTTP errors/timeouts never imply free usage:
unknown usage calls fail_job as dispatched and retain the reservation. No provider
error text enters job diagnostics. A database outage can prevent final accounting;
lease recovery retains uncertainty rather than redispatching or declaring it free.
A known late result can settle through the original dispatch/lease; identical finish
receipts are stable and conflicting completions are refused.

The protected HTTP router adds `analisi` (202), job reads and explicit cancellation.
These do not load the API key or make an HTTP provider request in the web process.
The following UI ticket controls first-insertion versus explicit Update/Retry.

## Evidence and source references

Controlled provider tests use only MockTransport and fake credentials. Native worker
contracts run an isolated PostgreSQL cluster and verify separate I/O transactions,
private contact redaction, known/uncertain accounting, cancellation, heartbeat,
expired pre-dispatch recovery, no post-dispatch replay and identical late settlement.
No live model quality/cost/latency or paid-provider success is inferred from them.

API construction follows the official [Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses)
and [Responses reference](https://developers.openai.com/api/reference/resources/responses/methods/create),
read on 2026-11-26. `store:false` disables response storage; it does not establish a
Zero Data Retention contract. The approved provider data configuration must be
recorded before live tests. Full milestone review and human acceptance remain pending.

Final EGI-109 verification (2026-11-27): all 12 targeted provider/native-worker
checks passed after hardening nullable cleanup so unknown null keys remain invalid.
The prior full suite passed 181 tests (six prerequisite skips); the additional null
case is covered by that final targeted run. The supervision template passes plutil
syntax validation; the worker CLI help runs. No actual provider call was made.

Fixture protection: synthetic configurations carry `fixture_only:true`. The adapter
refuses them unless the injected transport is httpx.MockTransport, even if a real
key exists locally. The ordinary network worker therefore cannot accidentally send
demo material through a synthetic configuration. Seven controlled provider tests
and the native integration tests passed with this guard enabled.

## Literal source-fact protocol — EGI-116

An immutable provider_config can select interpretation_version2; omission means1.
validate_config rejects Boolean/unknown versions. Request version, pinned field
dictionary and result schema are selected together before dispatch. v2 Structured
Outputs exposes the pinned source_fact dictionary, requires literal claims, and
excludes canonical organization/classification components. Null cleaning preserves
required fact metadata for independent Community rejection; it cannot repair missing
claims or turn model keys into canonical IDs. Existing pending v1 jobs stay compatible.

EGI-116 verified the0.3.1 artifact offline. The current0.5.1 pin is listed above;
no new dependency or live model/configuration is seeded. Native worker+HTTP tests use MockTransport
only and prove extraction→server fact IDs→manual edit→selective moderation, known
usage settlement and rejection of an old-client downgrade. Real model quality and
provider calls remain under the existing EGI-112/113 human gates.

## Optional frozen category context — EGI-119

The v2 extraction protocol supports an optional catalog_context to an explicit v2 immutable
configuration. Native DB027 checks the actual published sealed-release labels,
coverage, active terms, broader links, territory/axis, dates and canonical digest.
Configuration version therefore binds the existing job reuse/cache identity.
The worker passes that context and a conditional strict matches schema in the same
single extraction exchange. It exposes supplied keys/digest/reasons, never an output
canonical ID, role, selection or confidence percentage. Context-free v1/v2 remain
compatible. Missing context causes no hidden ranking call; local manual matching
remains separate from billing. Expired context fails before reservation/dispatch.
Returned suggestions materialize as proposed/unresolved stable-fact resolutions;
manual/cleared values and confirmed/ignored decisions survive refresh.

## Declared workbench plans — EGI-153

The Community interpreter also supports the separate `workbench.request.v1` profile for
`classify_cards` and `group_labels`. Existing extraction jobs still select their
original v1/v2 request, prompt, schema and nullable cleanup. Workbench jobs use the
Community's generated instructions, strict output schema and independent result
validator; their output is never passed through the extraction cleaner.

PostgreSQL constructs and freezes each eligible packet, including actual shared
context, original field quotations, supplied catalog, required/reference coverage,
configuration and digests. Python validates that exact envelope and its claimed
task/configuration; it does not rebuild context from IDs or assume model memory.
The existing worker, lease heartbeat, dispatch and monthly usage ledger are reused.
No database transaction spans provider I/O. Each job makes at most one exchange;
later comparison and permitted continuation jobs have separately declared manifests
and must remain within the reviewed plan count/cost/output envelope.

Input preflight checks the complete serialized Responses payload plus explicit
framing allowance before transport. The protocol reports its own material sizes;
SQL partitioning reserves the fixed profile ceiling and escaping overhead. These
are conservative byte-based bounds, not measured model-token counts. Actual known
usage remains the settlement authority. A local refusal has known zero usage;
unknown dispatch/usage keeps the held reservation and requires an explicit retry.

Known parseable unit outcomes can survive a malformed sibling with unresolved
coverage retained. Truncated/unreadable JSON has no repair or salvage. Hypotheses
remain unverified and category proposals remain unconfirmed until explicit exact-head
operator actions. Analysis never confirms a card, submits it or publishes anything.

Run the controlled transport suite from the app environment:

```sh
python -B -m unittest tests.test_workbench_provider tests.test_community_provider -v
```

Use the [owned native runner](workbench-checks.md) for
`tests.test_workbench_worker_native`; select the final CW1 database worktree.
This verification uses synthetic data and MockTransport, never a key or real request.

## Evidence-linked worksheet and visitor drafts (EGI-164)

To review M1 locally, set `EGI_COMMUNITY_DRAFT_MODE=fixture`. The adapter uses
httpx MockTransport for these operations. Ordinary deployments keep the visitor AI
controls off. The development fixture recognizes labeled text such as `Nome: Sportello`
and `Offerta: Orientamento`, and explicitly scoped schedules. These outputs test
selection, evidence and stale decisions. They are not a measurement of model quality.
The existing metered interpretation worker retains its own configuration.

The anonymous form stages a browser-owned draft. A visitor attests that the text
is public, requests analysis, examines exact quotations and chooses which values
to put in the editable form. Start the development worker for both durable queues with
`python -m app.backend.api.preparations.worker --draft-fixture` and its dedicated
`EGI_PREPARATION_WORKER_DATABASE_URL`. The worker processes a leased, redacted input
and receives no attachment original or submitter contact. Submission binds citations
only to chosen fields whose submitted values still match. Unsubmitted drafts expire
after 24 hours. A submitted attachment expires at closure or 90 days after submission,
whichever comes first. Selected text citations follow the contribution text lifetime.

In the moderator worksheet, map the relevant original columns or JSON paths and
select the desired rows and fields before asking for proposals. Explicitly attest
that the selected passages are public. PostgreSQL records the eligible projection and
its target/context versions with a request receipt before the web request returns.
A separate development worker claims the job after commit. Collecting the result
creates the private proposals once. Reopening the page can resume collection. The response validator rejects an unsupported candidate
individually and reports abstentions. A proposal retains the original fact locator,
target version and the relevant course context. Course hours retain their literal
level; office hours retain office scope. Accepting a pending proposal rechecks its
target and supporting context. Re-run the desired selection to request new proposals.

For the local browser walkthrough, from the app worktree with its test environment:

```sh
EGI_DATABASE_REPO=../egi_database-community-m1-integration python -m tests.worksheet_browser_fixture
```

Open the printed moderator URL for the seeded preparation and the visitor URL for
the anonymous form. Ctrl-C closes the disposable fixture. Add `--check` to exercise
both file formats and the visitor journey in Chromium, using the project's installed
Playwright and browser. Every invocation starts a fresh database.

## Preparation flows · SGF

For archived inputs the HTTP layer reads verified original bytes after authorization and supplies them transiently to the SQL eligibility operation. Existing worker leases and dispatch recheck the current policy digest. No provider is called by the synthetic SGF tests.

## Current archive availability

An archived input must remain available at request, dispatch and result
application. Suppression after claim prevents dispatch. Suppression after
dispatch cancels application of the result while preserving usage settlement.
