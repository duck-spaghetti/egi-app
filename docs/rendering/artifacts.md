# Versioned map and transport artifact consumer

Owner: App rendering. Importer owns acquisition/build, source geometry, dataset
metadata, licensing/provenance and versioned artifact formats. App consumes the
selected artifacts; it does not regenerate them on load or install data by a guide.

## Map3d activation and mode

`EGI_MAP3D_ROOT` selects the local runtime root. App reads its active metadata and
serves only files listed by the selected version under `/map3d/<version>/<path>`,
including Range reads for PMTiles and immutable version caching. Missing or invalid
active data disables optional 3D while preserving ordinary service browsing.
`?vista=3d` / `?vista=2d` selects the engine; transient search/filter/reference state
crosses the switch in session storage, without adding coordinates/query to URLs.
WebGL2 and matching artifact availability remain explicit prerequisites.

Read [buildings](buildings.md), [streets](streets.md) and [bridges](bridges.md) for
current geometry/style behavior. Different datasets must provide their own retained
coverage extent; Rome's world-bounds archive header is not its true extract extent.
[Map sheets](../map/sheets.md#retained-map-navigation-boundary--2026-12-03) retains
camera constraints and EGI-222's still-separate out-of-coverage policy.

## Transport and geographic layers

The existing transport/rail/OSM-rail/cycle runtime roots have their own active
versions and source attribution. Scheduled, realtime and explicitly untimed rows
stay distinguishable; stale realtime falls back to scheduled evidence. Destination
nearby-service associations and a visitor's explicit origin/departure lookup are
separate. Local trial IDs must never be sent to a retained/public place reader.
When a local composition lacks that per-site provider it explains unavailability;
independent transport map layers may remain available.

[Discovery](../map/discovery.md) owns current routes, privacy, selected-origin and
mode/threshold behavior. The [historical transport description](../archive/app-readme-17998ff.md#nearby-transit-vicino-a)
keeps previous source-specific examples and evidence; it does not override later
no-destination-countdown, vendored-assets or regional-rail amendments. Runtime
refresh/acquisition and live-provider calls need their own scope.

Importer documentary owner: `duck-spaghetti/egi-importer`, accepted local revision
`e7508bbd5632050a75aa4013487484cb81c5c2d7`; inspect its map3d/transport/cycleway contracts
and the selected dataset manifest for actual compatibility, not this adoption SHA
as an assumed runtime pin. Preserve original receipts and active versions.

### Continuous bridge rendering

A dataset containing `bridge-plan.pmtiles` and `bridge-mesh/index.json.gz` enables
continuous bridge decks and parapets in 3D. Legacy-only datasets retain their
native rendering. The map owns one dedicated custom layer; it shares MapLibre's
matrix/depth/render loop and does not change the transport renderer interface.

The page pins the index checksum and dataset version. The loader bounds decoded
responses, checks hashes/schema/frame/provenance and admits the entire visible
set only after GPU upload. It retains at most eight complete spatial chunks and
8MiB of bridge-owned buffers. Initial pending loads show complete planar footprints; existing native fallback
remains visible during a retry until every mesh upload is ready (user decision,
2026-11-27). Normal operation uses the lightweight plan archive;
the stepped archive is installed lazily for complete native fallback on failure
or budget exceedance. Viewport changes cancel obsolete work; context restoration
reattaches/reuploads automatically. Same-version failures can be retried; a detected
active-version change uses the existing page handoff/reload to preserve filters
and selection rather than mixing revisions. No periodic metadata polling is added.

Bridge heights preserve the importer's inferred ramp model and source centerlines.
Native labels keep their approximate camera-dependent lift; exact deck-following
3D text and physical-phone acceptance remain deferred.
