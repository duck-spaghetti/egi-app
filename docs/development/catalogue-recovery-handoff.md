# Recovery attestation · evidence for the database team

30 December 2026 · IMP-03 → APP-01 · [Port record](catalogue-port.md) · [App checks](catalogue-adapter.md)

**Historical 014 reproduction.** The provider fixed operator attestation in
015 and the active 016 pin supersedes the request and instructions below.
See the [current 016 rehearsal](catalogue-adapter.md#isolated-handoff) and
[provider and importer revisions](catalogue-port.md#revision-and-ownership-record).
Never use the historical pin to connect to the upgraded endpoint.

**Original decision request.** Define how the registered backup operator can
verify the exact Sqitch chain in a fresh read-only transaction while a
restore is closed. Keep ordinary consumers denied. The app reproduced
the importer's `42501` on 014 and located the first failing SQL statement.
The failure precedes `restore_open`. IMP-03 recovery and APP-01 integration
remain open.

## Inputs checked

| Repository and branch | Revision | Evidence |
| --- | --- | --- |
| egi_database · ms/database-modules | `44b01d91d94f27ec939429587a4f05fce28900f0` | Provider SQL and contracts for 014 |
| egi_database · ms/database-inventory-spec | `487bdb618aa05b651d76ff75d4df5132767ae72a` | `docs/specs/importer-tickets.md` IMP-01/03 and `app-tickets.md` APP-01 |
| egi_app · ms/database-baseline | `e2c1656c874a56dd057b5e0310a682b56e45da36` | [Connection guard](../../app/backend/db/catalogue.py), [preflight](../../checks/catalogue_preflight.py) and [fixture](../../checks/catalogue_fixture.py) |
| egi_app · ms/database-baseline | `1ba94f93d735bfff7214dd690c0b5dbba6883d0c` | Shared receipt and source used for the additional private reproduction |
| egi-importer · ms/database-baseline | `1a8875bcbfd72792a01eef36885d401edcbca081` | `sync/baseline.py`, `sync/baseline_backup.py` and native tests |
| egi-importer · ms/database-baseline | `712a272339a19ecc9644d63e0ee7c08d571f455f` | Only `docs/app-01-handoff.md` and `docs/baseline-adapter.md` changed since the code revision |

Both consumers require exactly one row from `api.adapter_baseline()`,
with ordered text columns on 014.

| project | terminal_change | change_id |
| --- | --- | --- |
| egi_catalogue | 014_adapter_baseline | 6cb9cee01d76ee50eef7bd652f1a796a69cbf3b6 |

## Observations by source

- **App, shared read-only.** On the open `egi_adapter`, all six services
  passed again. The 124 ticket signatures and the attestation match the
  provider dictionary. The app checked all 151 API signatures and effective
  permissions per login. See the [app results](catalogue-adapter.md).
- **Importer, reported at 712a272.** The CLI passed read-only checks on
  `importer`, `evidence_writer`, `reference_writer` and `transport_loader`.
  The provider separately reported all 12 logins and zero audit anomalies
  in its local adapter README. The app used only its own six shared services.
- **App, isolated.** The previous 15 native tests passed on disposable
  PostgreSQL 18 targets, including revocation, interrupted registry
  publication, recovery of the pending receipt and separate acknowledgement.
  The additional probe below isolates the SQL guard. It used no dump,
  live storage, user data or external operator credentials.
- **Importer, isolated.** The handoff reports registration replay,
  original and extraction receipts, CSV/JSON selections, loss of access,
  suppression, verified Restic copies and rejection of a missing copy.
  In `tests/test_egi_baseline_archive.py:211–249`,
  `AdapterArchiveTests.test_backup_copies_and_closed_restore_attestation`
  restores a synthetic dump into a second database. The backup login
  attests before closure. After commit, the test expects insufficient
  privilege for both a fresh backup login and the importer. It stops
  before reopening. The app inspected the committed test and handoff,
  without launching the importer or rerunning its suite.

## Minimal reproduction on the pinned provider

**Disposable target only.** Closing a restore revokes sessions and invitations
and cancels outstanding jobs. Never run this sequence on the shared instance.

The app used `checks.catalogue_fixture.trial()` with a real Sqitch deploy
and verify on its own socket. A separate fixture process used only
`service=evidence_backup`, with synthetic login `dev_evidence_backup`
registered to the single inherited group `egi_evidence_backup`. For each
step check the target and identity, then run this on a fresh connection.

```sql
BEGIN READ ONLY;
SELECT * FROM api.adapter_baseline();
COMMIT;
```

For steps 1–3 require the exact result above, then run the indicated
statement in its own transaction on that same connection and commit.
Bind the returned values internally. Keep the registry and digest private.

| Step | SQL and input | Actual on 014 |
| --- | --- | --- |
| 1 | `SELECT api.backup_begin(clock_timestamp() + interval '1 day')` | New synthetic backup UUID |
| 2 | `SELECT api.registry_export()` | No pending nonce. Retain the returned digest |
| 3 | `SELECT api.restore_close(:backup, :nonce, :digest, clock_timestamp() + interval '20 minutes')` | Fresh UUID nonce, backup and digest from steps 1–2. Commit succeeds |
| 4 | Reconnect as the same backup login. Run the read-only preflight alone | `42501` on `api.adapter_baseline()`. Roll back and stop |

The database, login identities, direct group and effective EXECUTE checks
for attestation, closure and reopening were unchanged. The server returned
this diagnostic on step 4.

```text
SQLSTATE 42501 permission_denied
SQL statement "SELECT access.authorize(access.member(profile))"
PL/pgSQL function api.adapter_baseline() line 22 at PERFORM
```

The same private cluster passed all six app preflights before closure.
After closure, `session_broker`, `app_editor`, `ai_worker`, `intake`,
`map_reader` and `transport_reader` each returned `42501` as required.
The fixture released the cluster without attempting `restore_open`.

## Why the existing checks give different results

1. In `sql/operations/adapter_baseline.sql:24–27`, `access.member` is
   checked first. In `sql/access/principals.sql:18–24` it rejects a
   closed gate, including for the backup login. The later `access.machine`
   check at lines 38–48 of that file would independently reject closure.
   Changing only the second check would leave the observed failure intact.
2. `sql/operations/restore.sql:1–11,37–47` uses `sources.recovery_actor()`
   and requires a different transaction from closure. That helper calls
   `access.require_write()` in `sql/platform/guards.sql:38–42`, which
   requires writable READ COMMITTED. It cannot serve unchanged as the
   read-only check.
3. The provider's `tests/clients/recovery.py:106–146` exercises direct
   recovery SQL without the intermediate adapter attestation. The importer
   requires preflight in `sync/baseline.py:47–76`, as specified in
   `docs/contracts/access.md`. The app uses the same transaction boundary.
   The provider's direct recovery test and the consumer refusal can both pass.

## Requested database handoff

- Specify a supported read-only recovery check for the enabled, registered
  backup login with matching role name, OID and sole direct inherited group.
  Require the exact ordered Sqitch chain. Preserve ordinary login denials,
  recovery ownership, expiry, nonce and copy validation. No new app privilege,
  cached attestation, role switching or direct registry access.
- On a disposable restored target verify the sequence through separate
  commits for closure and reopening, including a fresh preflight on the
  reopening connection. Show denial of ordinary, mixed, unbound, disabled
  and recreated identities. Retain rejection of missing or divergent
  registries. Cover stale or pending heads, expired leases, missing and
  corrupt copies, late failure and continued closure. Verify revocations,
  suppressions, quarantine, independent publication and acknowledgement,
  followed by a second restore.
- Return the provider Git SHA, exact Sqitch tuple, grant differences,
  tested commands and outcomes, including how to handle existing 014
  snapshots. Keep the shared instance at 014 pending coordination with
  both consumers. The 015 visitor work has a separate scope.
- The importer must then replace its expected backup refusal with the
  supported positive recovery path and report the new IMP-03 evidence.
  The app must recheck the agreed pin, exercise the joint handoff and
  complete APP-01 acceptance. No cutover is implied by these results.
