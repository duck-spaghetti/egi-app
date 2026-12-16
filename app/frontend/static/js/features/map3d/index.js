import {isPrivateCatalogue} from '../services/local-catalogue.js';
import {createPlaceFan} from "../map/place-fan.js";
import {constrainCoverage} from './coverage.js';
import {attachStreetNames} from './street-names.js';
import {createBridgeScene} from './bridge-scene.js';
import {createTransportScene} from '../transport-scene/index.js';
import {placeGroupCount,siteMarkers,USER_DOT_HTML,USER_DOT_LABEL} from "../map/pins.js";
import {clusterSites,clusterAppearance,CLUSTER_DISTANCE} from "./sites.js";
import {createPlaceMarker,layoutPlaceNames,PLACE_CLUSTER_ZOOM} from "../map/place-markers.js";
import {egiStyle,liftBridgeLabels,BASEMAP_BOUNDS} from "./style.js";
/** createMap3d: the 3D mode's map module, on MapLibre GL JS, with the current map's interface.
 *
 * mount, update(snapshot, list), attach(factory), center, contains, invalidate,
 * servicesVisible and dispose behave as in features/map/index.js. Services are upright,
 * keyboard-focusable HTML markers from the shared pin markup and site grouping; at
 * zoom < CLUSTER_MAX_ZOOM sites closer than CLUSTER_PX on screen form one cluster button.
 * Initial pitch 45°; rotation by buttons, compass reset and keyboard; explicit tilt control;
 * reduced motion respected. maplibre is the vendored module, pmtiles the reader
 * (both injected, so tests can pass fakes).
 */
const PROTOCOLS = new WeakSet(); // MapLibre instances with the pmtiles protocol registered
export const CLUSTER_PX = CLUSTER_DISTANCE, CLUSTER_MAX_ZOOM = PLACE_CLUSTER_ZOOM, TILT = 55, ROTATE_STEP = 30;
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
 let expandedKey=null,previousSelected=null;
 let state={},entries=[],visible=true,disposed=false,namesDirty=false,transportScene=null,bridgeScene=null;
 const runtime={map:null,markers:new Map(),user:null,bounds:null,cleanups:[]};
 const fan=createPlaceFan({enabled:()=>!state.choosingReference&&runtime.map?.getZoom()>=PLACE_CLUSTER_ZOOM,translate});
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
   pitch:45,maxPitch:60,touchPitch:false,pitchWithRotate:false,
   // Attributions (CTRN Regione Lazio, OpenStreetMap, Protomaps) always shown in full.
   attributionControl:{compact:false},fadeDuration:reduceMotion?0:300,
   // Pixel ratio capped at 2 (3x screens would draw 2.25 times the pixels for no visible
   // gain), antialiasing only below 2x, a bounded tile cache, the city's bounds, no world copies.
   pixelRatio:Math.min(devicePixelRatio,2),canvasContextAttributes:{antialias:devicePixelRatio<2},
   maxTileCacheSize:120,renderWorldCopies:false,maxBounds:runtime.bounds,minZoom:10,maxZoom:19,
  });
  runtime.cleanups.push(constrainCoverage(map,runtime.bounds));
  map.addControl(new maplibre.NavigationControl({visualizePitch:true,showCompass:true,showZoom:true}),"top-left");
  map.addControl(controls(),"top-left");
  map.on("click",event=>{
   if(event.originalEvent?.target?.closest?.(".place-marker"))return;
   expandedKey=null;render();emit("dismissPlace");
   if(!state.choosingReference)return;
   event.egiReferencePicked=true;
   emit("pickedReference",{lat:event.lngLat.lat,lng:event.lngLat.lng,label:"Punto scelto sulla mappa"});
  });
  map.on("move",()=>fan.close());
  map.on("resize",()=>fan.close());
  map.on("moveend",render);
  map.on('moveend',()=>{const point=map.getCenter();emit('cameraChanged',{lat:point.lat,lng:point.lng});});
  map.on("move",queueNameLayout);
  map.on("render",flushNameLayout);
  runtime.cleanups.push(()=>{map.off("move",queueNameLayout);map.off("render",flushNameLayout);cancelNameLayout();});
  if(maplibre.MercatorCoordinate)transportScene=createTransportScene({map,maplibre,onStopSelect:key=>map.fire("egi:stopselect",{key})});
  watchBudget(map);
  map.on("load",()=>{
   if(disposed)return;
   if(map.getStyle)runtime.cleanups.push(liftBridgeLabels(map));
   if(context.map3d.roadDetails)runtime.cleanups.push(attachStreetNames(map));
   if((context.map3d.flatBridgeMesh||context.map3d.bridgeMesh)&&maplibre.MercatorCoordinate)bridgeScene=createBridgeScene({map,maplibre,base,
    version:context.map3d.version,descriptor:context.map3d.flatBridgeMesh||context.map3d.bridgeMesh,flat:Boolean(context.map3d.flatBridgeMesh),onVersionConflict:()=>emit('map3dVersionConflict',{})});
   render();
  });
  // The drawing itself is decorative: services, controls and attributions are separate HTML.
  const canvas=map.getCanvas?.();canvas?.setAttribute("aria-hidden","true");canvas?.removeAttribute?.("role");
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

 /** Rotate left/right and tilt: explicit buttons, labelled, keyboard reachable. */
 function controls() {
  let box=null;
  const button=(key,fallback,glyph,action)=>{
   const b=document.createElement("button");b.type="button";b.className=`map3d-ctrl ${key}`;
   const label=t(`map.map3d.${key}`,fallback);b.title=label;b.setAttribute("aria-label",label);b.textContent=glyph;
   b.addEventListener("click",action);return b;
  };
  const rotate=by=>{const bearing=runtime.map.getBearing()+by;reduceMotion?runtime.map.setBearing(bearing):runtime.map.rotateTo(bearing,{duration:300});};
  return {onAdd(){
   box=document.createElement("div");box.className="maplibregl-ctrl maplibregl-ctrl-group map3d-controls";
   const tilt=button("tilt","Inclina la vista","⛰",()=>{
    const flat=runtime.map.getPitch()<1;move({pitch:flat?TILT:0});tilt.setAttribute("aria-pressed",String(flat));
   });
   tilt.setAttribute("aria-pressed",String(runtime.map.getPitch()>=1));
   runtime.map.on("pitchend",()=>tilt.setAttribute("aria-pressed",String(runtime.map.getPitch()>=1)));
   for(const b of [button("rotate_left","Ruota a sinistra","⟲",()=>rotate(-ROTATE_STEP)),button("rotate_right","Ruota a destra","⟳",()=>rotate(ROTATE_STEP)),tilt])box.append(b);
   return box;
  },onRemove(){box?.remove();}};
 }

 /** Keep a selected site reachable while grouping other nearby sites. */
 function cluster(entries) {
  const selected=entries.filter(site=>site.key===expandedKey||site.serviceIds.includes(String(state.selectedId)));
  const rest=entries.filter(site=>!selected.includes(site));
  return [...selected.map(site=>({site,members:[site]})),...clusterSites(rest,p=>runtime.map.project(p),runtime.map.getZoom(),CLUSTER_MAX_ZOOM)];
 }

 function wrap(el){const box=document.createElement("div");box.className="map3d-marker";box.append(el);return box;}

 /** Cancel the pending gesture write before settled layout or teardown takes ownership. */
 function cancelNameLayout(){namesDirty=false;}

 /** Coalesce camera updates after MapLibre has positioned its source-anchored markers. */
 function queueNameLayout(){if(!disposed&&visible)namesDirty=true;}
 function flushNameLayout(){if(namesDirty){namesDirty=false;layoutNames();}}
 function layoutNames(){
 fan.reconcile(state.selectedId);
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
   for(const {site,members} of cluster(onscreen)){
    const count=members.length,lngLat=count>1?[members.reduce((a,m)=>a+m.lng,0)/count,members.reduce((a,m)=>a+m.lat,0)/count]:[site.lng,site.lat];
    const key=count===1?site.key:`cluster:${members.map(s=>s.key).sort().join('|')}`;
    let entry=runtime.markers.get(key);
    if(!entry){
     entry={data:null};let el;
     if(count>1){
      el=document.createElement('button');el.type='button';el.className='map3d-cluster';
      el.addEventListener('click',event=>{event?.stopPropagation?.();move({center:entry.data.lngLat,zoom:Math.min(map.getZoom()+2,CLUSTER_MAX_ZOOM)});});
     }else{
      entry.view=createPlaceMarker({fan,onExpand:value=>{expandedKey=value===false?null:entry.data.site.key;render();if(value===false)emit('dismissPlace');},onChoose:payload=>emit('choose',payload)});
      el=entry.view.el;
     }
     entry.el=el;
     entry.marker=new maplibre.Marker({element:wrap(el),anchor:'center',pitchAlignment:'viewport',rotationAlignment:'viewport'}).setLngLat(lngLat).addTo(map);
    }
    if(entry.data&&(entry.data.lngLat[0]!==lngLat[0]||entry.data.lngLat[1]!==lngLat[1]))entry.marker.setLngLat(lngLat);
    entry.data={site,lngLat};
    if(count>1){
     const groups=placeGroupCount(members);entry.el.textContent=String(groups);const appearance=clusterAppearance(groups);
     entry.el.style.width=`${appearance.size}px`;entry.el.style.height=`${appearance.size}px`;
     entry.el.style.background=appearance.background;entry.el.style.color=appearance.ink;
     entry.el.setAttribute('aria-label',isPrivateCatalogue(context)?`${groups} gruppi di schede/indirizzi da verificare · ${count} ancore osservate: avvicina`:translate('map.map3d.cluster',{count},`${count} luoghi in quest’area: avvicina`));
    }else{
     entry.view.update(site);entry.view.expanded(site.key===expandedKey);
     entry.marker.getElement().style.zIndex=site.key===expandedKey?'25':'20';
    }
    next.set(key,entry);
   }
  }
  for(const [key,entry] of runtime.markers)if(!next.has(key))entry.marker.remove();
  runtime.markers=next;fan.reconcile(state.selectedId);layoutNames();
  runtime.user?.remove();runtime.user=null;
  if(state.userLoc){
   const dot=document.createElement('div');dot.innerHTML=USER_DOT_HTML;dot.setAttribute('role','img');dot.setAttribute('aria-label',USER_DOT_LABEL);
   runtime.user=new maplibre.Marker({element:dot,anchor:'center'}).setLngLat([state.userLoc.lng,state.userLoc.lat]).addTo(map);
  }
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
  const box=runtime.map.getContainer?.();const width=box?.clientWidth||725,height=box?.clientHeight||741;
  move({center:[lng,lat],zoom:17.5,pitch:TILT,offset:width>=960?[Math.min(220,width*.18),0]:[0,-height*.25],duration:reduceMotion?0:650});
 }
 function servicesVisible(value){fan.close();visible=Boolean(value);render();}
 function dispose(){
  fan.dispose();
  disposed=true;
  for(const clean of runtime.cleanups.splice(0))clean();
  for(const entry of runtime.markers.values())entry.marker.remove();
  runtime.markers.clear();runtime.user?.remove();runtime.user=null;
  bridgeScene?.dispose();bridgeScene=null;
  transportScene?.dispose();transportScene=null;
  runtime.map?.remove();runtime.map=null;
 }
 return {mount,update,attach,center,contains,focusService,clearSelection(){expandedKey=null;render();},invalidate:()=>runtime.map?.resize(),servicesVisible,dispose,
  bridgeStats:()=>bridgeScene?.stats(),markerCount:()=>runtime.markers.size};
}
