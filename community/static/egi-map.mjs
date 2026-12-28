import {symbolFor} from './categories.mjs'
import {createPlaceMarker} from './egi/place-markers.mjs';
import {egiStyle} from './egi/basemap/style-egi.mjs';

// Pin markup and selection use EGI's actual shared 2D/3D marker module.
function pin(item,onOpen) {
 const p=item.projection;
 const [symbol,color]=item.members?.length>1?['multiservizi','#243f43']:symbolFor(p.category)
 const view=createPlaceMarker({onExpand:()=>{},onChoose:()=>{const v=item.visible||item.members;if(v?.length===0)return;onOpen(v?{...item,card:v[0],members:v}:item)}});
 view.update({name:p.place,compactName:p.place,serviceCount:item.members?.length||1,categories:[{color}],label:(item.members?.length>1?item.members.length+' servizi · '+p.place:p.name)+' · '+p.address,html:`<span class="place-dot" style="background:${color}"><span class="place-glyph"><img alt="" src="/static/egi/categories/${symbol}.svg"></span></span>`,choose:()=>item});
 view.name.hidden=true;view.dot.setAttribute('aria-controls','service-detail');
 return view;
}
// Keep shared sites searchable by any member and never reopen filtered-out services.
function visiblePins(items,markers,visible){
 const points=[]
 for(const item of items){
  const view=markers.get(item.card)
  if(!view)continue
  item.visible=(item.members||[item.card]).filter(i=>visible.has(i))
  view.el.style.display=item.visible.length?'':'none'
  if(!item.visible.length)continue
  points.push(item.projection.point)
  if(item.members?.length>1){
   const label=item.visible.length+(item.visible.length===1?' risultato':' risultati')+' · '+item.projection.address
   view.dot.title=label
   view.dot.setAttribute('aria-label',label)
  }
 }
 return points
}
function reticular(items,onOpen,label) {
 const map=L.map('map',{minZoom:10,maxZoom:19}).setView([41.89,12.49],12);
 L.control.scale({imperial:false}).addTo(map);
 const grid=L.layerGroup().addTo(map),markers=new Map();
 function draw(){grid.clearLayers();const b=map.getBounds();const span=Math.min(b.getNorth()-b.getSouth(),b.getEast()-b.getWest());const ideal=span/5;const pow=10**Math.floor(Math.log10(ideal));const step=(ideal/pow>=5?5:ideal/pow>=2?2:1)*pow;let n=0;
  for(let lat=Math.ceil(b.getSouth()/step)*step;lat<b.getNorth()&&n++<100;lat+=step)L.polyline([[lat,b.getWest()],[lat,b.getEast()]],{color:'#a9c1bb',weight:1,interactive:false}).addTo(grid);
  n=0;for(let lon=Math.ceil(b.getWest()/step)*step;lon<b.getEast()&&n++<100;lon+=step)L.polyline([[b.getSouth(),lon],[b.getNorth(),lon]],{color:'#a9c1bb',weight:1,interactive:false}).addTo(grid);
 }
 map.on('moveend zoomend',draw);
 for(const item of items){if(!item.projection.point)continue;const view=pin(item,onOpen);L.marker(item.projection.point,{icon:L.divIcon({className:'place-leaflet',html:view.el,iconSize:[44,44],iconAnchor:[22,22]}),keyboard:false}).addTo(map);markers.set(item.card,view)}
 const points=items.filter(x=>x.projection.point).map(x=>x.projection.point);
 if(points.length===1)map.setView(points[0],15);else if(points.length>1)map.fitBounds(points,{padding:[40,40],maxZoom:16});draw();
 label.textContent='Mappa reticolare locale · cartografia vettoriale non disponibile';
 return {filter(ids){
   const subset=visiblePins(items,markers,ids)
   if(subset.length)map.fitBounds(subset,{padding:[40,40],maxZoom:16,animate:false})
  },select(item){for(const g of items)markers.get(g.card)?.expanded(g.members?.includes(item.card)??g.card===item.card);if(item.projection.point)map.setView(item.projection.point,16)}};
}
export async function makeTestMap(items,onOpen,label){
 // This local archive is EGI's retained Protomaps/OSM Roma extract, copied read-only.
 // Do not load other sources from the retained prototype (3D, POIs, transport).
 let map;
 try {
  const maplibre=await import('./egi/maplibre/maplibre-gl.mjs');
  if(!window.pmtiles?.Protocol)throw Error('PMTiles non disponibile');
  maplibre.addProtocol('pmtiles',new window.pmtiles.Protocol().tile);
  const base=new URL('/static/egi/basemap',location.origin).href;
  const style=egiStyle(base);
  style.sources={roma:style.sources.roma};
  style.layers=style.layers.filter(layer=>!layer.source||layer.source==='roma').filter(layer=>layer.type!=='fill-extrusion');
  const points=items.filter(i=>i.projection.point).map(i=>[i.projection.point[1],i.projection.point[0]]);
  map=new maplibre.Map({container:'map',style,center:points[0]||[12.49,41.89],zoom:points.length?15:11.5,maxBounds:[[12.234,41.655],[12.856,42.141]],minZoom:10,maxZoom:19,pitch:0,maxPitch:0,renderWorldCopies:false,attributionControl:{compact:false},pixelRatio:Math.min(devicePixelRatio,2)});
  map.addControl(new maplibre.NavigationControl({showCompass:false}),'top-left');map.addControl(new maplibre.ScaleControl({unit:'metric'}),'bottom-right');
  await new Promise((resolve,reject)=>{let timer=setTimeout(()=>reject(Error('Cartografia locale non caricata')),12000);map.once('load',()=>{clearTimeout(timer);resolve()});map.once('error',e=>{clearTimeout(timer);reject(e.error||Error('Cartografia locale non disponibile'))})});
  const markers=new Map();for(const item of items){const p=item.projection;if(!p.point)continue;const view=pin(item,onOpen);new maplibre.Marker({element:view.el,anchor:'center'}).setLngLat([p.point[1],p.point[0]]).addTo(map);markers.set(item.card,view)}
  if(points.length>1){let bounds=new maplibre.LngLatBounds();for(const p of points)bounds.extend(p);map.fitBounds(bounds,{padding:50,maxZoom:16,duration:0})}
  label.textContent='Cartografia locale · dati OSM / Protomaps';
  return {filter(ids){
    const subset=visiblePins(items,markers,ids)
    if(!subset.length)return
    const box=new maplibre.LngLatBounds()
    for(const [lat,lon] of subset)box.extend([lon,lat])
    map.fitBounds(box,{padding:50,maxZoom:16,duration:0})
   },select(item){for(const g of items)markers.get(g.card)?.expanded(g.members?.includes(item.card)??g.card===item.card);if(item.projection.point)map.easeTo({center:[item.projection.point[1],item.projection.point[0]],zoom:16,duration:250})}};
 }catch(err){console.warn('Cartografia MapLibre locale non disponibile:',err.message);map?.remove();document.getElementById('map').replaceChildren();document.getElementById('map').className='';return reticular(items,onOpen,label)}
}

let configured=false
/** Mount the same private basemap for civic review, cleaning up webgl on panel close. */
export function comparePositions(container,row){
 let map,cancelled=false
 const points=[[row.sourcePoint,'#c0631b'],...(row.candidates||[]).map(c=>[c.point,'#116456']),[row.manual?.point,'#2455aa']].filter(([p])=>p)
 const observer=new ResizeObserver(()=>{if(container.clientWidth&&container.clientHeight&&!map)start();else map?.resize()})
 let loading=false
 async function start(){
  if(loading)return
  loading=true
  try{
   const lib=await import('./egi/maplibre/maplibre-gl.mjs')
   if(cancelled)return
   if(!configured){lib.addProtocol('pmtiles',new window.pmtiles.Protocol().tile);configured=true}
   const style=egiStyle(new URL('/static/egi/basemap',location.origin).href)
   style.sources={roma:style.sources.roma}
   style.layers=style.layers.filter(layer=>(!layer.source||layer.source==='roma')&&layer.type!=='fill-extrusion')
   const reverse=([lat,lon])=>[lon,lat]
   map=new lib.Map({container,style,center:reverse(points[0][0]),zoom:16,maxZoom:19,attributionControl:false,renderWorldCopies:false})
   map.addControl(new lib.NavigationControl({showCompass:false}),'top-left')
   map.addControl(new lib.AttributionControl({compact:true}))
   const bounds=new lib.LngLatBounds()
   for(const [pt,color] of points){
    const xy=reverse(pt)
    bounds.extend(xy)
    new lib.Marker({color,scale:.75}).setLngLat(xy).addTo(map)
   }
   map.fitBounds(bounds,{maxZoom:17,padding:40,duration:0})
  }catch{container.textContent='Cartografia locale non disponibile. Controlla le coordinate.'}
 }
 observer.observe(container)
 return ()=>{cancelled=true;observer.disconnect();map?.remove()}
}
