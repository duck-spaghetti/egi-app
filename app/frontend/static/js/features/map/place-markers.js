import {siteLabel} from './pins.js';

/** Shared dot/card lifecycle and screen-space name placement for Leaflet and MapLibre. */
export const PLACE_NAME_ZOOM=16, PLACE_CLUSTER_ZOOM=15, PLACE_EXPANDED_DIAMETER=44;

/** Keep the focusable dot and card stable across camera movement and data refreshes. */
export function createPlaceMarker({translate,onExpand,onChoose}) {
 const el=document.createElement('div');el.className='place-marker';
 const pill=document.createElement('span');pill.className='place-pill';pill.hidden=true;pill.setAttribute('aria-hidden','true');
 const dot=document.createElement('button');dot.type='button';dot.className='place-target';
 const name=document.createElement('span');name.className='place-name';name.setAttribute('aria-hidden','true');
 const card=document.createElement('button');card.type='button';card.className='place-card';card.hidden=true;
 el.append(pill,dot,name,card);
 let site=null,signature='',suppressFocus=false,metrics=null,nameKey='',reveal=false,pillCache=null;
 const expand=event=>{event?.stopPropagation?.();onExpand();};
 dot.addEventListener('click',expand);
 dot.addEventListener('focus',()=>{if(!suppressFocus&&el.dataset.expanded!=='true')onExpand();});
 card.addEventListener('click',event=>{event?.stopPropagation?.();onChoose(site.choose());});
 el.addEventListener('keydown',event=>{if(event.key==='Escape'){event.stopPropagation?.();onExpand(false);suppressFocus=true;dot.focus();suppressFocus=false;}});
 return {el,dot,card,name,pill,
  reveal(){const value=reveal;reveal=false;return value;},
  update(value){
   site=value;
   el.style.setProperty?.('--place-name-ink',site.categories?.length===1?(site.categories[0].color||'#555'):'#17252c');
   if(dot.innerHTML!==site.html)dot.innerHTML=site.html;
   dot.setAttribute('aria-label',site.label);dot.title=site.label;
   const key=site.name+'|'+site.compactName;
   if(nameKey!==key){nameKey=key;metrics=null;}
   const html=siteLabel(site.detail||site,true,translate);
   if(signature!==html){card.innerHTML=html;signature=html;pillCache=null;}
   card.setAttribute('aria-label',[translate('map.places.open',{name:site.name},`Apri scheda: ${site.name}`),...((site.detail||site).statuses||[]).map(s=>s?.label)].filter(Boolean).join(' · '));
  },
  pillSize(width){
   if(pillCache?.viewport===width)return pillCache;
   let cardWidth=Math.min(280,Math.max(130,width-90)),height=60;
   for(let pass=0;pass<6;pass++){
    card.style.width=`${cardWidth}px`;height=Math.max(60,card.offsetHeight||80);
    const next=Math.min(280,Math.max(130,width-height-16));
    if(Math.abs(next-cardWidth)<1)break;cardWidth=next;
   }
   card.style.width=`${cardWidth}px`;height=Math.max(60,card.offsetHeight||80);
   return pillCache={viewport:width,width:cardWidth,height};
  },
  measure(){
   if(metrics)return metrics;
   name.style.visibility='hidden';name.hidden=false;name.textContent=site.name;
   if((name.offsetHeight||Math.ceil(site.name.length*8/180)*22)>44&&site.compactName!==site.name)name.textContent=site.compactName;
   metrics={width:Math.min(180,name.offsetWidth||Math.max(50,name.textContent.length*8)),height:name.offsetHeight||Math.min(44,Math.ceil(name.textContent.length*8/180)*22)};
   name.hidden=true;name.style.visibility='';return metrics;
  },
  expanded(value){
   if(value&&el.dataset.expanded!=='true'){reveal=true;pillCache=null;el.dataset.side='';}
   el.dataset.expanded=String(value);dot.setAttribute('aria-expanded',String(value));
   card.hidden=pill.hidden=!value;name.hidden=value;
  },
 };
}

const intersects=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;

/** Fit a selected card beside its anchor, or above/below when neither side has room. */
export function cardPosition(point,{width,height,cardWidth,cardHeight,gap=24}){
 const rightFits=point.x+gap+cardWidth<=width-8,leftFits=point.x-gap-cardWidth>=8;
 const left=rightFits?point.x+gap:leftFits?point.x-gap-cardWidth:Math.max(8,Math.min(point.x-cardWidth/2,width-cardWidth-8));
 const preferredTop=rightFits||leftFits?point.y-cardHeight/2:point.y-cardHeight-gap>=8?point.y-cardHeight-gap:point.y+gap;
 return {left,top:Math.max(8,Math.min(preferredTop,height-cardHeight-8))};
}

/** Hide colliding names, never move source dots; the expanded card has first priority. */
export function layoutPlaceNames(entries,{width,height,zoom,panBy}) {
 const occupied=[],dots=entries.map(({point})=>({left:point.x-12,right:point.x+12,top:point.y-12,bottom:point.y+12}));
 const ordered=[...entries].sort((a,b)=>Number(b.expanded)-Number(a.expanded)||a.key.localeCompare(b.key));
 for(const entry of ordered){
  const {view,point,expanded}=entry;
  view.name.hidden=true;
  if(expanded){
   const rightSpace=width-point.x,leftSpace=point.x;
   const side=view.el.dataset.side||(rightSpace>=leftSpace?'right':'left');
   const {width:cardWidth,height:pillHeight}=view.pillSize(width);
   const radius=pillHeight/2;
   const left=side==='right'?point.x-radius:point.x-radius-cardWidth;
   const right=side==='right'?point.x+radius+cardWidth:point.x+radius;
   const top=point.y-radius,bottom=point.y+radius;
   view.el.dataset.side=side;
   view.el.style.setProperty?.('--place-expanded-size',`${PLACE_EXPANDED_DIAMETER}px`);
   view.el.style.setProperty?.('--place-expanded-target',`${pillHeight}px`);
   view.pill.style.left=`${left-point.x+22}px`;view.pill.style.top=`${22-radius}px`;
   view.pill.style.width=`${cardWidth+pillHeight}px`;view.pill.style.height=`${pillHeight}px`;
   view.card.style.left=`${side==='right'?22+radius:22-radius-cardWidth}px`;
   view.card.style.top=`${22-pillHeight/2}px`;
   occupied.push({left,right,top,bottom});
   if(view.reveal()&&panBy){
    const dx=left<8?left-8:right>width-8?right-width+8:0;
    const dy=top<8?top-8:bottom>height-8?bottom-height+8:0;
    if(dx||dy)panBy([dx,dy]);
   }
  }
 }
 if(zoom<PLACE_NAME_ZOOM)return;
 for(const entry of ordered){
  if(entry.expanded)continue;
  const {view,point}=entry;
  const {width:labelWidth,height:labelHeight}=view.measure();

  for(const side of [1,-1]){
   const left=side===1?point.x+18:point.x-18-labelWidth;
   const box={left,right:left+labelWidth,top:point.y-labelHeight/2,bottom:point.y+labelHeight/2};
   if(left<8||box.right>width-8||box.top<8||box.bottom>height-8)continue;
   if(occupied.some(b=>intersects(box,b))||dots.some(b=>intersects(box,b)))continue;
   view.name.style.left=`${left-point.x+22}px`;view.name.style.top=`${22-labelHeight/2}px`;
   view.name.hidden=false;occupied.push(box);break;
  }

 }
}
