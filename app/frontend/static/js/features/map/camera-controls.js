import {TILT,ROTATE_STEP} from './camera.js';
/** Own desktop camera pills and shared perspective/compass controls for either engine. */
export function createCameraControls({scope,map,translate:t}){
 const rotation=document.getElementById('map-rotation-controls'),compass=document.getElementById('map-bearing-compass'),perspective=document.getElementById('view3d-toggle');
 const buttons=[...rotation.querySelectorAll('[data-map-command]')];
 const labels={rotate_left:['map.map3d.rotate_left','Ruota a sinistra'],rotate_right:['map.map3d.rotate_right','Ruota a destra']};
 let current=null,cleanup=()=>{},hideTimer=null,fadeTimer=null;
 const reduced=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 function cancelHide(){clearTimeout(hideTimer);clearTimeout(fadeTimer);hideTimer=fadeTimer=null;compass.dataset.fading='false';}
 function labelsForLanguage(){
  rotation.setAttribute('aria-label',t('map.map3d.rotate_left',{},'Ruota a sinistra')+' / '+t('map.map3d.rotate_right',{},'Ruota a destra'));
  for(const button of buttons){const [key,fallback]=labels[button.dataset.mapCommand],label=t(key,{},fallback);button.title=label;button.setAttribute('aria-label',label);}
  update();
 }
 /** Delay north-state removal, then fade; a new rotation cancels both stages. */
 function compassVisibility(away){
  if(away){cancelHide();compass.hidden=false;return;}
  if(compass.hidden||hideTimer!==null||fadeTimer!==null)return;
  hideTimer=setTimeout(()=>{hideTimer=null;compass.dataset.fading='true';if(document.activeElement===compass)perspective.focus();fadeTimer=setTimeout(()=>{fadeTimer=null;compass.hidden=true;},reduced()?0:180);},300);
 }
 function update(){
  const complete=Boolean(current?.getBearing),bearing=complete?((current.getBearing()%360)+360)%360:0,away=Math.min(bearing,360-bearing)>.5;
  compassVisibility(away);rotation.hidden=!complete;
  compass.setAttribute('aria-label',t('map.controls.north',{},'Orienta a nord')+' · '+t('map.controls.bearing',{bearing:Math.round(bearing)},`Orientamento ${Math.round(bearing)}°`));
  compass.querySelector('svg').style.transform=`rotate(${-bearing}deg)`;
  const heading=compass.querySelector('.compass-heading');if(heading)heading.textContent=['N','NE','E','SE','S','SW','W','NW'][Math.round(bearing/45)%8];
  const tilted=(current?.getPitch?.()||0)>1;perspective.hidden=!complete;perspective.textContent=tilted?'2D':'3D';perspective.setAttribute('aria-pressed',String(tilted));
  const label=t(tilted?'map.controls.view2d':'map.controls.view3d',{},tilted?'Passa alla vista 2D':'Passa alla vista 3D');perspective.setAttribute('aria-label',label);perspective.title=label;
 }
 function run(command){
  if(!current)return;
  const duration=reduced()?0:300;
  if(current.getBearing){
   if(command==='tilt'){const pitch=current.getPitch()>1?0:TILT;if(duration)current.easeTo({pitch,duration});else current.jumpTo({pitch});}
   else {const bearing=command==='north'?0:current.getBearing()+(command==='rotate_left'?-ROTATE_STEP:ROTATE_STEP);if(duration)current.rotateTo(bearing,{duration});else current.setBearing(bearing);}
  }
  update();
 }
 for(const button of buttons)button.addEventListener('click',()=>run(button.dataset.mapCommand),{signal:scope.signal});
 compass.addEventListener('click',()=>run('north'),{signal:scope.signal});perspective.addEventListener('click',()=>run('tilt'),{signal:scope.signal});
 function detach(){cleanup();cleanup=()=>{};current=null;cancelHide();compass.hidden=true;perspective.hidden=true;rotation.hidden=true;}
 function mount(){detach();map.attach(instance=>{current=instance;});if(current?.on){const instance=current;for(const name of ['move','zoom','resize'])instance.on(name,update);cleanup=()=>{for(const name of ['move','zoom','resize'])instance.off?.(name,update);};}labelsForLanguage();}
 scope.own(detach);return {mount,detach,translate:labelsForLanguage};
}
