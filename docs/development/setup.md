# Setup and runtime selection

Owner: App maintainers. Select the assigned checkout and approved resource scope
before installing dependencies, loading data or launching a server. This guide
provides setup instructions; the documentation assignment performs none of them.
Python support/runtime requirements live in `pyproject.toml` and the existing
runtime/dev lockfiles. Node/npm requirements and checks live in `package.json`
and its lockfile. A fresh clone lacks private datasets, environments and fixtures.

## Environment

When installation is within scope, create a dedicated environment and use the
existing locks; keep selected Python/build and Node versions compatible with the
manifests. Do not copy another component's virtual environment or replace tools to
make checks pass. The current app includes psycopg and other declared runtime
packages; earlier preview-only “no DB driver” statements are historical.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.lock.txt
.venv/bin/python -m pip install -r requirements-dev.lock.txt
```

Install locked development Node dependencies with `npm ci` only within the assigned
installation scope. These commands do not provide native PostgreSQL/PostGIS/Sqitch,
retained captures, map artifacts or a selected database. Report missing prerequisites.

## Choose the composition

| Composition | Source/configuration and authority |
| --- | --- |
| Ordinary retained preview | `app.backend.main:app`, default `EGI_DATA_MODE=preview`; source-evidence reader and retained preview runtime metadata, no canonical/public fallback |
| Ordinary canonical | `EGI_DATA_MODE=canonical`, selected PostgreSQL public reader configuration; only approved public projections, safe failures, no fallback to source preview |
| Local Community | Explicit `app.backend.api.community.local:build` factory; loopback operator/capabilities and separately selected optional providers; [local composition](../community/local-composition.md) |
| Synthetic owned preview | `checks.fixture_app:app` through the [preview controller](preview.md); no live DB/provider proof |

`app/backend/config.py` owns environment validation; `EGI_APP_CONFIG` selects the
validated territory profile. Canonical reader settings are owned by the directory
configuration, including `EGI_DATABASE_URL`; keep credentials outside docs/status
output. `EGI_LOCAL_LAYERS` and the selected transport/rail/cycle/map3d roots are
separate capabilities, not acquisition or publication grants.

Use a free assignment-owned loopback port and the selected existing environment.
For ordinary composition, after provisioning its approved reader prerequisites:

```sh
.venv/bin/python -m uvicorn app.backend.main:app --host 127.0.0.1 --port 55140 --no-access-log
```

55140 is an example, not a reservation or availability claim. Preserve existing
Roma, Community, saved-list and other sessions' targets. The selected origin must
match its profile/controller expectations. Inspect [inventory](inventory.md) and
[resource/preview ownership](preview.md) before operation; documentation never
adopts an existing PID, database, socket or runtime receipt.

## Data, checks and limits

Database schema/roles and importer loading belong to their provider repositories
and approved target scopes. The app does not bootstrap an arbitrary database on a
setup instruction's authority. Select exact revisions, inspect the provider contract,
retain backups/evidence and use an explicitly owned target before loading. Earlier
preview-loading and fixed demo commands remain [historical reference](../archive/app-readme-17998ff.md#repeat-the-source-load).

Use [checks](checks.md) and [Integration](integration.md) for current configured
verification. `EGI_APP_BASE_URL` selects the authentic retained pilot when required;
it is not an arbitrary canonical/Community demo URL. Existing source/data rights,
publication approval, physical-device/live-provider acceptance and deployment remain
separate. [Original setup](../archive/app-readme-17998ff.md#setup-and-start) preserves
older environment assumptions and receipts without making them current requirements.
