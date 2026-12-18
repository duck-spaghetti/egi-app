# Verify moderator sessions in the database, not with one login per person

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted design decision, 2026-11-25 (B3.1 technical grilling, T9–T12);
implementation not authorized. Revises B3 Q17.

The app connects to PostgreSQL with one editorial login. Moderator accounts,
identities, invitations and sessions are rows in the private `access` schema; the
database keeps only token hashes. On every request the app presents the session token,
the database checks expiry, revocation and account state, and only then
`governance.current_actor()` returns that person. Other logins (sync, owner, Reviewer)
keep the existing `session_user` mapping. Capabilities stay per person in
`governance.actor_grants`; releasing a contact protection becomes the per-person
capability `release_protection`, granted to the admin only.

We considered one PostgreSQL login per moderator, the existing contract: the database
attributes every action through `session_user` with no change. It needs a password per
person kept on the server and an account command holding `CREATEROLE`, and it makes
onboarding and revocation manual operations on database roles.

Consequences:

- No per-person secret and no `CREATEROLE` anywhere: the admin creates an account from
  `/moderazione` with a one-time 48-hour invitation, and deactivation closes sessions
  and invitations at once. Only the first admin is created by a one-time bootstrap command.
- A compromised app process can act as any moderator with a live session, as it could
  with per-person logins holding their passwords: the gain is custody and process, not
  isolation from the app.
- Sign-in by Google (OIDC, bound by issuer and subject, never email) or by password;
  a second factor is required for the admin only (revises B/C Q54).
- A check on the `egi_privacy_moderator` role no longer distinguishes people behind the
  editorial login; the role stays for direct logins.
