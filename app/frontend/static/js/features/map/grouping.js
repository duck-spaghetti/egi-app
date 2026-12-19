/** Deterministic display-space grouping; authoritative site/card coordinates never change. */
export const CLUSTER_DISTANCE=48;
const footprint=group=>group.members.length>1?clusterAppearance(group.cards.size).size:44;
const siteKey=site=>String(site.key||site.viewKey||JSON.stringify([site.lng,site.lat,[...(site.serviceIds||[])].map(String).sort()]));
/** Merge only overlapping symbol footprints at every zoom, using bounded grid neighbours. */
export function clusterSites(entries,project){
 const cells=new Map(),groups=new Set(),cell=point=>[Math.floor(point.x/CLUSTER_DISTANCE),Math.floor(point.y/CLUSTER_DISTANCE)];
 const remove=group=>{cells.get(cell(group.point).join(':'))?.delete(group);groups.delete(group);};
 for(const site of [...entries].sort((a,b)=>siteKey(a).localeCompare(siteKey(b)))){
  let group={site,members:[site],cards:new Set(site.serviceIds||[siteKey(site)]),sumLng:site.lng,sumLat:site.lat,point:project([site.lng,site.lat]),key:siteKey(site)};
  if(!Number.isFinite(group.point.x)||!Number.isFinite(group.point.y))continue;
  while(true){
   const [x,y]=cell(group.point),near=[];
   for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(const candidate of cells.get(`${x+dx}:${y+dy}`)||[]){const distance=Math.hypot(group.point.x-candidate.point.x,group.point.y-candidate.point.y);if(distance<(footprint(group)+footprint(candidate))/2)near.push({candidate,distance});}
   near.sort((a,b)=>a.distance-b.distance||a.candidate.key.localeCompare(b.candidate.key));const other=near[0]?.candidate;if(!other)break;
   remove(other);
   const first=group.members.length>=other.members.length?group:other,second=first===group?other:group;
   first.members.push(...second.members);for(const id of second.cards)first.cards.add(id);first.sumLng+=second.sumLng;first.sumLat+=second.sumLat;first.key=[first.key,second.key].sort()[0];
   first.point=project([first.sumLng/first.members.length,first.sumLat/first.members.length]);group=first;
  }
  const key=cell(group.point).join(':');if(!cells.has(key))cells.set(key,new Set());cells.get(key).add(group);groups.add(group);
 }
 return [...groups].map(group=>{group.members.sort((a,b)=>siteKey(a).localeCompare(siteKey(b)));return {...group,site:group.members[0],lngLat:[group.sumLng/group.members.length,group.sumLat/group.members.length]};}).sort((a,b)=>a.key.localeCompare(b.key));
}
/** Count readable cards once even if one card has several retained observation anchors. */
export function groupCardCount(members){return new Set(members.flatMap(site=>site.serviceIds||site.choose?.().items.map(item=>String(item.id))||[siteKey(site)])).size;}
/** A group reuses exact existing card identities and the shared chooser, including off-filter siblings. */
export function groupChoice(members){
 const items=new Map(),matched=new Set(),associations=new Map();
 for(const site of members){const choice=site.choose();for(const item of choice.items)items.set(String(item.id),item);for(const id of choice.matched||[])matched.add(id);for(const association of choice.associations||[])associations.set(JSON.stringify([association.item_id,association.binding_id]),association);}
 return {items:[...items.values()],matched,associations:[...associations.values()],grouped:true,frameGroup:true,points:members.map(site=>({lat:site.lat,lng:site.lng}))};
}
export function clusterAppearance(count){const strength=Math.min(1,Math.log2(Math.max(2,count))/6);return {size:Math.max(44,Math.round(30+18*strength)),background:`hsl(188 32% ${Math.round(78-23*strength)}% / 0.85)`,ink:'#000'};}
/** Both engines render and announce the same count and selection state. */
export function updateGroupButton(button,members,selectedId,translate=(_key,_params,fallback)=>fallback){
 const count=groupCardCount(members),selected=members.some(site=>site.serviceIds?.includes(String(selectedId))),appearance=clusterAppearance(count);
 if(button.textContent!==String(count))button.textContent=String(count);button.style.width=button.style.height=appearance.size+'px';button.style.background=appearance.background;button.style.color=appearance.ink;
 const label=translate(count===1?'map.group.one':'map.group.many',{count},`${count} schede nel gruppo`),selection=selected?translate('map.group.selected',{},'Contiene la scheda selezionata'):'';
 button.setAttribute('aria-label',[label,selection].filter(Boolean).join(' · '));button.setAttribute('aria-controls',members.length>1?'map':'sheet-detail');button.setAttribute('aria-current',String(selected));button.dataset.selected=String(selected);
}

/** Stable cluster identity, independent of display projection and card selection. */
export const clusterKey=group=>'cluster:'+group.members.map(site=>siteKey(site)).sort().join('|');
/** Conservatively identify a group that stays inside one target footprint at maximum zoom.
 * Flat projection is exact for Leaflet; the existing GL camera uses a viewport-based
 * perspective allowance and a 4px safety margin. Uncertain groups retain normal zoom.
 */
export function canExpandCluster(group,{projectAtMax=null,viewportHeight=Infinity,perspective=false}={}){
 const members=group.members;if(members.length<2)return false;
 const first=members[0];if(members.every(site=>site.lat===first.lat&&site.lng===first.lng))return true;
 if(!projectAtMax)return false;
 const points=members.map(projectAtMax);if(points.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)))return false;
 const extent=Math.hypot(Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x)),Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y)));
 const allowance=perspective?1-2*extent/viewportHeight:1;
 return allowance>0&&extent/(allowance*allowance)<40;
}
/** Display-only V/circle/spiral offsets; every 44px target has at least 4px clearance. */
function fanOffsets(count,width,height){
 if(count===2)return [Math.PI/6,5*Math.PI/6].map(angle=>({x:52*Math.cos(angle),y:52*Math.sin(angle)}));
 if(count<=8){
  const unit=Array.from({length:count},(_,i)=>({x:Math.cos(-Math.PI/2+i*2*Math.PI/count),y:Math.sin(-Math.PI/2+i*2*Math.PI/count)}));
  let separation=Infinity;for(let i=0;i<count;i++)for(let j=i+1;j<count;j++)separation=Math.min(separation,Math.max(Math.abs(unit[i].x-unit[j].x),Math.abs(unit[i].y-unit[j].y)));
  const radius=Math.max(48,48/separation);return unit.map(p=>({x:p.x*radius,y:p.y*radius}));
 }
 const ratio=width/height,aspect=Number.isFinite(ratio)&&ratio>0?Math.max(.65,Math.min(1.35,Math.sqrt(ratio))):1,points=[];let angle=0;
 while(points.length<count){const radius=40+12*angle,point={x:Math.cos(angle)*radius*aspect,y:Math.sin(angle)*radius/aspect};if(points.every(p=>Math.abs(p.x-point.x)>=48||Math.abs(p.y-point.y)>=48)){points.push(point);angle+=Math.min(1,68/radius);}else angle+=.15;}
 return points;
}
/** Expose exact site identities through engine-derived display coordinates only. */
export function expandCluster(group,unproject,{width,height}){
 const points=fanOffsets(group.members.length,width,height),axis=key=>{const values=points.map(p=>p[key]);return {min:Math.min(...values),max:Math.max(...values)};};
 const fit=(value,size,{min,max})=>max-min+48<=size?Math.max(24-min,Math.min(value,size-24-max)):(size-min-max)/2;
 const center={x:fit(group.point.x,width,axis('x')),y:fit(group.point.y,height,axis('y'))},key=clusterKey(group);
 return group.members.map((site,index)=>{const point={x:center.x+points[index].x,y:center.y+points[index].y},lngLat=unproject(point);return {site,members:[site],point,lngLat,displayKey:`fan:${key}:${siteKey(site)}`,spider:true};});
}

/** Zoom before expanding. Coincident sites go straight to the maximum zoom. */
export function clusterZoom(group,zoom,maxZoom){
 if(zoom>=maxZoom-.01)return null;
 const first=group.members[0];
 const coincident=group.members.every(site=>site.lat===first.lat&&site.lng===first.lng);
 return coincident?maxZoom:Math.min(maxZoom,zoom+2);
}
