import {localFetch as fetch} from '../js/features/community/local-request.js';
/** Field-by-field coverage and human decisions on explicit shared criteria. */
import {stable,changesOf} from './structured-fields.js';
const outcomes={verified:'Verificato nelle fonti',approved_assumption:'Assunzione approvata',problem:'Problema',missing:'Informazione mancante',conflict:'Fonti discordanti',not_applicable:'Non applicabile',not_checked:'Non verificato',not_exposed:'Presente · fuori dalla scheda',stale:'Da ricontrollare'};
const effects={remove:'Rimozione dal campo indicato',reclassify:'Cambio di attribuzione / campo',structure:'Ristrutturazione dei dati',enrich:'Completamento',policy_question:'Revisione di una regola'};
const missing={missing_in_source:'Manca anche nelle fonti esaminate',missing_in_catalogue:'Disponibile nelle fonti, da completare nella scheda',not_exposed:'Il dato è conservato nel canonico ma non è esposto in questa scheda. Non è una cancellazione né una mancanza della fonte.',unknown:'Completezza da verificare',not_missing:''};
export function createReviewWorkflow({escape,agent,visibleIds,draft,isDirty,refresh,message}){
 let dialog,preview=null,pending=null,previewSequence=0;
 const state=()=>agent.state();
 const related=f=>state().group_links?.[f.finding_id];
 const groupFindings=gid=>agent.all().filter(f=>related(f)===gid);
 function groupPanel(f){
  const gid=related(f),group=state().groups?.[gid];if(!group)return '';
  const others=groupFindings(gid).filter(g=>g.finding_id!==f.finding_id&&['pending','deferred'].includes(g.decision.action)&&!g.stale).length;
  const rules=Object.values(state().editorial_rules||{}).filter(r=>r.group_id===gid);
  return `<div class="criterion-group"><strong>${escape(group.title)}</strong><small>${escape(effects[group.effect])}${group.policy_sensitive?' · tocca una scelta editoriale':''}</small><button data-review-group="${escape(gid)}">${others?'Altre '+others+' proposte con questo criterio':'Esamina questo criterio'}</button>${rules.map(r=>`<p class="rule-note">Decisione editoriale: ${escape(r.text)}</p>`).join('')}</div>`;
 }
 function decorate(root){
  for(const node of root.querySelectorAll('[data-agent-finding]')){
   const f=agent.all().find(f=>f.finding_id===node.dataset.agentFinding);if(f)(node.querySelector?.('[data-proposal-actions]')||node).insertAdjacentHTML('beforeend',groupPanel(f));
  }
 }
 function summary(id){
  const data=state(),review=data.field_reviews?.[id],labels=data.field_labels||{},local=draft();
  const entries=Object.entries(labels).map(([field,label])=>{
   const check=review?.checks.find(c=>c.field===field);
   const edited=check&&((field in (local?.edits||{})&&stable(local.edits[field])!==stable(check.current_value))||Object.entries(check.dependencies||{}).some(([key,value])=>key in (local?.edits||{})&&stable(local.edits[key])!==stable(value)));
   const open=agent.findings(id).filter(f=>{
    const action=local?.agentDecisions?.[f.finding_id]?.action||f.decision.action;
    return ['pending','deferred'].includes(action)&&(f.target===field||(field==='contacts'&&f.target==='phones')||f.options.some(o=>field in changesOf(f,o)));
   });
   let outcome=check?.stale||edited?'stale':check?.outcome||'not_checked';
   if(open.length&&outcome!=='stale')outcome=open.some(f=>f.kind==='source_conflict')?'conflict':check?.outcome==='missing'?'missing':'problem';
   return {field,label,check,open,outcome};
  });
  const checked=entries.filter(e=>!['stale','not_checked'].includes(e.outcome)).filter(e=>e.check&&e.check.outcome!=='not_checked').length;
  const complete=review&&checked===entries.length&&review.web.status==='checked';
  const healthy=complete&&entries.every(e=>['verified','approved_assumption','not_applicable'].includes(e.outcome));
  const headline=healthy?'Checklist conclusa · nessun problema aperto':complete?'Checklist conclusa · esiti da valutare':'Revisione parziale';
  return `<details class="field-review"><summary><strong>${headline}</strong> · ${checked}/${entries.length} campi controllati</summary><p class="small">Controlli del revisore sulle prove esaminate. Le assunzioni approvate restano distinte dai fatti verificati; nessuna garanzia di operatività attuale.</p><div class="field-review-grid">${entries.map(e=>`<details class="field-check status-${e.outcome}"><summary><strong>${escape(e.label)}</strong><span>${outcomes[e.outcome]}</span>${e.open.length?`<small>${e.open.length} segnalazioni aperte</small>`:''}</summary><p>${escape(e.check?.reason||'Questo campo non ha ancora un controllo documentato nella checklist.')}</p>${e.check&&missing[e.check.missing]?`<p>${missing[e.check.missing]}</p>`:''}${e.outcome==='stale'?'<p>Il valore o le decisioni applicabili sono cambiati: il controllo precedente non certifica la bozza corrente.</p>':''}${e.check?.rule_ids.length?`<small>Regole: ${escape(e.check.rule_ids.join(', '))}</small>`:''}</details>`).join('')}</div><p class="small">Sito ufficiale: ${review?({checked:'consultato',partial:'verifica parziale',unavailable:'non accessibile',not_checked:'non verificato'})[review.web.status]:'non verificato'}${review?' · '+escape(review.web.reason):''}</p>${review?`<small>Ricevuto ${escape(new Date(review.received_at).toLocaleString('it-IT'))}</small>`:''}</details>`;
 }
 function init(){
  dialog=document.createElement('dialog');dialog.id='group-dialog';dialog.setAttribute('aria-labelledby','group-title');document.body.append(dialog);
  dialog.addEventListener('cancel',e=>{if(pending)e.preventDefault();});
  dialog.addEventListener('click',async e=>{
   if(e.target.closest('[data-group-close]')){if(!pending){previewSequence++;dialog.close();}return;}
   if(e.target.closest('[data-group-confirm]'))await commit();
  });
  dialog.addEventListener('change',async e=>{if(e.target.matches('[data-group-scope]'))await show(preview.group.group_id,e.target.value==='visible'?visibleIds():null);});
  document.getElementById('detail-content').addEventListener('click',e=>{
   const button=e.target.closest('[data-review-group]');if(!button)return;
   if(isDirty()||agent.pending()){message('Salva o scarta la bozza aperta prima di decidere su un gruppo.');return;}
   show(button.dataset.reviewGroup,null);
  });
 }
 async function post(url,body){
  const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-EGI-Prototype':'moderation'},body:JSON.stringify(body)});
  const result=await response.json();if(!response.ok){const error=Error(result.error);error.status=response.status;throw error;}return result;
 }
 async function show(gid,scope){
  if(pending)return;
  const sequence=++previewSequence;
  try{
   const loaded=await post('/api/queue/group-preview',{group_id:gid,scope_service_ids:scope});
   if(sequence!==previewSequence)return;
   if(isDirty()||agent.pending()){message('Salva o scarta la bozza aperta prima di decidere su un gruppo.');return;}
   preview=loaded;
   const {group,candidates,excluded}=preview;
   dialog.innerHTML=`<header><h2 id="group-title">${escape(group.title)}</h2><button data-group-close aria-label="Chiudi gruppo">×</button></header><p>${escape(group.rationale)}</p><p><strong>${escape(effects[group.effect])}</strong>${group.policy_sensitive?' · Assunzione o scelta editoriale da valutare':''}</p><label>Perimetro<select data-group-scope><option value="all" ${scope===null?'selected':''}>Tutta la coda</option><option value="visible" ${scope!==null?'selected':''}>Sottoinsieme attuale</option></select></label><p><strong>${candidates.length} proposte da rifiutare</strong> · ${excluded.length} escluse perché già decise o con dati cambiati.</p><ul class="group-candidates">${candidates.map(f=>`<li><strong>${escape(f.name)}</strong><span>${escape(f.title)}</span><small>${escape(state().field_labels?.[f.target]||f.target)}</small></li>`).join('')}</ul><details><summary>Escluse (${excluded.length})</summary><ul>${excluded.map(f=>`<li>${escape(f.name)} · ${f.reason==='already_decided'?'già decisa':'contesto modificato'}</li>`).join('')}</ul></details><label>Motivazione del rifiuto<textarea data-group-note maxlength="3000" placeholder="Spiega perché rifiuti questo criterio nei casi elencati"></textarea></label><label class="structured-check"><input type="checkbox" data-record-rule>Registra anche una decisione editoriale per questo criterio, valida per i casi analoghi futuri.</label><label>Testo della decisione editoriale<textarea data-rule-text maxlength="3000" placeholder="Richiesto solo se registri la decisione editoriale"></textarea></label><p class="small">Il rifiuto riguarda esclusivamente l’elenco mostrato. La decisione editoriale sarà comunicata ai revisori; non rifiuta automaticamente proposte future.</p><p data-group-message role="status"></p><button class="primary" data-group-confirm ${!candidates.length?'disabled':''}>Rifiuta le ${candidates.length} proposte elencate</button>`;
   if(!dialog.open)dialog.showModal();
  }catch{message('Impossibile caricare il gruppo. Riprova senza modificare le decisioni.');}
 }
 async function commit(){
  const status=dialog.querySelector('[data-group-message]');
  if(!pending){
   const note=dialog.querySelector('[data-group-note]').value.trim(),record=dialog.querySelector('[data-record-rule]').checked,text=dialog.querySelector('[data-rule-text]').value.trim();
   if(!note||record&&!text){status.textContent='Inserisci la motivazione e, se selezionata, la decisione editoriale.';return;}
   pending={request_key:crypto.randomUUID(),group_id:preview.group.group_id,scope_service_ids:preview.scope_service_ids,preview_token:preview.preview_token,finding_ids:preview.candidates.map(f=>f.finding_id),note,record_rule:record,rule_text:text};
  }
  dialog.querySelectorAll('input,select,textarea,[data-group-close],[data-group-confirm]').forEach(n=>n.disabled=true);
  let receipt;
  try{
   receipt=await post('/api/queue/group-decision',pending);
  }catch(error){
   const button=dialog.querySelector('[data-group-confirm]');button.disabled=false;
   if(error.status&&error.status<500){pending=null;status.textContent=error.message==='group_preview_changed'?'La coda è cambiata. Chiudi e riapri il gruppo per riesaminare l’elenco.':'Operazione rifiutata. Chiudi e riesamina il gruppo.';button.disabled=true;dialog.querySelector('[data-group-close]').disabled=false;}
   else{status.textContent='Esito incerto: riprova lo stesso rifiuto per recuperarne la ricevuta.';button.textContent='Riprova il rifiuto originale';}
   return;
  }
  pending=null;dialog.close();
  try{await refresh();}catch{message('Rifiuto salvato · ricevuta '+receipt.receipt+'. Aggiornamento della vista non riuscito: premi Aggiorna coda.');return;}
  message('Rifiuto del gruppo salvato · '+receipt.finding_ids.length+' proposte · ricevuta '+receipt.receipt);
 }
 return {init,summary,decorate,pending:()=>pending!==null};
}
