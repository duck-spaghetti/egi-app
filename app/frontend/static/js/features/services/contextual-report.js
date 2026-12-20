import {escapeHtml} from '../../format.js';
/** One in-page, exact-card proposal with explicit review/send and immutable uncertain retry. */
export function createContextualReport({loader,context,scope,translate:t}){
 let active=null;
 const text=(key,fallback)=>t('map.report.'+key,{},fallback);
 function invalidate(){if(active){active.stale=true;active.refresh();}}
 scope.own(()=>active?.cleanup(false));
 function open(poi,button,cardRoot){
  if(active){active.dialog.focus();return;}
  const raw=poi.raw||poi,identity={preparation_id:context.localCatalogue?.preparation_id,item_id:raw.parent_item_id||raw.id,item_version_id:raw.item_version_id||raw.service_revision_id,binding_id:raw.selected_binding_id||null};
  const dialog=document.createElement('dialog');dialog.className='collection-dialog map-report-dialog';dialog.setAttribute('aria-labelledby','map-report-title');
  const state={dialog,stale:false,dirty:false,busy:false,pending:null,review:false,refresh:()=>{}};active=state;
  const read=new AbortController();let targets=null,entries=[];
  dialog.innerHTML=`<header><h2 id="map-report-title">${escapeHtml(text('title','Segnala un problema'))}</h2><button type="button" data-report-close aria-label="${escapeHtml(t('common.close',{},'Chiudi'))}">×</button></header><p class="report-card-context"><strong>${escapeHtml(poi.title||raw.name||'')}</strong><br>${escapeHtml(poi.address||raw.place?.address||text('no_site','Scheda senza sede dichiarata'))}</p><p data-report-status role="status" aria-live="polite"></p><div data-report-body></div>`;
  document.body.append(dialog);const status=dialog.querySelector('[data-report-status]'),body=dialog.querySelector('[data-report-body]');
  const message=(key,fallback)=>{status.textContent=text(key,fallback);};
  const close=()=>{if(state.busy)return;if((state.dirty||state.pending)&&!globalThis.confirm(text(state.pending?'discard_uncertain':'discard',state.pending?'L’invio potrebbe essere già registrato. Vuoi chiudere?':'Vuoi scartare la segnalazione non inviata?')))return;dialog.close();};
  dialog.querySelector('[data-report-close]').onclick=close;
  dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
  dialog.addEventListener('close',()=>state.cleanup(true),{once:true});
  const beforeUnload=event=>{if(state.dirty||state.busy||state.pending){event.preventDefault();event.returnValue='';}};
  globalThis.addEventListener('beforeunload',beforeUnload);
  state.cleanup=restoreFocus=>{read.abort();globalThis.removeEventListener('beforeunload',beforeUnload);dialog.remove();if(active===state)active=null;if(restoreFocus&&!scope.signal.aborted&&button.isConnected)button.focus();};
  dialog.showModal();dialog.querySelector('[data-report-close]').focus();message('loading','Caricamento dei campi della scheda…');
  const labels={name:'name',description:'description',contacts:'contacts',schedules:'schedules',conditions:'conditions',costs:'costs',prestations:'prestations',provider:'organizations'};
  function displayed(key,field){
   const leaf=key.split('/').at(-1),name=labels[leaf],host=name&&cardRoot?.querySelector(`[data-map-field-group="${name}"]`);
   const rows=name?[...cardRoot?.querySelectorAll(`[data-map-field="${name}"]`)||[]]:[];
   if(rows.length)return rows.map(node=>{const copy=node.cloneNode(true);for(const ref of copy.querySelectorAll('.r2-reference'))ref.remove();return copy.textContent.trim();}).join(' · ').slice(0,4000);
   if(host){let content=host;if(/^H[1-6]$/.test(host.tagName)){content=document.createElement('div');let node=host.nextElementSibling;while(node&&!/^H[1-6]$/.test(node.tagName)){content.append(node.cloneNode(true));node=node.nextElementSibling;}}const copy=content.cloneNode(true);for(const node of copy.querySelectorAll('.map-field-reference,.r2-reference'))node.remove();return copy.textContent.trim().slice(0,4000);}
   if(leaf==='provider'){const value=cardRoot?.querySelector('.service-organizers span:last-child')?.textContent;if(value)return value.trim().slice(0,4000);}
   if(leaf==='name')return String(poi.title||raw.name||'').slice(0,4000);
   if(['label','address'].includes(leaf))return String(poi.address||raw.place?.address||'').slice(0,4000);
   if(!field.present)return text('missing','Non indicato');
   const literal=value=>typeof value==='string'?value:Array.isArray(value)?value.map(literal).filter(Boolean).join(' · '):value&&typeof value==='object'?(value.text||value.label||value.value||value.display||''):'';
   return String(literal(field.value)||text('structured','Informazione strutturata presente nella scheda')).slice(0,4000);
  }
  function update(){
   if(state.stale&&!state.pending)message('stale','Il contesto della scheda è cambiato. La bozza resta visibile; riapri la scheda prima di un nuovo invio.');
   for(const node of body.querySelectorAll('input,textarea,select'))node.disabled=state.busy||Boolean(state.pending)||Boolean(node.closest('[data-report-field-inputs][hidden]'));
   for(const node of body.querySelectorAll('button'))node.disabled=state.busy||(state.stale&&!state.pending);
  }
  state.refresh=update;
  function edit(){
   state.review=false;const values=new Map(entries.map(entry=>[entry.field_key,entry]));
   body.innerHTML=`<form data-map-report-form><fieldset class="report-kinds"><legend>${escapeHtml(text('kind','Tipo di segnalazione'))}</legend>${Object.entries(targets.kinds).map(([key,label],index)=>`<label><input type="radio" name="kind" value="${escapeHtml(key)}"${index===0?' checked':''}><span>${escapeHtml(label)}</span></label>`).join('')}</fieldset><p>${escapeHtml(text('choose','Seleziona uno o più campi, anche se mancanti. Per ciascuno descrivi il problema o proponi una correzione.'))}</p><div class="report-field-choices">${Object.entries(targets.fields).map(([key,field])=>{const entry=values.get(key);return `<section data-report-field="${escapeHtml(key)}"><label class="report-field-choice"><input type="checkbox" data-report-select value="${escapeHtml(key)}"${entry?' checked':''}><span>${escapeHtml(field.label)} · ${escapeHtml(text(field.scope==='site'?'site_field':field.scope==='common'?'common_field':'card_field',field.scope==='site'?'Questa sede':field.scope==='common'?'Comune del servizio':'Scheda'))}${!field.present?' · '+escapeHtml(text('missing','Non indicato')):''}</span></label><div data-report-field-inputs${entry?'':' hidden'}><p class="report-shown-value">${escapeHtml(entry?.displayed_value??displayed(key,field))}</p><label>${escapeHtml(text('explanation','Cosa non va'))}<textarea data-entry-explanation maxlength="2000" rows="2">${escapeHtml(entry?.explanation||'')}</textarea></label><label>${escapeHtml(text('correction','Correzione proposta'))}<textarea data-entry-correction maxlength="2000" rows="2">${escapeHtml(entry?.correction||'')}</textarea></label><details><summary>${escapeHtml(text('support','Aggiungi una fonte (facoltativo)'))}</summary><label>URL<input type="url" data-entry-url maxlength="2000" value="${escapeHtml(entry?.source_url||'')}"></label><label>${escapeHtml(text('source_text','Testo della fonte'))}<textarea data-entry-source maxlength="4000" rows="2">${escapeHtml(entry?.source_text||'')}</textarea></label></details></div></section>`;}).join('')}</div><button type="submit">${escapeHtml(text('review','Rivedi la segnalazione'))}</button></form>`;
   const form=body.querySelector('form');for(const choice of form.querySelectorAll('[name=kind]'))choice.checked=choice.value===(state.kind||Object.keys(targets.kinds)[0]);
   form.addEventListener('input',()=>{state.dirty=true;});
   form.addEventListener('change',event=>{const check=event.target.closest('[data-report-select]');if(check)check.closest('[data-report-field]').querySelector('[data-report-field-inputs]').hidden=!check.checked;update();});
   form.addEventListener('submit',event=>{
    event.preventDefault();if(state.stale||state.busy)return;
    entries=[...form.querySelectorAll('[data-report-select]:checked')].map(check=>{const host=check.closest('[data-report-field]');return {field_key:check.value,displayed_value:host.querySelector('.report-shown-value').textContent,explanation:host.querySelector('[data-entry-explanation]').value,correction:host.querySelector('[data-entry-correction]').value,source_url:host.querySelector('[data-entry-url]').value,source_text:host.querySelector('[data-entry-source]').value};});
    if(!entries.length||entries.length>32||entries.some(entry=>!entry.explanation.trim()&&!entry.correction.trim())){message('required','Seleziona da 1 a 32 campi e indica per ciascuno il problema o una correzione.');return;}
    if(entries.some(entry=>entry.source_url&&!/^https?:\/\//i.test(entry.source_url))){message('source_url','Usa un URL della fonte che inizi con http:// o https://.');return;}
    state.kind=form.elements.kind.value;review();
   });update();
  }
  function review(){
   state.review=true;message('review_hint','Controlla la proposta. L’invio la aggiunge alla coda di moderazione e non modifica la scheda.');
   body.innerHTML=`<h3>${escapeHtml(targets.kinds[state.kind])}</h3>${entries.map(entry=>`<article><h4>${escapeHtml(targets.fields[entry.field_key].label)}</h4><p>${escapeHtml(entry.displayed_value)}</p>${entry.explanation?`<p>${escapeHtml(text('explanation','Cosa non va'))}: ${escapeHtml(entry.explanation)}</p>`:''}${entry.correction?`<p>${escapeHtml(text('correction','Correzione proposta'))}: ${escapeHtml(entry.correction)}</p>`:''}${entry.source_url?`<p>${escapeHtml(entry.source_url)}</p>`:''}${entry.source_text?`<p>${escapeHtml(entry.source_text)}</p>`:''}</article>`).join('')}<div class="collection-actions"><button type="button" data-report-edit>${escapeHtml(text('edit','Modifica'))}</button><button type="button" data-report-send>${escapeHtml(text('send','Invia alla moderazione'))}</button></div>`;
   body.querySelector('[data-report-edit]').onclick=edit;body.querySelector('[data-report-send]').onclick=()=>void send();update();body.querySelector('[data-report-send]').focus();
  }
  async function send(){
   if(state.busy||(state.stale&&!state.pending))return;
   state.pending||={item_id:identity.item_id,viewed_version_id:identity.item_version_id,request_key:crypto.randomUUID(),payload:{kind:state.kind,binding_id:identity.binding_id,entries:structuredClone(entries)}};
   if(new globalThis.TextEncoder().encode(JSON.stringify(state.pending)).length>131072){state.pending=null;message('too_large','La segnalazione è troppo lunga. Riduci il testo prima di inviarla.');return;}
   state.busy=true;update();message('sending','Invio della segnalazione…');
   try{
    const receipt=await loader.submitReport(state.pending);if(active!==state)return;
    if(receipt.preparation_id!==identity.preparation_id||receipt.item_id!==identity.item_id||receipt.viewed_version_id!==identity.item_version_id||(receipt.binding_id||null)!==identity.binding_id||receipt.entry_count!==entries.length||typeof receipt.report_id!=='string'||typeof receipt.receipt!=='string')throw Error('receipt');
    state.pending=null;state.dirty=false;state.busy=false;message('received','Segnalazione ricevuta nella coda di moderazione. La scheda non è stata modificata.');body.replaceChildren();const p=document.createElement('p');p.textContent=text('receipt','Ricevuta')+': '+receipt.receipt;body.append(p);
   }catch(error){
    if(active!==state)return;
    if(error.status===422||error.status===413){state.pending=null;message('invalid','Invio rifiutato. Verifica e modifica i dati prima di riprovare.');}
    else if(error.status===409||error.status===404){state.pending=null;state.stale=true;message('stale','La versione o la sede non è più disponibile. La bozza resta visibile; nessuna altra scheda è stata scelta.');}
    else message('uncertain','Invio non confermato. La proposta è conservata: ripeti manualmente lo stesso invio dopo aver ripristinato la connessione o i permessi.');
    if(state.pending){body.querySelector('[data-report-edit]').hidden=true;body.querySelector('[data-report-send]').textContent=text('retry','Ripeti lo stesso invio');}
   }finally{state.busy=false;update();}
  }
  void (async()=>{
   try{
    if(!loader.reportTargets||context.localCatalogue?.mode!=='trial')throw Error('unavailable');
    targets=await loader.reportTargets(raw,read.signal);if(active!==state||!dialog.open)return;
    if(targets.preparation_id!==identity.preparation_id||targets.item_id!==identity.item_id||targets.item_version_id!==identity.item_version_id||(targets.binding_id||null)!==identity.binding_id||!targets.can_submit||!targets.fields||!targets.kinds)throw Error('unavailable');
    status.textContent='';edit();
   }catch{if(active===state&&!read.signal.aborted)message('unavailable','Segnalazione non disponibile per questa versione o con i permessi attuali. La scheda resta consultabile.');}
  })();
 }
 return {open,invalidate};
}
