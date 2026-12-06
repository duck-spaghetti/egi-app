/** Shared map/WebGL lifecycle fixture for legacy and flat bridge scenes. */
function fixture(){
 const constants=new Map(),live=new Set(),bindings=new Map(),sizes=new Map(),canvas=new EventTarget(),events=new Map(),layers=new Map(),sources=new Map();let next=1,lost=false,box=[12.49,41.89,12.51,41.91],draws=0,depthWrite=true,depthTest=true;const drawCalls=[];
 const gl=new Proxy({
  isContextLost:()=>lost,getParameter:key=>key===constants.get('DEPTH_WRITEMASK')?depthWrite:null,isEnabled:key=>key===constants.get('DEPTH_TEST')?depthTest:false,
  enable:key=>{if(key===constants.get('DEPTH_TEST'))depthTest=true;},disable:key=>{if(key===constants.get('DEPTH_TEST'))depthTest=false;},depthMask:value=>{depthWrite=value;},bindVertexArray:value=>bindings.set('vao',value),getShaderParameter:()=>true,getProgramParameter:()=>true,getUniformLocation:()=>null,
  bindBuffer:(target,buffer)=>bindings.set(target,buffer),bufferData:(target,data)=>sizes.set(bindings.get(target),data.byteLength),getBufferParameter:target=>sizes.get(bindings.get(target)),drawElements(mode,count,type,offset){draws++;drawCalls.push({vao:bindings.get('vao'),count,offset});}
 },{get(target,key){if(key in target)return target[key];if(/^[A-Z_0-9]+$/.test(key)){if(!constants.has(key))constants.set(key,next++);return constants.get(key);}if(key.startsWith('create'))return ()=>{const value={id:next++};live.add(value);return value;};if(key.startsWith('delete'))return value=>live.delete(value);return ()=>{};}});
 const map={isStyleLoaded:()=>true,getZoom:()=>17.5,getBounds:()=>({getWest:()=>box[0],getSouth:()=>box[1],getEast:()=>box[2],getNorth:()=>box[3]}),getCanvas:()=>canvas,
  getStyle:()=>({layers:[...layers.values()]}),getLayer:id=>layers.get(id),getSource:id=>sources.get(id),addSource:(id,value)=>sources.set(id,value),
  addLayer(layer){layers.set(layer.id,layer);layer.onAdd?.(map,gl);},removeLayer(id){const layer=layers.get(id);layers.delete(id);layer?.onRemove?.();},
  setLayoutProperty(id,key,value){layers.get(id).layout={...layers.get(id).layout,[key]:value};},getLayoutProperty:(id,key)=>layers.get(id)?.layout?.[key],setPaintProperty(id,key,value){if(layers.has(id))layers.get(id).paint={...layers.get(id).paint,[key]:value};},triggerRepaint(){},
  on(event,fn){if(!events.has(event))events.set(event,new Set());events.get(event).add(fn);},off(event,fn){events.get(event)?.delete(fn);},fire(event){for(const fn of [...events.get(event)||[]])fn();},
  render(){for(const layer of [...layers.values()])layer.render?.(gl,{defaultProjectionData:{mainMatrix:new Float64Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1])}});}
 };
 const maplibre={MercatorCoordinate:{fromLngLat:(coordinates,z=0)=>({x:coordinates[0],y:coordinates[1],z,meterInMercatorCoordinateUnits:()=>1})}};
 return {map,maplibre,gl,live,events,layers,sources,canvas,draws:()=>draws,drawCalls:()=>drawCalls,depthState:()=>({write:depthWrite,test:depthTest}),moveOutside(){box=[13,42,14,43];map.fire('move');},lose(){lost=true;canvas.dispatchEvent(new Event('webglcontextlost'));},restore(){lost=false;canvas.dispatchEvent(new Event('webglcontextrestored'));}};
}

async function settleScene(scene,map){
 // WebCrypto completion is asynchronous and may take more than two event-loop turns.
 for(let n=0;n<200&&!scene.stats().ready;n++){
  await new Promise(resolve=>setTimeout(resolve,5));map.render();
 }
}
module.exports={fixture,settleScene};
