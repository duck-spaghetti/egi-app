/** Own a single mounted renderer and transfer its camera across explicit engine changes. */
export function createRendererSession({args,initial,initialMode,lightweight,loadComplete}){
 const {context,emit}=args;
 let engine=initial.map(args),mode=initialMode,disposed=false,switching=false,generation=0,last=null,lastRows=[],glCamera=null;
 const camera=()=>engine?.attach(map=>{const center=map?.getCenter();return center?{center:[center.lng,center.lat],zoom:map.getZoom(),bearing:map.getBearing?.()||0,pitch:map.getPitch?.()||0}:null;});
 function restore(saved,from){
  if(!saved)return;
  const zoom=Math.max(0,Math.min(20,saved.zoom+(from===mode?0:mode==='2d'?1:-1)));
  engine.attach(map=>{if(map.jumpTo)map.jumpTo({center:saved.center,zoom,bearing:glCamera?.bearing??saved.bearing,pitch:glCamera?.pitch??saved.pitch});else map.setView([saved.center[1],saved.center[0]],zoom,{animate:false});});
 }
 /** Load a definition before teardown; stale async work never mounts an orphan engine. */
 async function switchTo(target){
  if(disposed||switching||!['2d','3d'].includes(target)||target===mode)return false;
  switching=true;const request=++generation;
  emit('engineLoading',{loading:true});
  try{
   const definition=target==='3d'?await loadComplete():lightweight;
   if(disposed||request!==generation)return false;
   emit('engineWillChange',{});
   const saved=camera(),previous=mode;if(mode==='3d')glCamera=saved;
   engine?.dispose();engine=null;
   let failure=false;
   try{mode=target;context.view.mode=mode;engine=definition.map(args);engine.mount();}
   catch(error){engine?.dispose();engine=null;mode='2d';context.view.mode=mode;engine=lightweight.map(args);engine.mount();failure=true;}
   context.view.failed=false;
   restore(saved,previous);
   if(last)engine.update(last,lastRows);
   emit('engineChanged',{mode,definition:mode==='3d'?definition:lightweight,failure});
   return !failure;
  }catch(error){if(!disposed)emit('engineFailed',{mode:target});return false;}
  finally{switching=false;if(!disposed)emit('engineLoading',{loading:false});}
 }
 return {
  mount(){try{engine.mount();}catch{engine?.dispose();engine=null;context.view.failed=true;emit('engineFailed',{mode});}},switch:switchTo,get mode(){return mode;},
  update(snapshot,rows){last=snapshot;lastRows=rows;engine?.update(snapshot,rows);},
  attach:factory=>engine?.attach(factory),center:(...values)=>engine?.center(...values),focusService:(...values)=>engine?.focusService(...values),
  contains:(lat,lng)=>engine?.contains(lat,lng)??(Number.isFinite(lat)&&Number.isFinite(lng)&&lat>=Number(context.boundsSouth)&&lat<=Number(context.boundsNorth)&&lng>=Number(context.boundsWest)&&lng<=Number(context.boundsEast)),invalidate:()=>engine?.invalidate(),clearSelection:()=>engine?.clearSelection?.(),servicesVisible:value=>engine?.servicesVisible(value),
  dispose(){disposed=true;generation++;engine?.dispose();engine=null;last=null;lastRows=[];},
 };
}
