# Rendering and map assets

Owner: App rendering. Importer owns generated datasets, geometry and provenance;
app owns bounded loading, shared MapLibre/Leaflet presentation and interaction.

| Surface | Retained technical reference |
| --- | --- |
| Zoom-dependent service heads and opaque building volumes | [Volumes](volumes.md) |
| Shared transport renderer, depth, camera and exact-pixel picking | [Transport](transport.md) |
| Place dots and vehicle outlines in both engines | [Markers](markers.md) |
| Precomputed joined building contours | [Buildings](buildings.md) |
| Daytime street/sidewalk and cycle presentation | [Streets](streets.md) |
| Flat bridges, ordering and complete fallback | [Bridges](bridges.md) |
| Versioned map data, immutable files, activation and continuous bridge mesh | [Artifact consumer](artifacts.md) |

The approved style uses joined precomputed building contours; the earlier per-part
rounding experiment was rejected. Keep the existing source geometry/provenance and
shared depth/render loop. Dataset contracts and app consumer limits remain distinct.
The archived R2 proposal records alternatives; it is not a second current design.

Each reference preserves implementation constraints and identifies dated evidence.
Historical browser/desktop measurements do not establish phone performance, universal
WebGL behavior or fresh benchmark acceptance. Target-phone and D08 limits stay open.
Missing/invalid active artifacts disable the optional mode or use the specified
complete fallback; no guide authorizes regeneration, source acquisition or a partial
mixed-version presentation. See [development](../development/README.md) before operation.
