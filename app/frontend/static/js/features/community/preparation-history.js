/** Compose exact history reads and one recovery writer; C owns presentation and draft. */
import {localFetch} from './local-request.js';
import {registerContextEditor,hasPendingContextEdits} from './context-links.js';
import {versionHistoryMarkup,versionComparisonMarkup} from './version-history.js';
import {createVersionRecovery} from './version-recovery.js';

/** Read only offered same-item origins; never infer fields, diffs or successful writes. */
export async function bootPreparationHistory(root=globalThis.document){
 const host=root?.querySelector('[data-preparation-history]'),node=root?.getElementById('preparation-history-bootstrap');
 if(!host||!node)return null;
 const context=JSON.parse(node.textContent),base=context.base_url;
 const status=host.querySelector('[data-history-status]'),history=host.querySelector('[data-history-list]'),comparison=host.querySelector('[data-history-comparison]'),lineage=host.querySelector('[data-history-lineage]');
 const reason=host.querySelector('[data-history-reason]'),recoveryHost=host.querySelector('[data-history-recovery]');
 const start=host.querySelector('[data-history-start]'),cancel=host.querySelector('[data-history-cancel]');
 let page=null,current=null,versions=new Map(),loaded=new Map(),recovery=null,unregister=null,active=false,busy=false,unknown=false,committed=false,disposed=false;
 let pendingConfirm=null,pendingPreview=null,generation=0;
 const events=new AbortController(),disabledBefore=new Map();
 const message=text=>{status.textContent=text;};
 const label=id=>versions.get(id)?.label||('Versione '+id);
 const ordinary=root.getElementById('preparation-item-editor');
 function lockOrdinary(){
  for(const control of ordinary?.querySelectorAll('fieldset,button[type="submit"]')||[]){disabledBefore.set(control,control.disabled);control.disabled=true;}
 }
 function unlockOrdinary(){for(const [control,disabled]of disabledBefore)control.disabled=disabled;disabledBefore.clear();}
 async function request(url,body){
  let response;
  try{response=await localFetch(url,{...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}),cache:'no-store'});}
  catch{throw Object.assign(new Error('network'),{outcome:'unknown',retryable:true});}
  let value;
  try{value=await response.json();}catch{throw Object.assign(new Error('response'),{outcome:'unknown',retryable:true});}
  if(!response.ok)throw Object.assign(new Error(value.error||'context_unavailable'),{status:response.status,outcome:response.status>=500?'unknown':'refused',retryable:response.status>=500});
  return value;
 }
 function versionRows(rows){
  return rows.map(row=>({id:row.version_id,label:'Versione '+row.version,current:row.current,available:true,
   author:row.author||'',date:row.created_at||'',reason:row.reason||''}));
 }
 function comparisonChanges(value){return value.changes.map(change=>({...change,siteLabel:change.site_label}));}
 function renderHistory(){
  history.innerHTML=versionHistoryMarkup({versions:versionRows(page.items),total:page.total,offset:page.offset,hasMore:page.offset+page.items.length<page.total});
  const previous=host.querySelector('[data-history-previous]');previous.hidden=page.offset===0;
  const left=host.querySelector('[data-history-left]'),right=host.querySelector('[data-history-right]');
  for(const select of [left,right]){
   const old=select.value;select.replaceChildren();
   for(const version of versions.values()){const option=root.createElement('option');option.value=version.id;option.textContent=version.label;select.append(option);}
   select.value=versions.has(old)?old:current;
  }
  const sources=host.querySelector('[data-history-loaded]');sources.replaceChildren();
  for(const id of loaded.keys())if(id!==current){const button=root.createElement('button');button.type='button';button.dataset.historyRemove=id;button.textContent='Rimuovi '+label(id)+' dalle origini caricate';sources.append(button);}
  start.disabled=!page.recovery_available||loaded.size<2;
 }
 async function loadPage(offset=0){
  if(active||busy||committed)return;
  busy=true;const attempt=++generation;
  try{
   const value=await request(base+'?offset='+offset+'&limit=50');if(disposed||attempt!==generation)return;
   if(current&&current!==value.current_version_id){message('La versione corrente è cambiata. Ricarica la scheda prima di recuperare.');start.disabled=true;return;}
   page=value;current=value.current_version_id;
   const retained=[...versions.values()].filter(row=>loaded.has(row.id));versions=new Map(retained.map(row=>[row.id,row]));
   versionRows(value.items).forEach(row=>versions.set(row.id,row));
   loaded.set(current,{version_id:current,fields:value.fields});renderHistory();message('Carica le versioni da confrontare; il recupero inizia soltanto con il pulsante dedicato.');
  }catch{message('Storico non disponibile. Riprova o ricarica senza cambiare preparazione.');}
  finally{busy=false;}
 }
 function recoveryState(){
  const keys=new Set([...loaded.values()].flatMap(value=>Object.keys(value.fields)));
  const fields=[...keys].sort().map(key=>{
   const head=loaded.get(current).fields[key],fallback=[...loaded.values()].map(value=>value.fields[key]).find(Boolean),definition=head||fallback;
   if(definition?.recoverable===false)return null;
   return {key,label:definition.label,siteLabel:definition.site_label,choices:[...loaded.values()].map(value=>{
    const field=value.fields[key];return {versionId:value.version_id,label:label(value.version_id)+(field?.present?'':' · Assente'),available:field?.recoverable!==false,reason:field?.reason||''};
   })};
  }).filter(Boolean);
  return {currentVersionId:current,fields,versions:[...versions.values()].map(row=>({id:row.id,label:row.label,available:row.available}))};
 }
 function renderLineage(value){
  lineage.replaceChildren();
  for(const item of value.lineage?.nodes||[]){
   const paragraph=root.createElement('p');
   if(item.available===true){
    const url=new URL(item.href,globalThis.location.href);
    if(url.origin===globalThis.location.origin&&url.pathname.startsWith('/community/preparazioni/')){
     const anchor=root.createElement('a');anchor.href=url.href;anchor.textContent='Consulta l’origine autorizzata, versione '+item.version_id;paragraph.append(anchor);
    }
   }else paragraph.textContent='Origine non accessibile con i permessi attuali';
   lineage.append(paragraph);
  }
  for(const origin of value.origins?.origins||[]){const p=root.createElement('p');p.textContent=(value.fields[origin.key]?.label||'Campo recuperato')+' — '+label(origin.version_id)+' · '+(origin.author||'Autore non indicato');lineage.append(p);}
 }
 async function loadVersion(id){
  if(active||busy||committed||!versions.has(id)&&id!==context.selected_version_id)return;
  if(!loaded.has(id)&&loaded.size>=32){message('Rimuovi una versione caricata prima di aggiungerne un’altra.');return;}
  busy=true;const attempt=++generation;
  try{
   const value=loaded.get(id)?.lineage?loaded.get(id):await request(base+'/'+encodeURIComponent(id));if(disposed||attempt!==generation)return;
   if(value.version_id!==id)throw new Error('version_mismatch');
   if(!versions.has(id))versions.set(id,{id,label:'Versione '+value.version,available:true});
   const keys=new Set([...loaded.values()].flatMap(row=>Object.keys(row.fields)));Object.keys(value.fields).forEach(key=>keys.add(key));
   if(keys.size>2500){message('Le versioni scelte contengono troppi campi. Rimuovi una versione prima di aggiungerne un’altra.');return;}
   loaded.set(id,value);renderLineage(value);renderHistory();
   host.querySelector('[data-history-left]').value=current;host.querySelector('[data-history-right]').value=id;
   const diff=await request(base+'/confronto?'+new URLSearchParams({left:current,right:id}));if(disposed||attempt!==generation)return;
   comparison.innerHTML=versionComparisonMarkup({fromLabel:label(current),toLabel:label(id),changes:comparisonChanges(diff)});
   message('Versione caricata in sola lettura. Carica altre origini prima di iniziare il recupero.');
  }catch{message('Versione o confronto non disponibili. Nessuna origine alternativa è stata scelta.');}
  finally{busy=false;}
 }
 function unlockDraft(){
  recovery?.dispose();recovery=null;unregister?.();unregister=null;active=false;unknown=false;pendingConfirm=null;pendingPreview=null;
  recoveryHost.replaceChildren();reason.value='';reason.disabled=false;reason.closest('label').hidden=true;cancel.hidden=true;start.hidden=false;
  unlockOrdinary();renderHistory();
 }
 async function discard(){
  if(busy||unknown){message('L’esito della richiesta deve essere risolto prima di lasciare il recupero.');return false;}
  if(recovery?.selection()||reason.value.trim())if(!globalThis.confirm('Vuoi scartare le selezioni di recupero non confermate?'))return false;
  unlockDraft();return true;
 }
 function previewVM(value){
  const definitions=recoveryState().fields;
  return {valid:value.valid,currentVersionId:value.current_version_id,previewId:value.preview_id,digest:value.digest,expiresAt:value.expires_at,
   changes:value.changes.map(change=>({...change,label:definitions.find(field=>field.key===change.key)?.label||change.label,siteLabel:definitions.find(field=>field.key===change.key)?.siteLabel})),
   origins:value.origins.map(origin=>({fieldLabel:definitions.find(field=>field.key===origin.key)?.label||'Campo',siteLabel:definitions.find(field=>field.key===origin.key)?.siteLabel,versionLabel:label(origin.version_id)})),
   dependencies:value.dependencies.map(row=>row.message||row.code),message:value.message,
   emptyMessage:!value.changes.length&&value.dependencies.some(row=>row.code==='root_geographic_detachment')?'I valori sono invariati; il recupero crea una nuova sede di lavoro per il legame selezionato, come indicato nelle dipendenze.':undefined};
 }
 async function previewDraft(draft){
  if(committed)throw new Error('reload_required');
  const selection=draft.mode==='complete'?{mode:'complete',version_id:draft.completeVersionId}:{mode:'fields',fields:draft.selections.map(value=>({key:value.fieldKey,version_id:value.versionId}))};
  const fingerprint=JSON.stringify([draft.currentVersionId,selection]);
  if(pendingPreview?.fingerprint!==fingerprint)pendingPreview={fingerprint,body:{current_version_id:draft.currentVersionId,selection,request_key:crypto.randomUUID()}};
  busy=true;reason.disabled=true;
  try{const value=await request(base+'/anteprima',pendingPreview.body);pendingPreview=null;return previewVM(value);}
  finally{busy=false;reason.disabled=false;}
 }
 async function confirmDraft(receipt){
  if(committed)return {outcome:'refused'};
  if(!pendingConfirm){
   if(!reason.value.trim()||reason.value.trim().length>1000){message('Indica una motivazione prima della conferma.');return {outcome:'refused'};}
   pendingConfirm={current_version_id:receipt.currentVersionId,preview_id:receipt.previewId,digest:receipt.digest,reason:reason.value,request_key:crypto.randomUUID()};
  }
  busy=true;reason.disabled=true;cancel.disabled=true;
  try{
   const result=await request(base+'/conferma',pendingConfirm);
   committed=true;unknown=false;active=false;recovery.dispose();unregister?.();unregister=null;
   recoveryHost.replaceChildren();const text=root.createElement('p');text.textContent='Recupero registrato: nuova versione '+result.version+' · ricevuta '+result.receipt;recoveryHost.append(text);
   const link=root.createElement('a'),url=new URL(globalThis.location.href);url.searchParams.delete('version');link.href=url.href;link.textContent='Ricarica la scheda e consulta la nuova versione';recoveryHost.append(link);
   cancel.hidden=true;message('La scheda mostrata precede il recupero. Ricaricala prima di altre modifiche.');return {outcome:'committed'};
  }catch(error){
   unknown=error.outcome==='unknown'&&error.retryable===true;
   if(unknown){message('Esito non ancora noto. Ripeti manualmente la stessa richiesta; selezioni e motivazione restano congelate.');return {outcome:'unknown',retryable:true};}
   pendingConfirm=null;message('Conferma rifiutata. Verifica permessi e versione corrente prima di preparare una nuova anteprima.');return {outcome:'refused'};
  }finally{busy=false;reason.disabled=unknown||committed;cancel.disabled=unknown;}
 }
 function begin(){
  if(active||busy||committed||!page?.recovery_available||loaded.size<2)return;
  if(hasPendingContextEdits()){message('Salva o scarta le altre modifiche della scheda prima di iniziare il recupero.');return;}
  active=true;lockOrdinary();start.hidden=true;cancel.hidden=false;reason.closest('label').hidden=false;
  recovery=createVersionRecovery({host:recoveryHost,onPreview:previewDraft,onConfirm:confirmDraft});recovery.update(recoveryState());
  unregister=registerContextEditor({dirty:()=>active&&(Boolean(recovery?.selection())||Boolean(reason.value.trim())||busy||unknown),save:discard});
  message('Scegli le origini dei campi, indica il motivo e prepara un’anteprima. Nessun recupero viene salvato automaticamente.');
 }
 recoveryHost.addEventListener('click',event=>{
  if(event.target.closest('[data-recovery-confirm]')&&!reason.value.trim()){event.preventDefault();event.stopImmediatePropagation();reason.setCustomValidity('Indica una motivazione.');reason.reportValidity();reason.focus();}
 },{capture:true,signal:events.signal});
 reason.addEventListener('input',()=>reason.setCustomValidity(''),{signal:events.signal});
 host.addEventListener('click',event=>{
  const target=event.target.closest('button');if(!target)return;
  if(target.hasAttribute('data-history-start'))begin();
  else if(target.hasAttribute('data-history-cancel'))void discard();
  else if(target.hasAttribute('data-history-version'))void loadVersion(target.dataset.historyVersion);
  else if(target.hasAttribute('data-history-remove')&&!active&&!busy){loaded.delete(target.dataset.historyRemove);renderHistory();}
  else if(target.hasAttribute('data-history-more'))void loadPage(page.offset+page.limit);
  else if(target.hasAttribute('data-history-previous'))void loadPage(Math.max(0,page.offset-page.limit));
  else if(target.hasAttribute('data-history-compare')&&!active&&!busy){
   const left=host.querySelector('[data-history-left]').value,right=host.querySelector('[data-history-right]').value;
   if(versions.has(left)&&versions.has(right))void request(base+'/confronto?'+new URLSearchParams({left,right})).then(value=>{comparison.innerHTML=versionComparisonMarkup({fromLabel:label(left),toLabel:label(right),changes:comparisonChanges(value)});}).catch(()=>message('Confronto non disponibile.'));
  }
 },{signal:events.signal});
 const beforeUnload=event=>{if(active&&!committed&&(recovery?.selection()||reason.value.trim()||busy||unknown)){event.preventDefault();event.returnValue='';}};
 globalThis.window?.addEventListener('beforeunload',beforeUnload);
 function dispose(){disposed=true;generation++;events.abort();recovery?.dispose();unregister?.();globalThis.window?.removeEventListener('beforeunload',beforeUnload);}
 globalThis.window?.addEventListener('pagehide',dispose,{once:true});
 await loadPage();if(context.selected_version_id&&context.selected_version_id!==current)await loadVersion(context.selected_version_id);
 return {dispose};
}
if(globalThis.document)bootPreparationHistory().catch(()=>{});
