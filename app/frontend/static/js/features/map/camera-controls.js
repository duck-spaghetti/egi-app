import {TILT,ROTATE_STEP} from './camera.js';
/** Own one accessible camera fan, with commands supported by the active engine only. */
export function createCameraControls({scope,map,translate:t}){
 const host=document.getElementById('map-camera-controls'),toggle=document.getElementById('map-controls-toggle'),commands=document.getElementById('map-control-commands'),compass=document.getElementById('map-bearing-compass'),perspective=document.getElementById('view3d-toggle');
 const buttons=[...commands.querySelectorAll('[data-map-command]')],allButtons=[...buttons,compass,perspective];
 const labels={zoom_in:['map.controls.zoom_in','Avvicina'],zoom_out:['map.controls.zoom_out','Allontana'],rotate_left:['map.map3d.rotate_left','Ruota a sinistra'],rotate_right:['map.map3d.rotate_right','Ruota a destra'],north:['map.controls.north','Orienta a nord'],tilt:['map.map3d.tilt','Inclinazione ON/OFF']};
 let current=null,cleanup=()=>{},expanded=false;
 const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 function setExpanded(value){expanded=value;commands.hidden=!value;toggle.setAttribute('aria-expanded',String(value));}
 /** Place supported commands in a lower-right quarter circle, below the brand. */
 function layout(){
  const header=document.querySelector('.map-topbar')?.getBoundingClientRect(),stage=document.getElementById('stage').getBoundingClientRect();
  host.style.top=Math.max(8,(header?.bottom||stage.top)-stage.top+12)+'px';
  const shown=buttons.filter(button=>!button.hidden);
  // Two close tiers keep the 44px target boxes disjoint inside the quarter fan.
  const positions=shown.length>2?[[56,0],[104,28],[56,76],[0,104]]:[[56,0],[0,56]];
  shown.forEach((button,index)=>{button.style.left=positions[index][0]+'px';button.style.top=positions[index][1]+'px';});
 }
 function labelsForLanguage(){
  const label=t('map.controls.title',{},'Controlli della mappa');toggle.setAttribute('aria-label',label);toggle.title=label;
  for(const button of allButtons){const command=button===compass?'north':button===perspective?'tilt':button.dataset.mapCommand;const [key,fallback]=labels[command],label=t(key,{},fallback);button.title=label;button.setAttribute('aria-label',label);}
  update();layout();
 }
 /** Bearing is a map camera fact; never request a device-orientation sensor. */
 function update(){
  const complete=Boolean(current?.getBearing),bearing=complete?((current.getBearing()%360)+360)%360:0,away=Math.min(bearing,360-bearing)>.5;
  compass.hidden=!away;compass.setAttribute('aria-label',t('map.controls.north',{},'Orienta a nord')+' · '+t('map.controls.bearing',{bearing:Math.round(bearing)},`Orientamento ${Math.round(bearing)}°`));
  compass.querySelector('svg').style.transform=`rotate(${-bearing}deg)`;
  for(const button of buttons)button.hidden=!complete&&['rotate_left','rotate_right'].includes(button.dataset.mapCommand);
  const tilted=(current?.getPitch?.()||0)>1;perspective.hidden=!complete;perspective.textContent=tilted?'2D':'3D';perspective.setAttribute('aria-pressed',String(tilted));
  const label=t(tilted?'map.controls.view2d':'map.controls.view3d',{},tilted?'Passa alla vista 2D':'Passa alla vista 3D');perspective.setAttribute('aria-label',label);perspective.title=label;
  if(!away&&document.activeElement===compass)perspective.focus();
 }
 function run(command){
  if(!current)return;
  const duration=reduced()?0:300;
  if(command==='zoom_in'||command==='zoom_out'){
   const zoom=Math.max(current.getMinZoom?.()??0,Math.min(current.getMaxZoom?.()??20,current.getZoom()+(command==='zoom_in'?1:-1)));
   if(current.easeTo)current.easeTo({zoom,duration});else current.setZoom(zoom,{animate:!reduced()});
  }else if(current.getBearing){
   if(command==='tilt'){const pitch=current.getPitch()>1?0:TILT;if(duration)current.easeTo({pitch,duration});else current.jumpTo({pitch});}
   else {const bearing=command==='north'?0:current.getBearing()+(command==='rotate_left'?-ROTATE_STEP:ROTATE_STEP);if(duration)current.rotateTo(bearing,{duration});else current.setBearing(bearing);}
  }
  update();
 }
 toggle.addEventListener('click',()=>setExpanded(!expanded),{signal:scope.signal});
 commands.addEventListener('click',event=>{const button=event.target.closest('[data-map-command]');if(button&&!button.hidden)run(button.dataset.mapCommand);},{signal:scope.signal});
 compass.addEventListener('click',()=>run('north'),{signal:scope.signal});
 perspective.addEventListener('click',()=>run('tilt'),{signal:scope.signal});
 document.addEventListener('pointerdown',event=>{if(expanded&&!host.contains(event.target))setExpanded(false);},{signal:scope.signal});
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&expanded){event.preventDefault();event.stopPropagation();setExpanded(false);toggle.focus();}},{capture:true,signal:scope.signal});
 window.addEventListener('resize',layout,{signal:scope.signal});
 if(globalThis.ResizeObserver){const observer=new ResizeObserver(layout);observer.observe(document.querySelector('.map-topbar'));scope.own(()=>observer.disconnect());}
 function detach(){cleanup();cleanup=()=>{};current=null;setExpanded(false);compass.hidden=true;perspective.hidden=true;}
 function mount(){
  detach();map.attach(instance=>{current=instance;});
  if(current?.on){const instance=current;for(const name of ['move','zoom','resize'])instance.on(name,update);cleanup=()=>{for(const name of ['move','zoom','resize'])instance.off?.(name,update);};}
  labelsForLanguage();
 }
 setExpanded(false);scope.own(detach);
 return {mount,detach,translate:labelsForLanguage};
}
