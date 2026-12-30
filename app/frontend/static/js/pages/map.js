import {screenDistanceFromCenter} from '../features/map/camera.js';
import {createCameraControls} from '../features/map/camera-controls.js';
import {bindingCardId,cardReference,resolveBindingCards} from '../features/services/binding-cards.js';
import {changeOfferSelection,clearOfferSelection} from '../features/services/site-filters.js';
import {bindMapExits} from '../features/map/exit.js';
import {hasMatchingPoint} from '../features/services/site-filters.js';
import {catalogueKeys,catalogueRuntime,isLiveCatalogue} from '../features/services/local-catalogue.js';
import {createPreviewNavigation} from './preview-navigation.js';
import {normalizeLang} from "../format.js";
/** Carry a selection only to local public discovery and transport endpoints. */
function catalogueFetch(context) {
 return (resource,options)=>{
  const url=new URL(resource,location.origin);
  if(url.origin===location.origin&&/^\/api\/(public\/|preview\/transit\/)/.test(url.pathname)){
   url.searchParams.set('catalogue_id',context.catalogueId);
   if(context.territoryId)url.searchParams.set('territory_id',context.territoryId);
  }
  return globalThis.fetch(url,options);
 };
}

/** Compose one map page; this Module alone owns shared application state. */
import {Lifecycle,startPage} from '../lifecycle.js';
import {createHttp} from '../http.js';
import {createI18n} from '../i18n.js';
import {createLoader} from '../features/services/loader.js';
import {createServices} from '../features/services/index.js';
import {createSites} from '../features/map/sites.js';
import {createMap} from '../features/map/index.js';
import {createSearch} from '../features/search/index.js';
import {createOrigin} from '../features/origin/index.js';
import {createTransport} from '../features/transport/index.js';
import {createCycleways} from '../features/cycleways/index.js';
import {createShell} from './shell.js';
import {normalizePace,readPace,writePace} from '../features/walking/pace.js';
import {VIEW_KEY,saveHandoff,takeHandoff,applyHandoff,switchUrl,handoffState} from '../features/map/view.js';

export function createMapPage(context, dependencies={}) {
 const scope=dependencies.scope||new Lifecycle();
 const http=dependencies.http||createHttp(scope,context.catalogueId?catalogueFetch(context):undefined);
 const i18n=dependencies.i18n||createI18n(scope,http);
 const state={
  categories: [],
  categoryTranslations: [],
  languages: [],
  pois: [],
  transitByPlace: {},
  focusSiteKey: null,
  transitAvailability: "loading",
  cityOptions: [],
  filters: {
    cats: new Set(), offersOff: new Set(), offersSelected: new Set(),
    refinement:{},q: "", source: "", sourcePresence: "", issue: "", access: "", audience: "", meal: "", level: "", section: "all", order: "name", openNow: false, favoritesOnly: false, savedCollection: null,
  },
  taxonomy: {needs: [], offers: [], audiences: [], access: [], meal_times: [], paths: [], course_levels: []},
  view: "map",
  userLoc: null,deviceLoc:null,
  city: context.cityName || "Territorio",
  lang: normalizeLang(context.languageCode || "it"),
};
 state.matchedIds=new Set();state.selectedId=null;
 const debug=dependencies.debug??new URLSearchParams(globalThis.location?.search||'').has('debug');
 const sites=createSites({context,snapshot:()=>state});
 const factories={map:createMap,services:createServices,search:createSearch,origin:createOrigin,transport:createTransport,cycleways:createCycleways,shell:createShell,...dependencies.factories};
 const loader=createLoader({context,http,scope,debug});
 const browser=dependencies.browser||{location:globalThis.location,local:storage('localStorage'),session:storage('sessionStorage')};
 state.walkingPace=readPace(browser.local);
 const getWalkingPace=()=>state.walkingPace;
 const preview=createPreviewNavigation({scope,translate:i18n.t});
 const transit=factories.transport({scope,http,sites,emit,getWalkingPace,translate:i18n.t,preview,placeLookupAvailable:!isLiveCatalogue(context)});
 const services=factories.services({context,scope,loader,sites,transit,translate:i18n.t,emit});
 const map=factories.map({context,sites,describe:services.describe,emit,leaflet:dependencies.leaflet||globalThis.L,translate:i18n.t});
 const search=factories.search({scope,describe:services.describe,emit,debug,timezone:context.profile?.timezone||'Europe/Rome',translate:i18n.t});
 const origin=factories.origin({context,scope,http,contains:(...values)=>map.contains(...values),distanceFromCenter:position=>map.attach(instance=>screenDistanceFromCenter(instance,position)),translate:i18n.t,emit});
 const cycle=factories.cycleways();
 let walking=context.view?.mode==='3d'&&factories.walking?factories.walking({context,scope,translate:i18n.t,getWalkingPace,preview}):null;
 let buses=context.view?.mode==='3d'&&context.localLayers!==false&&factories.buses?factories.buses({scope,http,translate:i18n.t,container:document.getElementById("live-buses-controls")}):null;
 let mounted=false, loading=null, languageGeneration=0, rendering=false, refreshAgain=false;
 let serviceChooser=null;const serviceHistory=[];
 const openingRequests=new Map();scope.own(()=>openingRequests.clear());
 const shell=factories.shell({state,scope,i18n,emit,actions:{refresh,
  renderFilters,resetFilters,
  chooseReferencePoint:origin.choose,geocodeAddress:origin.search,locateUser:origin.locate,recenter:origin.recenter,loadOriginTransit:transit.origin}});

 const cameraControls=createCameraControls({scope,map,translate:i18n.t});
 const catalogue=catalogueRuntime(context);
 catalogue?.bind({
  clear(){languageGeneration++;loader.clear?.();walking?.clear();state.pois=[];state.selectedId=null;state.focusSiteKey=null;serviceHistory.length=0;services.clearDetail();shell.close();refresh();},
  handoff(){const carried=handoffState(state),view=map.attach?.(instance=>{const center=instance.getCenter?.();return center?{center:[center.lng,center.lat],zoom:instance.getZoom()}:{};})||{};return {filters:carried.filters,userLoc:carried.userLoc,...view,view:context.view?.mode||'2d',language:state.lang,city_id:1};},
 });
 scope.own(bindMapExits({root:globalThis.document,location:browser.location,
  confirm:message=>browser.confirm?browser.confirm(message):globalThis.confirm(message),
  open:()=>browser.open?browser.open('about:blank','_blank'):globalThis.open('about:blank','_blank'),notify:message=>shell.toast(message),
  prepare:async(href,link)=>{
   if(context.catalogueId && link.id==='open-community'){
    const url=new URL('/community',browser.location.href);
    url.searchParams.set('catalogue_id',context.catalogueId);
    url.searchParams.set('lang',state.lang);
    if(context.territoryId)url.searchParams.set('territory_id',context.territoryId);
    return url.href;
   }
   if(catalogue?.communityHref)return catalogue.communityHref(href);
   if(link.id==='open-community'&&!isLiveCatalogue(context))return new URL(state.selectedId?'/community?servizio='+encodeURIComponent(state.selectedId):'/community',browser.location.href).href;
   return href;
  }}));
 function snapshot(){return structuredClone(state);}
 function discoverySnapshot(){
  const view=snapshot();
  if(view.filters.favoritesOnly){view.catalogPois=view.pois;view.pois=services.savedServices(view);}
  return view;
 }
 function storage(name){try{return globalThis[name]||null;}catch{return null;}}
 /** Explicit renderer intent changes only the engine, never the shared discovery page. */
 function renderEngineChoice(){
  const button=document.getElementById('map-renderer-switch');if(!button)return;
  const complete=context.view?.mode==='3d';
  button.textContent=i18n.t(complete?'map.engine.light':'map.engine.full',{},complete?'Mappa leggera':'Torna alla mappa completa');
  button.dataset.engine=complete?'3d':'2d';
 }
 function bindView(){
  renderEngineChoice();
  document.getElementById('map-engine-recover')?.addEventListener('click',()=>void map.switch?.('2d'),{signal:scope.signal});
  document.getElementById('map-renderer-switch')?.addEventListener('click',()=>{if(shell.back)shell.back();else shell.close();void map.switch?.(context.view?.mode==='3d'?'2d':'3d');},{signal:scope.signal});
 }
 /** End map-specific previews before releasing their rendering resources. */
 function detachEngine(){cameraControls.detach();preview.exit();walking?.dispose();walking=null;buses?.dispose();buses=null;transit.dispose();cycle.dispose();preview.detach();}
 function attachEngine(definition={}){
  if(context.view?.mode==='3d'){
   if(definition.walking){walking=definition.walking({context,scope,translate:i18n.t,getWalkingPace,preview});walking.mount(map.attach);}
   if(context.localLayers!==false&&definition.buses){buses=definition.buses({scope,http,translate:i18n.t,container:document.getElementById('live-buses-controls')});buses.mount(map.attach);}
  }
  if(context.localLayers!==false){transit.mount(map.attach,shell.info);cycle.mount(map.attach);}
 }
 /** One directions choice reuses the reference flow and the existing 3D walking owner. */
 function cancelReference(){
  if(!state.pendingWalkId&&!state.choosingReference)return;
  state.pendingWalkId=null;state.choosingReference=false;refresh();
 }
 function walkTo(poi){
  if(!Number.isFinite(poi?.latitude)||!Number.isFinite(poi?.longitude))return;
  if(!walking){
   if(!context.view?.available)return;
   state.pendingWalkId=String(poi.id);void map.switch?.('3d').then(ok=>{if(ok&&state.pendingWalkId===String(poi.id))walkTo(poi);});return;
  }
  if(!state.userLoc){state.pendingWalkId=String(poi.id);shell.toast(i18n.t('map.walk.reference',{},'Imposta prima la tua posizione.'));origin.choose();return;}
  state.pendingWalkId=null;shell.close();if(state.view!=='map')shell.toggle();
  void walking.walk([state.userLoc.lng,state.userLoc.lat],[poi.longitude,poi.latitude]);
 }
 function detailReady(poi){
  document.getElementById('sheet-detail')?.querySelectorAll('[data-walk-in-app]').forEach(button=>
   button.addEventListener('click',()=>walkTo(poi),{signal:scope.signal}));
  if(Number.isFinite(poi?.latitude)&&Number.isFinite(poi?.longitude)){
   if(map.focusService)map.focusService(poi.latitude,poi.longitude);else map.center(poi.latitude,poi.longitude);
  }
  void transit.detail(poi);
 }
 /** Filters, search text and reference point from the previous view; selected service from the URL. */
 function restore(){
  const returned=context.localCatalogue?.transition?.state;
  const data=returned||takeHandoff(browser.session,context.localCatalogue?.selected);
  if(data){
   applyHandoff(state,data);
   document.getElementById('service-query').value=state.filters.q||'';
   document.getElementById('open-now-filter').checked=Boolean(state.filters.openNow);
   document.getElementById('section-filter').value=state.filters.section||'all';
   if(returned?.center)map.attach?.(instance=>{if(instance.jumpTo)instance.jumpTo({center:returned.center,zoom:returned.zoom});else instance.setView([returned.center[1],returned.center[0]],returned.zoom);});
  }
  const params=new URLSearchParams(browser.location?.search||'');
  const item=params.get('servizio'),binding=params.get('binding');
  return item&&binding?bindingCardId(item,binding):item;
 }
 /** Commit one snapshot/clock to every consumer; reentrant filter repair gets a fresh pass. */
 function refresh(){
  if(scope.signal.aborted)return;
  if(rendering){refreshAgain=true;return;}
  rendering=true;
  try{do{
   refreshAgain=false;
   const now=new Date();sites.reset();const view=discoverySnapshot();
   if(services.beginRefresh)services.beginRefresh(view,now);else services.update(view);
   const list=search.select(view,now);state.matchedIds=new Set(list.map(row=>row.id));view.matchedIds=state.matchedIds;
   transit.update(view);origin.update(view);services.update(view,list);search.update(view,now);
   map.update(view,state.focusSiteKey?view.pois.filter(row=>sites.key(row)===state.focusSiteKey):list);
   shell.update();
   const loaded=loader.state?.();if(loaded?.loaded_coverage?.complete)catalogue?.state({...loaded,result_counts:{...loaded.result_counts,services_total:state.pois.length,services_filtered:list.length,services_with_point:list.filter(row=>hasMatchingPoint(row,state)).length,services_without_point:list.filter(row=>!(hasMatchingPoint(row,state))).length,markers:sites.groups(list).length,active_proposals:list.reduce((total,row)=>total+(row.raw?.active_proposals||0),0),services_with_active_proposals:list.filter(row=>row.raw?.active_proposals>0).length}});
  }while(refreshAgain&&!scope.signal.aborted);}finally{rendering=false;}
 }
 function renderFilters(){shell.languages();shell.cities();}
 function resetFilters(){
  Object.assign(state.filters,{cats:new Set(),offersOff:new Set(),offersSelected:new Set(),refinement:{},q:'',sourcePresence:'',issue:'',access:'',audience:'',meal:'',level:'',section:'all',openNow:false,favoritesOnly:false,savedCollection:null});
  state.savedEntries=null;state.savedListName=null;
  document.getElementById('service-query').value='';document.getElementById('open-now-filter').checked=false;
  document.getElementById('section-filter').value='all';refresh();
 }
 function select(id,remember=true,origin=null,bindingId=null){
  if(scope.signal.aborted)return;
  if(isLiveCatalogue(context)||context.catalogueId){
   const available=resolveBindingCards([...state.pois,...(state.catalogPois||[])],id,bindingId);
   const unique=[...new Map(available.map(poi=>[poi.id,poi])).values()];
   if(unique.length>1){emit('choose',{items:unique,matched:new Set(unique.map(poi=>poi.id)),origin});return;}
   if(unique.length===1){id=unique[0].id;bindingId=unique[0].raw?.selected_binding_id||null;}
   else {shell.toast('Servizio o sede non disponibile in questa versione. Ricarica il contesto.');return;}
  }
  if(remember){
   const sheet=document.getElementById('sheet-detail');
   if(!sheet.classList.contains('shown')){serviceHistory.length=0;if(origin)serviceHistory.push({origin});}
   else if(!sheet.classList.contains('service-mode')&&serviceChooser)serviceHistory.push({chooser:serviceChooser});
   else if(state.selectedId&&String(state.selectedId)!==String(id))serviceHistory.push({id:state.selectedId});
   if(serviceHistory.length>20)serviceHistory.shift();
  }
  if(String(state.selectedId)!==String(id)){
   walking?.clear();
   if(state.pendingWalkId!==String(id))cancelReference();
  }
  state.selectedId=id;refresh();void services.show(id,bindingId);
 }
 async function language(code){
  const generation=++languageGeneration;
  try{
   const dictionary=await i18n.prepareLanguage(code);scope.check();if(generation!==languageGeneration)return;
   const data=await services.load(code,dictionary.t);scope.check();if(generation!==languageGeneration)return;
   if(!dictionary.commit())return;
   const chosen=new Set(state.filters.cats);Object.assign(state,data);state.lang=code;
   state.filters.cats=new Set(state.categories.map(row=>row.slug).filter(slug=>chosen.has(slug)));
   refresh();renderFilters();shell.translate();cameraControls.translate();renderEngineChoice();walking?.clear();buses?.refreshLabels();shell.close();
   if(state.selectedId)select(state.selectedId);
  }catch(error){if(!scope.signal.aborted && generation===languageGeneration)shell.toast('Catalogo temporaneamente non disponibile. Riprova.');}
 }
 /** Share only the current language-generation request; never retain a settled response. */
 function refreshOpening(){
  if(isLiveCatalogue(context)||!context.canonical||scope.signal.aborted)return;
  const generation=languageGeneration,code=state.lang,key=`${generation}:${code}`;
  if(openingRequests.has(key))return openingRequests.get(key);
  const request=(async()=>{
   try{
    if(state.filters.favoritesOnly||context.catalogueId)await services.reloadFavorites();
    const data=await services.load(code);
    scope.check();if(generation!==languageGeneration||code!==state.lang)return;
    const selected=state.selectedId;
    Object.assign(state,data);
    if(context.catalogueId){
     serviceHistory.length=0;serviceChooser=null;
     if(selected&&!data.pois.some(poi=>poi.id===selected)){
      state.selectedId=null;state.focusSiteKey=null;walking?.clear();services.clearDetail();shell.close();
      shell.toast('Il servizio o la sede non è più disponibile in questo catalogo.');
     }else if(selected)void services.show(selected);
    }
    refresh();services.refreshHours();
   }catch(error){
    if(scope.signal.aborted||generation!==languageGeneration)return;
    if(context.catalogueId){
     state.pois=[];state.selectedId=null;state.focusSiteKey=null;serviceHistory.length=0;
     walking?.clear();services.clearDetail();shell.close();refresh();
     shell.toast('Catalogo temporaneamente non disponibile. Riprova.');
    }else services.refreshHours();
   }
   finally{if(openingRequests.get(key)===request)openingRequests.delete(key);}
  })();openingRequests.set(key,request);return request;
 }
 function emit(type,payload={}){
  if(scope.signal.aborted)return;
  switch(type){
   case 'walkingPace':
    state.walkingPace=normalizePace(payload.value);
    writePace(browser.local,state.walkingPace);
    walking?.refreshPace?.();transit.refreshPace?.();refresh();break;
   case 'favoritesChanged':{
    const unavailable=new Set(payload.unavailable || []);
    const closeSelected=unavailable.has(cardReference(state.selectedId).item);
    if(unavailable.size)state.pois=state.pois.filter(poi=>!unavailable.has(String(poi.raw?.parent_item_id||poi.id)));
    if(mounted && (state.filters.favoritesOnly || unavailable.size))refresh();
    if(closeSelected){
      const shown=document.getElementById('sheet-detail').classList.contains('shown');
      if(shown)shell.close();services.clearDetail();state.selectedId=null;
      if(shown)document.getElementById('list-title')?.focus();
    }
    break;}

   case 'showFavorites':void services.openSaved?.();break;
   case 'savedMap':resetFilters();state.filters.favoritesOnly=true;state.filters.savedCollection=payload.id;
    state.savedEntries=payload.entries;state.savedListName=payload.name;state.focusSiteKey=null;
    shell.close();if(state.view!=='map')shell.toggle();refresh();
    if(payload.selectId)select(payload.selectId,true,'saved');break;
   case 'allServices':shell.close();resetFilters();
    document.getElementById(state.view==='list' ? 'list-title' : 'view-toggle')?.focus();break;
   case 'filter':state.filters[payload.key]=payload.value;if(payload.key==='refinement'){state.filters.openNow=false;document.getElementById('open-now-filter').checked=false;}refresh();break;
   case 'clearNeeds':state.filters.cats.clear();state.filters.offersOff.clear();state.filters.offersSelected.clear();state.filters.meal='';state.filters.level='';refresh();break;
   case 'toggleNeed':{
    const slug=payload.slug;
    if(state.filters.cats.has(slug)){
     state.filters.cats.delete(slug);clearOfferSelection(state.filters,state.taxonomy,slug);
     if(slug==='mangiare')state.filters.meal='';if(slug==='istruzione')state.filters.level='';
    }else state.filters.cats.add(slug);
    refresh();break;}
   case 'toggleOffer':{
    const offer=(state.taxonomy.offers||[]).find(row=>row.code===payload.code);
    if(offer)changeOfferSelection(state.filters,state.taxonomy,offer.need,payload.code,{toggle:true});
    refresh();break;}
   case 'chooseOffer':{
    if(!state.filters.cats.has(payload.need))break;
    changeOfferSelection(state.filters,state.taxonomy,payload.need,payload.code);
    refresh();break;}
   case 'select':{const associations=serviceChooser?.associations?.filter(row=>String(row.item_id)===String(payload.id))||[];select(payload.id,true,payload.origin,associations.length===1?associations[0].binding_id:null);break;}
   case 'choose':serviceHistory.length=0;if(payload.origin)serviceHistory.push({origin:payload.origin});state.selectedId=null;serviceChooser=payload;if(payload.items.length>1&&!payload.grouped){const p=payload.anchor?{latitude:payload.anchor.lat,longitude:payload.anchor.lng}:payload.items[0];map.focusService?.(p.latitude,p.longitude);}services.choose(payload.items,payload.matched,{frameGroup:Boolean(payload.frameGroup)});break;
   case 'frameGroup':{
    const points=serviceChooser?.points;if(!points?.length)break;
    const west=Math.min(...points.map(p=>p.lng)),east=Math.max(...points.map(p=>p.lng)),south=Math.min(...points.map(p=>p.lat)),north=Math.max(...points.map(p=>p.lat));
    map.attach(instance=>{if(instance?.getBearing)instance.fitBounds([[west,south],[east,north]],{padding:80,maxZoom:19,bearing:instance.getBearing(),pitch:instance.getPitch(),duration:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:400});else instance?.fitBounds?.([[south,west],[north,east]],{padding:[80,80],maxZoom:19,animate:false});});break;}
   case 'backService':{
    const previous=serviceHistory.pop();
    if(previous?.id)select(previous.id,false);
    else if(previous?.chooser){state.selectedId=null;refresh();serviceChooser=previous.chooser;services.choose(serviceChooser.items,serviceChooser.matched,{frameGroup:Boolean(serviceChooser.frameGroup)});}
    else if(previous?.origin){state.selectedId=null;map.clearSelection?.();shell.close();refresh();if(previous.origin==='saved')void services.openSaved?.();}
    else if(!shell.collapseDetail?.()){state.selectedId=null;map.clearSelection?.();shell.close();refresh();}
    break;}

   case 'map3dVersionConflict':
    saveHandoff(browser,'3d',state,context.localCatalogue?.selected);
    browser.location.assign(switchUrl(browser.location,{view:'3d',lang:state.lang,service:state.selectedId,catalogue:context.localCatalogue?.selected,catalogueKeys:catalogueKeys(context)}));break;
   case 'map3dBudget':{
    const button=document.getElementById('map-renderer-switch');
    const text=i18n.t('map.map3d.slow',{},'La vista 3D è lenta su questo dispositivo: puoi tornare alla mappa piana.');
    if(button){button.dataset.warning='true';button.title=text;}
    shell.toast(text);break;}
   case 'detailReady':detailReady(payload.poi);break;
   case 'walkService':walkTo(payload.poi);break;
   case 'openSheet':shell.open(payload.id);break;
   case 'expandService':shell.expandDetail();break;
   case 'closeService':state.selectedId=null;serviceHistory.length=0;map.clearSelection?.();shell.close();refresh();break;
   case 'dismissPlace':if(document.getElementById('sheet-detail').classList.contains('shown')){state.selectedId=null;serviceHistory.length=0;shell.close();refresh();}break;
   case 'closeSheets':cancelReference();shell.close();break;
   case 'cancelReference':cancelReference();break;
   case 'showMap':shell.close();if(state.view!=='map')shell.toggle();break;
   case 'toast':shell.toast(payload.message);break;
   case 'invalidateMap':map.invalidate();break;
   case 'center':map.center(payload.lat,payload.lng);break;
   case 'engineWillChange':detachEngine();break;
   case 'engineLoading':{const button=document.getElementById('map-renderer-switch');if(button){button.disabled=payload.loading;button.setAttribute('aria-busy',String(payload.loading));}break;}
   case 'engineFailed':{const recovery=document.getElementById('map-engine-status');if(recovery)recovery.hidden=!context.view?.failed;shell.toast(i18n.t('map.engine.unavailable',{},'Mappa completa non disponibile. Puoi usare la mappa leggera.'));break;}
   case 'engineChanged':
    {const recovery=document.getElementById('map-engine-status');if(recovery)recovery.hidden=true;}
    attachEngine(payload.definition);renderEngineChoice();cameraControls.mount();
    try{browser.local?.setItem(VIEW_KEY,payload.mode);}catch{/* Optional preference. */}
    globalThis.history?.replaceState(null,'',switchUrl(browser.location,{view:payload.mode,lang:state.lang,service:state.selectedId,catalogue:context.localCatalogue?.selected,catalogueKeys:catalogueKeys(context)}));
    refresh();if(payload.failure)shell.toast(i18n.t('map.engine.unavailable',{},'Mappa completa non disponibile. Puoi usare la mappa leggera.'));break;
   case 'cameraChanged':origin.camera?.(payload);break;
   case 'deviceLocation':state.deviceLoc=payload;refresh();break;
   case 'pickedReference':origin.set(payload.lat,payload.lng,payload.label);break;
   case 'previewVisibility':map.servicesVisible(payload.visible);break;
   case 'reference':walking?.clear();state.choosingReference=false;state.userLoc=payload;state.filters.order='distance';refresh();transit.referenceChanged();map.center(payload.lat,payload.lng);{const poi=state.pendingWalkId&&state.pois.find(p=>String(p.id)===state.pendingWalkId);if(poi)walkTo(poi);}break;
   case 'chooseReference':state.choosingReference=true;refresh();shell.close();if(state.view!=='map')shell.toggle();break;
   case 'referenceCleared':origin.clear?.();state.deviceLoc=null;walking?.clear();cancelReference();refresh();break;
   case 'originTransit':void transit.origin();break;
   case 'transit':state.transitByPlace=payload.places;state.transitAvailability=payload.availability;refresh();break;
   case 'focus':state.focusSiteKey=payload.key;refresh();break;
   case 'language':void language(payload.language);break;
   case 'refresh':refresh();break;
  }
 }
 async function mount(){
  if(loading)return loading;if(mounted||scope.signal.aborted)return;
  const generation=++languageGeneration;
  loading=(async()=>{
   try{
    await i18n.setLanguage(state.lang);scope.check();
    map.mount();mounted=true;scope.own(()=>map.dispose());scope.own(sites.dispose);
    scope.own(search.dispose||(()=>{}));scope.own(services.dispose);scope.own(origin.dispose);scope.own(transit.dispose);scope.own(cycle.dispose);
    shell.bind();shell.layout();shell.translate();bindView();cameraControls.mount();
    scope.own(()=>{walking?.dispose();buses?.dispose();});
    if(walking&&!context.view?.failed){walking.mount(map.attach);}
    if(buses&&!context.view?.failed){buses.mount(map.attach);}
    if(context.localLayers!==false&&!context.view?.failed){transit.mount(map.attach,shell.info);cycle.mount(map.attach);}
    if(!context.canonical && debug && context.view?.mode!=='3d'){
     const {DebugSources}=await import('../features/preview/debug.js');scope.check();
     const debugPanel=map.attach(leafletMap=>DebugSources.create(leafletMap,{scope,http,setServicesVisible:visible=>emit('previewVisibility',{visible}),openDetail:id=>select(id)}));
     scope.own(debugPanel.dispose);
    }
    const data=await services.load(state.lang);scope.check();if(generation!==languageGeneration)return;Object.assign(state,data);
    const chosen=restore();
    refresh();renderFilters();
    if(state.userLoc)transit.referenceChanged();
    if(chosen)select(chosen);
    const service=state.pois.find(row=>String(row.id)===String(state.selectedId));
    if(service&&state.pendingWalkId===String(service.id))walkTo(service);
    if(context.localLayers!==false){void transit.summaries();scope.every(transit.summaries,300000);}
    scope.every(()=>{refresh();services.refreshHours();void refreshOpening();},30000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){refresh();services.refreshHours();void refreshOpening();}},{signal:scope.signal});
    if(context.catalogueId)globalThis.addEventListener?.('focus',()=>void refreshOpening(),{signal:scope.signal});
    globalThis.addEventListener?.('online',()=>{if(context.catalogueId)void refreshOpening();else if(state.filters.favoritesOnly)void services.reloadFavorites();},{signal:scope.signal});
   }catch(error){
    if(scope.signal.aborted)return;
    document.getElementById('poi-list').innerHTML='<div class="empty-state"><p>Catalogo temporaneamente non disponibile. Riprova.</p></div>';
    if(state.view!=='list')shell.toggle();
   }
  })();return loading;
 }
 return {mount,dispose:()=>scope.dispose()};
}

export function startMapPage(context=globalThis.window.EGI_MAP_CONTEXT,dependencies={}){
 return startPage(()=>createMapPage(context,dependencies));
}
