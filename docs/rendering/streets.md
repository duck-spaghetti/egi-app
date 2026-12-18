> Owner: App rendering; importer owns generated artifact contracts. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Daytime map style — local execution

The user approved implementation on2026-12-01 after confirming the daytime visual
reference. EGI-208–213 run whole-set locally, with no commits/push/PR/merge or
publication. Preserve previous marker/building work and previews. This set adopts
soft daytime shading, grey carriageways inside broader white rounded sidewalk
surfaces, white map-plane street names, source-derived paint and reddish cycling
infrastructure. Building palette/geometry, landmarks and canonical DB remain intact.

Specification: https://linear.app/aquaradja/document/map-style-daytime-streets-rounded-sidewalks-and-refined-markers-r03-7ee0c7c31957

## Work and ownership

Separate app/importer worktrees `egi_app-map-style-roads` and
`egi-importer-map-style-roads`, branch `ms/map-style-road-detail`. App baseca252dc,
importer base76ba624, plus the previously reviewed uncommitted marker/building state
copied byte-for-byte. Successful fetch preserves the explicitly selected local
bases; remote development lacks that integrated work. Inherited hashes and fetched
heads are retained in `.local/road-style/inherited.json`; no commit was made.
Existing4343/4344/4345 previews and roots are preserved. New preview4346 selects only
the task root `project_egi/.local/map-style-daytime` using the existing read-only
service connection and disabled workers. No installed job changes.

EGI-208 owns shared marker appearance: collapsed20px, expanded44px regardless of
text height, growing concentric glass surround and independent44px target. Names
and headings follow a single category colour with contour; multicolour stays
neutral, without a central glyph. Counts, category sectors, status colours,
keyboard/RTL/filter/sibling behavior stay intact.

EGI-209 fixes a reproduced native-step flash: after an error and successful mesh
recovery, subsequent ordinary uploads incorrectly enabled native stepped layers.
`fallbackActive` distinguishes real error recovery from normal loading. Regression
failed with visible rather than none before the fix and now passes. True error/
budget fallback remains bounded and unchanged; the user's unidentified specific
bridge cannot be claimed fixed solely from this reproduction.

EGI-210 provides versioned `road-details.pmtiles`; EGI-211/212 adopt it only when
listed in the active manifest. Existing datasets remain usable without requesting
missing files. Detailed street surfaces replace fallback strokes from z16. Surface
widths and typography share source w in metres; explicit measured OSM widths take priority via source identity; where absent, widths are
explicit cartographic estimates, not measured sidewalk boundaries.

EGI-213 softens illumination versus the rejected harsh prototype, retains base
building colours and enables restrained vertical shading. No dark mode, ground
shadow renderer, new model/dependency or footprint adjustment is introduced.

## Geometry/data behavior

Metric buffering creates asphalt and broader white sidewalk masks. Only verified
shared-vertex incident-road unions receive1.5m concave-junction closing, bounded
inside local disks; patches touching non-incident roads are rejected. A global
closing would erase narrow medians and is not used. Verified islands are subtracted
from asphalt. Real-GDAL fixtures preserve a1m parallel gap and an actual island.
The apparent sidewalk edges are styled estimates from centre lines; they do not
claim surveyed pavement outlines.

An optional source contains sidewalk/asphalt/edges/roads/paint/stop-labels/islands/
cycles. Ground controls exclude bridges/tunnels. Zebra bars require explicit paint
tags and a unique connected road. STOP text/line requires source direction or
unambiguous one-way approach; unknown direction and ambiguous connections are
counted and omitted. Arrows are only yes/-1; reversible/alternating excluded.
Point-only islands are not turned into invented footprints.

Cycling reuses retained raw side/surface/foot tags: separated cycle/shared-foot
pavement reddish with white edges, natural surfaces earthy; lanes offset to their
actual tagged side. Shared routes retain thin indication. The existing toggle owns
visibility and does not also draw a centreline for physical geometry. Red denotes
cartographic style, not a claim that every Roman cycle surface is red.

Street names and STOP text follow road pitch/rotation. An idle-only native
building-hit admission (1024 source records/vertices, eight lines per feature,
128 rendered queries maximum) suppresses street names behind extrusions; unchecked roads
are conservatively omitted. No per-frame scene rebuilding is introduced. The source-query cost remains owned by MapLibre and is included in timing. This is
conservative sampled visibility, not an exact text-depth renderer.

## Provenance and checks

The user separately authorized one bounded OSM acquisition for Rome, at most80MB,
with receipt/hash. After service/TLS/syntax failures, the valid primary-server export
succeeded at75,331,124bytes; its receipt records the actual source and query. SHA256:
55bc71286d3f47fb3d062877914ef5848052f887cd0c0ffb9d40b0423b5723f1.
Retained cycle bytes and all original26 input identities are reused. Capture data,
runtime paths and detailed logs stay local, not in Linear verification comments.

Tests cover explicit versus unknown paint, reverse directions, real island area,
cycle offsets, road deduplication/grade separation, local fillets and gap preservation,
polygon repair/source identity, optional data fallback, fixed circles, bounded label
admission and bridge recovery. Configured Complete and importer suites are run on
the actual final state. Physical-phone30fps/150MB and native screen-reader acceptance
remain separate unverified checks unless actual devices are supplied.

Final code checks: app Complete passed all 174 declared checks in 39.981s,
including 11 browser, two offline and two PDF scenarios. Importer passed 432 tests
plus the SQLite-writer fixture; 128 resource-dependent integration cases skipped.
Two independent final-delta reviewers reported no remaining confirmed Spec or
Standards findings after the four geometry fixes and bounded label-preparation fix.

Final local dataset `20261130T233812Z` validated and activated only in the task root:
107,681,406 bytes total; build 825.0s. The 0.25m inset alone
cost 535.224s of offline preprocessing; this is a build-time limitation, not work
performed while navigating. Preserved asset hashes confirm buildings, landmarks
and basemap remain byte-identical to the parent. Detailed coverage: 139,373 road
fragments, 94,748 accepted local fillets, 24,054 marked crossings, 2,757 directional
STOP approaches, 512 island outlines, 81,269 source one-way arrows and 2,595 physical
cycling surfaces. Ten conflicting/shallow oblique crossings are omitted. Measured
width evidence: 257 retained ways; most widths still use the declared estimates.

Final UI: reloaded live preview4346, inspected Esquilino/Manzoni, no captured
console warnings/errors; retained JPEG under `.local/road-style/`. Legacy basemap
road names stop at z16 with detailed data, preventing facade overlays. Verified
names start at z17.3; at intermediate zooms and on occluded/unchecked fragments
road names are deliberately omitted. This is a material visibility limitation.
Final isolated ABBA comparison (two visits × three moves per style, zoom15–17,
1280×900, headless Chromium SwiftShader software renderer): median rendered FPS
14.01 baseline versus 13.15 daytime; p95 frame interval
142.9ms versus 141.8ms. Main-thread JS heap after GC:
17.46MiB versus 18.46MiB. Buildings' base palette,
height and base expressions remained equal; all four cameras loaded without map
or page errors. This test renderer excludes live transit and the custom bridge
scene; heap excludes workers/GPU/native allocations and does not establish phone
30fps/150MB acceptance. Raw timings, renderer and per-view screens are retained
under `.local/road-style/inspection/inspection-performance.json`.
Idle label admission maximum observed 18.9ms, including MapLibre's source query
(maximum 1.1ms). Custom preparation/probes remain bounded and run only on changed idle.
The 107.68MB dataset is 33.10MB larger than the 74.58MB rounded-buildings parent;
only requested tiles load in the map. This stored size is not client memory.
Physical-phone, native screen-reader and the user's unidentified specific-bridge
acceptance remain unverified. Implementation is ready for user review locally;
no commits or publication were performed.
