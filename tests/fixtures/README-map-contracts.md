# Synthetic Map contract cases

`map_contracts.json` contains synthetic catalogue rows, source quotations, schedules,
site identities and position examples. The browser cases and focused tests share
these values. Expected results describe the observable behavior of each case.

Validate schedules with the existing structured-field validator and public
projection. The native field-evidence HTTP test compares consumed catalogue
fields with the provider response when its explicitly owned SQL fixture is
available. The browser suite still requires its separately selected preview.

Keep retained source captures, private identifiers and real positions out of
this corpus. Add a named expectation and a consuming assertion for new cases.
