/** EGI map style for the 3D mode, on the slim Rome basemap of the active 3D data set.
 *
 * egiStyle(base) returns a MapLibre style whose sources and glyphs are files of the active
 * data set version (base = "/map3d/<version>"). Only what helps to find one's way: greens
 * with outlines and names, squares, water with a sunken Tiber, roads, railways, buildings
 * and labels by importance. Palette from the app tokens. Layers added by the 3D components
 * (buildings, landmarks, bridges, fountains, trees) are in layers3d.
 */
import {STREET_COLORS,fallbackStreets,detailedStreets} from './streets.js';

export const COLORS = {
  land: "#f4f1ea", water: "#b8d4dd", waterLine: "#9cc3cf", hospital: "#f3dfdc", school: "#ece6d6",
  road: "#ffffff", roadCase: "#ddd4c2", major: "#fffaf0", majorCase: "#cdbf9f", highway: "#f6e7c4", highwayCase: "#c9ac70",
  rail: "#a59f94", building: "#dcb29d", buildingLine: "#bf927d",
  park: "#c2dda0", wood: "#a9ca86", grass: "#d5e7bf", cemetery: "#cfdcbd", greenEdge: "#8fb064", greenLabel: "#3f6b2a",
  paving: "#ede4d2", pavingEdge: "#ddd0b8", label: "#4a4a4a", labelSoft: "#7a7366", halo: "#fbf9f3", waterLabel: "#4f7f8f",
  landmarkLabel: "#6b4f2a",
};

// Retained Rome basemap extraction extent (importer map3d/captures.py BBOX).
// The PMTiles header retains world bounds, so it cannot define this camera limit.
export const BASEMAP_BOUNDS = [[12.234,41.655],[12.856,42.141]];

export const BASEMAP = "basemap";
const NAME = ["coalesce", ["get", "name:it"], ["get", "name"]];
const GREENS = ["park", "garden", "forest", "wood", "grass", "meadow", "grassland", "nature_reserve", "cemetery",
  "golf_course", "recreation_ground", "playground", "scrub", "village_green"];

/** Opacity or height rising from 0 at z0 to value at z1. */
export const fade = (value, z0, z1) => ["interpolate", ["linear"], ["zoom"], z0, 0, z1, value];

/** Basemap layers, bottom to top, before the 3D layers. */
export function baseLayers(C = COLORS, detailed = false) {
  const src = BASEMAP;
  return [
    {id: "background", type: "background", paint: {"background-color": C.land}},
    {id: "green", type: "fill", source: src, "source-layer": "landuse", filter: ["in", ["get", "kind"], ["literal", GREENS]],
      paint: {"fill-color": ["match", ["get", "kind"], ["forest", "wood", "nature_reserve"], C.wood,
        ["grass", "meadow", "grassland", "scrub"], C.grass, "cemetery", C.cemetery, C.park]}},
    {id: "green-edge", type: "line", source: src, "source-layer": "landuse", minzoom: 13,
      filter: ["in", ["get", "kind"], ["literal", ["park", "garden", "forest", "wood", "nature_reserve", "village_green"]]],
      paint: {"line-color": C.greenEdge, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 0.6, 17, 1.6]}},
    {id: "hospital", type: "fill", source: src, "source-layer": "landuse", minzoom: 13,
      filter: ["in", ["get", "kind"], ["literal", ["hospital", "clinic"]]], paint: {"fill-color": C.hospital}},
    {id: "school", type: "fill", source: src, "source-layer": "landuse", minzoom: 13,
      filter: ["in", ["get", "kind"], ["literal", ["school", "university", "college", "kindergarten"]]], paint: {"fill-color": C.school}},
    {id: "pedestrian", type: "fill", source: src, "source-layer": "landuse", minzoom: 13,
      filter: ["in", ["get", "kind"], ["literal", ["pedestrian", "platform"]]],
      paint: {"fill-color": C.paving, "fill-outline-color": C.pavingEdge, "fill-opacity": fade(1, 13, 14)}},
    {id: "water", type: "fill", source: src, "source-layer": "water", filter: ["==", ["geometry-type"], "Polygon"],
      paint: {"fill-color": C.water}},
    // Sunken river: a blurred shadow along the inner edge of the water, wider when close.
    {id: "water-shadow", type: "line", source: src, "source-layer": "water", minzoom: 13,
      filter: ["all", ["==", ["geometry-type"], "Polygon"], ["in", ["get", "kind"], ["literal", ["river", "water", "riverbank"]]]],
      paint: {"line-color": "#4d7383", "line-opacity": ["interpolate", ["linear"], ["zoom"], 13, 0.15, 16, 0.35],
        "line-width": ["interpolate", ["linear"], ["zoom"], 13, 2, 16, 8, 18, 22],
        "line-offset": ["interpolate", ["linear"], ["zoom"], 13, 1, 16, 4, 18, 11],
        "line-blur": ["interpolate", ["linear"], ["zoom"], 13, 1, 16, 5, 18, 14]}},
    {id: "waterway", type: "line", source: src, "source-layer": "water", filter: ["==", ["geometry-type"], "LineString"],
      paint: {"line-color": C.waterLine, "line-width": ["match", ["get", "kind"], "river", 3, 1]}},
    {id: "rail", type: "line", source: src, "source-layer": "roads", minzoom: 11,
      filter: ["all", ["==", ["get", "kind"], "rail"], ["!", ["to-boolean", ["get", "is_tunnel"]]]],
      paint: {"line-color": C.rail, "line-width": 1.4, "line-dasharray": [3, 2]}},
    {id: "path", type: "line", source: src, "source-layer": "roads", minzoom: 15,
      filter: ["==", ["get", "kind"], "path"], paint: {"line-color": "#b9ae98", "line-width": 1, "line-dasharray": [2, 1.5]}},
    ...fallbackStreets(src,detailed),
    {id: "buildings", type: "fill", source: src, "source-layer": "buildings", minzoom: 13,
      filter: ["==", ["get", "kind"], "building"],
      paint: {"fill-color": C.building, "fill-outline-color": C.buildingLine,
        "fill-opacity": ["interpolate", ["linear"], ["zoom"], Z0-1, 0, Z0, 1, Z1, 0]}},
  ];
}

/** Labels, drawn above every other layer. */
export function labelLayers(C = COLORS, detailed = false) {
  const src = BASEMAP;
  return [
    {id: "water-label", type: "symbol", source: src, "source-layer": "water", minzoom: 13,
      filter: ["all", ["==", ["geometry-type"], "LineString"], ["==", ["get", "kind"], "river"]],
      layout: {"symbol-placement": "line", "text-field": NAME, "text-font": ["Noto Sans Italic"], "text-size": 13},
      paint: {"text-color": C.waterLabel, "text-halo-color": C.halo, "text-halo-width": 1.2}},
    {id: "road-label", type: "symbol", source: src, "source-layer": "roads", minzoom: 15,
      ...(detailed?{maxzoom:16}:{}),
      filter: ["all", ["has", "name"], ["!", ["to-boolean", ["get", "is_bridge"]]],
        ["any", ["in", ["get", "kind"], ["literal", ["major_road", "highway"]]],
          ["all", ["==", ["get", "kind"], "minor_road"], [">=", ["zoom"], 16]]]],
      layout: {"symbol-placement": "line", "text-field": NAME, "text-font": ["Noto Sans Regular"], "symbol-spacing": 400,
        "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 13],
        "text-pitch-alignment":"map","text-rotation-alignment":"map"},
      paint: {"text-color": "#fff", "text-halo-color": STREET_COLORS.asphalt, "text-halo-width": .5}},
    {id: "park-label", type: "symbol", source: src, "source-layer": "pois", minzoom: 13,
      filter: ["all", ["has", "name"], [">=", ["zoom"], ["+", ["get", "min_zoom"], 1]],
        ["in", ["get", "kind"], ["literal", ["park", "garden", "nature_reserve", "zoo"]]]],
      layout: {"text-field": NAME, "text-font": ["Noto Sans Italic"], "text-max-width": 8,
        "text-size": ["interpolate", ["linear"], ["zoom"], 13, 11, 17, 14]},
      paint: {"text-color": C.greenLabel, "text-halo-color": C.halo, "text-halo-width": 1.4}},
    {id: "fountain-label", type: "symbol", source: src, "source-layer": "pois", minzoom: 18,
      filter: ["all", ["==", ["get", "kind"], "fountain"], ["has", "name"]],
      layout: {"text-field": NAME, "text-font": ["Noto Sans Italic"], "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top"},
      paint: {"text-color": C.waterLabel, "text-halo-color": C.halo, "text-halo-width": 1.2}},
    {id: "monument-label", type: "symbol", source: src, "source-layer": "pois", minzoom: 15,
      filter: ["all", ["has", "name"], [">=", ["zoom"], ["+", ["get", "min_zoom"], 1]],
        ["in", ["get", "kind"], ["literal", ["monument", "archaeological_site", "castle", "attraction"]]]],
      layout: {"text-field": NAME, "text-font": ["Noto Sans Medium"], "text-size": 12, "text-max-width": 9, "text-padding": 8},
      paint: {"text-color": C.landmarkLabel, "text-halo-color": C.halo, "text-halo-width": 1.6}},
    {id: "poi-label", type: "symbol", source: src, "source-layer": "pois", minzoom: 16,
      filter: ["all", ["has", "name"], ["in", ["get", "kind"], ["literal", ["pharmacy", "hospital", "clinic", "police", "post_office"]]]],
      layout: {"text-field": NAME, "text-font": ["Noto Sans Italic"], "text-size": 11, "text-max-width": 8, "text-padding": 8},
      paint: {"text-color": C.labelSoft, "text-halo-color": C.halo, "text-halo-width": 1.2}},
    {id: "place-label", type: "symbol", source: src, "source-layer": "places",
      filter: ["all", ["in", ["get", "kind"], ["literal", ["locality", "neighbourhood", "macrohood"]]], [">=", ["zoom"], ["get", "min_zoom"]]],
      layout: {"text-field": NAME, "text-font": ["Noto Sans Medium"], "text-transform": "uppercase", "text-letter-spacing": 0.06,
        "text-size": ["match", ["get", "kind"], "locality", 15, 12]},
      paint: {"text-color": C.labelSoft, "text-halo-color": C.halo, "text-halo-width": 1.5}},
  ];
}

export const COLORS_3D = {
  extrude: COLORS.building, tall: "#d6d3cc", monument: "#ece3cf", iconic: "#efe2c4", iconicEdge: "#c9b385",
  iconicLabel: "#5a3d1a", bridge: STREET_COLORS.asphalt, bridgeCase: "#b9ad94", parapet: "#d6c9ae", pier: "#cbbfa6",
  treeA: "#9fbd7e", treeB: "#8fb273", treeC: "#adc68c", tree2d: "#a9c98a", wall: "#d9cdb4",
  fountainStone: "#e7e0cf", fountainWater: "#7fbfd6", fountainJet: "#dff3fa",
};
// Buildings grow in between Z0 and Z1; from M0 the parts morph from block to their own shape by M1.
export const TREE_START_ZOOM=16,TREE_FULL_ZOOM=16.6;
export const Z0 = 14, Z1 = 15.5, M0 = 16, M1 = 17.2;
export const ATTRIBUTION_CTRN = 'Edifici: <a href="https://dati.lazio.it/">CTRN Regione Lazio 2002–2003</a> (CC BY 4.0; geometrie arrotondate)';
const grow = (value, z0 = Z0, z1 = Z1) => ["interpolate", ["linear"], ["zoom"], z0, 0, z1, value];

/** Sources and layers of the 3D components: buildings, landmarks, bridges, fountains, trees. */
export function layers3d(base, C = COLORS_3D) {
  const blockColor = cls => ["match", cls, "monument", C.monument, "tall", C.tall, C.extrude];
  const partColor = ["match", ["get", "class"], "monument", C.monument, "tall", C.tall, C.extrude];
  const morph = (from, to) => ["interpolate", ["linear"], ["zoom"], M0, from, M1, to];
  const osm = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
  return {
    sources: {
      buildings: {type: "vector", url: `pmtiles://${base}/buildings.pmtiles`, attribution: ATTRIBUTION_CTRN},
      bridges: {type: "vector", url: `pmtiles://${base}/bridges.pmtiles`, attribution: osm},
      fountains: {type: "vector", url: `pmtiles://${base}/fountains.pmtiles`, attribution: osm},
      landmarks: {type: "geojson", data: `${base}/landmarks.geojson`, attribution: osm},
      "landmark-labels": {type: "geojson", data: `${base}/landmark-labels.geojson`},
    },
    layers: [
      // Bridges in plan: a light deck with an edge, and a shadow on the water around Tiber bridges.
      {id: "bridge-shadow", type: "line", source: "bridges", "source-layer": "decks", minzoom: 14, filter: ["==", ["get", "water"], 1],
        paint: {"line-color": "#4d7383", "line-opacity": 0.35, "line-width": ["interpolate", ["linear"], ["zoom"], 14, 2, 18, 10],
          "line-offset": ["interpolate", ["linear"], ["zoom"], 14, -1, 18, -5], "line-blur": ["interpolate", ["linear"], ["zoom"], 14, 1, 18, 8]}},
      {id: "bridge-plan", type: "fill", source: "bridges", "source-layer": "decks", minzoom: 13,
        paint: {"fill-color": C.bridge, "fill-outline-color": C.bridgeCase, "fill-opacity": fade(1, 13, 14)}},
      // Tiber embankment walls: drawn as a light parapet line (flat terrain cannot step down to the water).
      {id: "embankments", type: "line", source: "buildings", "source-layer": "embankments", minzoom: 14,
        paint: {"line-color": C.wall, "line-width": ["interpolate", ["linear"], ["zoom"], 13, 1, 17, 3.5]}},
      {id: "landmark-plan", type: "fill", source: "landmarks", minzoom: 13,
        paint: {"fill-color": C.iconic, "fill-outline-color": C.iconicEdge, "fill-opacity": fade(1, 13, 14)}},
      {id: "tree-plan", type: "fill", source: "buildings", "source-layer": "trees", minzoom: TREE_START_ZOOM,
        filter: ["all", ["==", ["get", "p"], "crown"], ["<", ["get", "b"], 4]], paint: {"fill-color": C.tree2d, "fill-opacity": 0.9}},
      {id: "blocks-3d", type: "fill-extrusion", source: "buildings", "source-layer": "blocks", minzoom: Z0, maxzoom: M0,
        filter: ["!=", ["get", "class"], "replaced"],
        paint: {"fill-extrusion-color": blockColor(["get", "class"]), "fill-extrusion-opacity": 1,
          "fill-extrusion-vertical-gradient": true,
          "fill-extrusion-height": grow(["get", "h"]), "fill-extrusion-base": 0}},
      {id: "parts-3d", type: "fill-extrusion", source: "buildings", "source-layer": "parts", minzoom: M0,
        filter: ["!=", ["get", "class"], "replaced"],
        paint: {"fill-extrusion-color": morph(blockColor(["get", "cb"]), partColor), "fill-extrusion-opacity": 1,
          "fill-extrusion-vertical-gradient": true,
          "fill-extrusion-base": 0, "fill-extrusion-height": morph(["get", "hb"], ["get", "h"])}},
      {id: "landmarks-3d", type: "fill-extrusion", source: "landmarks", minzoom: 13,
        paint: {"fill-extrusion-color": C.iconic, "fill-extrusion-opacity": 1,
          "fill-extrusion-base": grow(["get", "b"], 13, 14.5), "fill-extrusion-height": grow(["get", "t"], 13, 14.5),
          "fill-extrusion-vertical-gradient": true}},
      {id: "fountains-3d", type: "fill-extrusion", source: "fountains", "source-layer": "parts", minzoom: 16,
        paint: {"fill-extrusion-color": ["match", ["get", "p"], "water", C.fountainWater, "jet", C.fountainJet, C.fountainStone],
          "fill-extrusion-opacity": fade(0.95, 16, 16.5),
          "fill-extrusion-base": grow(["get", "b"], 16, 16.5), "fill-extrusion-height": grow(["get", "t"], 16, 16.5)}},
      {id: "piers-3d", type: "fill-extrusion", source: "bridges", "source-layer": "piers", minzoom: Z0,
        paint: {"fill-extrusion-color": C.pier, "fill-extrusion-opacity": fade(0.7, Z0, Z1),
          "fill-extrusion-base": 0, "fill-extrusion-height": grow(["get", "t"])}},
      {id: "decks-3d", type: "fill-extrusion", source: "bridges", "source-layer": "decks", minzoom: Z0,
        paint: {"fill-extrusion-color": C.bridge, "fill-extrusion-opacity": fade(0.75, Z0, Z1),
          "fill-extrusion-base": grow(["get", "b"]), "fill-extrusion-height": grow(["get", "t"])}},
      {id: "parapets-3d", type: "fill-extrusion", source: "bridges", "source-layer": "parapets", minzoom: 16,
        paint: {"fill-extrusion-color": C.parapet, "fill-extrusion-opacity": fade(0.7, 16, 16.5),
          "fill-extrusion-base": grow(["get", "b"], 16, 16.5), "fill-extrusion-height": grow(["get", "t"], 16, 16.5)}},
      {id: "trees-3d", type: "fill-extrusion", source: "buildings", "source-layer": "trees", minzoom: TREE_START_ZOOM,
        paint: {"fill-extrusion-color": ["match", ["get", "p"], "top", ["match", ["get", "v"], 0, C.treeC, C.treeA],
          ["match", ["get", "v"], 0, C.treeA, 1, C.treeB, C.treeC]],
          "fill-extrusion-opacity": fade(0.7, TREE_START_ZOOM, TREE_FULL_ZOOM), "fill-extrusion-base": grow(["get", "b"], TREE_START_ZOOM, TREE_FULL_ZOOM),
          "fill-extrusion-height": grow(["get", "t"], TREE_START_ZOOM, TREE_FULL_ZOOM), "fill-extrusion-vertical-gradient": false}},
    ],
    labels: [
      // Street names on bridges: lifted on screen by the deck height as the camera tilts (liftBridgeLabels).
      ...[["water", 1, 6.9], ["high", 0, 7.4]].map(([id, water, lift]) => ({
        id: `bridge-label-${id}`, type: "symbol", source: "bridges", "source-layer": "lines", minzoom: 14,
        metadata: {"egi:lift": lift}, filter: ["all", ["==", ["get", "water"], water], ["!=", ["get", "name"], ""]],
        layout: {"symbol-placement": "line", "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 14, 11, 18, 14],
          "text-pitch-alignment":"map","text-rotation-alignment":"map"},
        paint: {"text-color": "#fff", "text-halo-color": STREET_COLORS.asphalt, "text-halo-width": .5,
          "text-translate": [0, 0], "text-translate-anchor": "viewport"}})),
      {id: "landmark-label", type: "symbol", source: "landmark-labels", minzoom: 12,
        layout: {"text-field": ["get", "name"], "text-font": ["Noto Sans Medium"], "text-max-width": 9,
          "text-size": ["interpolate", ["linear"], ["zoom"], 12, 12, 16, 15]},
        paint: {"text-color": C.iconicLabel, "text-halo-color": COLORS.halo, "text-halo-width": 2}},
    ],
  };
}

/** Lift bridge labels: MapLibre draws symbols at ground level, decks are raised, so labels move
 * up on screen by as much as a point h metres high does at the current zoom and pitch. */
export const NATIVE_BRIDGES = ["piers-3d", "decks-3d", "parapets-3d"];

export function liftBridgeLabels(map) {
  const ids = map.getStyle().layers.filter(l => l.metadata?.["egi:lift"]).map(l => [l.id, l.metadata["egi:lift"]]);
  const update = () => {
    if (map.isStyleLoaded && !map.isStyleLoaded()) return;
    const z = map.getZoom(), lat = map.getCenter().lat, pitch = map.getPitch() * Math.PI / 180;
    const ppm = 512 * 2 ** z / (40075016.686 * Math.cos(lat * Math.PI / 180));
    for (const [id, h] of ids) if (!map.getLayer || map.getLayer(id)) map.setPaintProperty(id, "text-translate", [0, -h * ppm * Math.sin(pitch)]);
  };
  map.on("move", update);
  map.on("style.load", update);
  update();
  return () => {map.off("move", update);map.off("style.load", update);};
}

/** Complete style for the active data set version. */
export function egiStyle(base, continuousBridges = false, roadDetails = null, flatBridges = false) {
  const extra = layers3d(base),streets=detailedStreets(base,roadDetails);
  if (continuousBridges || flatBridges) {
    extra.sources.bridges.url = `pmtiles://${base}/${flatBridges?'flat-bridge-plan':'bridge-plan'}.pmtiles`;
    extra.layers = extra.layers.filter(layer => !NATIVE_BRIDGES.includes(layer.id));
    extra.layers.find(layer => layer.id === 'bridge-plan').paint['fill-opacity'] = 1;
  }
  if(flatBridges){
    extra.layers=extra.layers.filter(layer=>layer.id!=='bridge-shadow');
    const plan=extra.layers.find(layer=>layer.id==='bridge-plan');
    plan.layout={'fill-sort-key':['get','layer']};plan.metadata={'egi:flat':true};
    for(const label of extra.labels.filter(layer=>layer.id.startsWith('bridge-label-'))){
      label.filter.push(['!=',['get','label'],false]);
      label.metadata={'egi:lift':0};label.layout['symbol-sort-key']=['-',['get','layer']];
      label.layout['symbol-spacing']=600;label.layout['text-field']=['upcase',['get','name']];
    }
  }
  const basic=baseLayers(COLORS,Boolean(roadDetails)),rails=basic.filter(layer=>layer.id==='rail');
  return {
    version: 8,
    glyphs: `${base}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      [BASEMAP]: {type: "vector", url: `pmtiles://${base}/basemap.pmtiles`,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Protomaps'},
      ...extra.sources,...streets.sources,
    },
    light:{anchor:"map",position:[1.5,210,28],color:"#fffaf3",intensity:.22},
    layers: [...basic.filter(layer=>layer.id!=='rail'),...streets.layers,...rails,...extra.layers,...labelLayers(COLORS,Boolean(roadDetails)),...streets.labels,...extra.labels],
  };
}
