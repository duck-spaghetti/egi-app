# Private item error reports — M2a

The catalogue composition mounts private reports through the existing B101 session
owner. No public contribution flow accepts trial item identifiers. A safe trial
row/detail may expose exactly one `report_error` action with an authorized local
Community URL, label and availability, only when B114 exists and the preparation
allows editing. Published reporting retains its separate existing public flow.

The private form is reached at
`/community/preparazioni/{pid}/segnalazioni/nuova?item=UUID&version=UUID` with an
optional verified catalogue/return context. GET opens the form without recording
anything. Its HTML declares POST and disables the submit button until listeners
are bound; missing/late JavaScript cannot turn the note into a GET query. An
explicit submit sends JSON to `/api/community/preparazioni/{pid}/segnalazioni`:
`item_id`, `viewed_version_id`, `message` and `request_key` only. The bounded body
is max16KiB and the message1–2000 characters; whitespace-only text is refused.
Existing Origin/form token checks and edit capability protect the exact target.

An uncertain send preserves its original text/key for explicit retry; it never
resubmits automatically. A reconnect action refreshes only the configured local
session and does not send the pending message. The receipt is rendered as text.
Leaving an uncertain send warns that it may already have been recorded. Reports
do not broadcast a work-version-change event because they do not change a version.

The preparation links directly to its actual private queue, independently of
opening a new report. `/community/preparazioni/{pid}/segnalazioni` and the matching
GET API offer current authorized read access, default50/max200, optional item
filter, escaped messages and exact historical version links. Every response is
no-store. No report is sent to public APIs, accepted as a publication or applied
to the work head, review decision or parent. B114's populated revert fails55000
while preserving the queue and reader.

Native HTTP/SQL tests use the explicitly owned `EGI_PRIVATE_REPORT_TEST_DSN`
fixture. They cover permissions/epoch, root/derived/historical versions, duplicate
requests across sessions, body/ID/scope rejection, tabs/newlines, escaped messages,
head/catalogue revision stability and preserved read access after refused revert.
The ES-module test proves zero sends on binding and exact uncertain retry. A real
browser on a fresh synthetic fixture confirms one explicit send and no-JavaScript
protection. No synthetic submission is made in Marco's Rome queue.

Shared static r2-card.css is included in the public favorites shell's asset-only
allowlist (cachev24) for the existing presentation dependency. Map/private/API
routes remain excluded. Local trial copies stay in their context-specific store;
this does not create an offline trial catalogue or a public export.
