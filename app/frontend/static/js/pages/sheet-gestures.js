/** Shared half/full sheet sizing and trackpad scrolling from otherwise fixed headers. */
export function bindSheetGestures({panel,handle,body,header,scope,expandOnScroll,hasMoreContent}) {
 let drag=null,suppressClick=false;
 // Keep optional content gating separate from handle sizing and explicit expansion.
 const canScrollExpand=()=>expandOnScroll?.()&&(hasMoreContent?.()??true);
 /** Size the initial preview to include its summary even on a short phone. */
 function fitPreview(){
  const summary=header?.querySelector('.service-summary');
  if(!summary){panel.style.removeProperty('--detail-preview-height');return;}
  if(!summary.offsetHeight)return;
  const content=summary.getBoundingClientRect().bottom-body.getBoundingClientRect().top+body.scrollTop;
  const navHeight=panel.querySelector('.sheet-nav-row')?.offsetHeight||0,barHeight=panel.querySelector('.service-bar')?.offsetHeight||0;
  panel.style.setProperty('--detail-nav-height',navHeight+'px');panel.style.setProperty('--detail-bar-height',barHeight+'px');
  const required=content+barHeight+12;
  panel.style.setProperty('--detail-preview-height',`${Math.ceil(Math.min(window.innerHeight*.85,required))}px`);
 }
 if(globalThis.ResizeObserver && header){
  const observer=new ResizeObserver(fitPreview);observer.observe(header);for(const node of panel.querySelectorAll('.sheet-nav-row,.service-bar'))observer.observe(node);scope.own(()=>observer.disconnect());
 }
 window.addEventListener('resize',fitPreview,{signal:scope.signal});
 function setExpanded(value){
  if(!value&&expandOnScroll?.())body.scrollTop=0;
  fitPreview();
  panel.classList.toggle('detail-expanded',value);handle.setAttribute('aria-expanded',String(value));
 }
 handle.addEventListener('click',event=>{
  if(suppressClick){event.preventDefault();return;}
  setExpanded(!panel.classList.contains('detail-expanded'));
 },{signal:scope.signal});
 handle.addEventListener('keydown',event=>{
  if(['ArrowUp','ArrowDown','Home','End'].includes(event.key)){
   event.preventDefault();setExpanded(['ArrowUp','End'].includes(event.key));
  }
 },{signal:scope.signal});
 handle.addEventListener('pointerdown',event=>{
  if(event.button!==0||!event.isPrimary)return;
  drag={id:event.pointerId,y:event.clientY,height:panel.getBoundingClientRect().height,expanded:panel.classList.contains('detail-expanded'),moved:false};
  handle.setPointerCapture(event.pointerId);
 },{signal:scope.signal});
 handle.addEventListener('pointermove',event=>{
  if(!drag||drag.id!==event.pointerId)return;
  const delta=drag.y-event.clientY;
  if(Math.abs(delta)>4)drag.moved=true;
  if(!drag.moved)return;
  panel.classList.add('resizing');
  const full=expandOnScroll?.() ? parseFloat(window.getComputedStyle(panel).maxHeight) : window.innerHeight*.85;
  panel.style.height=`${Math.max(window.innerHeight*.5,Math.min(full,drag.height+delta))}px`;
 },{signal:scope.signal});
 function finish(event){
  if(!drag||drag.id!==event.pointerId)return;
  const gesture=drag;drag=null;panel.classList.remove('resizing');panel.style.removeProperty('height');
  if(event.type==='pointercancel'){setExpanded(gesture.expanded);return;}
  if(gesture.moved){
   const delta=gesture.y-event.clientY;
   setExpanded(Math.abs(delta)>32?delta>0:gesture.expanded);
   suppressClick=true;scope.later(()=>{suppressClick=false;},0);
  }
 }
 handle.addEventListener('pointerup',finish,{signal:scope.signal});
 handle.addEventListener('pointercancel',finish,{signal:scope.signal});
 if(expandOnScroll){
  let start=null;
  panel.addEventListener('touchstart',event=>{
   const touch=event.touches[0];
   start=!handle.contains(event.target)&&expandOnScroll()&&!panel.classList.contains('detail-expanded')&&event.touches.length===1
    ?{x:touch.clientX,y:touch.clientY}:null;
  },{passive:true,signal:scope.signal});
  panel.addEventListener('touchmove',event=>{
   if(!start||event.touches.length!==1)return;
   const touch=event.touches[0], dx=touch.clientX-start.x, dy=start.y-touch.clientY;
   if(Math.max(Math.abs(dx),Math.abs(dy))<=6)return;
   start=null;
   if(dy<=Math.abs(dx)||panel.classList.contains('detail-expanded')||!canScrollExpand())return;
   if(event.cancelable)event.preventDefault();
   setExpanded(true);
  },{passive:false,signal:scope.signal});
 }
 panel.addEventListener('wheel',event=>{
  if(!event.deltaY||Math.abs(event.deltaX)>=Math.abs(event.deltaY)||event.ctrlKey)return;
  if(event.deltaY>0&&canScrollExpand()&&!panel.classList.contains('detail-expanded')){
   event.preventDefault();
   setExpanded(true);
   return;
  }
  if(body.contains(event.target))return;
  let delta=event.deltaY*(event.deltaMode===1?20:event.deltaMode===2?body.clientHeight:1);
  const scrollHeader=header?.contains(event.target)&&header.scrollHeight>header.clientHeight;
  if(!scrollHeader&&body.scrollHeight<=body.clientHeight)return;
  event.preventDefault();
  // Consume the header's available distance, then continue the same gesture in the body.
  if(scrollHeader){const before=header.scrollTop;header.scrollTop+=delta;delta-=header.scrollTop-before;}
  body.scrollTop+=delta;
 },{passive:false,signal:scope.signal});
 scope.own(()=>{drag=null;panel.style.removeProperty('height');panel.style.removeProperty('--detail-preview-height');panel.style.removeProperty('--detail-nav-height');panel.style.removeProperty('--detail-bar-height');panel.classList.remove('resizing');});
 return {setExpanded};
}
