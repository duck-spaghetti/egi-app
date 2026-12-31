# EGI Reviewer in Community

Start `$egi-review` in Codex with the local preview URL, the catalogue or
preparation, and the intended card IDs. The invocation authorizes reading
and submitting findings within that selection. Find submitted entries under
**Coda di moderazione → Revisore EGI**, with filters for scope, destination
and finding type.

## Local protocol

1. Use the operator session, the same origin and the normal `X-EGI-CSRF`
   header to send `POST /moderazione/community/api/reviewer/session`
   with `{"kind":"preparation","scope":"<uuid>","items":["<uuid>"]}`.
   For a catalogue use `catalogue`. The token is limited to the requested IDs,
   session and preview instance. It expires after an hour. Keep it in memory
   and send it in `Authorization: Bearer …`.
2. Read `GET /api/agent/context?kind=…&scope=…&item=…`. Retain `version`
   and identify evidence by `record`, exact column name and verbatim quote.
   Complete the review for clean cards and record coverage limits in the report.
3. Post `/api/agent/findings` from the same origin with the bearer header
   and `Content-Type: application/json`. Each submission concerns one card
   and includes `kind`, `scope`, `item`, `version`, `request_id` and
   `findings`. Include `model` with the actual model identifier when known
   to the client. Retry with the same request ID and payload. Retain the
   returned `report_id` without recording the token.
4. Each finding includes `kind` (`correction` or `alert`), `field`, `reason`
   and `citations`. Each citation includes `record`, `column` and `quote`.
   Corrections add `before` with the value read and `after` with the proposed
   value. The replacement needs verbatim source support. An alert includes
   evidence and leaves the decision to the operator.

Preparation evidence stays in its private queue. A catalogue finding
requires a published pin, with citations from `public_sources`. Other
accessible evidence remains available for the local review report. When
the exact published card body is unavailable, submit a documented alert
where the adapter allows it.

The reviewer token allows reads and submissions. Applying a change requires
a human session. The queue checks the current value and evidence before
saving. A changed value or source requires another review.

On a local preview, the optional `EGI_REVIEWER_ATTRIBUTION` variable points
to a private JSON file mapping verified historical report receipts to model
names. The queue prefers the submitted model when present. This registry
does not edit reports or replace the authenticated actor recorded by EGI.
