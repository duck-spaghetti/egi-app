# Setup and runtime selection

Owner: App maintainers. Select the assigned checkout and approved resource scope
before installing dependencies, loading data or launching a server. Python
support and runtime requirements live in `pyproject.toml` and the lockfiles.
Node/npm requirements and checks live in `package.json` and its lockfile.
A fresh clone lacks private datasets, environments and fixtures.

## Environment

Use Poetry 2.5.4 outside the app environment. In a fresh checkout select a
supported Python (3.12 locally or 3.13 as in CI). Preserve any existing
environment. The main install needs no private wheel. Poetry can warn about
its absent optional path on a base checkout.

```sh
poetry check --lock
poetry install --only main --no-root
poetry run python checks/runtime_snapshot.py
```

Change requirements in `pyproject.toml`. Commit `poetry.lock` and regenerate
the pip compatibility snapshot with `poetry run python checks/runtime_snapshot.py --write`
from a clean main-only environment. Keep the development include for pip
consumers. The setuptools backend still builds the distribution and owns its
dynamic version. See [release identity](version.md).

To re-lock or install the private extra, first stage the verified full wheel
at the relative path in [the storage policy](../../.checks/storage-integration.json).
Build it with the pinned tools and source via
[the builder](../../checks/build_storage_wheel.py) in a separate build
environment. Install with `poetry install --only main --extras archive --no-root`.
Keep the importer process independent of the app.
Run the development web server from the checkout. An installed web server needs
a [prepared artifact](version.md) with its own `app/_release.json`. The worker
help check alone does not establish web startup outside the source tree.

For a development web rehearsal, export the clean committed tree into
private temporary storage and add the [development identity](version.md)
for its exact revision inside that export only. Build with the pinned
setuptools and wheel versions. Install into an independent main-only
environment. Run `python -I checks/installed_app.py "$VERSION"` with that
interpreter. In the native trial environment run
`python -B -m checks.installed_unified --python "$INSTALLED_PYTHON"`.
The harness starts the isolated interpreter outside the source checkout,
verifies package identity, signs in, creates a revision-zero sheet and
reads the same published selection from both views. The checkout needs
to remain at the exported revision. This command never publishes a package.

Install locked development Node dependencies with `npm ci` only within the assigned
installation scope. These commands do not provide native PostgreSQL/PostGIS/Sqitch,
retained captures, map artifacts or a selected database. Report missing prerequisites.

## Complete canonical Map

In a fresh checkout copy `.env.example` to an ignored `.env` only if absent.
Fill both explicit reader DSNs and point the five roots at provisioned layer and
3D releases. Use separate reader roles for the directory and ANNCSU. Process
variables override file entries. Choose an available loopback port.

```sh
EGI_MAP_REQUIRE_COMPLETE=1 poetry run python -m uvicorn app.backend.main:app \
  --env-file .env --host 127.0.0.1 --port 8000 --workers 1 \
  --no-proxy-headers --no-access-log
```

This launches the web app only. An explicit complete request requires canonical
mode and all inputs. Without that request, minimal and preview setups retain
optional layers. The file loads only with `--env-file`. Keep secrets outside
version control and use the existing YAML profile for territory policy.
See the [source variants](unified-app-foundations.md#configuration-contract).
The optional storage path requires the separate compatible wheel discussed
in the [storage decision](unified-app-foundations.md#storage-decision).

A complete launch checks the directory snapshot, a local ANNCSU suggestion,
each transport and cycleway network and all declared local assets before
serving traffic. Correct the named prerequisite and restart on failure.
A missing input never starts the importer. `/health` remains a directory
probe. Inspect the individual layers and `/map3d/active` for Map readiness.

### Serve the Rome PMTiles from storage

Use the [verified 0.7.2 archive extra](coordinated-rehearsal.md#build-and-verification)
in an isolated environment. Selecting storage without the compatible reader fails at startup.
For new private originals see the [operator rehearsal](coordinated-rehearsal.md#isolated-operator-rehearsal).

Copy the matching `active.json`, **original** `versions/<version>/manifest.json`
and all non-PMTiles assets into a new private root preserving their paths.
Obtain the trusted receipt separately from the release owner. Do not regenerate
the manifest from the active file. Configure the storage section of
[the template](../../.env.example) in the private environment file and select
`EGI_MAP3D_SOURCE=storage`. Supply the provider's owner-private read profile
outside the checkout. Restrict its prefix to `public/maps/roma/versions/<version>/`.
Keep legacy archive settings disabled. Set `EGI_PMTILES_CACHE_MIB=0` to bypass
the cache or choose a budget up to 128 MiB per process (default 16).

The app verifies the receipt, original bytes and active metadata, then requests
the first 127 bytes of each tile file. Every origin request carries the pinned
ETag. A failure during startup prevents readiness. A subsequent failed read
returns 503 without switching origins. To return to local files, launch a new
process with `EGI_MAP3D_SOURCE=local` and the complete matching local root.

## Unified Community rehearsal

Use the [pinned catalogue setup](catalogue-adapter.md#reproduce-locally)
with the isolated provider and plan checkouts, PostgreSQL, Sqitch and no
inherited libpq settings. From the repository root in that environment:

```sh
poetry run python -B -m checks.unified_demo --port 55149
```

Choose a private temporary password of at least 12 characters at the
terminal prompt. Open `http://127.0.0.1:55149/`, choose the language and
open EGI Community. Select **Accedi** and sign in as `debug` with that
password. Use **Nuova preparazione** to create a private sheet, edit an
organization and **Salva versione** to freeze a private selection.
**Esci** ends the server session. The library survives a new login.
Opening Community from the Map menu keeps the original tab open.
The selected language, catalogue UUID and applicable territory follow the
sign-in, sheet links and logout. Changing the catalogue drops the previous
territory. These selectors never grant access to the private desk.

Add `--example` for a completely private synthetic Roma catalogue. The
test operator outside the web app provisions its permissions. Sign in as
above. Open **Coda**, select Roma and use **Proponi un servizio**.
Review the proposal with **Verifica e correggi** using a synthetic online
service and a public test URL such as `https://example.invalid`. Save, then
**Accogli**. Open **Segnalazioni**, save its private version and choose
**Aggiungi pronte**. Inspect the selection and confirm adoption. Choose
**Prepara pubblicazione**, check the candidate, approve and publish it.
Reopen the wizard in a separate visitor window. The selection becomes
visible only on activation. Each step is a separate authorized operation.
This first form handles Italian online services. Physical sites, arbitrary
file imports and opening a standalone worksheet from a receipt still need
their respective parity checks.

Use `--samples` instead to prepare three synthetic originals with the
[separate producer and verified storage wheel](catalogue-adapter.md#documentary-worksheet-rehearsal).
It includes the private Roma example. After login, choose **Nuova preparazione**
and select [Roma-demo.csv](../../tests/fixtures/worksheet/Roma-demo.csv)
under **Riprendi da un file già acquisito**. Only a local fingerprint
is compared. Open the recognized sheet and choose **Continua importazione**
in **Originale**. Choose a scope when the file has recognizable groups in
**Ambito**, and optionally indicate how you want to organize the worksheet.
**Salta e vai al mapping** selects all rows. Review the sample, mapped fields
and selected row count. The horizontally scrollable grid shows the original
cell contents. Use a column’s eye button to browse its original cells in source
order. Accept the suggestions explicitly or select a source column and
add it to one or more EGI fields. When a field has multiple sources, the first
non-empty cell has priority. **Indirizzo** groups the address inputs and keeps
ambiguous values for review. **Contatti** retains the original contact text as
private working material. **Anteprima** shows the
proposed values and their supporting source excerpts before **Conferma e apri
il foglio** creates the private rows. Editing the associations makes the
previous sample stale.
The organization preference is recorded with the import. Each selected source
row produces one private worksheet row. In **Schede EGI**, **Descrizione**
follows **Prestazioni**. **Strumenti → Bacchetta magica** activates column
selection. Click a heading or use Enter to review original values and the
proposed EGI field. Escape or **Annulla bacchetta** cancels column selection.
The local rules format explicit addresses, recognize contact channels and
extract hours by course label where present. For ambiguous day dashes, review
the endpoints-only and inclusive-range interpretations. Assign a per-row
override or save the general choice with the preparation when applying the
proposals. A recognized contact retains the source note. Description
proposals strip recognised markup and page boilerplate while keeping
the source prose available in the original.
The proposed value sets the default comparison row height. Click the
source cell to expand it, then click elsewhere to collapse it.
Applying selected proposals creates a private working revision. The card
labels applied values as Wand-processed and the grid shows extracted
phone, email and website values as contact tags.

**Strumenti** also contains **Associa colonne**, the guide toggle and
**Intervista**. On a populated documentary worksheet, open the question
directly and use the question navigator to skip or revisit it. For the
shared offering, choose different offerings or select an
enabled offering from the local Map taxonomy. The interview previews the
count of cards that inherit it before saving the preparation rule.
**Gestisci prestazioni** on a card records individual
additions and exclusions or restores inheritance. These working choices
retain the imported offering text and the card review state.
To combine source columns after import, open **Associa colonne → Modifica
associazioni**. Link **URL sede** as an additional source of **Contatti**.
Text fields support additional sources and fallbacks. Review the sample
and count before saving. The change keeps manually edited values and review
states. Extra contact sources can supplement previously normalized contacts.
Use **Proponi livelli dei corsi** to inspect levels explicitly stated in
Prestazioni and Orari through the Wand, then select which proposals to save.
**Verifica prossima scheda** opens the next card still awaiting review.
**Strumenti → Individua informazioni** previews offerings for the chosen cards.
It starts with the current selection, or all visible cards if none are selected.
Use **Seleziona tutte** to include all cards in the current view. Review the
questions in descending order of the number of cards they
cover. Each proposal includes its original column and passage. The review
allows per-card decisions and an explicit, optional extension to cards with
no evidence. The final review shows the additions per card before saving.
An offering already listed or inherited appears as present and is not added
again. Per-card exclusions from the preparation rule are retained.
The worksheet toolbar can undo or redo recent changes made with the Wand,
Geocoder, and row deferral controls in that tab.
**Strumenti → Geocoder** opens the selection for a batch of up to 200 rows.
The local Rome catalogue provides civic candidates and the Map transport
reader supplies nearby stops and lines. **Lavori in coda**, beside **Operatore**, shows
progress and opens the results. Click a breakdown category to filter to its
matching rows. **Mostra tutti** clears the filter. An uncatalogued civic can
have an explicitly labelled representative street estimate, which requires
separate acceptance. The postcode is retained when the source or catalogue
actually supplies it. Nearby transport details can be expanded from the stop count.
Discarding a job clears its queue entry and stops remaining work. Accepted
worksheet evidence stays in the revision. An
abbreviated street with matching censused civics offers candidate addresses.
Selecting one previews its position and nearby transit before applying it.
Accepted results stay as private worksheet evidence and fill the detailed
location columns. The job list survives a browser reload and expires after an hour
or when the local web process restarts. Confirming an offering follows its
ordinary editorial path and leaves the private tool observations in its
working history.
Click the eye on each of the
first two rows to preview the card. **Tieni sul foglio** opens a movable compact
preview that follows the row you select. Drag its toolbar to move it, scroll
or choose **Mostra dettagli** to expand it, or drag the lower corner to resize
it. The floating preview controls also minimize the card to its buttons or
return it to the dialog. In the dialog, **Modifica scheda** makes the fields
editable in the same card. Use
**Anteprima** to return without saving, or supply a reason and confirm the
offer.
To correct Mensa Aurora use Via del Corso 22, Roma. Reopen its eye to
record and evaluate a synthetic manual position. Keep the remaining
two rows private. Use **Salva versione**, **Cataloghi**, select Roma and
**Aggiungi pronte** on the row for Roma-demo.csv. Continue as above.
Use **Riepilogo** for versions, history, sources and original download.
If the upload points to a preparation in **Cestino**, restore that
preparation to reopen its already archived original, or choose **Carica
comunque** to start a new preparation with the verified bytes. An empty
worksheet also offers **Carica CSV o JSON** directly. Both upload paths
open the import interview without an acquisition identifier.
With provider 021, **Elimina definitivamente** removes one trashed
preparation from the library after explicit confirmation. The archive and
other preparations keep their original acquisitions.

To run the disposable `checks.unified_browser --repeat-upload` and
`--reviewer` scenarios against 021, set `EGI_PREPARATION_PURGE_PROVIDER`
to a Database repository containing the pinned
`04bce7f976c665d36d7402d5137b264b24c4c54a` commit. The generic fixture
starts on the pinned 020 provider before applying the 021 migration
from that commit. Use the existing catalogue and storage fixture settings for the
rest of the environment.
This path recognizes previously acquired files. A new arbitrary file
is never sent to an importer from the web process.

For the explicitly selected local map, supply the existing, authorized
`EGI_MAP3D_ROOT`, `EGI_OSM_RAIL_ROOT` and `EGI_CYCLEWAYS_ROOT` directories
and add `--layers` to the demo command. This requires the separate combined
producer fixture as well. The trial reads the map files in place. The
test operator prepares a synthetic ANNCSU package and two synthetic
schedules before starting the web server. The published services,
addresses and departure times are only for testing. Open the map menu
and select **Torna alla mappa completa** to switch from the lightweight
renderer. Use the 2D and 3D controls to change perspective.

This command owns one disposable synthetic catalogue. It never uses the
shared adapter. Stopping it removes the trial database. Use no personal
or production data. To verify a full web process restart against the same
database, use `poetry run python -B -m checks.unified_browser` with the
configured Node and Chromium toolchain. HTTP checks are available via
`poetry run python -B -m unittest -v checks.unified_native`. The rehearsal
does not provision a permanent user or a production storage path.

For an already provisioned, separately authorized working installation use
`app.backend.main:app` with `EGI_COMMUNITY_MODE=public` or `full` and
`EGI_DATA_MODE=canonical`. Follow [.env.example](../../.env.example).
Provide only the named libpq services and independent database, socket and
port. Remove all legacy DSNs and fixture overrides. Full mode requires a
private signing secret of at least 32 characters. Browser cookies are
Secure by default. Local HTTP requires explicit opt-out on loopback.
Startup verifies the selected service profiles and public list. An empty
list is valid. Incompatible providers or credentials fail startup.
The complete Map still requires the layer roots and active address data.

## Choose the composition

| Composition | Source/configuration and authority |
| --- | --- |
| Unified catalogue | `app.backend.main:app`, canonical and explicitly `public` or `full`, six named services for full mode. See the [rehearsal](#unified-community-rehearsal). |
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
poetry run python -m uvicorn app.backend.main:app --host 127.0.0.1 --port 55140 --no-access-log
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
