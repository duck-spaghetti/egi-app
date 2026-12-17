/** context.v1 policy/transport; the shared renderer belongs to C. */
const runtimes=new WeakMap();
export const isLiveCatalogue=context=>context.localCatalogue?.schema_version===1&&context.localCatalogue?.protocol==='context.v1';
export const catalogueKeys=context=>isLiveCatalogue(context)?context.localCatalogue.items.map(row=>row.context_key):legacyCatalogueKeys(context);
export const isPrivateCatalogue=context=>isLiveCatalogue(context)?context.localCatalogue.mode==='trial':legacyPrivateCatalogue(context);
export const catalogueRuntime=context=>runtimes.get(context)||null;

/** Activate C's one selector only after resolving an exact server-offered context. */
export function selectLocalCatalogue(context,root,location){
 if(!isLiveCatalogue(context))return selectLegacyCatalogue(context,root,location);
 return selectLiveCatalogue(context,root,location);
}

/** Bind the reviewed context protocol; legacy initialization remains synchronous. */
async function selectLiveCatalogue(context,root,location){
 const envelope=context.localCatalogue,url=new URL(location.href);
 let preference=null;try{preference=globalThis.sessionStorage?.getItem('egi.catalogue.preference');}catch{preference=null;}
 const validPreference=envelope.items.some(row=>row.context_key===preference&&row.available!==false)?preference:null;
 const key=url.searchParams.has('catalogue')?url.searchParams.get('catalogue'):validPreference||envelope.selected_context_key||envelope.default_context_key;
 const selected=envelope.items.find(row=>row.context_key===key&&row.available!==false);
 if(!selected)throw Object.assign(Error('invalid_context'),{code:'invalid_context'});
 const {createCataloguePresentation}=await import('../community/catalogue-presentation.js');
 const actions=items=>(items||[]).filter(row=>row.available!==false).map(row=>({code:row.code||row.key,label:row.label||(row.key==='reload_context'?'Ricarica contesto':row.key),...row}));
 let hooks={},failed=false;
 const controller={
  selected,
  failed:()=>failed,
  bind(value){hooks=value||{};},
  state(value){if(failed)return;display.state({...value,actions:actions(value.actions),removed_filters:envelope.transition?.removed_filters||[]});},
  error(error){if(failed)return;failed=true;hooks.clear?.();display.error(error.code||'context_unavailable',actions(error.actions||[{key:'reload_context',available:true}]));},
  dispose(){display.dispose();},
 };
 const display=createCataloguePresentation({root,onSelect:target=>{void transition(target);},onAction:action=>{if(action.code==='reload_context'){if(url.searchParams.has('transition')){url.searchParams.delete('transition');location.assign(url.href);}else location.reload();}}});
 display.contexts(envelope,key);
 context.localCatalogue={...envelope,...selected,enabled:true,selected:key,mode:selected.mode};
 const link=root.getElementById('open-community'),open=selected.actions?.find(action=>action.key==='open_community'&&action.available===true);
 if(link&&open)link.href=open.href;
 try{globalThis.sessionStorage?.setItem('egi.catalogue.preference',key);}catch{/* preference is optional and never authority */}
 const opening=root.getElementById('open-now-filter');
 if(opening){opening.checked=false;opening.disabled=true;opening.title='Il conteggio di apertura non è disponibile in questo contesto';}
 const favorites=root.getElementById('open-favorites');if(favorites&&selected.mode==='trial'){favorites.disabled=true;favorites.title='Disponibile nel catalogo pubblicato';}
 runtimes.set(context,controller);
 globalThis.addEventListener?.('pagehide',()=>controller.dispose(),{once:true});
 globalThis.addEventListener?.('pageshow',event=>{if(event.persisted)location.reload();});
 root.addEventListener('click',event=>{
  const link=event.target?.closest?.('a.open-community,a#open-community');
  if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||link.hasAttribute('download')||link.target&&link.target!=='_self')return;
  const target=new URL(link.href,location.href);if(target.origin!==url.origin||!target.pathname.startsWith('/community/'))return;
  event.preventDefault();void transition(key,target);
 });
 async function transition(target,community=null){
  if(!envelope.items.some(row=>row.context_key===target&&row.available!==false))return controller.error({code:'invalid_context',actions:[]});
  try{
   const response=await fetch('/api/community/contesti/transizione',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-EGI-Local-Token':envelope.local_token},body:JSON.stringify({target_context_key:target,state:hooks.handoff?.()||{}})});
   const value=await response.json();if(!response.ok)throw value;
   hooks.clear?.();if(community){community.searchParams.set('return',value.transition_receipt);location.assign(community.href);}else location.assign(value.href);
  }catch(error){controller.error(error);}
 }
 if(envelope.transition_error)controller.error(envelope.transition_error);
 return controller;
}

/** Private view identity comes only from the server-mounted allowlist. */
const legacyCatalogueKeys=context=>context.localCatalogue?.views?.map(view=>view.key)||['legacy','provisional'];
const legacyPrivateCatalogue=context=>context.localCatalogue?.mode==='private'||context.localCatalogue?.selected==='provisional';

/** Activate only the server-mounted local selector; a full navigation clears runtime selection and request caches. */
function selectLegacyCatalogue(context,root,location){
 if(!context.localCatalogue?.enabled)return;
 const url=new URL(location.href),key=url.searchParams.get('catalogue')||'provisional';
 if(!legacyCatalogueKeys(context).includes(key))throw Error('Catalogo locale non valido');
 const descriptor=context.localCatalogue.views?.find(view=>view.key===key);
 context.localCatalogue={...context.localCatalogue,...descriptor,selected:key};
 const control=root.getElementById('local-catalogue'),status=root.getElementById('local-catalogue-status');
 const preparations=root.getElementById('complete-preparations-counts');if(preparations)preparations.textContent=(context.localCatalogue.counts?.native_sources||[]).map(s=>`${s.source}: ${s.native_units} unità native, ${s.offering_proposals} offerte proposte`).join(' · ');
 if(context.localCatalogue.views)control.replaceChildren(...context.localCatalogue.views.map(view=>new Option(view.label,view.key)));
 control.value=key;
 if(context.localCatalogue.kind==='source_units'){root.getElementById('sheet-detail')?.setAttribute('aria-label','Dettaglio unità della fonte');const openNow=root.getElementById('open-now-filter');if(openNow){openNow.checked=false;openNow.disabled=true;openNow.closest('label').hidden=true;}}
 status.textContent=context.localCatalogue.available===false?'Valutazione non disponibile per questa versione. Non equivale a zero schede pronte: scegli un altro catalogo o riprova.':context.localCatalogue.kind==='source_units'?`${context.localCatalogue.counts.display_cards} unità della fonte · ${context.localCatalogue.partition==='ready'?'pronte secondo il report HSDS completo':'con integrazioni o verifiche richieste'} · ${context.localCatalogue.assessment.native_units} unità valutate · coordinate non verificate`:key==='provisional'?`${context.localCatalogue.counts.display_cards} schede · proposta non approvata · coordinate delle fonti non verificate`:'Catalogo precedente · lettura locale separata';
 control.addEventListener('change',()=>{
  const next=control.value;if(!legacyCatalogueKeys(context).includes(next))return;
  const destination=new URL(location.href);destination.searchParams.set('catalogue',next);
  destination.searchParams.delete('servizio');destination.searchParams.delete('service');destination.searchParams.delete('site');destination.hash='';
  location.assign(destination.href);
 });
}
