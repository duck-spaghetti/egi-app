# Prepare in the app, interpret in Reviewer, execute as durable jobs

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted architecture direction, 2026-11-26 (Community Q11–Q13).
Q30 approved specification r0.11 and consolidated architecture as the basis for
detailed contracts. Exact contracts and the execution plan remain subject to review.

Community preparations, original material and explicit sharing permissions live in
a dedicated private area of EGI's existing PostgreSQL. The app owns the preparation
workflow, authorization, job orchestration and result application; `egi-reviewer`
owns a reusable Python interpretation Module returning proposals and verifiable
evidence. AI work runs as durable jobs processed by a worker, outside web requests
and canonical write transactions.

We considered a separate preparation database, synchronous work inside web requests,
and an initial app-local interpretation module. The selected arrangement reuses the
database infrastructure, supports restart/resumption and concentrates interpretation
for individual insertion, batches and future Reviewer work. It introduces an internal
package dependency and a worker lifecycle that require explicit deployment/version
and operational contracts.

This does not copy private originals into the existing broadly readable source
tables. [ADR 0013](0013-keep-preparations-private-until-explicit-sharing.md) governs
owner access and selective submission evidence. The existing Reviewer is not already
a general extractor; its interpretation Interface, quote validation, provider/model,
budget, job retry/cancellation and the exact SQL/worker design remain to settle.

Follow-up selections, Q14–Q29: OpenAI is the initial provider, with a USD 10/month
installation cap and explicit retry after uncertain outcomes. Q23 selects an
attributed pending snapshot before canonical draft creation. Q28 selects the native
EGI batch workbench, keeping OpenRefine external initially; integrating its runtime
or a fork requires a separate spike. Q29 selects a bounded 20-text/two-model quality
evaluation. Q30 approves the consolidated approach; exact execution contracts remain
subject to review; these selections do not authorize paid calls or implementation.

## Ownership amendment, 28 November 2026

Marco selected Community as the owner of interpretation for single and batch
contributions. The implementation is a Python module inside `egi_app`. It
owns field and evidence validation, extraction and the existing matching,
classification and grouping operations used by Community. EGI-161 moved these
contracts and their fixtures into the app. The standalone Reviewer CLI remains
available for historical and manual consumers. Its guide records their
disposition. Approved Community dependency plan, Q18 (retained workspace evidence: `.scratch/handoffs/community-module-dependencies.md`, anchor `reviewer-deprecation-and-integration-in-this-phase`)

Community's separate worker owns dispatch, controlled data projection and
completion of durable jobs. EGI-164 extends the path to anonymous development
drafts and moderator-selected worksheet fields. An accepted request must survive
a web or worker restart. Replaying the original request must recover its
receipt and avoid a second application of evidence or editorial decisions.
The M1 native tests restarted the web application after its receipt and the
worker after an abandoned lease. The replacement worker completed the queued
job, the old lease could not finish it, and repeated collection and acceptance
returned the original receipts. The installed app wheel passed this check
without the Reviewer distribution. The final installed-wheel run used app `4f1cf20` and DB `ecb0354`.
Both the Standards and Spec reviews cleared the changes on that pair.
Installed wheel and recovery evidence (retained workspace evidence: `.scratch/reviews/community-m1-4f1cf20/installed-wheel.log`) · Final M1 review (retained workspace evidence: `.scratch/handoffs/community-m1-review.md`)
