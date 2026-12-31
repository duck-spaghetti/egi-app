import {distanceKm} from '../../format.js';
import {createContextualReport} from './contextual-report.js';
import {createFieldEvidence} from './field-evidence.js';
import {cardReference} from './binding-cards.js';
import {trialOpeningDisplay,siteActionView} from './source-schedule.js';
import {bindUnitInspection} from './unit-readiness.js';
import {bindSourceInspection,renderAddressAlternatives,renderAddressComparison,bindAddressComparison} from './source-facts.js';
import {placeTitle,placeAddress,orderedSiblings} from "../map/sites.js";
import {reconcileMarkup,reconcileRows,forgetMarkup} from '../../reconcile.js';
import {createCollections} from '../favorites/collections.js';
import {createSavedPanel} from '../favorites/panel.js';
import {createCollectionPicker} from '../favorites/collection-picker.js';
import {createFavorites} from "../favorites/store.js";
import {prepareOffline} from "../favorites/offline.js";
import {createFavoriteControls} from "../favorites/controls.js";
import {createPresentation} from "./presentation.js";
/** createServices owns its behavior; dependencies and snapshots are explicit. */
export function createServices({context,scope,loader,sites,transit,translate,emit}) {
let state={pois:[],categories:[],languages:[],categoryTranslations:[],taxonomy:{course_levels:[]},filters:{cats:new Set(),offersOff:new Set()},lang:context.languageCode||'it',matchedIds:new Set()};
const model=createPresentation({snapshot:()=>state,context,translate,quickActions:true});
const {normalizePublicService,normalizeArea,normalizeCategory,mergeServiceCategories,applyCategoryLabels,categoryBadge,formatDistance,sourceOpeningStatus,renderServiceHeader,renderServiceAnchors,renderInfoSection,renderServiceEnd,renderHoursSection,renderContactsSection,renderSourcesSection,renderServiceBar,serviceButton,serviceTitle,SERVICE_SECTIONS,escapeHtml,t}=model;
const fieldEvidence=createFieldEvidence({loader,scope,translate});
const reports=createContextualReport({loader,context,scope,translate});
let descriptions=new Map(),refreshTime=null,chooserItems=null,chooserPositionKey=null,detailGeneration=0,renderedDetailPoi=null;
/** Memoization belongs to one coherent refresh, including its clock/reference/language context. */
function beginRefresh(snapshot,now=new Date()){if(state.lang!==snapshot.lang||state.selectedId!==snapshot.selectedId){detailGeneration++;fieldEvidence.clear();reports.invalidate();}state=snapshot;refreshTime=now;descriptions=new Map();}
function describe(poi,now=refreshTime||new Date()){
 if(!refreshTime||now.getTime()!==refreshTime.getTime())return model.describe(poi,now);
 // Shallow normalized views share their source snapshot; saved copies own distinct raw cards.
 const key=poi.raw||poi;if(!descriptions.has(key))descriptions.set(key,model.describe(poi,now));return descriptions.get(key);
}
const closeSheets=()=>emit('closeSheets');
document.addEventListener('click',event=>{
 document.querySelectorAll('.service-directions[open]').forEach(menu=>{if(!menu.contains(event.target))menu.open=false;});
},{signal:scope.signal});
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 const menu=document.querySelector('.service-directions[open]');
 if(menu){event.preventDefault();event.stopPropagation();menu.open=false;menu.querySelector('summary')?.focus();}
},{signal:scope.signal,capture:true});

const territory=(context.profile?.territory_code || 'roma')+(context.catalogueId?':published:'+context.catalogueId+':'+(context.territoryId||''):'')+(context.localCatalogue?.selected?`:local-catalogue:${context.localCatalogue.selected}`:'');
const localTrial=context.localCatalogue?.schema_version===1&&context.localCatalogue?.mode==='trial';
const savedOptions=localTrial?{territory,catalogueContext:context.localCatalogue.selected,lookupLocal:(id,language)=>loader.detail(id,language)}:context.canonical ? {territory,prepare:prepareOffline} : {territory,
  lookupPreview:id=>(state.catalogPois || state.pois).find(poi=>String(poi.id)===id)?.raw};
if(context.catalogueId){
 const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
 savedOptions.published={id:context.catalogueId,read:loader.detail,valid(id){
  const reference=cardReference(id);
  return uuid.test(reference.item)&&(!reference.binding||uuid.test(reference.binding));
 }};
}
const savedIdentifier=poi=>context.catalogueId?poi.id:poi.raw?.parent_item_id||poi.id;
const favorites=typeof context.canonical==='boolean' ? createFavorites(savedOptions) : null;
const collections=favorites ? createCollections(savedOptions) : null;
let collectionEntries=new Map();
const chooseSavedList=favorites?createCollectionPicker({favorites,collections,changed:()=>{void refreshSavedPanel();},territory,
  scope,translate,notify:message=>emit('toast',{message:!context.canonical&&message===t('lists.saved')?t('favorites.previewSaved'):message})}):null;
const favoriteControls=favorites ? createFavoriteControls({favorites,scope,translate,
  lookupCopy:id=>[...state.pois,...(state.catalogPois||[])].some(poi=>String(poi.id)===id)?null:savedEntry(id),
  listSaved:async()=>{const lists=await collections.list();collectionEntries=new Map(lists.map(list=>[list.id,list.entries]));return lists.flatMap(list=>list.entries.map(entry=>entry.id));},
  chooseList:(control,id,language,copy)=>chooseSavedList(control,id,language,copy || [...collectionEntries.values()].flat().find(entry=>entry.id===id && entry.status==='saved')),
  notify:message=>emit('toast',{message:!context.canonical&&message===t('favorites.saved')?t('favorites.previewSaved'):message}),changed:()=>{emit('favoritesChanged',{unavailable:favoriteControls.entries().filter(entry=>entry.status==='unavailable').map(entry=>entry.id)});
    if(savedPanel?.visible())return savedPanel.render().catch(()=>emit('toast',{message:t('lists.error')}));}}) : null;

const savedPanel=favorites && document.getElementById('sheet-saved')?.hasAttribute?.('aria-modal') ? createSavedPanel({favorites,collections,scope,translate,emit,changed:()=>favoriteControls.load(true),renderEntry:(entry,group)=>renderListItem(projectSavedEntry(entry,state.catalogPois || state.pois),{position:`saved-${group}`,selectAttribute:'data-saved-select'})}) : null;

/** All library collections can supply an already retained copy, independently of active filters. */
function savedEntry(id){return [...(favoriteControls?.entries()||[]),...[...collectionEntries.values()].flat()].find(entry=>entry.id===id&&entry.status==='saved');}
/** Resolve toolbar actions through the same published/saved service models as their rows. */
function actionService(control){
 const id=control.closest('[data-action-service]')?.dataset.actionService;
 const catalog=[...state.pois,...(state.catalogPois||[])],current=catalog.find(poi=>String(poi.id)===id),entry=savedEntry(id);
 if(control.closest('.service-options-dialog')&&String(optionsPoi?.id)===id)return optionsPoi;
 return String(renderedDetailPoi?.id)===id?renderedDetailPoi:current||(entry?projectSavedEntry(entry,catalog):null);
}
let optionsDialog=null,optionsPoi=null;
scope.signal.addEventListener('abort',()=>optionsDialog?.remove(),{once:true});
/** One native modal serves published cards and retained copies on every action surface. */
async function showServiceOptions(control){
 let poi=actionService(control);if(!poi)return;
 const language=state.lang;
 optionsDialog?.remove();const dialog=document.createElement('dialog');optionsDialog=dialog;
 dialog.className='collection-dialog service-options-dialog';dialog.dataset.actionService=String(poi.id);
 dialog.setAttribute('aria-labelledby','service-options-title');dialog.setAttribute('aria-describedby','service-options-name');
 const markup=()=>`<header><h2 id="service-options-title">${escapeHtml(t('map.card.options',{},'Opzioni della scheda'))}</h2><button type="button" data-options-close aria-label="${escapeHtml(t('common.close',{},'Chiudi'))}">×</button></header><p id="service-options-name">${escapeHtml(serviceTitle(poi))}</p><div class="service-more-options">${model.renderServiceOptions(poi)}${chooseSavedList?`<button type="button" data-add-to-list="${escapeHtml(savedIdentifier(poi))}">${escapeHtml(t('lists.add',{},'Aggiungi a una lista'))}</button>`:''}${favoriteControls?.button(savedIdentifier(poi),serviceTitle(poi),'options',{quick:true})||''}</div>`;
 dialog.innerHTML=markup();optionsPoi=poi;
 document.body.append(dialog);favoriteControls?.sync();
 dialog.querySelector('[data-options-close]').addEventListener('click',()=>dialog.close());
 dialog.addEventListener('close',()=>{if(control.isConnected)control.focus();});
 dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dialog.close();});
 dialog.showModal();
 if(poi.raw?.preview_detail_available&&!poi.raw?.catalogue_details){
  const host=dialog.querySelector('.service-more-options');host.innerHTML='<p role="status">Caricamento delle azioni della scheda…</p>';
  try{
   const row=await loader.detail(poi.id,language);scope.check();
   if(optionsDialog!==dialog||!dialog.open||state.lang!==language)return;
   poi=normalizePublicService(row);
   const binding=poi.raw?.selected_binding_id,site=poi.raw?.site_context?.sites.find(site=>site.binding_id===binding);
   if(binding&&poi.raw?.site_context&&!site)throw Error('Selected binding unavailable');
   poi=siteActionView(poi,site,{timezone:context.profile?.timezone||'Europe/Rome'});optionsPoi=poi;
   const template=document.createElement('template');template.innerHTML=markup();
   host.replaceChildren(...template.content.querySelector('.service-more-options').childNodes);favoriteControls?.sync();
  }catch{if(dialog.open&&!scope.signal.aborted)host.innerHTML='<p role="alert">Azioni non disponibili. Riapri la scheda per riprovare.</p>';}
 }
}
document.addEventListener('click',event=>{
 const report=event.target.closest('[data-map-report]');if(report){event.preventDefault();const poi=actionService(report)||renderedDetailPoi;if(poi){optionsDialog?.close();const card=document.createElement('div');card.innerHTML=[renderServiceHeader(poi),renderInfoSection(poi),renderHoursSection(poi,refreshTime||new Date()),renderContactsSection(poi)].join('');reports.open(poi,report,card);}return;}
 if(event.target.closest('[data-map-menu]')){optionsDialog?.close();emit('openSheet',{id:'sheet-settings'});return;}
 const add=event.target.closest('[data-add-to-list]');
 if(add&&chooseSavedList){
  const id=add.dataset.addToList;
  void chooseSavedList(add,id,state.lang,[...favoriteControls.entries(),...[...collectionEntries.values()].flat()].find(entry=>entry.id===id&&entry.status==='saved'));
 }
 const share=event.target.closest('.service-options-dialog [data-share-service]');
 if(share){const poi=actionService(share);if(poi)void shareService(poi,share);}
 const options=event.target.closest('[data-service-options]');if(options)showServiceOptions(options);
 const walk=event.target.closest('.service-options-dialog [data-walk-in-app]');
 if(walk&&!walk.disabled){const poi=actionService(walk);if(poi){optionsDialog.close();emit('walkService',{poi});}}
},{signal:scope.signal});

/** Refresh both bookmark membership and the visible library after a committed picker action. */
async function refreshSavedPanel() {
  const loaded=await favoriteControls.load(true);
  if(!loaded || scope.signal.aborted || !savedPanel?.visible())return;
  try{await savedPanel.render();}
  catch(error){if(!scope.signal.aborted)emit('toast',{message:t('lists.error')});}
}

/** Reuse current public cards where available; retain saved copies and scrubbed unavailable entries. */
function savedServices(snapshot) {
  return (snapshot.filters.savedCollection && snapshot.filters.savedCollection!=='favorites' ? collectionEntries.get(snapshot.filters.savedCollection) || [] : favoriteControls?.entries() || []).flatMap(entry=>{
   const current=entry.status==='saved'?snapshot.pois.filter(poi=>String(savedIdentifier(poi))===entry.id):[];
   return current.length?current:[projectSavedEntry(entry,snapshot.pois)];
  });
}
function projectSavedEntry(entry,catalog) {
  const current=catalog.find(poi=>String(poi.id)===entry.id);
  if(entry.status==='saved' && current)return current;
  const raw=entry.status==='saved' ? structuredClone(entry.card) : {
    id:entry.id,name:t('favorites.unavailable'),data_status:'approved_canonical_local',
    description:t('favorites.removedDetails'),sources:[],contacts:[],place:{}};
  raw.hours_display={...raw.hours_display,canonical_opening:{status:'unknown'}};
  return {...normalizePublicService(raw),favoriteSavedAt:entry.updatedAt,
    favoriteLanguage:entry.language,favoriteUnavailable:entry.status==='unavailable'};
}

/** Refresh saved cards for the in-app favorites view without replacing the main catalogue. */
let favoriteRefresh;
async function reloadFavorites() {
  if(!favoriteControls || scope.signal.aborted)return;
  if(favoriteRefresh)return favoriteRefresh;
  favoriteRefresh=(async()=>{
    await favoriteControls.load(true);
    if(scope.signal.aborted)return;
    if(globalThis.navigator?.onLine){
      try {const result=await favorites.refresh();scope.check();
       if(context.catalogueId)for(const list of await collections.list())await collections.cards(list.id).refresh();
       await favoriteControls.load(true);
        if(result.failures)emit('toast',{message:t('favorites.refreshError')});
      }catch(error){if(!scope.signal.aborted)emit('toast',{message:t('favorites.refreshError')});}
    }
  })().finally(()=>{favoriteRefresh=undefined;});
  return favoriteRefresh;
}

/** Mark fallback cards as saved copies in their original content language. */
function savedCopyNotice(poi) {
  if(!poi.favoriteSavedAt)return '';
  const stamp=new Date(poi.favoriteSavedAt).toLocaleString(state.lang);
  return `<span class="favorite-snapshot">${escapeHtml(t(poi.favoriteUnavailable ? 'favorites.removedDetails' : 'favorites.snapshot'))}
    ${escapeHtml(t('favorites.updated'))}: ${escapeHtml(stamp)} · ${escapeHtml(t('favorites.contentLanguage'))}: ${escapeHtml(poi.favoriteLanguage.toUpperCase())}</span>`;
}

/** Remove all retained detail markup after an authoritative withdrawal. */
function clearDetail() {
  fieldEvidence.clear();reports.invalidate();
  renderedDetailPoi=null;
  detailGeneration++;
  chooserItems=null;
  for(const id of ['detail-top','detail-anchors','detail-content','detail-bar'])document.getElementById(id).replaceChildren();
}

/** Share only the public service identity, never map position or private list state. */
async function shareService(poi, button) {
 const url=new URL('/map',window.location.origin);
 const reference=cardReference(poi.id);
 url.searchParams.set('lang',state.lang);url.searchParams.set('servizio',reference.item);
 if(reference.binding)url.searchParams.set('binding',reference.binding);
 if(context.catalogueId)url.searchParams.set('catalogue_id',context.catalogueId);
 if(context.territoryId)url.searchParams.set('territory_id',context.territoryId);
 if(context.localCatalogue?.selected)url.searchParams.set('catalogue',context.localCatalogue.selected);
 button.disabled=true;
 try {
  if(navigator.share)await navigator.share({title:serviceTitle(poi),url:url.href});
  else {await navigator.clipboard.writeText(url.href);scope.check();emit('toast',{message:t('map.card.copied',{},'Link copiato')});}
 } catch(error) {
  if(error.name==='AbortError'||scope.signal.aborted)return;
  const dialog=document.createElement('dialog');dialog.className='collection-dialog';
  dialog.innerHTML=`<h2>${escapeHtml(t('map.card.share',{},'Condividi la scheda'))}</h2><label>${escapeHtml(t('map.card.copy',{},'Copia questo link'))}<input readonly value="${escapeHtml(url.href)}"></label><div class="collection-actions"><button type="button">${escapeHtml(t('common.close',{},'Chiudi'))}</button></div>`;
  document.body.append(dialog);dialog.querySelector('button').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('close',()=>{dialog.remove();button.isConnected&&button.focus();},{once:true});
  scope.signal.addEventListener('abort',()=>dialog.remove(),{once:true});
  dialog.showModal();dialog.querySelector('input').select();
 } finally {if(!scope.signal.aborted)button.disabled=false;}
}

/** Loading/failure belongs to the selected card; neither is represented as a missing source fact. */
function localDetailStatus(poi,message,retry=false){
 renderedDetailPoi=null;
 const sheet=document.getElementById('sheet-detail');sheet.classList.add('service-mode');
 document.getElementById('detail-top').innerHTML=renderServiceHeader(poi);
 document.getElementById('detail-anchors').replaceChildren();document.getElementById('detail-bar').replaceChildren();
 document.getElementById('detail-content').innerHTML=`<section class="detail-section"><p role="${retry?'alert':'status'}">${escapeHtml(message)}</p>${retry?'<button type="button" data-preview-retry>Riprova il caricamento</button>':''}</section>`;
 if(retry)document.querySelector('[data-preview-retry]').onclick=()=>void openDetail(poi.id);
 emit('openSheet',{id:'sheet-detail'});
}

async function openDetail(id,bindingId=null) {
  fieldEvidence.clear();reports.invalidate();
  const generation=++detailGeneration;
  chooserItems=null;
  let poi=[...state.pois,...(state.catalogPois || [])].find(p=>String(p.id)===String(id));
  if (!poi) return emit("toast",{message:"Servizio non disponibile"});
  if(poi.raw?.preview_detail_available){
   localDetailStatus(poi,'Caricamento dei dati completi della fonte…');
   const language=state.lang;
   try{const row=await loader.detail(id,language);scope.check();if(generation!==detailGeneration||state.lang!==language)return;poi=normalizePublicService(row);}
   catch(error){if(!scope.signal.aborted&&generation===detailGeneration)localDetailStatus(poi,'Dettagli di questa versione non disponibili. Ricarica la pagina o riprova: nessuna scheda alternativa è stata scelta.',true);return;}
  }
  bindingId=bindingId||poi.raw?.selected_binding_id||null;
  const siteContext=poi.raw?.site_context;
  const selected=siteContext?.sites.find(site=>site.binding_id===bindingId);
  if(bindingId && siteContext && !selected)return localDetailStatus(poi,'Sede non disponibile in questa versione. Ricarica il contesto.',true);
  if(selected){
   const place=poi.raw.places.find(site=>site.binding_id===bindingId);
   poi=normalizePublicService({...poi.raw,place,geography:place?.geography,selected_binding_id:bindingId});
  }
  poi.raw.hours_display=trialOpeningDisplay(poi.raw,{timezone:context.profile?.timezone||'Europe/Rome'});
  const actionPoi=siteActionView(poi,selected,{timezone:context.profile?.timezone||'Europe/Rome'});
  renderedDetailPoi=actionPoi;
  const sheet=document.getElementById("sheet-detail");
  sheet.classList.add("service-mode");
  document.getElementById("detail-top").innerHTML=renderServiceHeader(actionPoi,{notice:savedCopyNotice(poi)});
  document.getElementById("detail-anchors").innerHTML=renderServiceAnchors();
  document.getElementById("detail-content").innerHTML=[
    renderInfoSection(poi), renderHoursSection(poi,refreshTime||new Date()), renderContactsSection(poi),
    renderArriveSection(poi), renderOtherServices(poi), renderSourcesSection(poi), renderServiceEnd(poi)].join("");
  if(context.catalogueId&&poi.raw.version){
   const params=new URLSearchParams({catalogue_id:context.catalogueId,version:poi.raw.version,lang:state.lang});
   if(bindingId)params.set("binding",bindingId);
   if(context.territoryId)params.set("territory_id",context.territoryId);
   const report=document.createElement("a");
   report.href="/community/segnala?"+params;
   report.className="detail-section service-section";
   report.textContent="Segnala una correzione";
   report.target="_blank";
   report.rel="noopener noreferrer";
   document.getElementById("detail-content").append(report);
  }
  document.getElementById("detail-bar").innerHTML=renderServiceBar(actionPoi,{favorite:favoriteControls?.button(savedIdentifier(poi),serviceTitle(poi),'detail') || '',canSave:Boolean(chooseSavedList)});
  favoriteControls?.sync();
  document.querySelector('[data-share-service]')?.addEventListener('click',event=>void shareService(poi,event.currentTarget),{signal:scope.signal});
  bindServiceButtons();
  bindServiceSheet(poi);
  void fieldEvidence.load(poi,sheet,state.lang,()=>generation===detailGeneration);
  emit("detailReady",{poi});
  document.querySelector("#sheet-detail .sheet-body").scrollTop=0;
  emit("openSheet",{id:"sheet-detail"});
  document.querySelector("#sheet-detail .service-close")?.focus();
}

function renderArriveSection(poi) {
  const raw=poi.raw || {};
  const facility=raw.facility_name || raw.name || "";
  // Say how the point was found only when it is not the source's own point or a house number.
  const precise=["source_point"].includes(raw.placement?.status) || /house/.test(raw.placement?.status || "");
  const where=raw.itinerant_source ? "Servizio itinerante: il punto indicato non è una sede fissa." : precise ? "" : raw.placement?.label || "";
  return `<section class="detail-section service-section" id="sec-arrivare"><h3>Come arrivare</h3>
    <p>${facility && facility!==poi.address ? `<strong>${escapeHtml(facility)}</strong><br>` : ""}${escapeHtml(poi.address || "Indirizzo non indicato")}</p>
    ${where ? `<p class="service-note">${escapeHtml(where)}</p>` : ""}
    ${raw.site_directions?`<p>${escapeHtml(raw.site_directions)}</p>`:''}
    ${transit.shell(poi)}
  </section>`;
}

/** Other services at the same place: own block above "Fonti e aggiornamenti" (layout r4). */

function renderOtherServices(poi) {
  const siblings=sites.siblings(poi).filter(p=>p.id!==poi.id);
  return siblings.length ? `<section class="detail-section service-section" id="sec-altri"><h3>Altri servizi qui</h3>${siblings.map(item=>serviceButton(item,state.matchedIds.has(item.id))).join("")}</section>` : "";
}

/** The only place that details how reliable the card is (one flag in the header). */

function bindServiceSheet(poi=null) {
  if(poi?.raw?.preview_members)bindSourceInspection(document,poi.raw);
  if(poi?.raw?.preview_unit)bindUnitInspection(document,poi.raw);
  const anchors=document.getElementById("detail-anchors");
  const body=document.getElementById("detail-body");
  const navigationHeight=()=>document.querySelector('#sheet-detail .sheet-nav-row')?.offsetHeight||0;
  const mark=id=>anchors.querySelectorAll("[data-jump]").forEach(b=>b.classList.toggle("on",b.dataset.jump===id));
  let jumpedAt=0;
  const jump=id=>{
    const target=document.getElementById(`sec-${id}`);
    if (!target) return;
    if (target.tagName==="DETAILS") target.open=true;
    if (SERVICE_SECTIONS.some(([key])=>key===id)) mark(id);
    jumpedAt=Date.now();
    emit("expandService");
    body.scrollTo({top:body.scrollTop+target.getBoundingClientRect().top-body.getBoundingClientRect().top-anchors.offsetHeight-navigationHeight()-8,behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
  };
  anchors.querySelectorAll("[data-jump]").forEach(b=>{b.hidden=!document.getElementById(`sec-${b.dataset.jump}`);});
  anchors.querySelectorAll("[data-jump]").forEach(b=>b.addEventListener("click",()=>jump(b.dataset.jump), {signal: scope.signal}));
  body.onscroll=()=>{
    // Keep the requested section while the jump scrolls, and at the end, where a short last
    // section cannot reach the top.
    if (Date.now()-jumpedAt<1000) return;
    const atEnd=body.scrollTop+body.clientHeight>=body.scrollHeight-2;
    const edge=atEnd ? body.scrollTop+body.clientHeight-60 : body.scrollTop+navigationHeight()+anchors.offsetHeight+40;
    const passed=SERVICE_SECTIONS.filter(([id])=>{const el=document.getElementById(`sec-${id}`);return el && body.scrollTop+el.getBoundingClientRect().top-body.getBoundingClientRect().top<=edge;});
    mark((passed[passed.length-1] || SERVICE_SECTIONS[0])[0]);
  };
}

function bindServiceButtons() {
  document.querySelectorAll("[data-service-id]").forEach(button=>button.addEventListener("click",()=>emit("select",{id:button.dataset.serviceId}), {signal: scope.signal}));
}

/** Render shared address metadata once, preferring the stable representative's available summary. */
function placeTransit(items){
 for(const poi of orderedSiblings(items)){const badge=transit.badge(poi);if(badge)return badge;}
 return '';
}
function openServiceChooser(items, matched = new Set(items.map(p=>p.id))) {
  fieldEvidence.clear();reports.invalidate();
  detailGeneration++;
  if (items.length === 1) return emit("select",{id:items[0].id});
  document.getElementById("sheet-detail").classList.remove("service-mode");
  document.getElementById("detail-body").onscroll=null;
  document.getElementById("detail-top").innerHTML = "";
  document.getElementById("detail-anchors").replaceChildren();
  document.getElementById("detail-bar").innerHTML = "";
  chooserItems=items;chooserPositionKey=JSON.stringify(state.userLoc);
  const commonName=placeTitle(items);
  const commonAddress=placeAddress(items);
  const local=items.some(p=>p.raw?.preview_members);
  const count=items.some(p=>p.raw?.preview_unit)?`${new Set(items.map(p=>p.id)).size} unità della fonte`:local?`${new Set(items.map(p=>p.id)).size} schede proposte`:t('map.card.services_count',{count:items.length},`${items.length} servizi`);
  document.querySelector("#sheet-detail .sheet-head").innerHTML =
    `<div class="place-heading"><div><div class="place-title-row"><h2>${escapeHtml(commonName || t('map.card.services_at_point',{},'Servizi in questo punto'))}</h2><p class="place-service-count">${escapeHtml(count)}</p></div>
     ${commonAddress&&commonAddress!==commonName?`<p class="place-service-address">${escapeHtml(commonAddress)}</p>`:''}<div class="place-transit-summary">${placeTransit(items)}</div>${local?renderAddressAlternatives(items)+renderAddressComparison(items):''}</div></div>`;
  document.getElementById("detail-content").innerHTML =
    `<ul class="place-service-list">${items.map(p=>`<li>${renderListItem(p,{position:'site',selectAttribute:'data-service-id',showAddress:!commonAddress,matches:matched.has(p.id),showTransit:false})}</li>`).join("")}</ul>
     <p class="source-note">${items.some(p=>p.raw?.preview_unit)?"Unità della fonte associate a posizioni osservate; istituti, sedi e offerte restano distinti.":commonAddress?"Servizi nella stessa posizione secondo le fonti; ogni servizio mantiene le proprie caratteristiche.":t('map.location_choices',{},'Scegli la scheda nella sede desiderata.')}</p>`;
  bindServiceButtons();
  favoriteControls?.sync();
  document.querySelector("#sheet-detail .sheet-body").scrollTop=0;
  emit("openSheet",{id:"sheet-detail"});
  if(local)bindAddressComparison(document,items);
}
function renderListItem(poi,{position='list',selectAttribute='data-id',showAddress=true,matches=true,showTransit=true}={}) {
    const raw=poi.raw || {};
    const siblings=sites.siblings(poi).length;
    const km=poi._dist??(state.userLoc&&raw.placement?.section!=="directory"&&Number.isFinite(poi.latitude)&&Number.isFinite(poi.longitude)?distanceKm(state.userLoc,{lat:poi.latitude,lng:poi.longitude}):null);
    const distance=state.userLoc ? (km==null ? "Distanza non disponibile" : formatDistance(km)) : "";
    // Same hierarchy as the service sheet header (layout r3): category, title, place, hours, who.
    const display=describe(poi);
    const status=display.status;
    const inSite=position==='site';
    const kind=display.kind!==display.title?escapeHtml(display.kind):'';
    return `<div class="service-list-item" data-id="${escapeHtml(poi.id)}"><span class="marker-stripe" aria-hidden="true" style="background:${escapeHtml(poi.category_color || display.category?.color || '#555')}"></span><button type="button" class="poi-item${matches?'':' outside-search'}" ${selectAttribute}="${escapeHtml(poi.id)}"><span class="info">
      <span class="meta">${display.categoryBadge}${distance?`<span class="dist">${escapeHtml(distance)}</span>`:""}${raw.itinerant_source?'<span class="dist">Itinerante</span>':""}</span>
      <span class="service-list-title"><span class="name${inSite?' related-service-title':''}">${escapeHtml(display.title)}</span></span>
      ${kind||!inSite&&siblings>1?`<span class="service-kind">${kind}${!inSite&&siblings>1?` <span class="service-key">${kind?'· ':''}${siblings} ${raw.preview_unit?'unità della fonte qui':'servizi qui'}</span>`:""}</span>`:''}
      ${showAddress?`<span class="facility-name">${escapeHtml(poi.address || "")}</span>`:''}${model.renderGeographySummary?.(poi)||''}${model.renderSiteCount?.(poi)||''}
      <span class="service-status ${status.kind}"${status.kind==='unknown'?' hidden':''} data-opening-service="${escapeHtml(poi.id)}"><strong>${escapeHtml(status.label)}</strong><small hidden></small></span>
      ${display.organiser?`<span class="list-organiser">${escapeHtml(display.organiser)}</span>`:''}
      ${raw.preview_members?`<span class="preview-source-badge">${escapeHtml([...new Set(raw.preview_members.map(m=>m.source))].join(' · '))}${raw.preview_unit?' · 1 unità della fonte':raw.preview_members.length>1?' · '+raw.preview_members.length+' schede fonte':''}</span>`:''}
      ${raw.preview_mapping_review_count?'<small class="preview-review-warning">Corrispondenze attuali in revisione: apri i dettagli</small>':''}
      ${raw.preview_unit?`<small>${raw.preview_readiness.ready?'Pronta nel report HSDS':'Da integrare o verificare'} · ${raw.preview_readiness.problem_count} rilievi · ${raw.preview_unit.offering_count} offerte contenute</small>`:''}${savedCopyNotice(poi)}
      ${matches?'':'<em>Altro servizio nel punto · fuori dai filtri attivi</em>'}
    </span></button>${position.startsWith('saved-')?renderServiceBar(poi,{favorite:favoriteControls?.button(savedIdentifier(poi),display.title,position,{quick:true})||'',canSave:Boolean(chooseSavedList),compact:true}):''}${showTransit?transit.badge(poi):''}</div>`;
}
function renderList(list) {
  document.getElementById("list-count").textContent=String(list.length);
  const wrap=document.getElementById("poi-list");
  if (!list.length) {
    if(context.localCatalogue?.kind==='source_units'&&!state.pois.length){const assessment=context.localCatalogue.assessment,other=context.localCatalogue.views?.find(view=>view.partition==='problem'&&view.viewDigest===context.localCatalogue.viewDigest);reconcileMarkup(wrap,`<div class="empty-state"><p>${context.localCatalogue.partition==='ready'?'Nessuna unità pronta in questa versione del report HSDS completo.':'Nessuna unità con problemi in questa versione del report completo.'}</p><p>${assessment.ready_units} unità pronte · ${assessment.problem_units} da integrare o verificare · ${assessment.native_units} unità valutate.</p>${context.localCatalogue.partition==='ready'&&other?`<p><a href="/map?catalogue=${encodeURIComponent(other.key)}">Apri le unità da integrare o verificare</a></p>`:''}</div>`);return;}
    reconcileMarkup(wrap,`<div class="empty-state"><p>${state.filters.favoritesOnly ? escapeHtml(t('favorites.empty')) : state.filters.section==="directory" ? "Nessun servizio esplicitamente a distanza nei dati selezionati. I servizi senza coordinate restano nell’elenco da localizzare." : "Nessun servizio per questa ricerca."}</p>${state.filters.favoritesOnly ? `<button type="button" class="btn" data-favorites-empty-all>${escapeHtml(t('favorites.showAll'))}</button>` : ''}</div>`);
    return;
  }
  reconcileRows(wrap,list.map(poi=>({id:poi.id,html:renderListItem(poi)})));
  favoriteControls?.sync();
}
function bindHoursToggle() {
  const toggle = document.querySelector("[data-hours-toggle]");
  const table = document.getElementById("detail-hours-table");
  const label = document.querySelector("[data-hours-toggle-label]");
  if (!toggle || !table) return;

  toggle.addEventListener("click", () => {
    const expanded = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!expanded));
    table.classList.toggle("collapsed", expanded);
    if (label) {
      label.textContent = expanded
        ? t("map.show_hours", {}, "Mostra orari")
        : t("map.hide_hours", {}, "Nascondi orari");
    }
  }, {signal: scope.signal});
}

function updateOpeningBadges() {
  const today=model.localDayKey();
  document.querySelectorAll('[data-calendar-day]').forEach(el=>{
    const current=el.dataset.calendarDay===today;el.dataset.today=String(current);
    el.setAttribute('aria-current',current?'date':'false');
  });
  // Filter membership must change at opening/closing boundaries as well as labels.

  document.querySelectorAll("[data-opening-service]").forEach(el=>{
    const poi=el.closest('#detail-top')&&renderedDetailPoi?renderedDetailPoi:state.pois.find(p=>String(p.id)===el.dataset.openingService);
    if (!poi) return;
    const display=trialOpeningDisplay(poi.raw||{},{timezone:context.profile?.timezone||'Europe/Rome'});
    const status=sourceOpeningStatus(display);
    el.className=`${el.classList.contains("service-status") ? "service-status" : "source-opening"} ${status.kind}`;
    el.querySelector("strong").textContent=el.hasAttribute('data-opening-summary')?model.openingSummary(status):status.label;
    el.hidden=status.kind==='unknown';
    const cell=el.closest('[data-opening-cell]');if(cell)cell.hidden=el.hidden;
    el.querySelector("strong").title=status.label;
    el.querySelector("small").textContent=status.note;
  });
}

/** Render canonical state from the calendar-aware SQL result, without source heuristics. */

/** Only an applicable latest human check can remove the verification reminder. */

async function load(language, targetTranslate=translate) {
 const bundle=await loader.load(language);
 await favoriteControls?.load();
 scope.check();
 const candidate={...state,lang:language,languages:bundle.languages,categoryTranslations:bundle.categoryTranslations,taxonomy:bundle.taxonomy};
 const projection=createPresentation({snapshot:()=>candidate,context,translate:targetTranslate});
 const categories=projection.applyCategoryLabels(projection.mergeServiceCategories(bundle.categories
  .filter(c=>c.area_id==null||Number(c.area_id)===Number(context.cityId)).map(projection.normalizeCategory),bundle.rows));
 return {categories,pois:bundle.rows.map(projection.normalizePublicService).filter(Boolean),languages:bundle.languages,
  cityOptions:bundle.areas.map(projection.normalizeArea),categoryTranslations:bundle.categoryTranslations,taxonomy:{...bundle.taxonomy,needs:(bundle.taxonomy.needs||[]).map(projection.displayCategory)}};
}
const listHost=document.getElementById('poi-list');listHost.addEventListener('click',event=>{if(event.target.closest('[data-favorites-empty-all]')){emit('allServices');return;}if(event.target.closest('[data-favorite-id]'))return;const row=event.target.closest('.poi-item[data-id]');if(row&&listHost.contains(row))emit('select',{id:row.dataset.id,origin:'list'});},{signal:scope.signal});
function update(snapshot,list) {state=snapshot;const positionKey=JSON.stringify(state.userLoc);
 if(chooserItems&&chooserPositionKey!==positionKey){chooserPositionKey=positionKey;const host=document.querySelector('.place-service-list');if(host){const address=placeAddress(chooserItems);reconcileMarkup(host,chooserItems.map(p=>`<li>${renderListItem(p,{position:'site',selectAttribute:'data-service-id',showAddress:!address,matches:state.matchedIds?.has(p.id)??true,showTransit:false})}</li>`).join(''));bindServiceButtons();}}const shared=document.querySelector('.place-transit-summary');if(chooserItems&&shared)reconcileMarkup(shared,placeTransit(chooserItems));if(list){document.getElementById('list-count').textContent=String(list.length);if(state.view==='list')renderList(list);else if(listHost.childNodes.length){listHost.replaceChildren();forgetMarkup(listHost);}}}
function dispose(){fieldEvidence.clear();reports.invalidate();detailGeneration++;descriptions.clear();refreshTime=null;state={pois:[]};listHost.replaceChildren();forgetMarkup(listHost);document.getElementById('detail-body').onscroll=null;}

return {openSaved:()=>savedPanel?.open(),load,update,beginRefresh,show:openDetail,choose:openServiceChooser,refreshHours:updateOpeningBadges,describe,savedServices,reloadFavorites,clearDetail,dispose};
}
