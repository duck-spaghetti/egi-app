/** Daytime optional data is isolated from legacy datasets and retains map-plane paint. */
const assert=require('node:assert/strict');
(async()=>{
 const {egiStyle,COLORS_3D}=await import('../app/frontend/static/js/features/map3d/style.js');
 const {CYCLE_SURFACES}=await import('../app/frontend/static/js/features/map3d/streets.js');
 const old=egiStyle('/old'),current=egiStyle('/new',true,{url:'road-details.pmtiles'});
 assert(!old.sources['road-details'],'older versions never request a missing artifact');
 assert.equal(current.sources['road-details'].url,'pmtiles:///new/road-details.pmtiles');
 const layer=id=>current.layers.find(l=>l.id===id);
 assert.equal(layer('road-label').maxzoom,16,'legacy names stop before detailed 3D surfaces; never overlay facades');
 assert.equal(layer('street-sidewalk-surface').paint['fill-color'],'#fffefa');
 assert.equal(layer('street-asphalt-surface').paint['fill-color'],'#929a9e');
 assert(layer('street-asphalt').maxzoom<=layer('street-asphalt-surface').minzoom,'do not duplicate detailed/fallback streets');
 for(const id of ['street-name','street-stop-word']){
  assert.equal(layer(id).layout['text-pitch-alignment'],'map');assert.equal(layer(id).layout['text-rotation-alignment'],'map');
  assert.equal(layer(id).paint['text-color'],'#fff');
 }
 assert.deepEqual(layer('street-stop-word').layout['text-rotate'],['get','bearing']);
 for(const id of CYCLE_SURFACES)assert.equal(layer(id).layout.visibility,'none','existing cycle toggle owns visibility');
 assert.equal(layer('parts-3d').paint['fill-extrusion-vertical-gradient'],true);
 assert.equal(COLORS_3D.extrude,'#dcb29d','keep existing building base colour');
 assert(current.light.intensity<.3,'avoid the harsh prototype light');
 assert(!current.layers.some(l=>l.layout?.['fill-extrusion-rounded-corner-distance']),'do not change building geometry');
 console.log('PASS: optional daytime street source, white rounded-sidewalk surfaces, map-plane labels/STOP, cycling toggle and soft light');
})().catch(error=>{console.error(error);process.exitCode=1;});
