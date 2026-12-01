/** Bound settled-view street-name admission using native extrusion hit testing.
 * Ground labels behind buildings are suppressed conservatively; unchecked source
 * roads are omitted rather than drawing names across a facade. No per-frame work.
 */
import {STREET_SOURCE} from './streets.js';
export const STREET_NAME_CHECKS=128,STREET_SOURCE_SCAN=1024,STREET_PROJECTED_VERTICES=1024;
export function attachStreetNames(map){
 if(!map.querySourceFeatures||!map.queryRenderedFeatures||!map.project)return ()=>{};
 let dirty=true,disposed=false,signature=null;
 const changed=()=>{dirty=true;};
 const data=event=>{if(event.sourceId===STREET_SOURCE)dirty=true;};
 function update(){
  if(disposed||!dirty||!map.getLayer('street-name')||map.getZoom()<17.3||!map.isStyleLoaded())return;
  dirty=false;
  const canvas=map.getCanvas(),width=canvas.clientWidth,height=canvas.clientHeight;
  const blockers=['parts-3d','blocks-3d','landmarks-3d','bridge-plan'].filter(id=>map.getLayer(id));
  const grouped=new Map(),seen=new Set();let scanned=0,projected=0;
  for(const f of map.querySourceFeatures(STREET_SOURCE,{sourceLayer:'roads'})){
   if(++scanned>STREET_SOURCE_SCAN||projected>=STREET_PROJECTED_VERTICES)break;
   if(!f.properties.name)continue;
   const rid=f.properties.rid,lines=f.geometry.type==='MultiLineString'?f.geometry.coordinates:[f.geometry.coordinates];
   const identity=rid+':'+JSON.stringify(lines.slice(0,8).map(line=>[line[0],line.at(-1),line.length]));
   if(seen.has(identity))continue;seen.add(identity);
   const points=[];
   for(const line of lines.slice(0,8))for(let i=1;i<line.length;i++){
    if(projected+2>STREET_PROJECTED_VERTICES)break;
    projected+=2;const a=map.project(line[i-1]),b=map.project(line[i]);
    const distance=Math.hypot(a.x-b.x,a.y-b.y);
    if(distance<24)continue;
    for(const fraction of [.25,.5,.75]){
     const p={x:a.x+(b.x-a.x)*fraction,y:a.y+(b.y-a.y)*fraction};
     if(p.x>8&&p.x<width-8&&p.y>8&&p.y<height-8)points.push(p);
    }
   }
   if(points.length){const prior=grouped.get(rid);grouped.set(rid,{rid,kind:f.properties.kind,points:[...(prior?.points||[]),...points]});}
  }
  const candidates=[...grouped.values()].sort((a,b)=>Number(b.kind!=='minor_road')-Number(a.kind!=='minor_road')||Number(a.rid)-Number(b.rid));
  const admitted=[];let checks=0;
  for(const candidate of candidates){
   // Long source fragments need more probes; never exceed the view's fixed budget.
   const points=candidate.points.filter((_,i)=>i===0||i===candidate.points.length-1||i%3===1);
   if(checks+points.length>STREET_NAME_CHECKS)continue;
   let blocked=false;
   for(const point of points){checks++;if(blockers.length&&map.queryRenderedFeatures([point.x,point.y],{layers:blockers}).length){blocked=true;break;}}
   if(!blocked)admitted.push(candidate.rid);
  }
  const key=admitted.join(',');if(key===signature)return;signature=key;
  map.setFilter('street-name',['all',['!=',['get','name'],''],['in',['get','rid'],['literal',admitted]]]);
 }
 map.on('moveend',changed);map.on('sourcedata',data);map.on('idle',update);
 return ()=>{disposed=true;map.off('moveend',changed);map.off('sourcedata',data);map.off('idle',update);};
}
