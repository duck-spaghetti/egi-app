# Keep moderation in one application with owned Modules

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted design decision, 2026-11-24; implementation not authorized.

EGI will compose public journeys and protected moderation routers in one FastAPI
application and repository. Moderation owns its frontend, routing, resources and
editorial behavior; public reads retain their read-only database Interface. The
user selected a simpler single application over a mounted second application or
separately started processes, while requiring explicit responsibility separation.

This is application-code separation, not process isolation: configuration/lifecycle
and the host process also contain privileged moderation resources. Authentication,
account-to-database actor attribution and scoped internal read/write Interfaces
must be designed explicitly. Sharing fonts and a small set of visual tokens does
not make map layout, page state or privileged behavior shared.
