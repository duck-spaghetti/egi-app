import {startMapPage} from './map.js';
import {createMap} from '../features/map/index.js';
import {createRendererSession} from '../features/map/renderer-session.js';
import {selectLocalCatalogue} from '../features/services/local-catalogue.js';
import {viewMode,hasWebGL2} from '../features/map/view.js';
/** Load GL libraries only for a complete-map intent; the shared page owns service state. */
const context=window.EGI_MAP_CONTEXT;
const catalogue=await selectLocalCatalogue(context,document,window.location);
if(!catalogue?.failed()){
 let local=null;try{local=window.localStorage;}catch{local=null;}
 const view=viewMode({search:location.search,storage:local,context,webgl2:hasWebGL2(document)});
 context.view=view;
 const lightweight={map:createMap};let pending=null;
 async function complete(){
  if(pending)return pending;
  pending=(async()=>{
   if(!context.map3d||!hasWebGL2(document))throw Error('Complete map unavailable');
   const [{loadMap3dLibraries},{createMap3d},{createWalking},{createBuses}]=await Promise.all([import('../features/map3d/load.js'),import('../features/map3d/index.js'),import('../features/walking/index.js'),import('../features/buses/index.js')]);
   const libraries=await loadMap3dLibraries();
   return {map:args=>createMap3d({...args,...libraries}),walking:args=>createWalking({...args,pmtiles:libraries.pmtiles}),buses:createBuses};
  })().catch(error=>{pending=null;throw error;});return pending;
 }
 let initial=lightweight;
 if(view.mode==='3d')try{initial=await complete();}catch{context.view={...view,reason:'load'};initial={map:()=>({mount(){throw Error('Complete map unavailable');},dispose(){}})};}
 startMapPage(context,{factories:{...initial,map:args=>createRendererSession({args,initial,initialMode:context.view.mode,lightweight,loadComplete:complete})}});
}
