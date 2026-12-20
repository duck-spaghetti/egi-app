# Preparation library consumer

The library work is being implemented on `ms/preparations-publication` under the
reviewed M1 set. The components below are available for isolated integration;
the real Preparations page is mounted by the explicit local composition.
Legacy consumers use the verified boundary described below; unsupported contexts
fail closed while migration of their consumers continues.
They do not activate any ordinary server or publish catalogue data.

## Database gateway

`api/community/library.py` owns scoped preparation reads, bounded compact pages,
union attempts/confirmation, derived private saves and local identity decisions.
Its constructor requires an already authorized transaction factory. It accepts no
DSN, actor, role or filesystem root from the browser. The factory must reverify the
configured local identity/session in the same transaction before yielding the
connection. The gateway must not be mounted on a raw connection as an authentication
substitute. The approved B101 bridge is implemented by `session.LocalSessions`: it keeps
`preparation.actor()` unchanged and adapts only the four necessary geographic helpers.
The same factory is used by the real library and bound legacy transactions.

All queries call the supported B100/B102 providers with parameters. Compact pages
have default50/max200 and a512KiB response budget; oversized pages fail instead of
silently dropping entries. Foreign UUIDs, stale versions, read-only work and
unavailable providers have fixed safe error classifications. Database diagnostics,
SQL and raw inputs never become error text. Root saves reuse `decisions.save`;
`save_private` refuses roots and never creates a second canonical writer. Derived saves validate the shared CM component grammar before creating a new head.

`tests/test_preparation_library_native.py` requires an explicitly selected owned
lane-B fixture and refuses ordinary database names/sockets/ports. Four tests were
run with B102 in the isolated lane harness: ownership/current/historic reads, CAS,
exact receipt replay, unchanged canonical heads, malformed IDs/page bounds and
refusal of the wrong writer. An environment-free run skips them explicitly.

## Browser context kernel

`features/community/preparation-context.js` owns one current preparation per tab.
A URL identity takes precedence; an invalid explicit identity has no fallback.
An optional saved preference can fall back to the configured default only when
missing/invalid, never on a provider failure. Preferences contain only a preparation
UUID in sessionStorage; storage denial is harmless.

The consumer supplies verified `load`, `save` and `reconcile` callbacks. An uncertain
save must reconcile the retained receipt before switching. Failed/conflicting saves
keep the old context and dirty draft. The editor must disable changes in saving
and switching phases. `onClear` runs only after a verified target has loaded; it
closes details and resets context caches. Every request captures `lease()` and must
check `accepts()` before applying its response. Superseded loads are ignored even
when their abort cannot stop server work. Disposal invalidates all leases.

A supplied BroadcastChannel only emits a changed-context warning; it never grants
access, changes context or locks another tab. The controller does not own sidebar
presentation or selection rendering, which remain lane C's responsibility.

`node tests/test_preparation_context.cjs` exercises explicit selection, save failure,
lost-response reconciliation, late results, denied storage, cross-tab warnings and
disposal. The existing ESLint correctness rules passed on the changed module/tests.
The kernel is not yet attached to every operative Community section; real browser
acceptance and complete-profile checks remain at M1-P08.

## Approved local session factory

Construct `LocalSessions(connection_factory, configured_actor_uuid)` only in the
explicit loopback composition. This requires the configured DB operator and B101;
it starts a fresh instance/epoch, never an editorial login or private account.
Use `bootstrap(request)` only for explicit HTML page GET/HEAD loads and render
`request.state.local_csrf`. Apply `cookie(request,response)` to new cookies/private
response headers. Mutations require the exact Origin and `X-EGI-Local-Token`.

The shared provider contract is:

```python
transactions = sessions.transactions(
    request, mutation=True, preparation_id=pid, item_id=item, purpose='geography')
# transactions() is a fresh verified contextmanager yielding one connection.
# CatalogueGeocoder receives that callback; providers run with no DB transaction.
scope = sessions.quota_scope(request)  # verified actor/epoch, opaque server-only quota key
```

Library uses purpose=library; legacy scoped catalogue routes use catalogue. Scope
and mutation are chosen by the mounted handler, never body actor/role fields.
Every operation rechecks epoch, actor, instance, target and permissions in its own
transaction. A verified read cannot upgrade itself to a mutation. Cookies are
HttpOnly/SameSite=Strict, distinct from moderation; startup and DB revocation
invalidate old tokens, including disable/reenable without an intermediate request.
Host/Origin/loopback/proxy checks fail closed. No token, actor or provider key is
encoded in a catalogue preference or geography URL.

`tests/test_local_preparation_session_native.py` adds actual ASGI+DB checks for
bootstrap, CSRF/Host/Origin/proxy denial, private-workspace refusal, scoped write,
restart/revocation and two physical sessions contending on epoch invalidation.
They do not yet prove the mounted product page, real browser integration or the
whole milestone's Complete/Integration budgets.

## Real page and scoped HTTP transport

`community.preparations.mount(application,sessions)` now installs the actual
`/community/preparazioni` page and its scoped `/api/community/preparazioni` routes
on an explicitly selected local composition. It is not automatically installed in
the ordinary public application. The explicit `community.local.build` installs it using the configured local
operator. Unsupported legacy contexts fail closed; this does not close M1.

The library displays working preparations and opens retained archives read-only.
Archive worksheet rows are paged and escaped; membership count0 is not displayed
as an archive row count. The retained structured JSON response is not described as
an upstream byte-exact download. Source-byte download scoping and full corpus
readback remain acceptance work.

The API supports bounded list/descriptor/items, exact historical item UUIDs,
retained archives, union preview/status/confirmation, private identity decisions
and scoped saves. Mutation bodies are closed; all operations use the same local
session and exact item membership. Root saves delegate to `decisions.save`; derived
saves validate the shared CM field/component grammar and update private versions.
Exact receipt replay precedes new-head conflicts. New root reasons are retained
in governance and local history. Empty decision sets do not require a reviewer
archive. Full active-run consumer adaptation remains part of M1-P05.

Geography actions remain unavailable unless the actual A view/factory and a verified
context handoff are mounted. Publication remains unavailable until M2b. C receives
`community_destinations.preparations.available=true` only from this real page's
render context; no fake publication page is added.

`tests/test_preparation_library_http_native.py` exercises production templates and
router with real DB/session providers, including root/derived saves, replay/CAS,
foreign IDs, safe validation errors and archive immutability/source-markup escaping.
`checks/preparation_library_fixture.py` and the selected Playwright config compose
that provider with C's three navigation artifacts read from an exact Git revision.
They never merge or copy producer code into the product checkout. Desktop1366×900
and narrow390×844 checks use an owned B55123 HTTP listener and a separate owned DB
socket, block non-fixture network traffic, preserve HttpOnly cookies and keep
Publication non-clickable. Screenshots are under `.local/egi_lane_b_library/`.
This synthetic integrated page proof is separate from the1785/10000 corpus,
full browser workflow, Complete/Integration and final M1 review.

## Explicit composition and transitional legacy boundary

`community.local.build` requires server-side `EGI_LOCAL_OPERATOR_ACTOR` and
`EGI_LOCAL_DEFAULT_PREPARATION` UUIDs, a private PostgreSQL socket and B100/101/102.
It checks the configured default is a working CM preparation before starting the
local epoch. Public directory reads remain bound to actually published heads;
private HTTP paths cannot obtain raw operator connections through the adapter.
No ordinary server is started by importing these components.

`operation.py` binds the immutable request/preparation to worker threads. Every
actual legacy query connection verifies session, scope, current metadata and
complete CM membership in its consuming transaction. The legacy bulk adapter
supports only the complete aggregate and its selected reviewer-tools namespace;
it does not reinterpret another preparation as Rome. Archive/derived contexts are
redirected to their own library page for safe reading, while unsupported mutations
return a fixed refusal. A reviewer activation serializes with an active read;
subsequent requests refuse the old adapter when the namespace is no longer supported.
Legacy publishing, unbound intake/worksheet writes, table annotation writes and
legacy geographic mutations remain unavailable until their proper scoped consumers
exist. This is a migration limit, not acceptance of an unavailable working feature.

HTML page loads can reconnect the automatic configured local session. API GETs
require an existing valid cookie and never silently renew revoked sessions. Mutations
also require exact Origin and token. `local-request.js` adds the token only to
same-origin private requests, keeps explicit preparation URLs and never adds secrets
to external providers. A dirty editor can explicitly reconnect the same operator
without replacing its draft; it must then retry the retained operation deliberately.

`context-links.js` uses the real editor lifecycle and the context kernel for one
preparation per tab. Explicit library/geography UUID paths win over preferences.
Failed, uncertain or conflicting saves keep the draft and page; exact retry keeps
the original request key. Background API responses do not reconnect a different
session. Cross-tab receipt warnings never overwrite dirty input. Source HTML stays
escaped and byte downloads are scoped to the complete selected aggregate. The
current legacy editor preserves a pending receipt until its refreshed head is
verified; a newer concurrent head requires reconciliation rather than silently
rebasing local work.

The optional trusted `geography(application,sessions)` installer must return the
real A factory and mount its real view before geography actions become available.
M1 links need only preparation/item UUIDs; a Map catalogue context is optional and
must later be validated by M2a. Without that provider, an explicitly supplied
catalogue key is refused. No provider keys, review heads or private proof references
are inserted into URLs, and no A code is merged implicitly.

`tests/test_preparation_legacy_scope_native.py` uses actual `build`, session middleware
and real writers on an owned55124 fixture. `checks/preparation_local_fixture.py`
adds only pinned C navigation and isolated resource directories to that same build;
its browser checks use owned55125, block external network and test durable retry,
save-before-navigation, invalid explicit contexts and concurrent dirty tabs.
The whole-set acceptance still requires full corpus/performance checks, remaining
operative consumers, derived workflow, archive-dependent evidence and final review.

## Union, private editing and retained identity decisions

The library now offers an explicit union form for compatible working preparations
with paged loading of further parents that preserves existing selections.
Archived entries have no union control. Preview freezes the
chosen metadata/item versions; origin links open those exact retained versions.
Confirmation creates one new preparation atomically. An uncertain confirmation
keeps the original request key/body; a reload reads the durable attempt from the
`unione` URL parameter rather than creating another preparation. No parent content
is synchronized automatically into C. A long-running background progress experience remains further acceptance work.

Each working item links to its own preparation detail via `?item=...`; `version`
selects an exact read-only version. Root preparations with the supported reviewer
continue to use the existing full review editor. Independent roots without a
reviewer and derived items use the same CM component widgets/validation and the
scoped save API. The derived writer creates only private work versions. Edits,
reason, review and uncertain receipts stay in memory while dirty; nothing adds a
new browser content store. Origins remain exact historical links after editing.

The derived list includes a kept/retired identity decision. It loads both exact
versions for comparison, requires a reason and explicit confirmation, and uses
CAS for both heads. No value is copied automatically. Retired items remain readable
with no editor. A decision between different canonical targets explicitly leaves
canonical identity unresolved. A navigation attempt never automatically confirms
this decision. Unknown outcomes keep the original immutable request for retry.

The item action slot uses the same server descriptor as the JSON transport; it
links to the actual A view only when the installer/factory is mounted. The old
geographic index now lists bounded members of the selected root/derived preparation
and never calls providers or the old registry on GET. Organization summaries also
use the selected bounded item page and exact item destinations; their search is
explicitly limited to that page, not represented as a global indexed search.
Full history discovery and remaining operative consumers still need acceptance.

`tests/browser/preparation-local.spec.cjs` now includes actual union/confirmation
replay, reload recovery, editing C and reopening its unchanged historical parent,
explicit canonical-overlap retirement and narrow390px library/item rendering.
The native HTTP suite covers independent root/derived editor bootstrap, exact
historical read-only views, foreign items and contradictory explicit contexts.
The approved confirmation ceiling is45s; ordinary operations retain their shorter
factory timeout and the5s lock wait. Compact-page budget scales at512KiB per50
summaries, including explicit200-row pages, without silent truncation.


## Navigation approval handoff to C

After the real editor's asynchronous `beforeLeave` returns true, B dispatches a
plain bubbling `egi:community-navigation-approved` event from the original anchor,
exactly once and immediately before `location.assign`. The event has no payload.
C may use it solely to close its transient mobile panel; it changes no preference,
identity, capability or navigation authority. Denied/failed/waiting saves,
modified clicks, downloads and links targeting another browsing context emit
nothing. C checks `defaultPrevented` after ordinary click propagation. B does not
own or edit C's navigation implementation.

The transport Node suite checks approval-before-assign ordering, async duplicate
clicks, denied/throwing guards and modifier/other-context exclusions. The component mobile B/C proof is now pinned to C79a5c65: an actual denied save
keeps the drawer/focus/draft and emits no approval; the subsequent real successful
save emits exactly one approval and navigates. This does not close the whole M1
or M3 acceptance, or geographic/publication integration.

At320px with the existing200% text preference, library `.line` rows wrap the title
and action into separate flex lines when necessary. The action is an explicit
nowrap span, so “Apri” is never split. The browser check measures one action text
line, title/action vertical order and page width after dynamically loading more
parents; screenshot `.local/egi_lane_b_context/library-320-text200.png` is retained.

## Scoped manual intake and native Foglio — B140

See [the scoped intake consumer](community/library-intake.md) for the real local
manual form, per-preparation submission queue, metadata cards and reused native
worksheet. The former unbound writers remain refused.
