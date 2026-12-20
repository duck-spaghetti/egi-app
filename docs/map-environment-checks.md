# Map environment checks

Run `python scripts/check.py --profile complete --json` from the app checkout.
Complete includes the Map journey, browser, offline and PDF stages. Quick remains
lightweight. Required tools or assets that are missing block the corresponding
stage. The Map harness starts its own synthetic server and creates local empty
vector tiles. It never uses the interactive Map preview or a retained catalogue.
The same journey definitions support manual preview checks via
`checks/binding-map.playwright.cjs`. The real Rome inventory case is exclusive
to that manual preview.

Each invocation writes `.local/checks/runs/<id>/report.json` and atomically
updates `.local/checks/<profile>.json`. Browser results are under
`.local/checks/browser/<id>/`. Private diagnostics remain in the run's logs
folder. CI uploads reports and synthetic browser artifacts only. Check counts
describe checks; case counts remain unknown where a tool does not expose them.

For the native HTTP contract, use an explicitly selected clean database checkout
and the already available pinned tool objects.

```sh
python checks/map_native_contract.py --database /path/to/selected/egi_database
```

This creates a temporary Git object reader for the database's existing tool pin
and a disposable copy of the provider SQL. PostgreSQL uses a private Unix socket.
The provider checkout, existing databases and previews are left untouched.
The command requires the existing Python dependencies and PostgreSQL binaries.
A missing pin or prerequisite blocks the test.

For lifecycle operations see [owned preview](preview-lifecycle.md). For current
workflow and tool selection see [workflow](agents/workflow.md) and
[capability routing](agents/capability-routing.md).
