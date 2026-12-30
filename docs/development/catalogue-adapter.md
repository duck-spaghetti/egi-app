# Catalogue adapter rehearsal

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

On every fresh connection, before any operation, the adapter executes
`SELECT * FROM api.adapter_baseline()` in its own read-only transaction.
It requires exactly one row with three ordered PostgreSQL text columns.

| project | terminal_change | change_id |
| --- | --- | --- |
| egi_catalogue | 014_adapter_baseline | 6cb9cee01d76ee50eef7bd652f1a796a69cbf3b6 |

The change ID belongs to Sqitch. The separate Git pin selects the reviewed
provider source. An error, a changed result or a nested transaction prevents
the operation. End the preflight transaction before beginning work on the
same connection. Use a fresh connection per operation and coordinate any
migration while consumers are paused. Registry attestation alone cannot
verify arbitrary SQL body edits.

## Reproduce locally

Use the app Python environment and the exact database and plan checkouts
listed in the port record. Set `DB` and `PLAN` to those absolute directories.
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

For the authorized read-only check on shared 014 use the following
command. The directory retains its original name after the upgrade.
Expect exit 0 and six verified profiles. Stop if any profile fails.
Keep all setup, synthetic data and write tests on private clusters.

```sh
env -i HOME="$HOME" PATH="$PATH" PGSERVICEFILE="$HOME/.local/share/egi/adapter-dd367beb/services.conf" \
  python -B checks/catalogue_preflight.py --provider "$DB" --plan "$PLAN" --shared-read-only
```

## Results on 30 December 2026

[Preflight](../../checks/catalogue_preflight.py) matched all 124 ticket
signatures, defaults, result types and groups. The attestation is the sole
additional operation relative to 013. The app preflight at
`e2c1656c874a56dd057b5e0310a682b56e45da36` matched the exact tuple above
and all 151 signatures and effective grants per login on shared 014.
The app checked its six profiles only. The provider separately reported
twelve verified logins and a clean operator audit.

The provider's local `.local/adapter/README.md` and 014 receipt supersede
the earlier 013 notice. The pre-upgrade `42883` refusals remain historical
evidence. The shared run used `egi_adapter` at
`~/.local/share/egi/adapter-dd367beb/socket`, port 55438. Only attestation
and metadata were read. These checks do not establish human sessions,
resource grants, published data or recovery. Counts include attestation.

| Service | Shared 014 executable | Private 014 executable | Private SQL without registry |
| --- | ---: | ---: | --- |
| session_broker | 7 | 7 | 55000 |
| app_editor | 108 | 108 | 55000 |
| ai_worker | 6 | 6 | 55000 |
| intake | 3 | 3 | 55000 |
| map_reader | 18 | 18 | 55000 |
| transport_reader | 4 | 4 | 55000 |

The [native checks](../../checks/catalogue_adapter_native.py) passed 15
cases. The real Sqitch path ran deploy with verification and a separate
verify. A second installation retained all six logins across 013 → 014,
then rejected all six with `0A000` after a harmless additional Sqitch
change in the disposable archive. An empty schema target gave `3F000`.
The native SQL control rejected an unregistered member with `42501`.
Other refusals covered mixed groups, swapped grants with the same count,
wrong endpoint, missing privileges and nested preflight.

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
  independent storage service, its locking and the joint recovery drill
  remain integration requirements.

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
- [Reports](../../app/backend/api/community/catalogue_reports.py) supports
  a service name only. The same receipt replayed after closure, a changed
  payload failed with `40001` and a fresh submission while closed failed.
  Intake and an unrelated editor could not read the inbox. The authorized
  editor saw one private partial item. Map saw no published catalogue.
  The [visitor plan](catalogue-port.md#visitor-contributions) keeps
  drafts in the browser and rules out public AI. Generic reports, files
  and status by code await coordinated 015 support.

Quick passed 329 checks with 515 Python cases passed and 39 excluded by
profile. The explicit native run is separate. Remaining APP-01 work includes
human session expiry, the full staff and worker flows, HTTP wiring and
the IMP-03 recovery handoff.
The [ticket table](catalogue-port.md#execution-and-handoff-gates) keeps
all seven integration decisions open.
