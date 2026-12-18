# Keep preparations private until explicit sharing

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted scope/design decision, 2026-11-26 (Community interview Q4).
Q30 approved the behavioral specification r0.11 and architecture; detailed
contracts, execution plan and implementation remain separately gated.

Community preparations belong to their author and are shared explicitly. The user
selected this over default access for author plus Admin or for the entire moderation
team; an Admin role alone therefore grants no application access to another person's
unsubmitted preparation. Named read/edit rights were subsequently selected in Q8;
retention and other lifecycle details remain to settle.

A preparation is distinct from the editorial service workspace and canonical working
draft. Submitting material to moderation uses the selected editorial visibility;
it does not implicitly expose every unsent item in the original preparation. This
boundary requires explicit ownership/access checks rather than reusing a global
moderator read capability for every preparation resource.

Q8–Q10 (2026-11-26) settle the next details: the owner shares with named people
using read/edit permissions; invitees do not automatically gain re-sharing rights.
A partial submission creates an immutable editorial snapshot of only the submitted
items and pertinent evidence. Unsent rows and the entire original input retain
preparation permissions. Existing broad editorial reads of source tables therefore
must not become a route to those private originals.

This is an application authorization decision, not a claim of cryptographic isolation
from privileged infrastructure/database operators.
