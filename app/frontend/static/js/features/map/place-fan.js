/** Shared display-space selection for overlapping, individually visible place pins. */
const TARGET_SIZE=44, SPACING=52, FIRST_RADIUS=58;
const HALF_TARGET=TARGET_SIZE/2;
const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;

/** Follow overlapping hitboxes so every member of a connected stack can be reached. */
export function overlappingPlaces(start,entries){
 const remaining=entries.filter(entry=>entry!==start),group=[start];
 for(let index=0;index<group.length;index++){
  for(let i=remaining.length-1;i>=0;i--){
   if(group[index].radius&&remaining[i].radius?Math.hypot(group[index].point.x-remaining[i].point.x,group[index].point.y-remaining[i].point.y)<group[index].radius+remaining[i].radius:overlaps(group[index].hit,remaining[i].hit))group.push(remaining.splice(i,1)[0]);
  }
 }
 return group;
}

/** Lay out equally spaced, viewport-bounded rings, turning the first arc inward. */
export function fanSlots(origin,bounds,count,obstacles=[],footprint={width:TARGET_SIZE,height:TARGET_SIZE}){
 const slots=[],occupied=[];
 const dx=(bounds.left+bounds.right)/2-origin.x,dy=(bounds.top+bounds.bottom)/2-origin.y;
 const heading=Math.hypot(dx,dy)>SPACING?Math.atan2(dy,dx):-Math.PI/2;
 const maxRadius=Math.hypot(bounds.right-bounds.left,bounds.bottom-bounds.top)+FIRST_RADIUS;
 for(let radius=FIRST_RADIUS;radius<=maxRadius;radius+=SPACING){
  const capacity=Math.floor(Math.PI/Math.asin(SPACING/(2*radius)));
  for(let i=0;i<capacity;i++){
   const offset=(i%2===0?1:-1)*Math.floor((i+1)/2)+(count%2===0?.5:0);
   const angle=heading+offset*2*Math.PI/capacity;
   const point={x:origin.x+Math.cos(angle)*radius,y:origin.y+Math.sin(angle)*radius};
   const hit={left:point.x-footprint.width/2,right:point.x+footprint.width/2,top:point.y-HALF_TARGET,bottom:point.y-HALF_TARGET+footprint.height};
   if(hit.left<bounds.left||hit.right>bounds.right||hit.top<bounds.top||hit.bottom>bounds.bottom)continue;
   if([...obstacles,...occupied].some(rect=>overlaps(hit,rect)))continue;
   occupied.push(hit);
   slots.push(point);
   if(slots.length===count)return slots;
  }
 }
 return slots;
}

export function createPlaceFan({enabled,translate}){
 const targets=new WeakMap();
 let active=null;const suppressed=new Set();
 /** Recover original marker interactivity before reevaluating a selected group. */
 function restoreSelection(){for(const marker of suppressed){marker.classList.remove('detail-overlap-hidden');const button=marker.querySelector('.place-target');if(button)button.inert=false;}suppressed.clear();}
 /** Collapsed visible glyph geometry at the unchanged geographic foot, not touch padding. */
 function entriesIn(map,bounds=null){
  const entries=[];
  for(const button of map.querySelectorAll('.place-marker>.place-target')){
   const target=targets.get(button);if(!target||!button.getClientRects().length)continue;
   const marker=button.closest('.place-marker'),anchor=marker.getBoundingClientRect();
   const point={x:anchor.left+anchor.width/2,y:anchor.top+anchor.height/2},radius=15*anchor.width/44;
   const hit={left:point.x-radius,right:point.x+radius,top:point.y-radius,bottom:point.y+radius};
   if(!bounds||overlaps(hit,bounds))entries.push({button,target,marker,hit,point,radius});
  }
  return entries;
 }

 function close(restoreFocus=false){
  if(!active)return;
  const {overlay,listeners,group,trigger}=active;
  active=null;listeners.abort();overlay.remove();
  for(const entry of group){
   entry.button.inert=false;entry.marker.classList.remove('in-place-fan');
  }
  if(restoreFocus&&trigger.isConnected)trigger.focus({preventScroll:true});
 }

 /** Keep an open fan through refreshes that retain the same marker views. */
 function reconcile(selectedId=null){
  if(active?.group.some(({button})=>!button.isConnected))close(true);
  if(!selectedId||active){restoreSelection();return;}
  const map=document.getElementById('map');if(!map)return;
  const entries=entriesIn(map),selected=entries.find(entry=>entry.target.site().serviceIds?.includes(String(selectedId)));
  const next=new Set(selected?overlappingPlaces(selected,entries).filter(entry=>entry!==selected).map(entry=>entry.marker):[]);
  for(const marker of suppressed)if(!next.has(marker)){marker.classList.remove('detail-overlap-hidden');const button=marker.querySelector('.place-target');if(button)button.inert=false;}
  for(const marker of next)if(!suppressed.has(marker)){marker.classList.add('detail-overlap-hidden');marker.querySelector('.place-target').inert=true;}
  suppressed.clear();for(const marker of next)suppressed.add(marker);
 }

 function open(trigger){
  if(!enabled())return false;
  const map=trigger.closest?.('#map');
  if(!map)return false;
  close();
  const mapBox=map.getBoundingClientRect();
  const controls=[...document.querySelectorAll('.map-topbar-pill,.map-wordmark,.map-side-tools,.map-mode-tools,#service-drawer,#sheet-detail.shown')]
   .filter(el=>el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden')
   .map(el=>el.getBoundingClientRect());
  const bounds={left:Math.max(4,mapBox.left),right:Math.min(window.innerWidth-4,mapBox.right),
   top:Math.max(4,mapBox.top),bottom:Math.min(window.innerHeight-4,mapBox.bottom)};
  const entries=entriesIn(map,bounds);
  const start=entries.find(entry=>entry.button===trigger);
  if(!start)return false;
  const group=overlappingPlaces(start,entries);
  if(group.length<2)return false;
  const measure=document.createElement('span');measure.className='place-fan-caption';measure.style.visibility='hidden';map.append(measure);
  let captionHeight=0,captionWidth=0;
  for(const entry of group){measure.textContent=entry.target.site().name;const rect=measure.getBoundingClientRect();captionHeight=Math.max(captionHeight,rect.height);captionWidth=Math.max(captionWidth,rect.width);}
  measure.remove();
  const footprint={width:Math.max(44,captionWidth),height:44+captionHeight+4};
  const labels=[...map.querySelectorAll('.place-name,.tl-stop-name')]
   .filter(el=>!group.some(entry=>entry.marker.contains(el))&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden')
   .map(el=>el.getBoundingClientRect());
  const slots=fanSlots(start.point,bounds,group.length,[...controls,...labels],footprint);
  if(slots.length<2)return false;
  const pageSize=slots.length<group.length?slots.length-1:slots.length;
  const overlay=document.createElement('div');overlay.className='place-fan';
  overlay.setAttribute('role','group');
  overlay.setAttribute('aria-label',translate('map.places.overlapping',{},'Luoghi sovrapposti'));
  const listeners=new AbortController(), options={signal:listeners.signal};
  active={overlay,listeners,group,trigger};
  for(const entry of group){
   entry.button.inert=true;entry.marker.classList.add('in-place-fan');
  }
  for(const type of ['mousedown','touchstart','dblclick','click'])overlay.addEventListener(type,event=>event.stopPropagation(),options);
  document.addEventListener('pointerdown',event=>{if(!overlay.contains(event.target))close();},{capture:true,...options});
  document.addEventListener('keydown',event=>{
   if(event.key!=='Escape')return;
   event.stopPropagation();event.preventDefault();close(true);
  },{capture:true,...options});

  function put(element,point){
   element.style.left=`${point.x-mapBox.left}px`;element.style.top=`${point.y-mapBox.top}px`;
   overlay.append(element);
  }

  function paint(page){
   overlay.replaceChildren();
   const shown=group.slice(page*pageSize,(page+1)*pageSize);
   shown.forEach((entry,index)=>{
    const point=slots[index],x=point.x-entry.point.x,y=point.y-entry.point.y;
    const line=document.createElement('span');line.className='place-fan-line';line.setAttribute('aria-hidden','true');
    line.style.width=`${Math.hypot(x,y)}px`;line.style.rotate=`${Math.atan2(y,x)}rad`;
    put(line,entry.point);
    const foot=document.createElement('span');foot.className='place-fan-foot';foot.setAttribute('aria-hidden','true');put(foot,entry.point);
    const button=document.createElement('button');button.type='button';button.className='place-target place-fan-pin';
    const site=entry.target.site();
    button.innerHTML=site.html;
    button.setAttribute('aria-label',site.label);
    const caption=document.createElement('span');caption.className='place-fan-caption';caption.textContent=site.name;
    caption.setAttribute('aria-hidden','true');button.append(caption);
    button.addEventListener('click',event=>{event.stopPropagation();close();entry.target.choose();},options);
    put(button,point);
   });
   if(pageSize<group.length){
    const pages=Math.ceil(group.length/pageSize),next=document.createElement('button');
    next.type='button';next.className='place-target place-fan-pin place-fan-next';
    next.setAttribute('aria-label',translate('map.places.next_overlapping',{},'Mostra altri luoghi sovrapposti'));
    next.textContent=`${page+1}/${pages}`;
    next.addEventListener('click',()=>paint((page+1)%pages),options);
    put(next,slots.at(-1));
   }
   overlay.querySelector('button').focus({preventScroll:true});
  }
  map.append(overlay);paint(0);
  return true;
 }

 return {bind(button,target){targets.set(button,target);},open,close,reconcile,dispose(){close();restoreSelection();}};
}
