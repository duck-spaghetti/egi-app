/** Own the nonmodal service drawer's three stops, drag handle and keyboard actions. */
export function createServiceDrawer({scope,onChange,translate}) {
 const drawer=document.getElementById('service-drawer');
 const stage=document.getElementById('stage');
 const list=document.getElementById('list-view');
 const handle=document.getElementById('view-toggle');
 const search=document.getElementById('service-query');
 const navigation=document.getElementById('drawer-navigation');
 const stops=['compact','half','full'];
 let snap='compact',drag=null,suppressClick=false;

 /** Measure against the available stage, including enlarged interface text. */
 function heights(){
  const compact=Math.max(66,document.querySelector('.drawer-search-row').offsetHeight+2);
  const full=Math.max(compact,stage.clientHeight-16);
  return {compact,half:Math.min(full,Math.max(compact,stage.clientHeight*.55)),full};
 }
 /** Commit one stop without rebuilding the search input or service rows. */
 function set(value){
  if(!stops.includes(value))return;
  const wasOpen=snap!=='compact';snap=value;
  drawer.dataset.snap=value;stage.dataset.drawer=value;
  stage.style.setProperty('--drawer-height',`${heights()[value]}px`);
  const open=value!=='compact';
  if(!open&&(list.contains(document.activeElement)||navigation.contains(document.activeElement)))handle.focus();
  navigation.hidden=!open;
  list.inert=!open;list.setAttribute('aria-hidden',String(!open));
  list.classList.toggle('shown',open);stage.classList.toggle('list-mode',open);
  handle.setAttribute('aria-expanded',String(open));
  handle.setAttribute('aria-label',translate(open?'map.drawer.resize':'map.drawer.open'));
  if(wasOpen!==open)onChange(open);
 }
 /** Advance by one stop; the handle remains a single ordinary keyboard button. */
 function cycle(){set(stops[(stops.indexOf(snap)+1)%stops.length]);}
 handle.addEventListener('click',event=>{if(suppressClick){suppressClick=false;event.preventDefault();return;}cycle();},{signal:scope.signal});
 document.getElementById('drawer-close').addEventListener('click',()=>{set('compact');handle.focus();},{signal:scope.signal});
 document.getElementById('drawer-back').addEventListener('click',()=>set(stops[Math.max(0,stops.indexOf(snap)-1)]),{signal:scope.signal});
 handle.addEventListener('keydown',event=>{
  const i=stops.indexOf(snap);
  const next=event.key==='ArrowUp'?stops[Math.min(2,i+1)]:event.key==='ArrowDown'?stops[Math.max(0,i-1)]:event.key==='Home'?'compact':event.key==='End'?'full':null;
  if(next){event.preventDefault();set(next);}
 },{signal:scope.signal});
 handle.addEventListener('pointerdown',event=>{
  if(event.button!==0||!event.isPrimary)return;
  drag={id:event.pointerId,y:event.clientY,height:heights()[snap],snap,moved:false};
  handle.setPointerCapture(event.pointerId);
 },{signal:scope.signal});
 handle.addEventListener('pointermove',event=>{
  if(!drag||drag.id!==event.pointerId)return;
  const delta=drag.y-event.clientY;
  if(Math.abs(delta)>6&&!drag.moved){
   drag.moved=true;if(snap==='compact'&&delta>0)set('half');
  }
  if(!drag.moved)return;
  const h=heights();drawer.classList.add('dragging');
  stage.style.setProperty('--drawer-height',`${Math.max(h.compact,Math.min(h.full,drag.height+delta))}px`);
 },{signal:scope.signal});
 /** A cancelled gesture restores the committed stop; release settles to the nearest stop. */
 function finish(event){
  if(!drag||drag.id!==event.pointerId)return;
  drawer.classList.remove('dragging');
  if(event.type==='pointercancel'){const original=drag.snap;drag=null;set(original);return;}
  if(drag.moved){
   const height=drag.height+drag.y-event.clientY,h=heights();
   let next=stops.reduce((a,b)=>Math.abs(h[a]-height)<Math.abs(h[b]-height)?a:b);
   const delta=drag.y-event.clientY;
   if(Math.abs(delta)>48&&next===drag.snap)next=stops[Math.max(0,Math.min(2,stops.indexOf(drag.snap)+(delta>0?1:-1)))];
   set(next);
   suppressClick=true;scope.later(()=>{suppressClick=false;},0);
  }
  drag=null;
 }
 handle.addEventListener('pointerup',finish,{signal:scope.signal});
 handle.addEventListener('pointercancel',finish,{signal:scope.signal});
 search.addEventListener('focus',()=>{if(snap==='compact')set('half');},{signal:scope.signal});
 search.addEventListener('keydown',event=>{
  if(event.key==='Enter'){event.preventDefault();set('full');search.blur();}
 },{signal:scope.signal});
 // Upward content gestures reveal hidden results before scrolling the full drawer.
 function canReveal(){return snap==='half'&&Boolean(list.querySelector('#poi-list .service-list-item'))&&list.scrollHeight>list.clientHeight+1;}
 list.addEventListener('wheel',event=>{
  if(event.ctrlKey||event.deltaY<=0||Math.abs(event.deltaX)>=Math.abs(event.deltaY)||!canReveal())return;
  event.preventDefault();set('full');
 },{passive:false,signal:scope.signal});
 let touchStart=null;
 list.addEventListener('touchstart',event=>{const p=event.touches[0];touchStart=event.touches.length===1&&canReveal()?{x:p.clientX,y:p.clientY}:null;},{passive:true,signal:scope.signal});
 list.addEventListener('touchmove',event=>{
  if(!touchStart||event.touches.length!==1)return;
  const p=event.touches[0],dx=p.clientX-touchStart.x,dy=touchStart.y-p.clientY;
  if(Math.max(Math.abs(dx),Math.abs(dy))<=6)return;
  touchStart=null;
  if(dy<=Math.abs(dx)||!canReveal())return;
  if(event.cancelable)event.preventDefault();set('full');
 },{passive:false,signal:scope.signal});
 window.addEventListener('resize',()=>set(snap),{signal:scope.signal});
 // Text zoom can resize the search row without changing the window viewport.
 if(typeof ResizeObserver==='function'){
  const observer=new ResizeObserver(()=>{if(!drag)set(snap);});
  observer.observe(document.querySelector('.drawer-search-row'));
  scope.own(()=>observer.disconnect());
 }
 set('compact');
 return {set,cycle,translate:()=>set(snap)};
}
