# Catalogue adapter rehearsal

Use [the coordinated 020 guide](coordinated-rehearsal.md) for all new
rehearsals. The 016 results below describe the historical checkpoint.
The [port record](catalogue-port.md) identifies the app input, provider,
plan and importer handoff. This checkpoint exercises independent adapters
before any change to the web routes, application startup or worker command.
The existing Integration manifest still selects its original provider.

## Trust boundary

[Target](../../app/backend/db/catalogue.py) accepts six named local services.
Supply the absolute service file, socket, port and database independently.
Require `PGSERVICEFILE` alone among libpq environment variables. A connection
uses `service=<profile>`, the expected Unix socket, null server address, the
expected database and port, identical session and current users
`dev_<profile>` and one directly inherited `egi_<profile>` group.
The effective API grants must match both the group and the pinned set.
Every attestation also compares a digest of sorted triples of routine name,
arguments (including defaults) and return type. The source check rebuilds
this digest from the pinned SQL inventory. No previous attestation is reused.

On every fresh connection, before any operation, the adapter executes
`SELECT * FROM api.adapter_baseline()` in its own read-only transaction.
It requires exactly one row with three ordered PostgreSQL text columns.

| project | terminal_change | change_id |
| --- | --- | --- |
| egi_catalogue | 020_retained_decisions | 4d472cb80eb825efc35ae5030dea3bd6b4de8e5c |

The change ID belongs to Sqitch. The separate Git pin selects the reviewed
provider source. An error, a changed result or a nested transaction prevents
the operation. End the preflight transaction before beginning work on the
same connection. Use a fresh connection per operation and coordinate any
migration while consumers are paused. Registry attestation alone cannot
verify arbitrary SQL body edits.

## Reproduce locally

Use the app Python environment and the exact database and plan checkouts
listed in the [coordinated guide](coordinated-rehearsal.md#exact-inputs). Set `DB` and `PLAN` to those absolute directories.
Use PostgreSQL 18 with PostGIS and pg_trgm, the selected Sqitch 1.6.1
executable and its Perl library directory if required. Set `EGI_PG_BIN`
to the PostgreSQL binary directory and include it on `PATH`. Start with
no inherited libpq settings for the private run.

```sh
python -B checks/catalogue_preflight.py --provider "$DB" --plan "$PLAN"
python -B -m unittest -v tests.test_catalogue_preflight tests.test_departures_oracle
env -i HOME="$HOME" PATH="$PATH" EGI_PG_BIN="$EGI_PG_BIN" EGI_SQITCH="$EGI_SQITCH" \
  PERL5LIB="$PERL5LIB" EGI_CATALOGUE_PROVIDER="$DB" EGI_CATALOGUE_PLAN="$PLAN" \
  python -B -m unittest -v checks.catalogue_adapter_native
```

The [fixture](../../checks/catalogue_fixture.py) reads a Git archive at
the provider pin. Each owned cluster has a private socket, a fresh database
and separate disposable service files. The test operator handles setup
and machine registration. Broker and editor have no machine registration.
The app sessions have no operator role. Separate test processes perform
the narrow synthetic writer, importer, backup and maintenance SQL steps.
The exercise uses no importer code, retained storage or live credentials.
It runs explicitly outside the legacy manifest and fails on missing inputs.

For the historical read-only check on shared 016 the previous checkout used the following
command. The directory retains its original name after the upgrade.
Expect exit 0 and six verified profiles. Stop if any profile fails.
Keep all setup, synthetic data and write tests on private clusters.

```sh
env -i HOME="$HOME" PATH="$PATH" PGSERVICEFILE="$HOME/.local/share/egi/adapter-dd367beb/services.conf" \
  python -B checks/catalogue_preflight.py --provider "$DB" --plan "$PLAN" --shared-read-only
```

## Historical results on 30 December 2026

[Preflight](../../checks/catalogue_preflight.py) matched all 124 ticket
signatures, defaults, result types and groups. Compared with 014, all
151 existing signatures and role lists are unchanged. The provider adds
12 visitor routines. Five reach the editor and three reach intake, with
`visitor_policy` shared. Four belong to the separate writer and one to
maintenance. The provider Git pin is `916132c494006059f679ee4766a9393dad32ac12`.

On shared `egi_adapter` at `~/.local/share/egi/adapter-dd367beb/socket`,
port 55438, the app compared the exact tuple, all 163 SQL signatures and
the effective grants and denials for each of its six logins. Only identity,
attestation and metadata were read. The separate provider receipt in
`.local/adapter/verifica-016.md` records twelve verified logins and a clean
audit. Counts include attestation. All SQLSTATE columns below refer to
disposable clusters.

| Service | Shared 016 executable | Private 016 executable | Closed recovery | No Sqitch registry |
| --- | ---: | ---: | --- | --- |
| session_broker | 7 | 7 | 42501 | 55000 |
| app_editor | 113 | 113 | 42501 | 55000 |
| ai_worker | 6 | 6 | 42501 | 55000 |
| intake | 6 | 6 | 42501 | 55000 |
| map_reader | 18 | 18 | 42501 | 55000 |
| transport_reader | 4 | 4 | 42501 | 55000 |

The [native checks](../../checks/catalogue_adapter_native.py) cover 19 cases.
The upgrade fixture verifies the original Sqitch 014 prefix, dumps it
offline, restores to a separate database, restores the database ACL limits
and verifies the copied prefix. It deploys and verifies 015 and then 016.
All six logins reject 013 (`42883`), 014 and 015 (`baseline_mismatch`),
accept 016 and reject a subsequent change (`0A000`). An empty schema
target gave `3F000`. The unregistered machine received `42501`.
Other refusals covered mixed groups, swapped grants with the same count,
changed argument defaults or result types, wrong endpoint, missing
privileges and a nested preflight.

A separate private run commits `restore_close`. The registered operator
can attest again. All six app preflights stop at `42501` on new connections
and when repeated on previously attested idle connections. This check
ends with the gate closed. The [014 failure record](catalogue-recovery-handoff.md)
is retained for comparison.

### Sessions and grants

- [Broker and grants](../../app/backend/api/moderation/catalogue_access.py)
  check password and TOTP or verified OpenID Connect issuer and subject.
  Only invitation and session digests reach SQL. The OIDC test used signed
  synthetic tokens over local HTTP transport. Two simultaneous invitation
  replacements left one usable secret. Reuse, a disabled account, last
  admin removal, wrong credentials and a forged purpose failed.
- The editor starts protected work with `verify_session`. Read snapshots
  use writable repeatable read for the binding. Map reads use read-only
  repeatable read. An editor connection reused after a geography request
  carried no authorization into the next transaction. A different actor
  could bind anew.
- Use provisioned actor UUIDs. A verified admin replaces the full set per
  resource with `set_grants`. The rehearsal grants the writer source
  edit and evidence, the importer source read and evidence plus preparation
  read, edit, run and evidence. It checks empty preparation visibility,
  missing rights, partial and full revocation, rollback of a batch and
  rejection of a subsequent evidence read.
- For protected losses the independent operator must mark the secondary
  pending first. The app's `request_fence` boundary expects the UUID issued
  by the operator's `RegistryChannel.fence()`. The operator retains the
  storage version. The verified transaction calls `registry_begin` with that
  nonce, then changes rights or disables an account. The app reports the
  nonce and whether commit was confirmed. A missing confirmation can mean
  abort or an unknown outcome. Reconcile in either case without retrying
  the change. The operator owns `Registry.reconcile()`, export, persistence,
  reread and acknowledgement. Never supply the app with backup credentials.
- Tests used private files and real backup-role SQL. An unavailable receipt
  directory after SQL commit left the marker and registry pending. A
  second loss failed. After the directory became available, verification
  and acknowledgement cleared the pending state without repeating the
  revocation. This only tests local ordering and failure handling. The
  separate handoff run below uses the producer's actual registry code.
  Independent storage locking still requires verification.

### Worker and Segnalazioni

- [CatalogueQueue](../../app/backend/api/preparations/interpretation/catalogue_queue.py)
  handles the five worker operations in separate transactions. A verified
  editor requested work on admitted public synthetic evidence with AI
  permission. The model stand-in saw only redacted text after a committed
  3,000 micro-USD reservation. A stolen lease and second dispatch failed.
  Heartbeat succeeded. Identical completion twice charged 19 micro-USD
  once. A changed replay failed with `40001`. Human selection produced a
  held item, then surfaced a conflicting name on that exact version.
  A timeout retained the reservation until separate operator reconciliation.
  Revocation between claim and dispatch denied dispatch.
- Two workers competed for two 6,000,000 micro-USD reservations against
  a 10,000,000 ceiling. One committed, the other received `54000`.
  Settlement released the reservation and charged the known usage even
  for invalid output. The expiry case waits for the real 60-second lease,
  reclaims the undispatched job and verifies the old lease is unusable.
- [Reports](../../app/backend/api/community/catalogue_reports.py) retains
  name-only compatibility. The tracked path creates a separate request UUID
  and a 256-bit bearer code at explicit send. Only the digest reaches SQL.
  It passes an empty upload array and reports attachments unavailable.
  The tests cover the two catalogue policies, manager scope, a stale
  revision, invalid URL and missing consent, concurrent replay, changed
  payload and shared quota, closure and retries. Only an authorized editor
  can request contact. Review links a general message to one new service.
  Status follows review, dismissal, reopening and resolution. A positive
  outcome alone publishes nothing. Unknown codes return a generic refusal.
  See the [visitor plan](catalogue-port.md#visitor-contributions) for
  browser, privacy and storage prerequisites.

At the app commit below, Quick passed 329 checks with 517 Python cases
passed and 39 excluded by profile. The targeted preflight and SQLite
reference modules passed 11 tests. The 19 native cases and the isolated
handoff ran separately. The provider's own saved reports for this Git pin
show Quick 1/1 and Integration 6/6. The app inspected those reports and
did not rerun the provider suites. Remaining APP-01 work includes
human session expiry, the full staff and worker flows, HTTP wiring and
the named acceptance suite. The [ticket table](catalogue-port.md#execution-and-handoff-gates)
keeps all seven integration decisions open.

## Isolated handoff

The 30 December run used these committed inputs. The app code, scripts
and checks matched the recorded revision. No shared recovery was attempted.

| Component | Git commit |
| --- | --- |
| egi_app | `1b93a0e82aa404c25530320a437426bdcd45fee3` |
| egi_database | `916132c494006059f679ee4766a9393dad32ac12` |
| egi-importer | `a033260c9a575f8b33c86f505e694bac4d92c27e` |

One private recovery case ran in 38.531 seconds with Restic 0.20.0.
The operator verified three physical copies, applied one revocation and
one suppression, and quarantined one catalogue. All six profiles refused
work during closure and verified again after the operator's release.
The old session and code were unusable. A new login confirmed the remaining
access. Both readers refused the former public selection.

The [handoff test](../../checks/catalogue_handoff.py) extracts the importer
commit listed in the [port record](catalogue-port.md) into the disposable
cluster directory. Only the [partner process](../../checks/catalogue_handoff_partner.py)
loads its modules. The app keeps its six-service file. Use the same clean
environment as for the native tests, with the selected PostgreSQL 18
binaries, the importer checkout and a local Restic executable.

```sh
env -i HOME="$HOME" PATH="$PATH" EGI_PG_BIN="$EGI_PG_BIN" EGI_SQITCH="$EGI_SQITCH" \
  PERL5LIB="$PERL5LIB" EGI_CATALOGUE_PROVIDER="$DB" EGI_CATALOGUE_PLAN="$PLAN" \
  EGI_CATALOGUE_IMPORTER="$IMPORTER" EGI_ARCHIVE_RESTIC="$RESTIC" \
  python -B -m unittest -v checks.catalogue_handoff
```

- The producer registers a source twice with one key. A verified app
  administrator admits it and replaces the source and preparation grants.
  The producer writes and replays two originals, stores an extraction and
  seals an edition. The editor checks the receipt, original and extraction
  digests and the exact CSV and JSON selections `A,B` and `Caffè`.
- A separate tracked suggestion enters Segnalazioni. The editor saves and
  freezes a correction, accepts it and adopts the reviewed version.
  After freeze, approval and activation, Map and the editor see the same
  public release, listing and version. A report binds to that version.
- After the exported snapshot, a deliberately invalid second grant in a
  batch aborts the first loss. Reconciliation of the pending head succeeds
  and the importer reads the original bytes. A committed visibility change
  hides the listing for both readers, marks the existing report as changed
  and denies a new report against the hidden version. A separate evidence
  revocation denies the importer access. Suppression hides the affected
  edition receipt and selector from the editor.
- Only a new database on the owned socket receives the restored dump.
  The independent operator commits closure. All six preflights must return
  `42501`. The operator verifies physical copies, opens on a new attested
  connection, publishes and rereads the independent head, acknowledges,
  audits under maintenance and releases the lock. The test requires the
  operator's successful return before checking fresh connections. The old
  editor session and visitor code must fail. A new broker login sees the
  restrictions and only the permitted evidence. The public catalogue stays
  quarantined.

The run uses actual PostgreSQL, Sqitch, the pinned producer adapters,
local files and encrypted Restic. The importer's disk-backed `FileObjects`
fixture stands in for the remote object SDK. This cannot certify external
storage, real multi-client locking, visitor upload scanning or recovery on
a different cluster. It does not complete APP-01, APP-04 or APP-07.

## Unified publication reader

In the two enabled Community profiles the wizard chooses an explicit
`catalogue_id`. An unscoped catalogue is a valid choice. A territory
selector, when present, must belong to that published configuration.
No private selection is inferred from the cookie. The Map loader gets
one translated bundle with the same public selection used by Community.
Each read has its own attested `map_reader` connection, one repeatable
read transaction and a new SQL snapshot. The SQL token stays inside the
transaction. Public browser data carries the release, policy sequence and
listing version. Public detail can require an exact version. On return
to a tab, recheck the public release and discard withdrawn details.

[Selection](../../app/backend/api/directory/catalogue.py) owns header, pages,
detail, facets, supplements, CSV and HSDS reads. [Projections](../../app/backend/api/directory/published.py)
keep one listing separate from its site associations. An omitted override
inherits the service value. An explicit empty list clears it. CSV selection
uses service, version and binding together and rejects a stale selection
before emitting bytes. A null association represents a service without
sites. No observation, private note or hidden coordinate is a fallback.

Use the [private rehearsal environment](#reproduce-locally) to run
`python -B -m unittest -v tests.test_egi_baseline_catalogue_readers` and
`python -B -m checks.unified_browser`. The latter runs Chromium with
synthetic users, starts independent HTTP processes and checks the menu,
catalogue, card and CSV. These checks cover a limited release scenario.
They do not certify every APP-05 combination or an operational cutover.

### Tracked visitors on 016

Both public views link a correction to the displayed version and optional
binding. The report form lists enabled, published destinations. The public
intake role rechecks the full target and quotas at submission. The browser
only saves an optional draft in this tab, for at most 24 hours. An explicit
send retains the intent and independent secret until a confirmed response.
A retry after a broken connection uses the original pair. The browser
discards the saved copy on success or explicit discard. If session storage
is unavailable, retry in the same page. Never capture the receipt screen or
log request bodies. Status is a separate POST with a generic unavailable
response. Anonymous AI, remote retrieval and uploads are disabled.

Use the same isolated prerequisites to run
`python -B -m unittest -v tests.test_egi_baseline_reports_release`.
The Chromium rehearsal submits a correction, discards the first response
after the real commit, reloads and retries, then checks the private status.
The dedicated `test_egi_baseline_*` PostgreSQL rehearsals are reported
separately by the ordinary check profiles. Run their explicit commands
against private synthetic clusters before considering a ticket verified.

### Scope of the editorial rehearsal

Run `python -B -m unittest -v tests.test_egi_baseline_reconciliation`
and `python -B -m checks.unified_browser` on separate temporary clusters.
The protected queue and catalogue desk use the scoped editor after login.
A manual service enters the reserved intake even with public intake closed.
The correction and its decision share one transaction. Acceptance, private
freeze, staging, inspection, application, release creation, review and
activation remain separate. The original visitor report is still available
to the moderator. No intake identifier is an ordinary worksheet. The
history permits a new candidate from a previous activation. Reinstatement
uses the exact withdrawal ID and rechecks support. Neither mechanism
performs database recovery.

This verifies a small reviewed service, superseded decisions, private
visibility, withdrawal, reinstatement and an approved restoration. It does
not qualify complex reconciliation, durable object retrieval, all binding
variants, independent operator recovery or the entire standalone UI.

### Integrated candidate and private evidence

`tests.test_egi_baseline_identity_ai` runs the 19 identity, recovery and
worker checks and two real, separate restore rehearsals. The harness resolves
the immutable producer source tree before each export.

| Producer revision | Expected Git tree | Purpose |
| --- | --- | --- |
| `a033260c9a575f8b33c86f505e694bac4d92c27e` | `0d51fb3c28ccb3220d876e06ee199819771b97b3` | Retained IMP-01/03 regression |
| `f3fc3d022619a580d4d52f55709f59ab212d86e7` | `d972e76561077fcf80ea85773c91720b4d68ad66` | Combined producer including independent transport and sync delivery |

Both use 016. The newer session helper explicitly closes a connection even
on a broken transaction. The archive, backup, fixture and evidence sources
used here match the initial delivery. Run the separate producer module
suites on an archive of the combined revision against clean temporary
clusters with `EGI_BASELINE_PROVIDER` set to the exact clean provider.
Do not pass any retained libpq settings.

The dedicated preparation rehearsal also needs the full optional archive
library. Use `python -B -m unittest -v tests.test_egi_baseline_preparation`.
It verifies an edition from the combined producer and actual CSV, JSON
and extraction bytes on a disposable disk store. Corrupt bytes produce
503 before streaming. This is a local filesystem rehearsal. No remote
bucket, scanner, manual writer or durable access is implied. The web
profile accepts only explicitly selected read storage. Without it,
authorized metadata is available and downloads are unavailable. A file
link requires the exact preparation revision, acquisition and independent
request key. Edition selectors preserve numeric indices. Inspect item
history, compare exact freezes or request a 15-minute recovery preview
before submitting a field restore. A stale preview cannot overwrite work.

In the 30 December candidate-only trial two builds of the full 0.7.1 wheel
from `50a610b8b6eb340312e484df9526554f59d63503` used the source timestamp
1798571867, setuptools 75.1.0, wheel 0.43.0 and the App canonical ZIP
function. SHA-256 was `4556ce3d60ef21d609187bb7069e2c153168d88c62872365f882cf5a23f84195`
for both. The installed module, origin, source and substituted-wheel checks
ran against a temporary candidate policy. The 0.6.0 delivery policy, lock
and CI configuration are unchanged. The trial does not qualify G7.

## Isolated editorial contract trial

That checkout accepted only 016. To reproduce the separate G1 and G3 experiment
with the same local tools, clear all libpq overrides and set
`EGI_CATALOGUE_CANDIDATE_018` to an independent checkout of
`e9e5caa7758ed937ba63fa34079809d4679e07b7`. Run
`python -B -m unittest -v checks.editorial_candidate`. This test builds
its own short-lived cluster with synthetic users. Never point a running App
or the shared adapter at this experimental target.

The test checks refusal by all six 016 profiles. A dedicated test reader requires
only `egi_catalogue / 018_editorial_safeguards / d047d404b86bc34dc0c9aaa15a6657201a48bea5`,
165 exact signatures and the two additional editor permissions (115 total).
It verifies an idempotent rename with revision checking, peer denial, trash and
restore. For the new report path it checks private preparation ownership,
contact exclusion, exact item acceptance, adoption, reopening and dismissal
without publication. Both tests passed on 30 December. Coordinated receipt,
upgrade, recovery and importer compatibility remain required before adoption.

## APP-06 exact timetables

The unified profile keeps the two configured roots in their declared order
(`roma_mobilita`, `trenitalia`). It reads the effective calendar in Europe/Rome.
A pending network wins only on a date it serves. The selected manifest must
match the copy in the immutable directory. An interrupted pointer rollback
makes that root unavailable. Full Map readiness probes active and pending
separately. The reader never backfills or falls back to another edition.
A missing SQL edition (`P0002`) is an outage. A complete edition with zero
matching rows is available. The historical profile remains the SQLite control.

Each App has at most two transport connections with a two-second queue wait.
Both halves of a full 500-trip request use the same verified edition. A failed
or interrupted read retires both connections. Every checkout repeats the
physical identity, baseline, grant and signature preflight. Prepared binary
calls run on idle read-only sessions. Realtime joins in this profile require
both feed and version on the snapshot. The current unbound producer snapshot
cannot establish that provenance across promotion. Scheduled departures
remain usable without this overlay.

Use the same isolated prerequisites as the combined handoff. Run
`python -B -m unittest -v tests.test_egi_baseline_transport` and
`node --experimental-vm-modules tests/test_transport_layer.cjs`. For timing,
use a **new private directory** for each run of
`python -B -m checks.timetable_measure --output <directory>` and retain stdout.
The harness generates both editions with the pinned producer on a private
cluster. It compares all results with the immutable SQLite files and saves
raw timings in milliseconds. It includes 120 observations per case,
alternating engine order, mixed seed 30122026, grouped orders, disjoint
forecasts, warm series, single and two-connection pipeline controls,
six callers, separate SQL diagnostics and loopback HTTP. The p95 is rank
114. Query timings exclude checkout. HTTP includes preflight and serialization.

D5 and D8 remain open. On the 016 synthetic cluster the mixed rail first
500 after stops gave p95 deltas of +23.67%, +22.25% and +10.98% over three
runs. For grouped rail the 32-trip warm-up after stops gave median deltas
of +20.31%, +23.31% and +13.52%. Faster runs do not cancel the repeatable
regressions. A complete production-scale rehearsal is outstanding.

### Documentary worksheet rehearsal

Use the verified full 0.7.2 wheel in an isolated environment alongside the
App dependencies. Keep the SQL handoff checkout at the
[coordinated SHA](coordinated-rehearsal.md) and the provider on 020. Use the same native tools and environment as the
[combined rehearsal](#integrated-candidate-and-private-evidence). Run from
the App repository root with no inherited libpq settings.

```sh
python -B -m unittest -v tests.test_document_rows tests.test_egi_baseline_preparation
python -B -m checks.unified_browser --samples
python -B -m checks.unified_demo --samples
```

The test operator registers a synthetic source, then a separate producer
acquires the three [reference files](../../tests/fixtures/worksheet/)
into private local file buckets before the server starts. Each original
is linked to an otherwise empty preparation. The web application receives
only the read profile. It never dispatches acquisition. Confirming a mapping
verifies the entire object and checks access again before committing the
recipe, edition, byte offsets, literal records, assertions and proposals
in one transaction. Duplicate attempts use stable request IDs. Read and
edit rights alone do not authorize an original download.

Supported input is bounded to 8 MiB, 3,000 rows and 200 columns, CSV or flat
JSON object arrays. Unsupported content remains a recoverable original.
Human confirmation pins each source value, location and organization.
A correction cannot claim an unrelated source column. The form handles
one Italian weekly range and manual location evidence. Reserved sites can
be excluded. A new position requires a new decision on the correct version.
Two activations and an independently adopted second catalogue exercise
the private/public boundary, binding stability, Map, Community and exports.
These trials do not certify new local uploads, external object storage,
all original readers, shared documents, paid geocoding or the entire
standalone workflow. See [the interactive procedure](setup.md).

### Reconcile two documentary offers

Run `python -B -m unittest -v tests.test_egi_baseline_reconciliation`
in the same optional-wheel environment. With the private sample catalogue,
adopt Roma-demo.csv first. Confirm Portico Blu in Elenco.json, save
its version and choose **Aggiungi pronte**. The preselected checkboxes
belong to the frozen version. Choose Portico Blu and Centro Blu in the two
additional comparison controls. Shared addresses never imply a union.

Choose **Unisci**, select a source per field and justify the decision.
The form sends the pinned versions for every supported value, including
binding and interval references. **Annulla confronto** cancels the private
proposal before adoption. Start again and choose **Tieni separate** to
distinguish the pair in this catalogue. A changed token requires reloading
the comparison. The same sources can have a different decision in a
second catalogue. Only an explicit publication changes the public view.

The native case checks rejected mismatched provenance, an obsolete token,
cancellation, distinction, field selection and both private snapshots.
The browser rehearsal also changes the Tuesday range, reviews the same
public URL before and after the second activation, then distinguishes the
offers without changing that public selection. Larger identity groups,
retained autonomous listings and dispositions after loss of support still
need their dedicated editor and further tests.

### Local layer check and interrupted rollback

With the three authorized [local layer roots](setup.md), run
`python -B -m checks.roma_layers`. The external fixture process prepares
synthetic ANNCSU ZIPs, verifies activation and identical replay, and loads
two synthetic feeds. App startup requires every layer and both SQL readers.
The check exercises a street and a suffix, seven local PMTiles checksums,
21 HTTP ranges and the mobile transition from lightweight to full, flat,
tilted and back via Community. No external storage credentials are used.
Only the cartography is real. This does not certify F8 on object storage,
the active Rome feeds, performance or live vehicle updates.

Run `python -B -m unittest -v tests.test_egi_baseline_cutover` on the same
isolated native toolchain. This partial APP-07 check records the three
source IDs, eight synthetic editions and four pointer selections before
and after rollback. It verifies a busy producer lock, then injects a single
I/O interruption on the pending rename in the disposable producer process.
Real rollback and recovery own the journal. The App reader must reject the
torn pair. A fresh App instance verifies both dates, both feeds, the forward
switch, immutable prior files and an unchanged withdrawal. This is a
same-provider trial. It does not change a real manifest or authorize
cross-database cutover, restoration of unreconciled writes, or retirement.
