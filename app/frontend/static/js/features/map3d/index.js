import {TILT,ROTATE_STEP} from '../map/camera.js';
export {TILT,ROTATE_STEP};
import {constrainCoverage} from './coverage.js';
import {attachStreetNames} from './street-names.js';
import {createBridgeScene} from './bridge-scene.js';
import {createTransportScene} from '../transport-scene/index.js';
import {siteMarkers,positionMarkers} from "../map/pins.js";
import {clusterSites,updateGroupButton,CLUSTER_DISTANCE,clusterKey,expandCluster,canExpandCluster} from "../map/grouping.js";
import {createPlaceMarker,layoutPlaceNames} from "../map/place-markers.js";
import {egiStyle,liftBridgeLabels,BASEMAP_BOUNDS} from "./style.js";
/** createMap3d: the 3D mode's map module, on MapLibre GL JS, with the current map's interface.
 *
 * mount, update(snapshot, list), attach(factory), center, contains, invalidate,
 * servicesVisible and dispose behave as in features/map/index.js. Services are upright,
 * keyboard-focusable HTML markers from the shared pin markup and site grouping;
 * overlapping maximum-size symbol footprints form compact zoom clusters at any zoom;
 * only a single site with several services opens its card chooser.
 * Initial pitch 55°; rotation by buttons, compass reset and keyboard; explicit tilt control;
 * reduced motion respected. maplibre is the vendored module, pmtiles the reader
 * (both injected, so tests can pass fakes).
 */
const PROTOCOLS = new WeakSet(); // MapLibre instances with the pmtiles protocol registered
export const CLUSTER_PX = CLUSTER_DISTANCE;
// Budget (spec, Performance): at least 30 fps while moving, JS memory under 150 MB.
export const MIN_FPS = 30, MAX_HEAP_MB = 150, BUDGET_SAMPLES = 3;

/** Median of the fps samples and the heap (MB, where the browser reports it): over budget or not. */
export function overBudget(samples, heapMb) {
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : Infinity;
  return {fps: Math.round(median), heapMb, over: median < MIN_FPS || (heapMb !== null && heapMb > MAX_HEAP_MB)};
}

export function createMap3d({context,sites,describe,emit,maplibre,pmtiles,translate=(key,params,fallback)=>fallback||key,
  reduceMotion=Boolean(globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches),
  devicePixelRatio=globalThis.devicePixelRatio||1,origin=globalThis.location?.origin||"",
  frame=globalThis.requestAnimationFrame?.bind(globalThis),cancelFrame=globalThis.cancelAnimationFrame?.bind(globalThis),
  clock=()=>globalThis.performance?.now?.()??Date.now(),heap=()=>globalThis.performance?.memory?.usedJSHeapSize??null}) {
 let expandedKey=null,previousSelected=null,fanKey=null,fanCameraMove=false;
 let state={},entries=[],visible=true,disposed=false,namesDirty=false,transportScene=null,bridgeScene=null;
 const runtime={map:null,markers:new Map(),positions:[],positionKey:null,bounds:null,cleanups:[]};
 const t=(key,fallback)=>translate(key,{},fallback);
 // Camera coverage is the intersection of the chosen territory and retained tiles.
 const bounds=()=>[[Math.max(Number(context.boundsWest),BASEMAP_BOUNDS[0][0]),Math.max(Number(context.boundsSouth),BASEMAP_BOUNDS[0][1])],
  [Math.min(Number(context.boundsEast),BASEMAP_BOUNDS[1][0]),Math.min(Number(context.boundsNorth),BASEMAP_BOUNDS[1][1])]];
 const move=options=>reduceMotion?runtime.map.jumpTo(options):runtime.map.easeTo({duration:500,...options});

 function mount() {
  if(runtime.map||disposed)return;
  const base=new URL(context.map3d.base,origin||"http://localhost").href;
  if(pmtiles&&!PROTOCOLS.has(maplibre)){maplibre.addProtocol("pmtiles",new pmtiles.Protocol().tile);PROTOCOLS.add(maplibre);}
  runtime.bounds=bounds();
  const map=runtime.map=new maplibre.Map({
   container:"map",style:egiStyle(base,Boolean(context.map3d.bridgeMesh),context.map3d.roadDetails,Boolean(context.map3d.flatBridgeMesh)),
   center:[Number(context.longitude),Number(context.latitude)],zoom:Math.max(Number(context.zoom)||12,11),
   pitch:TILT,maxPitch:TILT,touchPitch:false,pitchWithRotate:false,
   // Attributions (CTRN Regione Lazio, OpenStreetMap, Protomaps) always shown in full.
   attributionControl:{compact:false},fadeDuration:reduceMotion?0:300,
   // Pixel ratio capped at 2 (3x screens would draw 2.25 times the pixels for no visible
   // gain), antialiasing only below 2x, a bounded tile cache, the city's bounds, no world copies.
   pixelRatio:Math.min(devicePixelRatio,2),canvasContextAttributes:{antialias:devicePixelRatio<2},
   maxTileCacheSize:120,renderWorldCopies:false,maxBounds:runtime.bounds,minZoom:10,maxZoom:19,
  });
  // Startup/resource failures are asynchronous in GL; recovery remains an explicit choice.
  let loaded=false,failed=false;
  const fail=()=>{if(disposed||failed)return;failed=true;if(context.view)context.view.failed=true;emit('engineFailed',{mode:'3d'});};
  const startupError=event=>{if(!loaded&&(!event.sourceId||event.sourceId==='basemap'))fail();};
  map.on('error',startupError);
  const canvas=map.getCanvas?.();canvas?.addEventListener?.('webglcontextlost',fail);
  runtime.cleanups.push(()=>{map.off('error',startupError);canvas?.removeEventListener?.('webglcontextlost',fail);});
  runtime.cleanups.push(constrainCoverage(map,runtime.bounds));
  map.on("click",event=>{
   if(event.originalEvent?.target?.closest?.(".place-marker,.map-card-cluster"))return;
   expandedKey=null;fanKey=null;render();emit("dismissPlace");
   if(!state.choosingReference)return;
   event.egiReferencePicked=true;
   emit("pickedReference",{lat:event.lngLat.lat,lng:event.lngLat.lng,label:t("map.position","La mia posizione")});
  });
  map.on("movestart",()=>{if(fanKey&&!fanCameraMove){fanKey=null;render();}});
  map.on("moveend",()=>{fanCameraMove=false;render();});
  for(const name of ['dragstart','zoomstart','rotatestart','pitchstart'])map.on(name,()=>{if(name==='zoomstart'&&fanCameraMove)return;fanCameraMove=false;if(fanKey){fanKey=null;render();}});
  const cameraChanged=()=>{const point=map.getCenter();emit('cameraChanged',{lat:point.lat,lng:point.lng});};map.on('move',cameraChanged);map.on('moveend',cameraChanged);
  map.on("move",queueNameLayout);
  map.on("render",flushNameLayout);
  runtime.cleanups.push(()=>{map.off("move",queueNameLayout);map.off("render",flushNameLayout);cancelNameLayout();});
  if(maplibre.MercatorCoordinate)transportScene=createTransportScene({map,maplibre,onStopSelect:key=>map.fire("egi:stopselect",{key})});
  watchBudget(map);
  map.on("load",()=>{
   if(disposed)return;
   loaded=true;
   if(map.getStyle)runtime.cleanups.push(liftBridgeLabels(map));
   if(context.map3d.roadDetails)runtime.cleanups.push(attachStreetNames(map));
   if((context.map3d.flatBridgeMesh||context.map3d.bridgeMesh)&&maplibre.MercatorCoordinate)bridgeScene=createBridgeScene({map,maplibre,base,
    version:context.map3d.version,descriptor:context.map3d.flatBridgeMesh||context.map3d.bridgeMesh,flat:Boolean(context.map3d.flatBridgeMesh),onVersionConflict:()=>emit('map3dVersionConflict',{})});
   render();
  });
  // The drawing itself is decorative: services, controls and attributions are separate HTML.
  canvas?.setAttribute("aria-hidden","true");canvas?.removeAttribute?.("role");
 }

 /** Measure fps while the map moves; after BUDGET_SAMPLES moves, report once if below budget. */
 function watchBudget(map) {
  if(!frame)return;
  const samples=[];let frames=0,start=0,id=null,done=false;
  const loop=()=>{frames++;id=frame(loop);};
  map.on("movestart",()=>{if(done)return;frames=0;start=clock();cancelFrame?.(id);id=frame(loop);});
  map.on("moveend",()=>{
   if(done||id===null)return;
   cancelFrame?.(id);id=null;
   const seconds=(clock()-start)/1000;
   if(seconds>=0.5&&map.getZoom()>=14)samples.push(frames/seconds);
   if(samples.length<BUDGET_SAMPLES)return;
   done=true;
   const bytes=heap();const result=overBudget(samples,bytes===null?null:Math.round(bytes/1048576));
   if(result.over)emit("map3dBudget",result);
  });
  runtime.cleanups.push(()=>{done=true;cancelFrame?.(id);});
 }

 function wrap(el){const box=document.createElement("div");box.className="map3d-marker";box.append(el);return box;}

 /** Cancel the pending gesture write before settled layout or teardown takes ownership. */
 function cancelNameLayout(){namesDirty=false;}

 /** Coalesce camera updates after MapLibre has positioned its source-anchored markers. */
 function queueNameLayout(){if(!disposed&&visible)namesDirty=true;}
 function flushNameLayout(){if(namesDirty){namesDirty=false;render();}}
 function layoutNames(){
  if(!runtime.map)return;
  const box=runtime.map.getContainer?.();
  const names=[];
  for(const entry of runtime.markers.values())if(entry.view){
   names.push({key:entry.data.site.key,site:entry.data.site,view:entry.view,
    point:runtime.map.project(entry.data.lngLat),expanded:entry.data.site.key===expandedKey});
  }
  layoutPlaceNames(names,{width:box?.clientWidth||1280,height:box?.clientHeight||800,zoom:runtime.map.getZoom(),panBy:offset=>runtime.map.panBy?.(offset,{duration:0})});
 }

 /** Reuse marker/button identities and update only content changed by the public snapshot. */
 function render(){
  cancelNameLayout();const map=runtime.map;if(!map||disposed)return;
  const next=new Map();
  if(visible){
   const viewport=map.getContainer?.(),width=viewport?.clientWidth||Infinity,height=viewport?.clientHeight||Infinity;
   const onscreen=width===Infinity?entries:entries.filter(site=>{
    const p=map.project([site.lng,site.lat]);return p.x>=-120&&p.x<=width+120&&p.y>=-120&&p.y<=height+120;
   });
   const groups=clusterSites(onscreen,p=>runtime.map.project(p));
   if(fanKey&&!groups.some(group=>clusterKey(group)===fanKey))fanKey=null;
   for(const group of groups.flatMap(group=>fanKey===clusterKey(group)?expandCluster(group,point=>{const p=map.unproject([point.x,point.y]);return [p.lng,p.lat];},{width,height}):[group])){
    const {site,members,lngLat}=group;
    const clustered=members.length>1;
    const key=group.displayKey||(!clustered?site.key:clusterKey(group));
    let entry=runtime.markers.get(key);
    if(!entry){
     entry={data:null};let el;
     if(clustered){
      el=document.createElement('button');el.type='button';el.className='map-card-cluster';
      el.addEventListener('click',event=>{
       event?.stopPropagation?.();
       if(map.getZoom()>=map.getMaxZoom()-.01||canExpandCluster(entry.data,{projectAtMax:maplibre.MercatorCoordinate?site=>{const p=maplibre.MercatorCoordinate.fromLngLat([site.lng,site.lat]),world=512*2**map.getMaxZoom();return {x:p.x*world,y:p.y*world};}:null,viewportHeight:map.getContainer?.()?.clientHeight||0,perspective:(map.getPitch?.()||0)>0})){fanKey=clusterKey(entry.data);render();[...runtime.markers.values()].find(e=>e.data.spider)?.view.dot.focus();}else move({center:entry.data.lngLat,zoom:Math.min(map.getMaxZoom(),map.getZoom()+2)});

      });
     }else{
      entry.view=createPlaceMarker({onExpand:value=>{expandedKey=value===false?null:entry.data.site.key;const parent=fanKey;if(value===false)fanKey=null;render();if(value===false){runtime.markers.get(parent)?.el.focus();emit('dismissPlace');}},onChoose:payload=>emit('choose',payload)});
      el=entry.view.el;
     }
     entry.el=el;
     entry.marker=new maplibre.Marker({element:wrap(el),anchor:'center',pitchAlignment:'viewport',rotationAlignment:'viewport'}).setLngLat(lngLat).addTo(map);
    }
    if(entry.data&&(entry.data.lngLat[0]!==lngLat[0]||entry.data.lngLat[1]!==lngLat[1]))entry.marker.setLngLat(lngLat);
    entry.data={...group,site,lngLat,members};
    if(clustered){
     updateGroupButton(entry.el,members,state.selectedId,translate);
     entry.marker.getElement().style.zIndex=members.some(site=>site.serviceIds.includes(String(state.selectedId)))?'25':'20';
    }else{
     entry.view.update(site);const original=map.project([site.lng,site.lat]);entry.view.spider(group.spider?{x:original.x-group.point.x,y:original.y-group.point.y}:null);entry.view.expanded(site.key===expandedKey);
     entry.marker.getElement().style.zIndex=site.key===expandedKey?'25':'20';
    }
    next.set(key,entry);
   }
  }
  for(const [key,entry] of runtime.markers)if(!next.has(key))entry.marker.remove();
  runtime.markers=next;layoutNames();
  const points=positionMarkers(state,translate),positionKey=JSON.stringify(points);if(positionKey===runtime.positionKey)return;runtime.positionKey=positionKey;
  runtime.positions.forEach(marker=>marker.remove());
  runtime.positions=points.map(point=>{const dot=document.createElement('div');dot.innerHTML=point.html;dot.setAttribute('role','img');dot.setAttribute('aria-label',point.label);return new maplibre.Marker({element:dot,anchor:'center'}).setLngLat([point.lng,point.lat]).addTo(map);});
 }

 function contains(lat,lng){
  const [[w,s],[e,n]]=runtime.bounds||bounds();
  return lat>=s&&lat<=n&&lng>=w&&lng<=e;
 }
 function update(snapshot,rows){
  state=snapshot;
  entries=siteMarkers(rows,{sites,describe,translate,selectedId:state.selectedId}).map(site=>({...site,key:site.viewKey||site.serviceIds.slice().sort().join(',')}));
  if(state.selectedId!==previousSelected){
   previousSelected=state.selectedId;
   expandedKey=entries.find(site=>site.serviceIds.includes(String(state.selectedId)))?.key||expandedKey;
  }
  if(expandedKey&&!entries.some(site=>site.key===expandedKey))expandedKey=null;
  render();
 }
 /** Layer factories receive the MapLibre map and the engine (so they pick their MapLibre version). */
 function attach(factory){return factory(runtime.map,{maplibre,transportScene});}
 function center(lat,lng){if(runtime.map&&contains(lat,lng))move({center:[lng,lat],zoom:Math.max(runtime.map.getZoom(),15)});}
 /** Centre an opened service at z17.5, tilted; reduced motion jumps immediately. */
 function focusService(lat,lng){
  if(!runtime.map||!contains(lat,lng))return;
  const candidates=fanKey?[...runtime.markers.values()].filter(e=>e.data.spider&&e.data.site.lat===lat&&e.data.site.lng===lng):[];
  const fan=candidates.find(e=>e.data.site.key===expandedKey)||candidates.find(e=>e.data.site.serviceIds.includes(String(state.selectedId)))||candidates[0];
  runtime.map.stop?.();fanCameraMove=Boolean(fan);
  const box=runtime.map.getContainer?.();const width=box?.clientWidth||725,height=box?.clientHeight||741;
  move({center:fan?fan.data.lngLat:[lng,lat],zoom:Math.max(runtime.map.getZoom(),17.5),pitch:runtime.map.getPitch(),offset:width>=960?[Math.min(220,width*.18),0]:[0,-height*.25],duration:reduceMotion?0:650});
  if(!runtime.map.isMoving?.())fanCameraMove=false;
 }
 function servicesVisible(value){visible=Boolean(value);render();}
 function dispose(){
  disposed=true;
  for(const clean of runtime.cleanups.splice(0))clean();
  for(const entry of runtime.markers.values())entry.marker.remove();
  runtime.markers.clear();runtime.positions.forEach(marker=>marker.remove());runtime.positions=[];
  bridgeScene?.dispose();bridgeScene=null;
  transportScene?.dispose();transportScene=null;
  runtime.map?.remove();runtime.map=null;
 }
 return {mount,update,attach,center,contains,focusService,clearSelection(){expandedKey=null;fanKey=null;render();},invalidate:()=>runtime.map?.resize(),servicesVisible,dispose,
  bridgeStats:()=>bridgeScene?.stats(),markerCount:()=>runtime.markers.size};
}
