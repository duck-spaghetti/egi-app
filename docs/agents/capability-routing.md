# Capability routing

Use the single GitHub Project EGI for live work. Local MAPENV handles do not
identify published issues. Follow [tracker conventions](issue-tracker.md).
Never write to Linear.

Verify service, account context, visibility, operation and date before selecting
a route. A public issue read establishes public read capability only. Private
repository access and comment writes require their own authorized route.
The GitHub CLI may be used for an already authorized operation when the
connector lacks that capability. An authentication or capability failure
invalidates the observation. A policy denial remains authoritative.

Do not create a dummy issue or comment to probe permissions. If an authorized
write has an uncertain outcome, read back its stable marker before retrying.
A missing or ambiguous readback leaves the outcome unresolved.

Select operation metadata by name before returning it. The local
`devchecks.routing` helpers bound discovery and validate route selection.
Check reports include status, a bounded excerpt, truncation and the private
artifact location. Consult full private diagnostics before claiming omitted
checks passed.
