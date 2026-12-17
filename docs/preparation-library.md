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
