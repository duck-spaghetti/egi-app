# Preparation library consumer

The library work is being implemented on `ms/preparations-publication` under the
reviewed M1 set. The components below are available for isolated integration;
the real Preparations page and local-session composition are not mounted yet.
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
The session factory is available for isolated integration; routing remains in progress.

All queries call the supported B100/B102 providers with parameters. Compact pages
have default50/max200 and a512KiB response budget; oversized pages fail instead of
silently dropping entries. Foreign UUIDs, stale versions, read-only work and
unavailable providers have fixed safe error classifications. Database diagnostics,
SQL and raw inputs never become error text. Root saves will reuse `decisions.save`;
`save_private` refuses roots and never creates a second canonical writer. Full CM
component validation and HTTP/session mounting remain dependent work.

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
Use `bootstrap(request)` for automatic GET/HEAD cookies and render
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
the ordinary public application. The composition-root/legacy-section integration
is still in progress; availability of this mountable provider does not mean every
old route is already scoped or that M1 is complete.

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

Current root-composition limit: the new provider is explicitly mountable and verified,
but `community.local.build` and every legacy section have not yet been switched to
that mount/session/context boundary. Do not enable a product navigation destination
merely because its template exists. The isolated B/C test mounts the real provider,
not a replacement fixture page; ordinary-loopback activation is still dependent work.
