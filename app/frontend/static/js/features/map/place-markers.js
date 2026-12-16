/** Shared grounded pin selection and screen-space name placement for both map engines. */
export const PLACE_NAME_ZOOM=16, PLACE_CLUSTER_ZOOM=15, PLACE_EXPANDED_DIAMETER=66;

/** A single button selects a place; its raised head leaves the exact source foot untouched. */
export function createPlaceMarker({onExpand,onChoose,fan}) {
 const el=document.createElement('div');el.className='place-marker';
 const stem=document.createElement('span');stem.className='place-stem';stem.hidden=true;stem.setAttribute('aria-hidden','true');
 const ground=document.createElement('span');ground.className='place-ground';ground.hidden=true;ground.setAttribute('aria-hidden','true');
 const dot=document.createElement('button');dot.type='button';dot.className='place-target';
 const name=document.createElement('span');name.className='place-name';name.setAttribute('aria-hidden','true');
 el.append(stem,ground,dot,name);
 let site=null,metrics=null,nameKey='';
 const choose=()=>{onExpand();onChoose(site.choose());};
 fan?.bind(dot,{site:()=>site,choose});
 dot.addEventListener('click',event=>{event?.stopPropagation?.();if(!fan?.open(dot))choose();});
 el.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation?.();onExpand(false);dot.focus();}});
 return {el,dot,name,stem,ground,
  update(value){
   site=value;
   const ink=!(site.serviceCount>1)&&site.categories?.length===1?(site.categories[0].color||'#555'):'#17252c';
   el.style.setProperty?.('--place-name-ink',ink);el.style.setProperty?.('--place-pin-color',ink);
   if(dot.innerHTML!==site.html)dot.innerHTML=site.html;
   dot.setAttribute('aria-label',[site.label,...((site.detail||site).statuses||[]).map(s=>s?.label)].filter(Boolean).join(' · '));
   dot.title=site.label;
   const key=site.name+'|'+site.compactName;
   if(nameKey!==key){nameKey=key;metrics=null;}
  },
  measure(){
   if(metrics)return metrics;
   name.style.visibility='hidden';name.hidden=false;name.textContent=site.name;
   if((name.offsetHeight||Math.ceil(site.name.length*8/180)*22)>44&&site.compactName!==site.name)name.textContent=site.compactName;
   metrics={width:Math.min(180,name.offsetWidth||Math.max(50,name.textContent.length*8)),height:name.offsetHeight||Math.min(44,Math.ceil(name.textContent.length*8/180)*22)};
   name.hidden=true;name.style.visibility='';return metrics;
  },
  expanded(value){
   el.dataset.expanded=String(value);dot.setAttribute('aria-expanded',String(value));
   stem.hidden=ground.hidden=!value;
  },
 };
}

/** Fit a selected card beside its anchor, or above/below when neither side has room. */
export function cardPosition(point,{width,height,cardWidth,cardHeight,gap=24}){
 const rightFits=point.x+gap+cardWidth<=width-8,leftFits=point.x-gap-cardWidth>=8;
 const left=rightFits?point.x+gap:leftFits?point.x-gap-cardWidth:Math.max(8,Math.min(point.x-cardWidth/2,width-cardWidth-8));
 const preferredTop=rightFits||leftFits?point.y-cardHeight/2:point.y-cardHeight-gap>=8?point.y-cardHeight-gap:point.y+gap;
 return {left,top:Math.max(8,Math.min(preferredTop,height-cardHeight-8))};
}


const intersects=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;

/** Reserve the selected raised head and its name before admitting nearby overview labels. */
export function layoutPlaceNames(entries,{width,height,zoom}) {
 const occupied=[],dots=entries.map(({point})=>({left:point.x-17,right:point.x+17,top:point.y-17,bottom:point.y+17}));
 const ordered=[...entries].sort((a,b)=>Number(b.expanded)-Number(a.expanded)||a.key.localeCompare(b.key));
 // One readable label per visible address group; this is screen layout, not a preferred source position.
 const labelOwners=new Map(),skipLabel=new Set();
 for(const entry of ordered){const keys=entry.site?.placeGroupKeys;if(!keys||keys.length!==1||entry.site.anchorCount<2)continue;
  if(entry.point.x<0||entry.point.x>width||entry.point.y<0||entry.point.y>height){skipLabel.add(entry);continue;}
  if(labelOwners.has(keys[0]))skipLabel.add(entry);else labelOwners.set(keys[0],entry);
 }
 for(const entry of ordered){
  const {view,point,expanded}=entry;
  view.name.hidden=true;
  if(!expanded||skipLabel.has(entry))continue;
  const size=view.measure();
  view.name.style.left=`${22-size.width/2}px`;view.name.style.top='34px';view.name.hidden=false;
  occupied.push({left:Math.min(point.x-38,point.x-size.width/2),right:Math.max(point.x+38,point.x+size.width/2),top:point.y-94,bottom:point.y+12+size.height});
 }
 if(zoom<PLACE_NAME_ZOOM)return;
 for(const entry of ordered){
  const {view,point,expanded}=entry;
  if(expanded||skipLabel.has(entry))continue;
  const size=view.measure();
  for(const side of [1,-1]){
   const left=side===1?point.x+23:point.x-23-size.width;
   const box={left,right:left+size.width,top:point.y-size.height/2,bottom:point.y+size.height/2};
   if(left<8||box.right>width-8||box.top<8||box.bottom>height-8)continue;
   if(occupied.some(b=>intersects(box,b))||dots.some(b=>intersects(box,b)))continue;
   view.name.style.left=`${left-point.x+22}px`;view.name.style.top=`${22-size.height/2}px`;
   view.name.hidden=false;occupied.push(box);break;
  }
 }
}
