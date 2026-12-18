import {isPrivateCatalogue} from '../services/local-catalogue.js';
import {createPlaceFan} from "./place-fan.js";
import {placeGroupCount,siteMarkers,PIN_SIZE,PIN_ANCHOR,positionMarkers,USER_DOT_SIZE} from "./pins.js";
import {createPlaceMarker,layoutPlaceNames,PLACE_CLUSTER_ZOOM} from "./place-markers.js";
/** createMap owns its behavior; dependencies and snapshots are explicit. */
export function createMap({context,sites,describe,emit,translate=(key,params,fallback)=>fallback,leaflet=L}) {
const L=leaflet;
let state={},expandedKey=null,previousSelected=null,entries=new Map();const runtime={map:null,markersLayer:null,cityBounds:null,positions:[]};
const fan=createPlaceFan({enabled:()=>!state.choosingReference&&runtime.map?.getZoom()>=PLACE_CLUSTER_ZOOM,translate});
function initMap() {
  runtime.cityBounds = L.latLngBounds(
    [Number(context.boundsSouth), Number(context.boundsWest)],
    [Number(context.boundsNorth), Number(context.boundsEast)]
  );
  const cityCenter = [Number(context.latitude), Number(context.longitude)];

  runtime.map = L.map("map", {
    zoomControl: false,zoomSnap:.25,
    attributionControl: true,
    maxBounds: runtime.cityBounds,
    maxBoundsViscosity: 1,
    worldCopyJump: false,
  }).setView(cityCenter, Number(context.zoom));
  runtime.map.attributionControl.setPrefix(false);

  L.tileLayer(context.tileUrl || "https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxNativeZoom:19,maxZoom:20,
    noWrap: true,
  }).addTo(runtime.map);

  if (typeof L.markerClusterGroup === "function") {
    runtime.markersLayer = L.markerClusterGroup({
      showCoverageOnHover: false,
      ...(isPrivateCatalogue(context)?{iconCreateFunction:cluster=>{
       const markers=cluster.getAllChildMarkers(),count=placeGroupCount(markers.map(marker=>({placeGroupKeys:marker.options.egiPlaceGroupKeys}))),label=`${count} gruppi di schede/indirizzi da verificare · ${markers.length} ancore osservate`;
       return L.divIcon({html:`<div role="img" aria-label="${label}"><span>${count}</span></div>`,className:'marker-cluster marker-cluster-small',iconSize:[40,40]});
      }}:{}),
      spiderfyOnMaxZoom: true,
      disableClusteringAtZoom: PLACE_CLUSTER_ZOOM,
      maxClusterRadius: 42,
    });
  } else {
    runtime.markersLayer = L.layerGroup();
  }
  runtime.markersLayer.addTo(runtime.map);
  runtime.map.setView(cityCenter, Number(context.zoom));
  const minCityZoom = runtime.map.getBoundsZoom(runtime.cityBounds, true, [18, 18]);
  runtime.map.setMinZoom(Math.max(9, minCityZoom));
  runtime.map.on("resize", () => runtime.map.setMinZoom(Math.max(9, runtime.map.getBoundsZoom(runtime.cityBounds, true, [18,18]))));
  runtime.map.setMaxBounds(runtime.cityBounds);
  runtime.map.panInsideBounds(runtime.cityBounds, { animate: false });
  runtime.map.on("click", event=>{
    if(event.originalEvent?.target?.closest?.(".place-marker"))return;
    expandedKey=null;refreshExpansion();emit("dismissPlace");
    if (!state.choosingReference) return;
    emit("pickedReference",{lat:event.latlng.lat,lng:event.latlng.lng,label:"Punto scelto sulla mappa"});
  });
  runtime.map.on("move resize",()=>fan.close());
  runtime.map.on("move zoomend animationend",layoutNames);
  runtime.map.on('move moveend',()=>{const point=runtime.map.getCenter();emit('cameraChanged',{lat:point.lat,lng:point.lng});});
  runtime.markersLayer.on?.("animationend",layoutNames);
}

function renderMarkers(list) {
  runtime.markersLayer.clearLayers();
  if (!runtime.map.hasLayer(runtime.markersLayer)) runtime.markersLayer.addTo(runtime.map);
  const next=new Map();
  siteMarkers(list,{sites,describe,translate,selectedId:state.selectedId}).forEach(site=>{
    const key=site.viewKey||site.serviceIds.slice().sort().join(',');
    let entry=entries.get(key);
    if(!entry){
      entry={site};
      entry.view=createPlaceMarker({fan,onExpand:value=>{expandedKey=value===false?null:key;refreshExpansion();if(value===false)emit("dismissPlace");},onChoose:payload=>emit('choose',payload)});
      entry.marker=L.marker([site.lat,site.lng],{icon:L.divIcon({className:'place-leaflet',html:entry.view.el,iconSize:PIN_SIZE,iconAnchor:PIN_ANCHOR}),keyboard:false,bubblingMouseEvents:false,egiPlaceGroupKeys:site.placeGroupKeys});
    }
    if(entry.site.lat!==site.lat||entry.site.lng!==site.lng)entry.marker.setLatLng([site.lat,site.lng]);
    entry.site=site;entry.view.update(site);next.set(key,entry);runtime.markersLayer.addLayer(entry.marker);
  });
  entries=next;fan.reconcile(state.selectedId);
  if(state.selectedId!==previousSelected){
   previousSelected=state.selectedId;
   expandedKey=[...entries].find(([,entry])=>entry.site.serviceIds.includes(String(state.selectedId)))?.[0]||expandedKey;
  }
  if(expandedKey&&!entries.has(expandedKey))expandedKey=null;
  refreshExpansion();
  runtime.positions.forEach(marker=>marker.remove());
  runtime.positions=positionMarkers(state,translate).map(point=>{
   const marker=L.marker([point.lat,point.lng],{icon:L.divIcon({className:'',html:point.html,iconSize:USER_DOT_SIZE,iconAnchor:[9,9]}),keyboard:false,alt:point.label}).addTo(runtime.map);
   marker.getElement?.()?.setAttribute('role','img');marker.getElement?.()?.setAttribute('aria-label',point.label);return marker;
  });
}

/** Expand at most one card without rebuilding markers or losing keyboard focus. */
function refreshExpansion(){
 for(const [key,entry] of entries){entry.view.expanded(key===expandedKey);entry.marker.setZIndexOffset?.(key===expandedKey?1000:0);}
 layoutNames();
}
/** Leaflet owns projection; the shared name placer owns visibility and card bounds. */
function layoutNames(){
 fan.reconcile(state.selectedId);
 const map=runtime.map;if(!map?.latLngToContainerPoint)return;
 const size=map.getSize();const labels=[];
 for(const [key,entry] of entries){
  const shown=runtime.markersLayer.getVisibleParent?.(entry.marker);
  if(shown&&shown!==entry.marker)continue;
  labels.push({key,site:entry.site,view:entry.view,point:map.latLngToContainerPoint([entry.site.lat,entry.site.lng]),expanded:key===expandedKey});
 }
 layoutPlaceNames(labels,{width:size.x,height:size.y,zoom:map.getZoom(),panBy:offset=>map.panBy?.(offset,{animate:false})});
}

function isWithinCityBounds(lat, lng) {
  return runtime.cityBounds ? runtime.cityBounds.contains(L.latLng(lat, lng)) : true;
}

function update(snapshot,list){state=snapshot;if(runtime.map)renderMarkers(list);}
function attach(factory){return factory(runtime.map);}
function center(lat,lng){if(runtime.map && isWithinCityBounds(lat,lng))runtime.map.setView([lat,lng],13);}
/** Centre the selected foot in the map area left visible by its half-height preview. */
function focusService(lat,lng){
 if(!runtime.map||!isWithinCityBounds(lat,lng))return;
 const size=runtime.map.getSize();
 runtime.map.setView([lat,lng],Math.max(runtime.map.getZoom(),16),{animate:false});
 runtime.map.panBy(size.x>=960?[-Math.min(220,size.x*.18),0]:[0,size.y*.25],{animate:false});
}
function dispose(){fan.dispose();entries.clear();const container=runtime.map?.getContainer?.();runtime.map?.remove();if(container){String(container.className).split(/\s+/).filter(name=>name.startsWith('leaflet-')).forEach(name=>container.classList.remove(name));container.removeAttribute('tabindex');}runtime.map=null;runtime.markersLayer=null;runtime.positions=[];}

return {mount:initMap,update,attach,center,focusService,clearSelection(){expandedKey=null;refreshExpansion();},contains:isWithinCityBounds,invalidate:()=>runtime.map?.invalidateSize(),servicesVisible(visible){fan.close();if(visible)runtime.map.addLayer(runtime.markersLayer);else runtime.map.removeLayer(runtime.markersLayer);},dispose};
}
