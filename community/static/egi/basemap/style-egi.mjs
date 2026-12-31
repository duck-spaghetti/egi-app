// Stile EGI leggero sulle tile Protomaps di Roma (servite da noi, utilizzabili offline).
// Solo i layer utili a orientarsi: verde, acqua, strade, binari, edifici, civici,
// quartieri e punti di riferimento. Palette ripresa dai token dell'app.
// I volumi 3D sono quelli della CTRN 2002-03 della Regione Lazio per tutto il comune
// (roma-3d.pmtiles): i volumi generici delle tile non servono più.
// I layer 3D portano metadata 'egi:3d' e restano nascosti finché non si attiva la vista 3D.
export function egiStyle(base) {
  const src = 'roma';
  const name = ['coalesce', ['get', 'name:it'], ['get', 'name']];
  const C = {
    land: '#f4f1ea', water: '#b8d4dd', waterLine: '#9cc3cf', green: '#dfe7cf', greenDark: '#cfdcbc',
    hospital: '#f3dfdc', school: '#ece6d6', pedestrian: '#efebe2',
    road: '#ffffff', roadCase: '#ddd4c2', major: '#fffaf0', majorCase: '#cdbf9f', highway: '#f6e7c4', highwayCase: '#c9ac70',
    rail: '#a59f94', building: '#e5dfd2', buildingLine: '#d3cbbb', extrude: '#ddd5c4', roof: '#df9277', tall: '#d6d3cc', monument: '#ece3cf', bridge: '#f1ece2', bridgeCase: '#b9ad94', parapet: '#d6c9ae', pier: '#cbbfa6', tree: '#a9c48c', treeA: '#9fbd7e', treeB: '#8fb273', treeC: '#adc68c', trunk: '#9a8468', tree2d: '#a9c98a', landmarkLabel: '#6b4f2a',
    park: '#c2dda0', wood: '#a9ca86', grass: '#d5e7bf', cemetery: '#cfdcbd', greenEdge: '#8fb064', greenLabel: '#3f6b2a',
    iconic: '#efe2c4', iconicEdge: '#c9b385', iconicLabel: '#5a3d1a', paving: '#ede4d2', pavingEdge: '#ddd0b8', fountain: '#7fb6cc', fountainStone: '#e7e0cf', fountainWater: '#7fbfd6', fountainJet: '#dff3fa', wall: '#d9cdb4', wallLine: '#c4b48f',
    label: '#4a4a4a', labelSoft: '#7a7366', halo: '#fbf9f3', waterLabel: '#4f7f8f',
  };
  // Transizioni con lo zoom: i volumi crescono e compaiono gradualmente tra z14 e z15,5,
  // invece di sparire di colpo; in 2D gli edifici sfumano tra z13 e z14.
  const Z0 = 14, Z1 = 15.5;
  const fade = (o, z0 = Z0, z1 = Z1) => ['interpolate', ['linear'], ['zoom'], z0, 0, z1, o];
  const grow = (h, z0 = Z0, z1 = Z1) => ['interpolate', ['linear'], ['zoom'], z0, 0, z1, h];
  // Da blocco a parti: intervallo di zoom del passaggio e colori dei due livelli.
  const M0 = 16, M1 = 17.2;
  const blockColor = cls => ['match', cls, 'monument', C.monument, 'tall', C.tall, C.roof];
  const partColor = ['match', ['get', 'class'], 'monument', C.monument, 'tall', C.tall, C.extrude];
  const roadWidth = (minor, major) => ['interpolate', ['exponential', 1.6], ['zoom'], 12, minor, 18, major];
  return {
    version: 8,
    glyphs: `${base}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      [src]: { type: 'vector', url: `pmtiles://${base}/roma.pmtiles`,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Protomaps' },
      ctrn: { type: 'vector', url: `pmtiles://${base}/roma-3d.pmtiles`,
        attribution: 'Volumi: CTRN Regione Lazio 2002–2003' },
      metro: { type: 'geojson', data: `${base}/metro.geojson`, attribution: 'Metro: Roma Mobilità' },
      monumenti: { type: 'geojson', data: `${base}/monumenti.geojson` },
      ponti: { type: 'vector', url: `pmtiles://${base}/ponti.pmtiles` },
      fontane: { type: 'vector', url: `pmtiles://${base}/fontane.pmtiles` },
      'monumenti-etichette': { type: 'geojson', data: `${base}/monumenti-etichette.geojson` },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': C.land } },
      { id: 'green', type: 'fill', source: src, 'source-layer': 'landuse',
        filter: ['in', ['get', 'kind'], ['literal', ['park', 'garden', 'forest', 'wood', 'grass', 'meadow', 'grassland', 'nature_reserve', 'cemetery', 'golf_course', 'recreation_ground', 'playground', 'scrub', 'village_green']]],
        paint: { 'fill-color': ['match', ['get', 'kind'],
          ['forest', 'wood', 'nature_reserve'], C.wood,
          ['grass', 'meadow', 'grassland', 'scrub'], C.grass,
          'cemetery', C.cemetery, C.park] } },
      // Bordo dei parchi: li stacca dal tessuto urbano.
      { id: 'green-edge', type: 'line', source: src, 'source-layer': 'landuse', minzoom: 13,
        filter: ['in', ['get', 'kind'], ['literal', ['park', 'garden', 'forest', 'wood', 'nature_reserve', 'village_green']]],
        paint: { 'line-color': C.greenEdge, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 0.6, 17, 1.6] } },
      { id: 'hospital', type: 'fill', source: src, 'source-layer': 'landuse', minzoom: 13,
        filter: ['in', ['get', 'kind'], ['literal', ['hospital', 'clinic']]], paint: { 'fill-color': C.hospital } },
      { id: 'school', type: 'fill', source: src, 'source-layer': 'landuse', minzoom: 13,
        filter: ['in', ['get', 'kind'], ['literal', ['school', 'university', 'college', 'kindergarten']]], paint: { 'fill-color': C.school } },
      // Piazze e aree pedonali: colore da pavimentazione, con un bordo leggero.
      { id: 'pedestrian', type: 'fill', source: src, 'source-layer': 'landuse', minzoom: 13,
        filter: ['in', ['get', 'kind'], ['literal', ['pedestrian', 'platform']]],
        paint: { 'fill-color': C.paving, 'fill-outline-color': C.pavingEdge, 'fill-opacity': fade(1, 13, 14) } },
      { id: 'water', type: 'fill', source: src, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': C.water } },
      // Fiume incassato: ombra sfumata lungo il bordo interno dell'acqua, più larga da vicino.
      { id: 'water-shadow', type: 'line', source: src, 'source-layer': 'water', minzoom: 13,
        filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['in', ['get', 'kind'], ['literal', ['river', 'water', 'riverbank']]]],
        paint: { 'line-color': '#4d7383', 'line-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.15, 16, 0.35],
          'line-width': ['interpolate', ['linear'], ['zoom'], 13, 2, 16, 8, 18, 22],
          'line-offset': ['interpolate', ['linear'], ['zoom'], 13, 1, 16, 4, 18, 11],
          'line-blur': ['interpolate', ['linear'], ['zoom'], 13, 1, 16, 5, 18, 14] } },
      { id: 'waterway', type: 'line', source: src, 'source-layer': 'water', filter: ['==', ['geometry-type'], 'LineString'],
        paint: { 'line-color': C.waterLine, 'line-width': ['match', ['get', 'kind'], 'river', 3, 1] } },

      // Ponti (modello standard, tutta Roma): in 2D l'impalcato chiaro con bordo, e sui ponti
      // del Tevere un'ombra sull'acqua attorno all'impalcato.
      { id: 'ponti-ombra', type: 'line', source: 'ponti', 'source-layer': 'impalcati', minzoom: 14,
        filter: ['==', ['get', 'water'], 1],
        paint: { 'line-color': '#4d7383', 'line-opacity': 0.35, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 2, 18, 10],
          'line-offset': ['interpolate', ['linear'], ['zoom'], 14, -1, 18, -5], 'line-blur': ['interpolate', ['linear'], ['zoom'], 14, 1, 18, 8] } },
      { id: 'ponti-2d', type: 'fill', source: 'ponti', 'source-layer': 'impalcati', minzoom: 13,
        paint: { 'fill-color': C.bridge, 'fill-outline-color': C.bridgeCase, 'fill-opacity': fade(1, 13, 14) } },
      { id: 'rail', type: 'line', source: src, 'source-layer': 'roads', minzoom: 11,
        filter: ['all', ['==', ['get', 'kind'], 'rail'], ['!', ['to-boolean', ['get', 'is_tunnel']]]],
        paint: { 'line-color': C.rail, 'line-width': 1.4, 'line-dasharray': [3, 2] } },
      { id: 'path', type: 'line', source: src, 'source-layer': 'roads', minzoom: 15,
        filter: ['==', ['get', 'kind'], 'path'], paint: { 'line-color': '#b9ae98', 'line-width': 1, 'line-dasharray': [2, 1.5] } },
      { id: 'minor-case', type: 'line', source: src, 'source-layer': 'roads', minzoom: 13,
        filter: ['==', ['get', 'kind'], 'minor_road'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.roadCase, 'line-width': roadWidth(1.5, 16) } },
      { id: 'minor', type: 'line', source: src, 'source-layer': 'roads', minzoom: 13,
        filter: ['==', ['get', 'kind'], 'minor_road'], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.road, 'line-width': roadWidth(0.8, 13) } },
      { id: 'major-case', type: 'line', source: src, 'source-layer': 'roads', minzoom: 9,
        filter: ['in', ['get', 'kind'], ['literal', ['major_road', 'highway']]], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['match', ['get', 'kind'], 'highway', C.highwayCase, C.majorCase], 'line-width': roadWidth(2.5, 24) } },
      { id: 'major', type: 'line', source: src, 'source-layer': 'roads', minzoom: 9,
        filter: ['in', ['get', 'kind'], ['literal', ['major_road', 'highway']]], layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['match', ['get', 'kind'], 'highway', C.highway, C.major], 'line-width': roadWidth(1.5, 20) } },

      // Metro (dalla rete Roma Mobilità già usata dall'app): linee sotterranee, quindi semitrasparenti.
      { id: 'metro-line', type: 'line', source: 'metro', filter: ['==', ['get', 'kind'], 'line'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-opacity': 0.6,
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.5, 16, 5] } },
      // Muraglioni del Tevere: scendono dalla strada all'acqua, quindi non si estrudono
      // (con il terreno piatto spunterebbero sopra la strada). Si disegna il ciglio come
      // parapetto chiaro; l'ombra interna sull'acqua (layer 'water-shadow') suggerisce il salto.
      { id: 'muri-2d', type: 'line', source: 'ctrn', 'source-layer': 'muri_linee', minzoom: 14,
        paint: { 'line-color': C.wall, 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1, 17, 3.5] } },
      { id: 'buildings', type: 'fill', source: src, 'source-layer': 'buildings', minzoom: 13,
        filter: ['==', ['get', 'kind'], 'building'],
        paint: { 'fill-color': C.building, 'fill-outline-color': C.buildingLine, 'fill-opacity': fade(1, 13, 14) } },
      // Monumenti iconici in 2D: la pianta (dalle parti del modello) in travertino caldo.
      { id: 'monumenti-2d', type: 'fill', source: 'monumenti', minzoom: 13,
        paint: { 'fill-color': C.iconic, 'fill-outline-color': C.iconicEdge, 'fill-opacity': fade(1, 13, 14) } },
      // Alberi: in 2D un piccolo cerchio verde.
      { id: 'alberi-2d', type: 'fill', source: 'ctrn', 'source-layer': 'alberi_strati', minzoom: 16,
        filter: ['all', ['==', ['get', 'p'], 'chioma'], ['<', ['get', 'b'], 4]],
        paint: { 'fill-color': C.tree2d, 'fill-opacity': 0.9 } },
      // Volumi CTRN in due livelli di dettaglio, con passaggio graduale. Viste ampie (fino a
      // zoom 16): un blocco per edificio all'altezza media delle sue parti, tutto rosso se è
      // un'abitazione (60% di geometria in meno). A zoom 16 le parti prendono il posto del blocco
      // con il suo stesso aspetto (altezza hb, colore del tipo cb), e tra 16 e 17,2 passano
      // gradualmente alla loro altezza reale, al colore muro e al tetto rosso.
      { id: 'ctrn-isolati-3d', type: 'fill-extrusion', source: 'ctrn', 'source-layer': 'isolati', minzoom: Z0, maxzoom: 16,
        metadata: { 'egi:3d': true }, filter: ['!=', ['get', 'class'], 'replaced'], layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': blockColor(['get', 'class']),
          'fill-extrusion-opacity': fade(0.6), 'fill-extrusion-height': grow(['get', 'h']), 'fill-extrusion-base': 0 } },
      { id: 'ctrn-volumi-3d', type: 'fill-extrusion', source: 'ctrn', 'source-layer': 'volumi', minzoom: 16,
        metadata: { 'egi:3d': true }, filter: ['!=', ['get', 'class'], 'replaced'], layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': ['interpolate', ['linear'], ['zoom'], M0, blockColor(['get', 'cb']), M1, partColor],
          'fill-extrusion-opacity': 0.6, 'fill-extrusion-base': 0,
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], M0, ['get', 'hb'], M1, ['get', 'h']] } },
      { id: 'ctrn-tetti-3d', type: 'fill-extrusion', source: 'ctrn', 'source-layer': 'volumi', minzoom: M0 + 0.3,
        metadata: { 'egi:3d': true }, filter: ['==', ['get', 'class'], 'home'], layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': C.roof, 'fill-extrusion-opacity': fade(0.8, M0 + 0.3, M1),
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], M0, ['get', 'hb'], M1, ['get', 'h']],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], M0, ['+', ['get', 'hb'], 0.6], M1, ['+', ['get', 'h'], 0.6]] } },
      // Monumenti iconici: modelli semplificati (parti OSM, cupole e piramide a strati).
      { id: 'monumenti-3d', type: 'fill-extrusion', source: 'monumenti', minzoom: 13,
        metadata: { 'egi:3d': true }, layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': C.iconic, 'fill-extrusion-opacity': fade(0.85, 13, 14.5),
          'fill-extrusion-base': grow(['get', 'b'], 13, 14.5), 'fill-extrusion-height': grow(['get', 't'], 13, 14.5),
          'fill-extrusion-vertical-gradient': true } },
      // Fontane (modello standard, tutta Roma): vasca in pietra con l'acqua, e al centro una
      // fontana a calice con il getto; sulle fontane senza vasca nei dati anche la vasca.
      { id: 'fontane-3d', type: 'fill-extrusion', source: 'fontane', 'source-layer': 'parti', minzoom: 16,
        metadata: { 'egi:3d': true }, layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': ['match', ['get', 'p'], 'water', C.fountainWater, 'jet', C.fountainJet, C.fountainStone],
          'fill-extrusion-opacity': fade(0.95, 16, 16.5),
          'fill-extrusion-base': grow(['get', 'b'], 16, 16.5), 'fill-extrusion-height': grow(['get', 't'], 16, 16.5) } },
      // Ponti: lo stesso modello stradale ovunque (impalcato, due parapetti, pile ogni 22 m),
      // sull'acqua a 6 m, sopra strade e binari a 6,5 m (passerelle 5,5 m).
      { id: 'ponti-pile-3d', type: 'fill-extrusion', source: 'ponti', 'source-layer': 'pile', minzoom: Z0,
        metadata: { 'egi:3d': true }, layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': C.pier, 'fill-extrusion-opacity': fade(0.7),
          'fill-extrusion-base': 0, 'fill-extrusion-height': grow(['get', 't']) } },
      { id: 'ponti-3d', type: 'fill-extrusion', source: 'ponti', 'source-layer': 'impalcati', minzoom: Z0,
        metadata: { 'egi:3d': true }, layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': C.bridge, 'fill-extrusion-opacity': fade(0.75),
          'fill-extrusion-base': grow(['get', 'b']), 'fill-extrusion-height': grow(['get', 't']) } },
      { id: 'ponti-parapetti-3d', type: 'fill-extrusion', source: 'ponti', 'source-layer': 'parapetti', minzoom: 16,
        metadata: { 'egi:3d': true }, layout: { visibility: 'none' },
        paint: { 'fill-extrusion-color': C.parapet, 'fill-extrusion-opacity': fade(0.7, 16, 16.5),
          'fill-extrusion-base': grow(['get', 'b'], 16, 16.5), 'fill-extrusion-height': grow(['get', 't'], 16, 16.5) } },
      // Alberi a strati: tronco più tre chiome che si restringono verso l'alto, con taglia e
      // tonalità variabili.
      { id: 'alberi-3d', type: 'fill-extrusion', source: 'ctrn', 'source-layer': 'alberi_strati', minzoom: 16,
            metadata: { 'egi:3d': true }, layout: { visibility: 'none' },
            paint: { 'fill-extrusion-color': ['match', ['get', 'p'], 'cima', ['match', ['get', 'v'], 0, C.treeC, C.treeA],
                ['match', ['get', 'v'], 0, C.treeA, 1, C.treeB, C.treeC]],
              'fill-extrusion-opacity': fade(0.7, 16, 16.6),
              'fill-extrusion-base': grow(['get', 'b'], 16, 16.6), 'fill-extrusion-height': grow(['get', 't'], 16, 16.6),
              'fill-extrusion-vertical-gradient': false } },
      { id: 'water-label', type: 'symbol', source: src, 'source-layer': 'water', minzoom: 13,
        filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'kind'], 'river']],
        layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Italic'], 'text-size': 13 },
        paint: { 'text-color': C.waterLabel, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
      { id: 'road-label', type: 'symbol', source: src, 'source-layer': 'roads', minzoom: 14,
        filter: ['all', ['has', 'name'], ['!', ['to-boolean', ['get', 'is_bridge']]],
          ['any', ['in', ['get', 'kind'], ['literal', ['major_road', 'highway']]],
                  ['all', ['==', ['get', 'kind'], 'minor_road'], ['>=', ['zoom'], 16]]]],
        layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'symbol-spacing': 400,
          'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11, 18, 14] },
        paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.5 } },
      // Nomi delle strade sui ponti: in 3D vengono spostati in alto sullo schermo di quanto
      // l'impalcato è sollevato (vedi liftBridgeLabels), così restano sopra il ponte.
      ...[['acqua', 1], ['alto', 0]].map(([id, water]) => ({
        id: `ponti-label-${id}`, type: 'symbol', source: 'ponti', 'source-layer': 'linee', minzoom: 14,
        metadata: { 'egi:lift': water ? 8.6 : 8.2 },
        filter: ['all', ['==', ['get', 'water'], water], ['!=', ['get', 'name'], '']],
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 14, 11, 18, 14] },
        paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.5,
          'text-translate': [0, 0], 'text-translate-anchor': 'viewport' } })),
      // Nomi dei parchi, in verde, da zoom 13.
      { id: 'park-label', type: 'symbol', source: src, 'source-layer': 'pois', minzoom: 13,
        filter: ['all', ['has', 'name'], ['>=', ['zoom'], ['+', ['get', 'min_zoom'], 1]], ['in', ['get', 'kind'], ['literal', ['park', 'garden', 'nature_reserve', 'zoo']]]],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Italic'], 'text-max-width': 8,
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 17, 14] },
        paint: { 'text-color': C.greenLabel, 'text-halo-color': C.halo, 'text-halo-width': 1.4 } },
      { id: 'fountain-label', type: 'symbol', source: src, 'source-layer': 'pois', minzoom: 18,
        filter: ['all', ['==', ['get', 'kind'], 'fountain'], ['has', 'name']],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Italic'], 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top' },
        paint: { 'text-color': C.waterLabel, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
      // Stazioni metro: cerchio con «M» nel colore della linea (grigio scuro se di scambio).
      { id: 'metro-station', type: 'circle', source: 'metro', minzoom: 11, filter: ['==', ['get', 'kind'], 'station'],
        paint: { 'circle-color': ['get', 'color'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 14, 8, 17, 10], 'circle-pitch-alignment': 'viewport' } },
      { id: 'metro-m', type: 'symbol', source: 'metro', minzoom: 13, filter: ['==', ['get', 'kind'], 'station'],
        layout: { 'text-field': 'M', 'text-font': ['Noto Sans Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 13, 9, 17, 12],
          'text-allow-overlap': true, 'text-ignore-placement': true, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-color': '#ffffff' } },
      { id: 'metro-name', type: 'symbol', source: 'metro', minzoom: 14.5, filter: ['==', ['get', 'kind'], 'station'],
        layout: { 'text-field': ['concat', ['get', 'name'], '  ', ['get', 'lines']], 'text-font': ['Noto Sans Medium'],
          'text-size': 11, 'text-anchor': 'left', 'text-offset': [1.1, 0], 'text-optional': true },
        paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 1.5 } },
      // Monumenti e luoghi riconoscibili: più evidenti, da zoom 14.
      { id: 'monument-label', type: 'symbol', source: src, 'source-layer': 'pois', minzoom: 15,
        filter: ['all', ['has', 'name'], ['>=', ['zoom'], ['+', ['get', 'min_zoom'], 1]], ['in', ['get', 'kind'], ['literal', ['monument', 'archaeological_site', 'castle', 'attraction']]]],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-max-width': 9, 'text-padding': 8 },
        paint: { 'text-color': C.landmarkLabel, 'text-halo-color': C.halo, 'text-halo-width': 1.6 } },
      // Servizi utili a orientarsi, senza icone (nessuno sprite da scaricare).
      // Solo servizi pratici e da zoom 16 (niente più chiese: erano centinaia di etichette).
      { id: 'landmark', type: 'symbol', source: src, 'source-layer': 'pois', minzoom: 16,
        filter: ['all', ['has', 'name'], ['in', ['get', 'kind'], ['literal', ['pharmacy', 'hospital', 'clinic', 'police', 'post_office']]]],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Italic'], 'text-size': 11, 'text-max-width': 8, 'text-padding': 8 },
        paint: { 'text-color': C.labelSoft, 'text-halo-color': C.halo, 'text-halo-width': 1.2 } },
      { id: 'place-label', type: 'symbol', source: src, 'source-layer': 'places',
        filter: ['all', ['in', ['get', 'kind'], ['literal', ['locality', 'neighbourhood', 'macrohood']]], ['>=', ['zoom'], ['get', 'min_zoom']]],
        layout: { 'text-field': name, 'text-font': ['Noto Sans Medium'], 'text-transform': 'uppercase', 'text-letter-spacing': 0.06,
          'text-size': ['match', ['get', 'kind'], 'locality', 15, 12] },
        paint: { 'text-color': C.labelSoft, 'text-halo-color': C.halo, 'text-halo-width': 1.5 } },
      // Etichette dei monumenti iconici: visibili già da zoom 12, con priorità sulle altre.
      { id: 'monumenti-label', type: 'symbol', source: 'monumenti-etichette', minzoom: 12,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-max-width': 9,
          'text-size': ['interpolate', ['linear'], ['zoom'], 12, 12, 16, 15] },
        paint: { 'text-color': C.iconicLabel, 'text-halo-color': C.halo, 'text-halo-width': 2 } },
    ],
  };
}

// Le etichette dei ponti stanno a quota strada; in 3D l'impalcato è sollevato. MapLibre non
// alza i simboli in quota, perciò si spostano verso l'alto sullo schermo di quanto un punto
// alto h metri si sposta con inclinazione e zoom correnti (circa h × pixel per metro × sin).
export function liftBridgeLabels(map) {
  const ids = map.getStyle().layers.filter(l => l.metadata?.['egi:lift']).map(l => [l.id, l.metadata['egi:lift']]);
  const update = () => {
    const z = map.getZoom(), lat = map.getCenter().lat, pitch = map.getPitch() * Math.PI / 180;
    const ppm = 512 * 2 ** z / (40075016.686 * Math.cos(lat * Math.PI / 180));
    for (const [id, h] of ids) map.setPaintProperty(id, 'text-translate', [0, -h * ppm * Math.sin(pitch)]);
  };
  map.on('move', update); update();
}

/** Resolve only the active version advertised by the canonical Map shell. */
export function localStyle(){
  const {unified,basemap}=document.body.dataset
  if(unified&&!basemap)throw Error('Cartografia locale non disponibile')
  const base=new URL(unified?basemap:'/static/egi/basemap',location.origin).href
  const style=egiStyle(base)
  if(unified)style.sources.roma.url='pmtiles://'+base+'/basemap.pmtiles'
  style.sources={roma:style.sources.roma}
  style.layers=style.layers.filter(layer=>(!layer.source||layer.source==='roma')&&layer.type!=='fill-extrusion')
  return style
}
