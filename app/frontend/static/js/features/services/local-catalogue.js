/** Private view identity comes only from the server-mounted allowlist. */
export const catalogueKeys=context=>context.localCatalogue?.views?.map(view=>view.key)||['legacy','provisional'];
export const isPrivateCatalogue=context=>context.localCatalogue?.mode==='private'||context.localCatalogue?.selected==='provisional';

/** Activate only the server-mounted local selector; a full navigation clears runtime selection and request caches. */
export function selectLocalCatalogue(context,root,location){
 if(!context.localCatalogue?.enabled)return;
 const url=new URL(location.href),key=url.searchParams.get('catalogue')||'provisional';
 if(!catalogueKeys(context).includes(key))throw Error('Catalogo locale non valido');
 const descriptor=context.localCatalogue.views?.find(view=>view.key===key);
 context.localCatalogue={...context.localCatalogue,...descriptor,selected:key};
 const control=root.getElementById('local-catalogue'),status=root.getElementById('local-catalogue-status');
 const preparations=root.getElementById('complete-preparations-counts');if(preparations)preparations.textContent=(context.localCatalogue.counts?.native_sources||[]).map(s=>`${s.source}: ${s.native_units} unità native, ${s.offering_proposals} offerte proposte`).join(' · ');
 if(context.localCatalogue.views)control.replaceChildren(...context.localCatalogue.views.map(view=>new Option(view.label,view.key)));
 control.value=key;
 if(context.localCatalogue.kind==='source_units'){root.getElementById('sheet-detail')?.setAttribute('aria-label','Dettaglio unità della fonte');const openNow=root.getElementById('open-now-filter');if(openNow){openNow.checked=false;openNow.disabled=true;openNow.closest('label').hidden=true;}}
 status.textContent=context.localCatalogue.available===false?'Valutazione non disponibile per questa versione. Non equivale a zero schede pronte: scegli un altro catalogo o riprova.':context.localCatalogue.kind==='source_units'?`${context.localCatalogue.counts.display_cards} unità della fonte · ${context.localCatalogue.partition==='ready'?'pronte secondo il report HSDS completo':'con integrazioni o verifiche richieste'} · ${context.localCatalogue.assessment.native_units} unità valutate · coordinate non verificate`:key==='provisional'?`${context.localCatalogue.counts.display_cards} schede · proposta non approvata · coordinate delle fonti non verificate`:'Catalogo precedente · lettura locale separata';
 control.addEventListener('change',()=>{
  const next=control.value;if(!catalogueKeys(context).includes(next))return;
  const destination=new URL(location.href);destination.searchParams.set('catalogue',next);
  destination.searchParams.delete('servizio');destination.searchParams.delete('service');destination.searchParams.delete('site');destination.hash='';
  location.assign(destination.href);
 });
}
