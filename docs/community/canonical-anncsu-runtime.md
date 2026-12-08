# Persistent canonical ANNCSU runtime

The approved local rollout (EGI-224–230, 2026-12-06) keeps `egi_anncsu`
separate from the service database in the existing local PostgreSQL cluster.
The canonical origin remains http://127.0.0.1:4348/map?lang=it&vista=3d.
The independent prototype on port 64349 is preserved.

From the workspace root:

```sh
python3 .local/map-preview-db/resume.py start
python3 .local/map-preview-db/resume.py status
python3 .local/map-preview-db/resume.py restart
```

The runtime checkout is `.scratch/worktrees/egi_app-anncsu-canonical-integration`,
branch `ms/anncsu-canonical-integration`. Start reuses the owned web process or
starts it, and resumes only the recorded cluster if stopped. Restart restarts only
the owned web preview. Status never starts the cluster or web process. Success
requires both the service reader and ANNCSU reader to answer; unavailable readers
produce exit 2. Start/restart retry health probes within a 15-second window, with
up to 5 seconds for an in-flight request. No OS login service was installed.
Reopening never fetches code, migrates schemas, creates roles or reloads data.

`web-environment.json` in `.local/map-preview-db/` retains independent service and
catalogue connection settings; treat it as private. ANNCSU uses the dedicated
`egi_anncsu_reader_login` in `egi_catalog_reader`, read-only by default, with no
direct table access. The loader uses `egi_anncsu_writer_login` separately. Normal
application startup cannot provision either role. No service data was replaced.

## Retained catalogue and recovery

The active release is 2026-12-01: 16,216 streets and 516,536 accesses. Original
coordinates remain EPSG:6706; calculations use EPSG:7792 and the map receives a
separate EPSG:4326 projection. Labels use mapping `anncsu/2`, normalization
`italian/1`. A representative street point is indicative, not an entrance promise.

The workspace retains the following private operational evidence outside Git:

- `.local/anncsu-integration/retained-receipt.json`: active snapshot/build identity,
  raw and prepared hashes, package path, exact schema revision and cluster identity.
- `.local/anncsu-integration/egi_anncsu.dump`: custom-format database backup.
- `.local/anncsu-integration/checkpoint-before-rollout/`: previous service dump and
  runtime configuration, retained without overwriting the service database.
- `.local/anncsu-integration/restore-verification.json`: successful restoration to
  an owned disposable cluster, matching active identity, suggestions and projection,
  read-only access and direct-table denial; live data remained unchanged.
- `.local/anncsu-integration/stopped-status-verification.json`: status while the
  recorded cluster was stopped, proving observation did not restart it.
- `.local/anncsu-integration/live-verification.json` and
  `live-browser-verification.json`: both readers after a real cluster restart,
  unchanged non-temporal service payload and browser reference across 2D/3D.

Restoration and refresh are explicit operator actions, outside normal reopening.
For recovery, first verify backup, target cluster/database identity and the retained
receipt; restore to an isolated target and compare its identity and reader probes
before selecting it. Do not overwrite the service database. For an approved refresh,
prepare the retained source with the importer, verify its manifest/build identity,
load through the writer and validate the activation receipt before updating backups.
The importer supports deterministic no-op retries; failed builds do not replace the
active build. See the database and importer catalogue operator guides for commands.

The selected reference uses the product's existing one-use same-tab 2D/3D handoff;
it is not a permanent saved address. Typed suggestions are not persisted. Manual
reference and device geolocation remain available without an external geocoder.

## Verification

Database Complete: 5 checks; importer: 19 tests including full-Rome installed CLI;
app Complete: 204 checks; composed Integration: 205 checks, all passing without
failures, blocked checks or skips. The full-Rome installed benchmark and its limits
are recorded in [the performance report](address-catalogue-performance.md).
Independent Standards and Spec reviews have no unresolved blocking findings.
One nonblocking opportunity remains to share benchmark subprocess lifecycle helpers.
Delivery is local commits and this local rollout only; no push, PR or merge.

## Browser correction follow-up (EGI-231–236, 6 December 2026)

The retained profile now uses Piazza Venezia (longitude 12.4823, latitude 41.8955),
zoom 13 when there is no reference or selected service. The previous profile is
retained in workspace `.local/map-browser-corrections/profile-before.yaml`.
The reopening command and independent reader configurations are unchanged.
Location controls stay below the page header and above an on-screen keyboard;
suggestions occupy sheet space, with up to 5 choices and scrollable manual actions.
The grouping change is visual only: no service/place IDs or database rows changed.

Final follow-up evidence is retained under `.local/map-browser-corrections/`,
including Complete/Integration reports, owned restart/status, actual 470×663 browser
observations, public-service payload comparison and changed-path benchmarks.

## Card/preview follow-up (EGI-237–244)

The approved r0.2 follow-up is app-only, whole-set on the existing milestone branch,
with local commits, owned4348 restart and push/update of app PR7 authorized; no merge.
The catalogue and 594-service database are unchanged. Public app cards add
`organizers: [{id,name}]` from named, already-public service organization links with
role `organizer`; other/missing roles produce an empty array. Current retained
services have no published organization links, so the organizer cell is hidden.
No database/importer change or organizer backfill is part of this follow-up.
