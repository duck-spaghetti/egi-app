/** Screen-space site clusters; source grouping and marker presentation stay shared. */
export {siteLabel} from '../map/pins.js';
export const CLUSTER_DISTANCE=64;
/** Merge neighbouring groups across cell boundaries until their centres no longer overlap. */
export function clusterSites(entries,project,zoom,maxZoom=15){
 if(zoom>=maxZoom)return entries.map(site=>({site,members:[site]}));
 const cells=new Map(),groups=new Set();
 const cell=point=>[Math.floor(point.x/CLUSTER_DISTANCE),Math.floor(point.y/CLUSTER_DISTANCE)];
 function remove(group){const key=cell(group.point).join(':');cells.get(key)?.delete(group);groups.delete(group);}
 function insert(group){const key=cell(group.point).join(':');if(!cells.has(key))cells.set(key,new Set());cells.get(key).add(group);groups.add(group);}
 for(const site of entries){
  const group={site,members:[site],point:project([site.lng,site.lat])};
  let other;
  do{
   other=null;const [x,y]=cell(group.point);
   for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const candidate of cells.get(`${x+dx}:${y+dy}`)||[]){
    if(Math.hypot(group.point.x-candidate.point.x,group.point.y-candidate.point.y)<CLUSTER_DISTANCE){other=candidate;break;}
   }
   if(other){remove(other);group.members.push(...other.members);const n=group.members.length;
    group.point=project([group.members.reduce((sum,p)=>sum+p.lng,0)/n,group.members.reduce((sum,p)=>sum+p.lat,0)/n]);}
  }while(other);
  insert(group);
 }
 return [...groups];
}

/** Readable count symbols use the same quantity for size and tint, leaving category colours to sites. */
export function clusterAppearance(count){
 const strength=Math.min(1,Math.log2(Math.max(2,count))/6);
 return {size:Math.round(30+18*strength),background:`hsl(188 32% ${Math.round(78-23*strength)}% / 0.85)`,ink:'#000'};
}
