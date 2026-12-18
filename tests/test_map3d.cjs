/** 3D mode on the page seam with a fake MapLibre: markers, selection, reference pick, dispose, view switch. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
function fakeMapLibre(zoom=16){
 const created={maps:[],markers:[],protocols:[]};
 class Map{constructor(options){this.options=options;this.handlers={};this.controls=[];this.zoom=zoom;this.removed=false;this.bearing=0;this.pitch=options.pitch;created.maps.push(this);}
  on(name,fn){(this.handlers[name]||=[]).push(fn);} once(name,fn){this.on(name,fn);} off(){}
  fire(name,event={}){(this.handlers[name]||[]).forEach(fn=>fn(event));}
  addControl(control,position){this.controls.push({control,position,element:control.onAdd?.(this)});}
  getCenter(){const p=this.last?.center||this.options.center;return {lng:p[0],lat:p[1]};} getZoom(){return this.zoom;} getMaxZoom(){return this.options.maxZoom;} getBearing(){return this.bearing;} getPitch(){return this.pitch;}
  setBearing(b){this.bearing=b;} rotateTo(b){this.bearing=b;} jumpTo(o){this.last=o;if(o.pitch!==undefined)this.pitch=o.pitch;} easeTo(o){this.jumpTo(o);}
  addSource(){} project([lng,lat]){return {x:lng*100000*2**(this.zoom-16),y:-lat*100000*2**(this.zoom-16)};} resize(){this.resized=true;} remove(){this.removed=true;}}
 class Marker{constructor(options){this.options=options;this.removed=false;created.markers.push(this);}
  setLngLat(ll){this.lngLat=ll;return this;} addTo(map){this.map=map;return this;} remove(){this.removed=true;} getElement(){return this.options.element;}}
 class NavigationControl{constructor(options){this.options=options;} onAdd(){return {};}}
 return {lib:{Map,Marker,NavigationControl,addProtocol:(name,fn)=>created.protocols.push(name)},created};
}
const same=(a,b,m)=>assert.equal(JSON.stringify(a),JSON.stringify(b),m||`${JSON.stringify(a)} != ${JSON.stringify(b)}`);
const live=c=>c.markers.filter(m=>!m.removed&&m.options.element.children?.[0]);
(async()=>{
 const env=environment({matchMedia:()=>({matches:false})});
 const {createMap3d}=await env.load('features/map3d/index.js');
 const {createMap}=await env.load('features/map/index.js');
 const {viewMode,saveHandoff,takeHandoff,applyHandoff,switchUrl,hasWebGL2}=await env.load('features/map/view.js');
 const context={map3d:{base:'/map3d/20261126T120000Z',version:'20261126T120000Z'},latitude:41.9,longitude:12.5,zoom:12,
  boundsWest:12.2,boundsSouth:41.6,boundsEast:12.9,boundsNorth:42.2};
 const cat={slug:'mangiare',label:'Mangiare',color:'#f00'};
 const pois=[{id:1,cat,latitude:41.90,longitude:12.50,title:'A'},{id:2,cat,latitude:41.90,longitude:12.50,title:'A'},
  {id:3,cat,latitude:41.902,longitude:12.502,title:"B"},{id:4,cat,latitude:41.95,longitude:12.40,title:'C'}];
 const key=p=>`${p.latitude}:${p.longitude}`;
 const sites={groups:list=>{const g=new Map();list.forEach(p=>{if(!g.has(key(p)))g.set(key(p),[]);g.get(key(p)).push(p);});return [...g.values()];},
  siblings:poi=>pois.filter(p=>key(p)===key(poi))};
 let status='open';const describe=p=>({category:p.cat,status:{kind:status,label:status}});
 // Constructor success followed by a startup error still exposes explicit recovery.
 const failedContext={...context,view:{mode:'3d'}},failure=fakeMapLibre(),failureEvents=[];
 const failing=createMap3d({context:failedContext,sites,describe:()=>({}),emit:name=>failureEvents.push(name),maplibre:failure.lib});
 failing.mount();failure.created.maps[0].fire('error',{sourceId:'basemap'});assert(failedContext.view.failed);assert.deepEqual(failureEvents,['engineFailed']);
 failing.dispose();failure.created.maps[0].fire('error',{});assert.equal(failureEvents.length,1,'disposed engine never announces later failures');
 // Same sites and counts as the current module for the same list.
 const leafletMarkers=[],flatEvents=[];let flatZoom=16;const flatCamera={};const L={latLngBounds:()=>({contains:()=>true}),latLng:()=>({}),divIcon:o=>o,
  map:()=>({setView(center,zoom){flatCamera.center=center;flatCamera.zoom=zoom;return this;},attributionControl:{setPrefix(){}},getZoom:()=>flatZoom,getMaxZoom:()=>20,latLngToContainerPoint:([lat,lng])=>({x:lng*100000*2**(flatZoom-16),y:-lat*100000*2**(flatZoom-16)}),getBoundsZoom:()=>10,setMinZoom(){},on(){},setMaxBounds(){},panInsideBounds(){},hasLayer:()=>true,addLayer(){},remove(){}}),
  tileLayer:()=>({addTo(){}}),layerGroup:()=>({clearLayers(){leafletMarkers.length=0;},addTo(){},addLayer(m){leafletMarkers.push(m);},removeLayer(m){leafletMarkers.splice(leafletMarkers.indexOf(m),1);}}),
  marker:(ll,o)=>({ll,o,on(){},setLatLng(value){this.ll=value;return this;},addTo(){return this;}})};
 const flat=createMap({context,sites,describe,emit:(...args)=>flatEvents.push(args),leaflet:L});flat.mount();flat.update({},pois);
 const events=[];const {lib,created}=fakeMapLibre(16);
 const map=createMap3d({context,sites,describe,emit:(type,payload)=>events.push([type,payload]),maplibre:lib,pmtiles:{Protocol:class{tile(){}}},origin:'http://localhost',reduceMotion:true});
 map.mount();const gl=created.maps[0];assert.equal(gl.pitch,55,"3D starts at the fixed ON inclination");
 assert(gl.controls.every(c=>c.position==='top-left'),'camera tools stay on the left');
 same(created.protocols,['pmtiles']);
 assert.equal(gl.options.style.sources.basemap.url,'pmtiles://http://localhost/map3d/20261126T120000Z/basemap.pmtiles');
 assert.equal(gl.options.pixelRatio<=2,true);assert.equal(gl.options.touchPitch,false);assert.equal(gl.options.renderWorldCopies,false);
 same(gl.options.maxBounds,[[12.234,41.655],[12.856,42.141]],'camera cannot roam beyond the retained Rome basemap even when territory bounds are broader');
 map.update({},pois);
 const pins=live(created);
 assert.equal(pins.length,leafletMarkers.length);assert.equal(pins.length,3);
 const first=pins.find(m=>m.getElement().querySelector('.site-total'));assert(first);assert.equal(first.getElement().children[0].className,'place-marker');
 first.getElement().querySelector('.place-target').click();assert.equal(events.at(-1)[0],'choose');assert.equal(events.at(-1)[1].items.length,2);assert(first.getElement().querySelector('.place-target').innerHTML.includes('multiple-services.svg'));
 // Re-render keeps the same marker elements (focus survives moves).
 const before=pins.map(m=>m.getElement());gl.fire('moveend');same(live(created).map(m=>m.getElement()),before);
 // Footprint clustering counts readable cards, including their selected member.
 gl.fire('click',{});gl.zoom=12;gl.fire('moveend');const clusters=live(created).filter(m=>m.getElement().children[0].className==='map-card-cluster');
 assert.equal(clusters.length,1);assert.equal(clusters[0].getElement().children[0].textContent,'3');
 const choicesBefore=events.filter(([type])=>type==='choose').length;
 clusters[0].getElement().children[0].click();
 assert.equal(events.filter(([type])=>type==='choose').length,choicesBefore,'a geographic cluster must not open the group sheet');
 assert.equal(gl.last.zoom,14,'a geographic cluster zooms in');assert.equal(clusters[0].getElement().children[0].getAttribute('aria-controls'),'map');
 same(gl.last.center,clusters[0].lngLat,'zoom is centred on the geographic cluster');
 leafletMarkers.find(m=>m.ll[0]===41.9&&m.ll[1]===12.5).o.icon.html.querySelector('.place-target').click();
 assert.equal(flatEvents.at(-1)[0],'choose','a single place with several services still opens its group sheet');
 flatZoom=12;flat.update({},pois);
 const flatChoices=flatEvents.filter(([type])=>type==='choose').length;
 leafletMarkers.find(m=>m.o.icon.html.className==='map-card-cluster').o.icon.html.click();
 assert.equal(flatEvents.filter(([type])=>type==='choose').length,flatChoices,'Leaflet geographic clusters must not open a group sheet');
 assert.equal(flatCamera.zoom,14,'Leaflet geographic clusters zoom in');
 flatZoom=16;flat.update({},pois);
 const flatCorrected=leafletMarkers.find(marker=>marker.ll[0]===41.9&&marker.ll[1]===12.5);

 map.update({selectedId:3},pois);assert(live(created).some(m=>m.getElement().children[0].getAttribute('aria-current')==='true'),'selected member highlights its containing group');
 map.update({selectedId:2},pois.filter(p=>p.id!==2));assert(live(created).some(m=>m.getElement().children[0].getAttribute('aria-current')==='true'),'selected filtered-out sibling remains in the readable group');
 gl.zoom=17;map.update({},pois);
 const suppressed=live(created).find(m=>/^B:/.test(m.getElement().querySelector('.place-target').title)).getElement().children[0];
 assert.equal(suppressed.querySelectorAll('.place-ground').length,0);
 status='closed';map.update({},pois);assert(suppressed.querySelector('.place-target').getAttribute('aria-label').includes('closed'),'accessible hours refresh even without visible label');
 gl.zoom=16;gl.fire('moveend');
 // Reference pick emits the same event as the current map, only while choosing.
 gl.fire('click',{lngLat:{lat:41.9,lng:12.5}});assert.notEqual(events.at(-1)[0],'pickedReference');
 map.update({choosingReference:true},pois);gl.fire('click',{lngLat:{lat:41.91,lng:12.52}});
 same(events.at(-1),['pickedReference',{lat:41.91,lng:12.52,label:'Punto scelto sulla mappa'}]);
 map.update({userLoc:{lat:41.9,lng:12.5}},pois);assert(created.markers.some(m=>!m.removed&&/user-dot/.test(m.getElement().innerHTML)));
 assert.equal(gl.controls.length,0,'The shared camera fan owns every camera command');
 gl.pitch=0;map.focusService(41.9,12.5);assert.equal(gl.last.pitch,0,'Opening a card retains the chosen flat perspective');
 // Interface parity.
 assert.equal(map.contains(41.9,12.5),true);assert.equal(map.contains(45,9),false);
 map.center(41.9,12.5);same(gl.last.center,[12.5,41.9]);
 map.servicesVisible(false);assert.equal(live(created).filter(m=>m.getElement().children[0]?.className==='place-marker').length,0);
 map.servicesVisible(true);assert.equal(map.attach(m=>m),gl);assert.equal(map.attach((m,e)=>e.maplibre),lib);
 map.invalidate();assert.equal(gl.resized,true);
 const corrected=live(created).find(m=>m.getElement().children[0]?.className==='place-marker'&&m.lngLat[0]===12.5&&m.lngLat[1]===41.9);
 pois[0].latitude=pois[1].latitude=41.91;pois[0].longitude=pois[1].longitude=12.51;
 map.update({},pois);flat.update({},pois);
 same(corrected.lngLat,[12.51,41.91],'3D reuses marker but accepts a corrected source coordinate');
 same(flatCorrected.ll,[41.91,12.51],'2D reuses marker but accepts a corrected source coordinate');
 map.dispose();assert.equal(gl.removed,true);assert.equal(created.markers.filter(m=>!m.removed).length,0);
 // View choice: URL, device memory, WebGL2 and data availability.
 const store=new Map();const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 same(viewMode({search:'?vista=3d',storage,context,webgl2:true}),{mode:'3d',available:true,reason:null});
 same(viewMode({search:'?vista=3d',storage,context,webgl2:false}),{mode:'2d',available:false,reason:'webgl'});
 same(viewMode({search:'',storage,context:{map3d:null},webgl2:true}),{mode:'2d',available:false,reason:'data'});
 storage.setItem('egi.map.view','3d');assert.equal(viewMode({search:'',storage,context,webgl2:true}).mode,'3d');
 assert.equal(viewMode({search:'?vista=2d',storage,context,webgl2:true}).mode,'2d');
 assert.equal(hasWebGL2({createElement:()=>({getContext:()=>null})}),false);
 const state={filters:{cats:new Set(['mangiare']),offersOff:new Set(),q:'doccia vicino casa',openNow:true,section:'all'},userLoc:{lat:41.9,lng:12.5,label:'Via X 1'}};
 saveHandoff({local:storage,session:storage},'3d',state);
 const url=switchUrl({pathname:'/map',search:'?city_id=1&lang=fr&q=x'},{view:'3d',lang:'fr',service:'abc'});
 assert.equal(url,'/map?city_id=1&lang=fr&vista=3d&servizio=abc');
 assert.doesNotMatch(url,/doccia|41\.9|12\.5|Via/);
 const restored={filters:{cats:new Set(),offersOff:new Set(),q:'',openNow:false,section:'x'},userLoc:null};
 applyHandoff(restored,takeHandoff(storage));
 same([...restored.filters.cats],['mangiare']);assert.equal(restored.filters.q,'doccia vicino casa');
 same(restored.userLoc,{lat:41.9,lng:12.5,label:'Via X 1'});
 assert.equal(takeHandoff(storage),null,'the handoff is read once');
 // 3D layers only in the 3D style, removed with the map; attributions; decorative canvas.
 const style=gl.options.style;const ids=style.layers.map(l=>l.id);
 for(const id of ['blocks-3d','parts-3d','landmarks-3d','decks-3d','parapets-3d','piers-3d','fountains-3d','trees-3d','embankments','landmark-label'])assert(ids.includes(id),id);
 assert(!ids.includes('roofs-3d'),'ordinary buildings no longer duplicate their footprints as roof extrusions');
 const rounded=style.layers.filter(l=>l.layout?.['fill-extrusion-rounded-corner-distance']>0);
 same(rounded,[],'precomputed joined building contours must not be rounded again by the renderer');
 assert.match(style.sources.buildings.attribution,/geometrie arrotondate/,'modified CTRN geometries are attributed');
 assert.match(style.sources.buildings.attribution,/CTRN Regione Lazio/);assert.match(style.sources.basemap.attribution,/OpenStreetMap.*Protomaps/);
 assert.equal(gl.options.attributionControl.compact,false);
 // Service focus is automatic; there is no separate building button.
 const {createMapPage}=await env.load('pages/map.js');
 async function page(mapModule){
  let emitService;const bar=env.get('detail-bar');bar.children=[];
  const services={load:async()=>({pois:[]}),update(){},show(){},choose(){},refreshHours(){},describe:()=>({}),dispose(){}};
  const feature={update(){},mount(){},dispose(){},summaries(){},detail(){},origin(){},referenceChanged(){},set(){}};
  const shell={bind(){},layout(){},translate(){},close(){},toggle(){},update(){},languages(){},cities(){},toast(){}};
  const p=createMapPage({languageCode:'it',localLayers:false,cityName:'Test',view:{mode:'3d',available:true}},
   {i18n:{setLanguage:async()=>{},t:(k,x,f)=>f,translatePage(){}},http:{request(){throw Error('unexpected');}},
    browser:{location:{search:'',pathname:'/map',assign(){}},local:null,session:null},
    factories:{map:()=>mapModule,services:args=>{emitService=args.emit;return services;},search:()=>({select:()=>[],update(){}}),origin:()=>feature,transport:()=>feature,cycleways:()=>feature,shell:()=>shell}});
  await p.mount();emitService('detailReady',{poi:{latitude:41.9,longitude:12.5}});p.dispose();return bar.children;
 }
 const base={mount(){},update(){},dispose(){},attach(){},center(){},contains:()=>true,invalidate(){},servicesVisible(){}};
 let looked=null;
 const with3d=await page({...base,focusService:(lat,lng)=>{looked=[lat,lng];}});
 assert.equal(with3d.length,0,"separate building action removed");same(looked,[41.9,12.5],"detail focuses automatically");
 assert.equal((await page(base)).length,0,'no button on the current map');
 // Budget: three slow moves at z>=14 report once; a fast device reports nothing.
 const {overBudget}=await env.load('features/map3d/index.js');
 assert.equal(overBudget([20,25,40],null).over,true);assert.equal(overBudget([45,50,60],120).over,false);assert.equal(overBudget([45,50,60],200).over,true);
 function budget(fps){
  const b=fakeMapLibre(15);const reported=[];let now=0,queued=null;
  const m=createMap3d({context,sites,describe,emit:(t,p)=>t==='map3dBudget'&&reported.push(p),maplibre:b.lib,origin:'http://localhost',reduceMotion:true,
   frame:fn=>{queued=fn;return 1;},cancelFrame(){},clock:()=>now,heap:()=>null});
  m.mount();const g=b.created.maps[0];
  for(let i=0;i<4;i++){g.fire('movestart');for(let f=0;f<fps;f++){now+=1000/fps;queued();}g.fire('moveend');}
  m.dispose();return reported;
 }
 assert.equal(budget(20).length,1);assert.equal(budget(20)[0].fps,20);assert.equal(budget(60).length,0);
 console.log('PASS: 3D map module parity (sites, choose, reference, clusters, controls, dispose) and view switch/handoff');
})().catch(error=>{console.error(error);process.exitCode=1;});
