/** Own one return camera and an accessible exit surface across nested map previews. */
export function createPreviewNavigation({scope,translate:t}){
 const active=new Map();let map=null,camera=null,exiting=false,disposed=false;
 const host=document.createElement('div');host.className='map-preview-controls';host.hidden=true;
 const button=document.createElement('button');button.type='button';button.className='preview-exit';
 button.textContent=t('map.preview.exit',{},'Torna alla mappa');host.append(button);
 /** Reserve layout space inside an open sheet, otherwise below the global header. */
 function layout(){
  if(!map||host.hidden)return;
  const sheet=[...document.querySelectorAll('.sheet.shown')].find(el=>el.getClientRects().length);
  const drawer=document.getElementById('service-drawer');
  const dock=sheet||(drawer?.dataset.snap&&drawer.dataset.snap!=='compact'?drawer:null);
  const parent=dock||map.getContainer();if(host.classList.contains('docked')!==Boolean(dock))host.classList.toggle('docked',Boolean(dock));
  if(host.parentNode!==parent){if(dock)parent.insertBefore(host,sheet?sheet.querySelector('.sheet-body'):drawer.querySelector('#list-view'));else parent.append(host);}
  if(!dock){const top=document.querySelector('.map-topbar')?.getBoundingClientRect().bottom||0;
   host.style.top=Math.max(8,top-map.getContainer().getBoundingClientRect().top+8)+'px';}
 }
 /** Restore once after the last owner releases the original navigation camera. */
 function restore(){
  if(!camera)return;const saved=camera;camera=null;
  map.stop?.();
  if(map.jumpTo)map.jumpTo(saved);else map.setView?.([saved.center[1],saved.center[0]],saved.zoom,{animate:false});
 }
 function finish(kind){
  active.delete(kind);if(!active.size&&!exiting){restore();host.hidden=true;}else layout();
 }
 function begin(kind,owner,cancel){
  if(disposed)return;map=owner;
  if(!camera){const center=map.getCenter();camera={center:[center.lng,center.lat],zoom:map.getZoom(),bearing:map.getBearing?.()||0,pitch:map.getPitch?.()??45,padding:0};}
  active.set(kind,cancel);host.hidden=false;layout();
 }
 function mount(kind,owner,panel){map=owner;host.insertBefore(panel,button);}
 /** Cancel requests/animations before restoring, including replaced or nested previews. */
 function exit(){
  if(!active.size)return;exiting=true;
  try{for(const cancel of [...active.values()])cancel();}finally{active.clear();exiting=false;restore();host.hidden=true;}
 }
 button.addEventListener('click',exit,{signal:scope.signal});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&active.size){event.preventDefault();event.stopPropagation();exit();}},{capture:true,signal:scope.signal});
 window.addEventListener('resize',layout,{signal:scope.signal});
 if(globalThis.MutationObserver){const observer=new MutationObserver(layout);observer.observe(document.body,{subtree:true,attributes:true,attributeFilter:['class','data-snap']});scope.own(()=>observer.disconnect());}
 scope.own(()=>{exit();disposed=true;host.remove();});
 return {mount,begin,finish,exit,layout,detach(){exit();map=null;camera=null;host.hidden=true;}};
}
