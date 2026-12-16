# Retained acquisition inspection — SC06 / EGI-251

`/moderazione/acquisizioni` is a private, read-only view of operator-selected
retained captures. It does not create preparations, normalize offerings, dispatch
network/provider requests, change originals, sync or publish. Source receipt,
DOVE resource manifest and school acquisition-report layouts are read directly.
No new acquisition transport or source registry is introduced.

## Explicit local access

Set `EGI_COMMUNITY_NATIVE_CATALOGUE` to an operator-owned JSON configuration file.
The default is no mounts and no source access. Each binding has exactly:

```json
[
  {
    "key": "selected-capture",
    "title": "Selected retained capture",
    "root": "/absolute/operator-selected/capture",
    "manifest": "receipt.json",
    "actors": ["existing-authorized-actor-uuid"]
  }
]
```

This is private application mounting configuration, not an import format or ACL
database. The operator must explicitly authorize the existing actor for that
capture; staff/Admin role alone grants nothing. Do not mount private preparation
storage or use this configuration to bypass existing workspace grants. Capture
inspection before preparations exist is the supported use here. No actual source
access is configured automatically.

Every request verifies the current session through `Desk.acting`, rereads mount
authority, then reads only the selected binding. Removing the actor revokes the
next read; revoking its DB session also refuses reads. A client cannot supply an
actor, filesystem root or manifest path. Search is sent in same-origin signed form
bodies, not query strings. Download also requires the signed form and a fresh
session. Responses are no-store/nosniff and inherit existing Community protections.

## Original and structural views

The manifest supplies paths, expected hashes/lengths and source metadata. Opening
an original verifies bytes and SHA-256; paths escaping the root and symlinks are
rejected. Files above the existing M4-sized 8 MiB read capacity are explicitly
unavailable, never truncated and called complete. Current retained files fit.

JSON navigation pages 50 immediate children at an RFC6901 path; search covers
those original subtrees. Numbers retain their JSON precision in display. The
reader does not infer a record collection, turn rows into offerings or classify
fields. Follow a JSON member path to inspect nested groups, procedures and calendar
content; the whole exact original remains downloadable. Text excerpts have an
explicit 25,000-character display bound with continued text paging, not an import
limit. Markup is escaped, never executed or fetched with remote assets.

HTML/KML/XML are available as inert original text and byte-exact download. Their
source-specific record boundaries and structured search remain explicitly
unindexed until the source-owned boundary helper is supplied. This is a declared
coverage limit, not a second source parser. School supplemental observations must
be mounted separately from its principal capture; they never repair the 163/174
principal completeness claim. A source receipt's HTTP success or publication flag
is not independently verified service operation.

## Verification and remaining boundary

`tests.test_native_catalogue` checks native manifest layouts, exact bytes, first /
middle / last JSON pages, numeric precision, corruption, malformed data, symlinks,
path escapes and current actor mounts. `tests.test_native_catalogue_http` exercises
the actual routes/templates with a controlled fresh-person seam, including form
protection, wrong actor/revocation, escaped markup and downloads. The separate
`tests.test_native_catalogue_access_native` test uses the selected existing DB
composition in an owned disposable PostgreSQL cluster: allowed moderator reads,
foreign moderator/Admin refusal, and actual session revocation are verified. No
new SQL function or policy is introduced.

The separately authorized comparison trial lives in the retained Community
prototype, reuses its IndexedDB document store and preserves EGI imports plus
append-only working decisions. Its browser-local persistence does not establish
SC07/SC09 database acceptance; native DB fit currently identifies unsupported
markup/partial-intake contracts. No side store is used to bypass that gap.

## Community landing page

The Map menu opens /community. The overview reads counts from the active database.
Organisation counts cover distinct retained names. Source counts cover captures.
The card shortcuts favour services with pending proposals. The catalogue links
use #catalogo, #luoghi and #enti for browsing without the pending filter.

The local preparation tools still require community-platform on localhost:4332
and community-ai-connected on localhost:4331. Use the same browser profile and
host spelling to retain access to existing sheets. The platform recognises
?ingresso=scelta, ?ingresso=singolo and ?ingresso=gruppo and returns to
127.0.0.1:4420/community. Preparation data stays in browser storage and does
not enter the canonical review queue. The original #home remains available.
