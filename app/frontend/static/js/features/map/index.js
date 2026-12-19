import {siteMarkers,PIN_SIZE,PIN_ANCHOR,positionMarkers,USER_DOT_SIZE} from './pins.js';
import {createPlaceMarker,layoutPlaceNames} from './place-markers.js';
import {clusterSites,updateGroupButton,clusterKey,expandCluster,clusterZoom} from './grouping.js';
/** Own the lightweight Leaflet renderer, sharing identities, footprints and chooser with GL. */
export function createMap({context,sites,describe,emit,translate=(_key,_params,fallback)=>fallback,leaflet=L}){
 const L=leaflet,runtime={map:null,markersLayer:null,cityBounds:null,positions:[],positionKey:null};
 let state={},entries=new Map(),currentSites=[],expandedKey=null,previousSelected=null,fanKey=null,fanCameraMove=false,pendingFan=null;
 function initMap(){
  runtime.cityBounds=L.latLngBounds([Number(context.boundsSouth),Number(context.boundsWest)],[Number(context.boundsNorth),Number(context.boundsEast)]);
  const center=[Number(context.latitude),Number(context.longitude)];
  const map=runtime.map=L.map('map',{zoomControl:false,zoomSnap:.25,attributionControl:true,maxBounds:runtime.cityBounds,maxBoundsViscosity:1,worldCopyJump:false}).setView(center,Number(context.zoom));
  map.attributionControl.setPrefix(false);
  L.tileLayer(context.tileUrl||'https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',maxNativeZoom:19,maxZoom:20,noWrap:true}).addTo(map);
  runtime.markersLayer=L.layerGroup();runtime.markersLayer.addTo(map);
  const minimum=()=>map.setMinZoom(Math.max(9,map.getBoundsZoom(runtime.cityBounds,true,[18,18])));minimum();map.on('resize',minimum);map.setMaxBounds(runtime.cityBounds);map.panInsideBounds(runtime.cityBounds,{animate:false});
  map.on('click',event=>{if(event.originalEvent?.target?.closest?.('.place-marker,.map-card-cluster'))return;expandedKey=null;fanKey=null;renderMarkers();emit('dismissPlace');if(state.choosingReference)emit('pickedReference',{lat:event.latlng.lat,lng:event.latlng.lng,label:translate('map.position',{},'La mia posizione')});});
  map.on('movestart zoomstart',()=>{if(fanKey&&!fanCameraMove){fanKey=null;renderMarkers();}});
  map.on('dragstart',()=>{fanCameraMove=false;if(fanKey){fanKey=null;renderMarkers();}});
  map.on('move zoomend resize',renderMarkers);
  map.on('moveend',()=>{if(pendingFan){fanKey=pendingFan;pendingFan=null;renderMarkers();}});
  map.on('move moveend',()=>{const point=map.getCenter();emit('cameraChanged',{lat:point.lat,lng:point.lng});});
 }
 /** Reconcile geographic clusters; only explicit activation expands inseparable or maximum-zoom site targets. */
 function renderMarkers(){
  const map=runtime.map;if(!map||!map.latLngToContainerPoint)return;
  const size=map.getSize?.(),visible=size?currentSites.filter(site=>{const p=map.latLngToContainerPoint([site.lat,site.lng]);return p.x>=-80&&p.x<=size.x+80&&p.y>=-80&&p.y<=size.y+80;}):currentSites;
  const next=new Map();
  const groups=clusterSites(visible,([lng,lat])=>map.latLngToContainerPoint([lat,lng]));
  if(fanKey&&!groups.some(group=>clusterKey(group)===fanKey))fanKey=null;
  for(const group of groups.flatMap(group=>fanKey===clusterKey(group)?expandCluster(group,point=>{const p=map.containerPointToLatLng([point.x,point.y]);return [p.lng,p.lat];},{width:size.x,height:size.y}):[group])){
   const {site,members,lngLat}=group,clustered=members.length>1,key=group.displayKey||(clustered?clusterKey(group):site.key);
   let entry=entries.get(key);
   if(!entry){
    entry={group};let element;
    if(clustered){element=document.createElement('button');element.type='button';element.className='map-card-cluster';element.addEventListener('click',event=>{
     event.stopPropagation?.();
     const zoom=clusterZoom(entry.group,map.getZoom(),map.getMaxZoom());
     if(zoom===null){fanKey=clusterKey(entry.group);renderMarkers();[...entries.values()].find(e=>e.group.spider)?.view.dot.focus();}
     else {pendingFan=zoom>=map.getMaxZoom()-.01?clusterKey(entry.group):null;map.setView(entry.group.lngLat.slice().reverse(),zoom,{animate:false});}


    });}
    else{entry.view=createPlaceMarker({onExpand:value=>{expandedKey=value===false?null:key;if(value===false){const parent=fanKey;fanKey=null;renderMarkers();entries.get(parent)?.element.focus();emit('dismissPlace');}},onChoose:payload=>emit('choose',payload)});element=entry.view.el;}
    entry.element=element;entry.marker=L.marker([lngLat[1],lngLat[0]],{icon:L.divIcon({className:'place-leaflet',html:element,iconSize:PIN_SIZE,iconAnchor:PIN_ANCHOR}),keyboard:false,bubblingMouseEvents:false});runtime.markersLayer.addLayer(entry.marker);
   }
   entry.group=group;if(!entry.lngLat||entry.lngLat[0]!==lngLat[0]||entry.lngLat[1]!==lngLat[1])entry.marker.setLatLng([lngLat[1],lngLat[0]]);entry.lngLat=lngLat;
   const selected=members.some(site=>site.serviceIds.includes(String(state.selectedId)));
   if(clustered)updateGroupButton(entry.element,members,state.selectedId,translate);else{entry.view.update(site);entry.view.spider(group.spider?{x:map.latLngToContainerPoint([site.lat,site.lng]).x-group.point.x,y:map.latLngToContainerPoint([site.lat,site.lng]).y-group.point.y}:null);entry.view.expanded(selected||key===expandedKey);}
   if(entry.selected!==selected)entry.marker.setZIndexOffset?.(selected?1000:0);entry.selected=selected;next.set(key,entry);
  }
  for(const [key,entry]of entries)if(!next.has(key))runtime.markersLayer.removeLayer(entry.marker);entries=next;layoutNames();renderPositions();
 }
 function renderPositions(){
  const points=positionMarkers(state,translate),key=JSON.stringify(points);if(runtime.positionKey===key)return;runtime.positionKey=key;runtime.positions.forEach(marker=>marker.remove());
  runtime.positions=points.map(point=>{const marker=L.marker([point.lat,point.lng],{icon:L.divIcon({className:'',html:point.html,iconSize:USER_DOT_SIZE,iconAnchor:[9,9]}),keyboard:false,alt:point.label}).addTo(runtime.map);marker.getElement?.()?.setAttribute('role','img');marker.getElement?.()?.setAttribute('aria-label',point.label);return marker;});
 }
 function layoutNames(){
  const map=runtime.map;if(!map?.getSize)return;const size=map.getSize(),labels=[];
  for(const [key,entry]of entries)if(entry.view)labels.push({key,site:entry.group.site,view:entry.view,point:map.latLngToContainerPoint(entry.group.lngLat.slice().reverse()),expanded:entry.group.site.serviceIds.includes(String(state.selectedId))||key===expandedKey});
  layoutPlaceNames(labels,{width:size.x,height:size.y,zoom:map.getZoom()});
 }
 function contains(lat,lng){return runtime.cityBounds?runtime.cityBounds.contains(L.latLng(lat,lng)):true;}
 function update(snapshot,list){state=snapshot;currentSites=siteMarkers(list,{sites,describe,translate,selectedId:state.selectedId}).map(site=>({...site,key:site.viewKey||site.serviceIds.slice().sort().join(',')}));if(state.selectedId!==previousSelected){previousSelected=state.selectedId;expandedKey=null;}renderMarkers();}
 function center(lat,lng){if(runtime.map&&contains(lat,lng))runtime.map.setView([lat,lng],13);}
 /** Recenter and zoom to a member while retaining the open fan. */
 function focusService(lat,lng){
  if(!runtime.map||!contains(lat,lng))return;
  const candidates=fanKey?[...entries].filter(([,e])=>e.group.spider&&e.group.site.lat===lat&&e.group.site.lng===lng):[];
  const fan=(candidates.find(([key])=>key===expandedKey)||candidates.find(([,e])=>e.group.site.serviceIds.includes(String(state.selectedId)))||candidates[0])?.[1];
  const target=fan?fan.group.lngLat:[lng,lat],size=runtime.map.getSize();
  fanCameraMove=Boolean(fan);
  try{runtime.map.setView(target.slice().reverse(),Math.max(runtime.map.getZoom(),16),{animate:false});runtime.map.panBy(size.x>=960?[-Math.min(220,size.x*.18),0]:[0,size.y*.25],{animate:false});}
  finally{fanCameraMove=false;}
 }

 function dispose(){entries.clear();currentSites=[];const container=runtime.map?.getContainer?.();runtime.map?.remove();if(container){String(container.className).split(/\s+/).filter(name=>name.startsWith('leaflet-')).forEach(name=>container.classList.remove(name));container.removeAttribute('tabindex');}runtime.map=null;runtime.markersLayer=null;runtime.positions=[];}
 return {mount:initMap,update,attach:factory=>factory(runtime.map),center,focusService,contains,invalidate:()=>runtime.map?.invalidateSize(),clearSelection(){expandedKey=null;fanKey=null;renderMarkers();},servicesVisible(visible){if(visible)runtime.map.addLayer(runtime.markersLayer);else runtime.map.removeLayer(runtime.markersLayer);},dispose};
}
