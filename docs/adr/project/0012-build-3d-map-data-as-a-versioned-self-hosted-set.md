# Build the 3D map data as a versioned set served by EGI, with no third-party map service

> Retained project decision. Its dates, statuses and amendments describe the original scope.
> Adoption here preserves the decision; it does not install a runtime or renew an execution grant.

Status: accepted design decision, 2026-11-26 (EGI-68 grilling, Q14); implementation not
authorized. Applies to the optional 3D mode of the map; the current map is unchanged.

All data the 3D mode needs (slim Rome basemap, CTRN 2002–03 building volumes, iconic landmark
models, bridges, fountains, trees, glyphs) is built by the importer from recorded inputs into
a versioned set with an active manifest, like transport data. The app serves the active
version as static files (PMTiles read by HTTP Range) next to its own vendored MapLibre and
PMTiles libraries. No map data, font or library is requested from a third party at run time.

We considered a hosted vector-tile service with 3D buildings (Maptoolkit: free, no key, MapLibre
styles with terrain and a three.js scene of roofs and trees). It needs no build pipeline and
improves on its own. It sends every visitor's IP and viewed area to the host, has rate limits
per IP that a shelter or school sharing one network can exhaust, gives no SLA, cannot be cached
for offline use, and its buildings carry no measured heights for Rome.

Consequences:

- EGI owns refresh: inputs are immutable captures with receipts; Protomaps and Overpass are
  acquired by a manual command with its own grant; CTRN is static (later buildings have no
  volume). Updates are on demand, OSM at most quarterly.
- Attribution is EGI's job: CTRN CC BY 4.0, OpenStreetMap ODbL (Protomaps basemap, bridges,
  fountains, trees, landmarks) are shown on the map and in the legal notice; the CTRN licence
  is re-verified before launch.
- The set is about 62 MB per version (prototype): storage and bandwidth stay on EGI's host,
  and the same files can later be cached for offline use.
- The three.js scene and hosted terrain are given up; the visual detail is what the pipeline
  produces (volumes, simple landmark, bridge, fountain and tree models).
