> Owner: App rendering; importer owns generated artifact contracts. Retained implementation reference at app product base `17998ff`.
> The opening sections and later amendments retain their scopes; later amendments
> supersede earlier descriptions of the same surface. Dated checks and old pending
> labels below are historical evidence, not fresh verification or current task state.
> The [guide index](../README.md) identifies current summaries and related contracts.

# Flat bridges across Rome — EGI-215

User approved all 928 retained bridges, explicitly including dry flyovers and
overpasses, with the accepted flat carriageway/continuous approach/fading-shadow
style. EGI-214 provider precedes EGI-215 consumer; whole-set, one final independent
review, local only. No commits, publication, dependency, acquisition or DB write.
Specification: https://linear.app/aquaradja/document/map-style-flat-bridges-across-rome-implementation-approved-c38a4e4d49c5

## Adoption and ownership

The backend advertises optional `flatBridgeMesh` only when both the flat index and
plan are listed in the active manifest and physically present. A missing plan
never advertises flat mode, even when its manifest entry remains. Checked decoded bytes/hash/size are supplied
through the existing descriptor pattern. Older datasets remain compatible with
their existing legacy renderer. The flat model is distinct from the unchanged
continuous-bridges-v1 model; corrupt/mixed/truncated/oversized flat data is rejected.

`bridge-scene.js` owns the shared map lifecycle, bounded checked loading, GPU
admission, eviction, recovery and disposal. Its flat mode uses position/RGBA indexed
buffers and a 2D compositing shader. Static draw ranges are ordered by source layer
across all admitted chunks at upload time, not rebuilt while moving. This is the
user's requested schematic ordering even though every carriageway is at z0.
Illustrative lower supports/shadows do not change terrain or claim measured levels.
State modified by the custom draw, including depth test/write mask, is restored.

The complete planar source stays visible until all visible chunks are validated
and GPU-ready, and during budget/error/context recovery. Flat mode never installs
native raised/stepped fallback. Existing eight-chunk/8MiB GPU admission bounds and
checked-read limits remain. Context/style/retry recovery is atomic; style mutation is deferred until restoration
because MapLibre temporarily detaches its style during context loss; stale movement
and disposal cancel work. The composite is inserted before native building
extrusions, allowing buildings to cover it. The ground name-admission controller
also treats bridge plan footprints as blockers for names on lower roads. Flat
bridge labels stay on the ground and use restrained spacing. Source plan boolean
`label` omits an entire lower bridge name wherever its footprint intersects a higher
deck, conservatively across both water/dry symbol groups and independent of upper
text collisions. Twelve names are omitted in the current dataset. Source rail decks contain schematic tracks in their own level group.

## Execution and validation

Dedicated worktree `egi_app-flat-bridges`, branch `ms/flat-bridges`, selected base
ca252dc plus all approved prior dirty map files. Successful fetched development
references and inheritance are retained in `.local/flat-bridges/inherited.json`.
The previous app/importer worktrees, preview4346 and prototype4347 stay intact.
New preview4348 uses an isolated dataset and a task-only profile centred on the
Industria/San Paolo pair; canonical data uses the existing read-only connection.
The profile is runtime-only and does not change application defaults.

Provider candidate 20261201T011256Z covers928 bridges, including105 on water and
823dry, on source layers1–4.1,068 approaches have verified joins;788 retain source
envelopes because the retained inputs do not support a safe match. No bridge is
omitted. Full dataset115,617,656 bytes, unchanged building/landmark/basemap/road
assets verified against the parent. Detailed evidence remains local.

Tests cover model/version/frame/provenance rejection, complete index coverage,
buffers/ranges/ground surfaces, optional legacy compatibility, global layer order
across chunks, flat-only initial/error/budget/retry fallback, context recovery,
GL state restoration and disposal. Legacy scene tests share the same lifecycle
fixture and remain in the configured suite. HTTP tests verify optional descriptor,
decoded gzip checksum and range compatibility.

Provider suite: 313 passed and 128 resource integration tests skipped (441 total);
the additional byte-exact SQLite fixture passed. Actual renderer checks cover Industria, San Paolo rail, Garibaldi,
Milvio, dry Portuense and the Metro B/Via Tiburtina stacked crossing, each top,
tilted and rotated. Transparent fallback footprints remain queryable and block
lower ground names. Real HTTP503 simulation retains planar coverage without
raised native layers; retry and forced WebGL context restoration both reach ready
with zero page errors after the deferred-mutation fix. Complete/current renderer
measurements and final independent reviews are recorded in the root execution
record after the final verification. Optional flat assets add 7,936,240 bytes.
Physical-phone 30fps/150MB and native screen-reader acceptance remain unverified
without actual device evidence; desktop software rendering cannot establish them.

Final app Complete: 177 checks passed, 0 failed/blocked/skipped (33.705s), including
226 Python cases. Provider results above include the declared resource skips.
Six actual camera cases × three orientations all reached ready without page/map
errors. Forced503/eviction and WebGL loss/restoration probes also passed. Final
Spec and Standards code reviews have no unresolved findings.

Paired desktop diagnostic, same camera/history, ABBA two visits × three rotations:
legacy/flat median27.49/28.62fps; main-thread JS heap14.10/14.44MiB after GC;
bridge GPU buffers133,248/234,224bytes; flat render median0.40ms (legacy below
clock resolution). This single SwiftShader1280×720 run indicates comparable desktop
cost, not a proven speed improvement or phone acceptance. Heap excludes workers,
GPU and browser overhead. The six-case walkthrough has a different cache history
and its heap is not used as the paired memory comparison. Detailed logs, actual
captures, fixture inputs and measurements remain in `.local/flat-bridges/`.

## Local delivery authorization — 2026-12-01

After accepting the final preview, the user authorized commits and integration into
local `dev`. The integrated preview includes the approved EGI-201–204 markers,
EGI-205–207 rounded buildings, EGI-208–213 daytime streets and EGI-214–215 flat
bridges, previously retained without commits. They are recorded as separate ticket
commits in dependency order. Original task worktrees, captures and runtime roots
remain intact. No push, PR publication, primary-branch promotion or deployment is
part of this local delivery. Prior implementation-only records are historical.
