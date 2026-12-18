> Owner: App rendering; importer owns generated artifact contracts. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Map style — rounded buildings

User authorization: tickets EGI-205/206/207, whole-set local implementation,
current colours preserved, no commits or publication. The approved [Map style
r0.2](https://linear.app/aquaradja/document/map-style-road-markings-rounded-buildings-and-place-dots-specification-a43ba4f78714)
requires checking adjacent volumes and using fused outlines when native per-part
rounding creates notches. After clarification that map3d is the map-data builder,
the user explicitly approved continuing the retained importer base.

## Local state and ownership

App branch `ms/map-style-buildings`, base
`ca252dc020bdf4bf04a7d6558ee7a66c349359b2`, worktree
`.scratch/worktrees/egi_app-map-style-buildings`. The already reviewed marker
changes were copied byte-for-byte from `egi_app-map-style`; baseline hashes are
in `.local/building-rounding/baseline.json`. Existing work is retained.
Importer branch `ms/map-style-buildings`, base
`76ba62415e2adc04f1ddcbef4288d685ad9bbdaf`, separate worktree
`.scratch/worktrees/egi-importer-map-style-buildings`.

Preview4344 selects only the new local root
`project_egi/.local/map-style-rounded-buildings`. Existing preview4343 remains the
marker/sharp-building baseline; preview4342, existing data roots, retained captures,
installed jobs and the canonical database are preserved. No new dependency or live
acquisition was used. All 26 capture identities are pinned to the original dataset.

## Final geometry approach

The provider fuses a building's source parts and splits disconnected components.
In EPSG3004 it applies closing then opening with radius1.5m, four arc segments per
quadrant and5cm simplification. Original interior boundaries partition the rounded
outline; added concave material has one adjacent owner, greatest height then source
order. Public tile fields h/class/hb/cb, classification and height correction are
unchanged. Landmark-covered parts, including mixed aggregate classes, retain their
source profiles. Landmark models are unchanged.

Courtyards, disconnected buildings and narrow components have fallback guards.
A Hausdorff limit of1.5m also preserves long thin wings that an area-percentage guard
alone misses. Coverage, ownership, new foreign-building contact and output validity
are checked; rejected buildings keep source geometry at both levels of detail.
Tiny numerical additions below0.01m² are omitted from detailed parts. The provider
fails rather than dropping source identities or exporting invalid parts/blocks.
See importer `docs/map3d/format.md` and `docs/map3d/rounded-buildings.md` for details.

The app does not apply renderer corner rounding to these precomputed tiles: doing
so would recreate the internal notches. CTRN attribution declares modified
geometry. Colour, opacity, height/base expressions, sources, filters and zoom
transitions retain the inherited style.

## Experiments retained as evidence

The vendored MapLibre6.19.0 supports the native constant layout radius. Native1.5m
screenshots in Termini/Ostiense/Trastevere/Colosseum exposed indentations where
separately rounded volumes meet. That experiment was rejected as final behavior.

A user-proposed uniform expansion of25/50/75cm reduced the symptom but enlarged
outer contours, courtyards and gaps; it was not adopted. The inverse prototype
instead rounded the joined contour and produced a continuous straight facade.
Synthetic checks covered shared edges, inward L corners, an open courtyard and a
1m gap. Tile-fragment prototypes were exploratory: they lacked source building IDs
and included clipped geometries; final production uses retained grouped sources.

The135-part headless SwiftShader prototype measured25.60fps sharp versus23.88fps
inverse (-6.7%), with source vertices1220→5258 and GeoJSON gzip7378→24544bytes.
These are historical subset results, not final tiled/device measurements. Detailed
artifacts stay under `.local/building-rounding/{inflation,inverse}/`.

## Verification and review

The app Complete profile passed after final renderer removal (34.169s), including
Python, JavaScript, syntax, ESLint, browser, offline and PDF stages. Initial sandbox
attempts could not bind localhost or inspect processes; the authorized host run
passed. Tests assert no second renderer radius and the modification attribution.

Independent Spec review caught a vanished20×1m wing on a20×20m body; the Hausdorff
guard and exact regression resolve it. Standards review caught a duplicated block
area threshold; provider and counts now share one constant. Mixed landmark-class
and deterministic ownership/export regressions are included. Current final
artifact/browser observations are recorded below when available.

Physical target-phone FPS and total JS/worker/GPU memory remain unverified. A
software-rendered desktop result cannot establish the specified30fps/150MB phone
budget. This remains an open acceptance criterion; local implementation and visual
review must not be reported as full device-budget acceptance.

## Final local result

Dataset `20261130T223619Z` validated from all26 pinned inputs in193.512s. All261,301
retained parts remain; source counts, height statistics and class counts match the
parent. Guarded shapes intentionally retain source contours:25,823 components and
9,940 whole building groups (overlapping counts). Original roots are unchanged.
Buildings PMTiles grow21,871,554→27,226,256bytes (+24.5%); complete dataset
69,211,542→74,581,230bytes (+7.8%). Fourteen inherited asset files are byte-identical;
all928 bridge geometry/profile records are unchanged, with only bounds/version
packaging metadata regenerated by the existing builder.

Final paired screenshots cover Ostiense, Termini, Trastevere and the Colosseum.
The real style JSON is identical after normalizing only the CTRN modification
attribution, proving current colour/height/filter/zoom expressions unchanged.
No observed page or renderer errors. Final screenshots/observations are in
`.local/building-rounding/final/`.

On the full tiled data, paired ABBA headless1280×900 movements at z15–17 observe
median render-event14.34fps sharp versus13.87fps rounded (-3.3%). Frame-time p95 is
131.3ms versus148.3ms; main-thread JS heap after GC17.50MB versus17.45MB. This is
SwiftShader software rendering, excludes workers/GPU and uses the isolated shared
style without live transit/custom bridge rendering. It is not a30fps phone-budget
pass and the small run cannot establish a general percentage. The prior run on the
same final inputs observed14.37/14.21fps, illustrating run variance. Final log:
`.local/building-rounding/final/inspection-performance.json`.

A separate real-page smoke check loads the complete app (including custom layers)
with594 services and no observed page/HTTP errors. The full importer suite passes
with its selected writer for the byte-exact SQLite fixture:422 discovered in total,
294passed,128expected integration/resource skips. Details stay in the importer
execution guide. Tickets205/206/207 are In Review, awaiting user visual acceptance
and the explicitly outstanding target-phone verification. No commit/publication.
