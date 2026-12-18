# Keep only the visitor data the services need

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted by the user, 2026-11-22; implementation pending.

EGI keeps no visitor data except what a service needs. IP, searched text and position are
used to answer and never written, also not in URLs or access logs. Errors carry no IP,
query or content and last 14 days. Abuse counters are global, without a per-IP limit.

A report may carry an optional contact, given to be contacted again. It lives apart from
revisions and audit, is seen by admin and moderators, and is deleted at closure or after
90 days, whichever is first. Report text is deleted 30 days after closure; the outcome
stays. Moderators are not visitors: their account, session and action log are kept.

We considered keeping access logs and per-IP limits, which makes abuse and faults easier
to investigate, and storing reports in governance submissions, which reuses a table but
needs an actor and cannot forget. We chose a separate deletable store and weaker abuse
evidence, to be reviewed before launch.

Consequences: deleted data can survive up to 30 days in backups, and after a restore the
expired deletions run again before reopening. Hostinger's server backups are not encrypted
at rest. The host's network logs, OpenStreetMap tiles and Nominatim are outside this
control and are declared in the notice.
