# Catalogue 020 and private originals

This is the current operating guide for the coordinated local rehearsal.
It supersedes the older database and distribution selections in the design
notes. Shared installations, publisher jobs, releases and live credentials
are outside this procedure.

## Exact inputs

| Input | Required identity |
| --- | --- |
| Catalogue DB | `2ff96666f5d74ad798aed4b21a3635f44745f790` |
| Only accepted response | `egi_catalogue / 020_retained_decisions / 4d472cb80eb825efc35ae5030dea3bd6b4de8e5c` |
| API | 165 functions. Effective counts for broker, editor, public, intake, AI and timetable profiles are 7, 115, 18, 6, 6 and 4. |
| Contract plan | `487bdb618aa05b651d76ff75d4df5132767ae72a`, including both consumer ticket files |
| Producer | `073b11e30b3928811a80234ad9bf5c7020c004db`, tree `805af691334bba3a0ee2e85b708c17463fcbd12e` |
| Optional archive extra | `egi-importer[storage,sync]==0.7.2`, full distribution |
| Wheel SHA-256 | `20fe561f69e75b1c347ed9f8cb706601c9bf0c10e3cf0097cc69119e5bcb57bc` |

The [provider adapter](../../app/backend/db/catalogue.py) checks the fresh
session, exact physical destination, all signatures and effective grants on
each connection. [Source preflight](../../checks/catalogue_preflight.py)
reads pinned commit objects, including on detached or advanced branches.
The [handoff](../../checks/catalogue_handoff.py) extracts the selected Git
tree into the disposable fixture. The web application receives no checkout
or producer command. Only the operator uses the producer's write interfaces.
See the provider's `docs/contracts/`, `docs/roles.md`, the producer's
`docs/contracts/` and the [App trust boundary](catalogue-adapter.md#trust-boundary).

## Build and verification

Point `EGI_STORAGE_IMPORTER_SOURCE` and `EGI_CATALOGUE_IMPORTER` at a clean
checkout of that producer. Use `EGI_CATALOGUE_PROVIDER` for the catalogue
and `EGI_CATALOGUE_PLAN` for the contract plan. The legacy integrated
schema and retained-preview fixture inputs selected by
[Integration](integration.md) are separate dependencies. Its archive stage
and CI use the same [delivery pin](../../.checks/storage-integration.json)
as Poetry. The source must first be retrievable by the private CI token.
An unpublished local commit cannot pass remote checkout. Never relax the
pin to a moving ref or substitute the preview fixture source.

Use Python 3.12 with setuptools 75.1.0 and wheel 0.43.0 for the two builds.
Use an empty scratch output for the second build. Run from the App root.

```sh
python checks/build_storage_wheel.py
python checks/build_storage_wheel.py --destination "$SECOND_BUILD"
cmp .local/artifacts/egi_importer-0.7.2-py3-none-any.whl "$SECOND_BUILD/egi_importer-0.7.2-py3-none-any.whl"
poetry check --lock
poetry install --only main --no-root
poetry install --only main --extras archive --no-root
poetry run python -I checks/storage_install.py
poetry run python -B checks/catalogue_preflight.py --provider "$EGI_CATALOGUE_PROVIDER" --plan "$EGI_CATALOGUE_PLAN"
```

[Installation verification](../../checks/storage_install.py) checks the
installed origin and every packaged Python file. Keep the archived wheel
under the pinned path, or select those exact bytes with
`EGI_STORAGE_IMPORTER_WHEEL`. The base install works without the extra.
Integration also compares the installed package against the reviewed source.

## Isolated operator rehearsal

Use the [native prerequisites](catalogue-adapter.md#reproduce-locally),
the full extra and a local Restic executable in `EGI_ARCHIVE_RESTIC`.
Start without libpq settings. No existing database or object store is used.
The [supervisor](../../checks/originals_fixture.py) provisions a unique
synthetic source, private buckets, an encrypted registry and two service
files. The web process gets the six application profiles and the absolute
owner-private Unix socket `EGI_EDITORIAL_OPERATOR`. The separate
[operator](../../app/operator/__main__.py) receives only `app_editor`,
`evidence_writer` and `evidence_backup` in its service file. A missing
socket keeps local uploads unavailable. Never supply the operator profiles
to the web process. The local rehearsal uses one OS account. Service
isolation under separate OS identities and off-host backups require their
own deployment qualification.

```sh
poetry run python -B -m checks.unified_demo --uploads --example
```

Open <http://127.0.0.1:55149/>, choose a language, enter Community and
sign in as `debug` with the temporary password entered at startup. Choose
**Nuova preparazione** and a [synthetic file](../../tests/fixtures/worksheet/).
The initial comparison checks for a known original. **Carica e apri il foglio**
explicitly authorizes the transfer of new bytes. Use synthetic data only.
Rename the sheet, map columns and check the draft and published versions
separately. For seeded original matching use `--samples` in a separate run.
Stopping the supervisor discards this rehearsal. The browser check below
restarts both services while retaining the same owned database and stores.

The [operator protocol](../../app/editorial_transfer.py) binds an actor,
request ID, source, digest and worksheet. Reserve and capture use stable operation
IDs. Only capture issues a short-lived single-use ticket. Immutable copies, the SQL receipt and the
private worksheet link must all reconcile. On an interrupted response retry
the same request and bytes. A different payload must be refused. Download
checks current access and the original digest again. A revoked user loses
access. A duplicate rights replacement is rejected before fencing.

For a stale socket, stop the supervisor and confirm ownership and absence
of a live listener before any operator cleanup. Preserve the journal and
both stores. On an unknown primary, restarted postmaster, pending registry,
incomplete restore or failed integrity check, keep access closed. Reconcile
against the external registry and recorded losses with an authorized
operator. Never initialize over an existing anchor or clear a fence by hand.
Rehearse release with `checks.catalogue_handoff` on an isolated copy first.

A visitor's new proposal goes through **Crea preparazione** before review.
The editor corrects the working offer linked to the exact report and can
reopen it from the queue. A direct decision remains available for an
unlinked manual proposal by its own staff author. A reopened direct acceptance
cannot acquire a sheet retroactively. A different moderator must return it to
its author for correction. Rename uses
`api.preparation_rename`. The queue uses `api.report_prepare`.
Visitor files remain disabled pending qualified scanning and quarantine.

## Timetables and recovery

The coordinated producer streams schedules from GTFS and NeTEx to SQL.
The web reader verifies the exact feed, SQL endpoint, storage binding, network
digest and version. A version 2 storage manifest carries the reconstruction
recipe and SQL counts. Version 1 remains readable for historical recovery.
A failed binding invalidates the affected feed and its vehicle and stop
indexes. Do not mix generations. SQLite remains the independent test oracle
and a historical rollback asset. No installed poller is changed here.

```sh
poetry run python -B -m unittest -v checks.originals_native checks.editorial_workspaces checks.storage_editions tests.test_egi_baseline_identity_ai tests.test_egi_baseline_cutover
poetry run python -B -m checks.unified_browser --uploads
poetry run python -B -m checks.unified_browser --reports
poetry run python -B -m checks.timetable_measure --output "$NEW_OUTPUT"
```

For the independent historical regression use an isolated checkout of App
`e38228fe75514d2e9a4383b4685dcd8a5b37ab30` with its original lock and
0.6.0 distribution from `4dcf8e64dd26e5d6f1fa34318e3b72c7657757e1`.
Use DB `916132c494006059f679ee4766a9393dad32ac12` and an importer checkout
containing `a033260c9a575f8b33c86f505e694bac4d92c27e` and
`f3fc3d022619a580d4d52f55709f59ab212d86e7`. In that checkout run
`python -B -m unittest checks.catalogue_handoff.HandoffTests tests.test_egi_baseline_identity_ai.CombinedHandoff tests.test_egi_baseline_cutover`.
Maintain the original data, credentials, both pointer pairs and cache
generation as a coherent set. Refuse mixed or partial states. This
historical rehearsal does not authorize an operational switch.
