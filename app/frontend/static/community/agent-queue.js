import {localFetch as fetch} from '../js/features/community/local-request.js';
/** Real retained-source findings, per-field card comparisons and durable human saves. */
import {STRUCTURED,labels,stable,changesOf,renderDiff,syncContacts,proposalField,display,fieldSelector,renderEditors,editStructured,structuredAction,editConcept,weeklyHoursMarkup,formatWeeklyIntervals} from './structured-fields.js';
import {componentProvenance,assertionMatches,semantic} from './provenance.js';
// Preserve the received option. Only exact, reviewed editorial patterns get a draft alternative.
export function publicCopy(changes){
 const copy=structuredClone(changes),notes=[];
 function revise(obj,key,pattern,replacement){
  if(typeof obj[key]!=='string')return;
  const before=obj[key],after=before.replace(pattern,replacement).trim();
  if(after&&before!==after&&pattern.test(before)){notes.push(before.match(pattern)[0].replace(/^, /,''));obj[key]=after;}
 }
 revise(copy,'description',/L’elenco 2026\/27 indica A1, A2 e B1\. La tabella della sede mostra anche altri livelli e orari diversi dal dettaglio\. Confermare il turno con il centro\.$/,'');
 revise(copy,'description',/^Ambulatorio per patologie alcol-correlate al Policlinico Gemelli\. DOVE segnala la collaborazione con Sant’Egidio e la prenotazione via email\. Confermare la sede alla prenotazione\. DOVE indica terzo piano, sala A\. Il Gemelli ha annunciato il trasferimento delle attività ambulatoriali del Columbus dal 14 dicembre 2026\.$/,
  'Ambulatorio per patologie alcol-correlate al Policlinico Gemelli, in collaborazione con Sant’Egidio. Prenotazione via email. Confermare la sede al momento della prenotazione.');
 for(const row of copy.conditions||[])revise(row,'text',/^Per il percorso indicato da DOVE in collaborazione con Sant’Egidio prenotare via email e confermare la sede\.$/,
  'Per il percorso in collaborazione con Sant’Egidio, prenotare via email e confermare la sede.');
 for(const row of copy.contacts||[])revise(row,'purpose',/\. DOVE lo indica anche per i corsi di formazione\.$/,'. Anche per i corsi di formazione.');
 for(const row of copy.conditions||[])revise(row,'text',/, secondo (?:Scuolemigranti 2026\/27|il Centro Migranti Scalabrini di Roma)\.$/,'.');
 for(const row of copy.contacts||[])revise(row,'purpose',/\. Non è un numero diretto di Via Vaiano\.$/,'');
 for(const row of copy.costs||[])revise(row,'text',/^Il corso di italiano ASSMI è incluso tra i corsi gratuiti Scuolemigranti 2026\/27\.$/,'Corso gratuito per il 2026/27.');
 return {copy,notes};
}
export function createAgentQueue({escape,inlineDiff}){
 let state={findings:[],drafts:{}},pendingSave=null;
 const popupDrafts=new WeakMap();
 const popupFields=new Set(['schedules','contacts','prestations']);
 const same=(a,b)=>stable(a)===stable(b);
 const text=value=>Array.isArray(value)?value.join('\n'):String(value??'');
 const actions={pending:'Da valutare',accepted:'Accolta nella bozza',amended:'Modificata',rejected:'Rifiutata',deferred:'Rinviata',resolved:'Risolta manualmente'};
 async function load(){const response=await fetch('/api/queue?view=catalogue');if(!response.ok)throw Error('Coda non disponibile');state=await response.json();}
 const findings=id=>state.findings.filter(f=>f.service_id===id);
 const reviewed=id=>Boolean(state.field_reviews?.[id])||state.findings.some(f=>f.service_id===id)||Object.values(state.review_batches||{}).some(b=>b.service_ids.includes(id));
 const has=id=>true;
 const saved=id=>state.drafts[id]||{};
 const decision=(f,draft)=>draft?.agentDecisions?.[f.finding_id]||f.decision;
 const active=(f,draft)=>['pending','deferred'].includes(decision(f,draft).action);
 function issues(id,draft){return findings(id).filter(f=>active(f,draft)).map(f=>({code:f.target==='description'?'description':'interpretation',rank:f.priority==='high'?2:1,label:f.title,target:['phones','contacts'].includes(proposalField(f))?'contatti':proposalField(f)==='schedules'?'orari':'info',finding_id:f.finding_id,real:true,stale:f.stale}));}
 function metadata(id){const all=findings(id),entry=saved(id);const pendingCount=all.filter(f=>f.options.length&&active(f)).length;return {hasProposals:pendingCount>0,pending:pendingCount>0,pendingCount,review:entry.review||'Da esaminare'};}
 function hydrate(id,draft){
  draft.agentVersion=saved(id).version||0;
  draft.agentDecisions=Object.fromEntries(findings(id).map(f=>[f.finding_id,structuredClone(f.decision)]));
  draft.agentNotes=Object.fromEntries(findings(id).map(f=>[f.finding_id,f.decision.note||'']));
 }
 function evidence(f){return f.evidence.length?f.evidence.map(e=>`<details class="agent-evidence"><summary>${escape(e.source)} · ${e.registry_evidence_id?.startsWith('web:')?'nuova acquisizione web':'estratto originale conservato'}</summary><pre>${escape(e.selected_quote)}</pre><small>${escape(e.artifact)} · ${escape(e.locator)}<br>SHA256 ${escape(e.sha256)}</small></details>`).join(''):'<p class="small">Assenza rilevata nel campo del catalogo esaminato; nessuna citazione viene inventata.</p>';}
 /** Render sources for this exact component, never borrow a neighbouring field's proof. */
 function componentSources(f,option,field,row,fields){
  const matches=(f.assertions||[]).filter(a=>a.proposal.option_id===option.option_id&&a.field===field&&assertionMatches(fields,a)&&stable(semantic(a.component.row))===stable(semantic(row)));
  const chosen=matches.filter(a=>a.component.path===''||a.component.path==='/value');
  const assertions=chosen.length?chosen:matches;
  if(!assertions.length)return '<p class="component-source-missing">Fonte specifica non collegata a questo valore. Consulta le prove della segnalazione.</p>';
  const names=[...new Set(assertions.map(a=>({reported_fact:'fatto riportato',interpretation:'interpretazione',editorial_synthesis:'sintesi editoriale',approved_assumption:'assunzione approvata'})[a.basis]||a.basis))];
  return `<details class="component-sources"><summary>Fonti · ${escape(names.join(' / '))}</summary>${componentProvenance(assertions,state.evidence_sources||{},escape)}</details>`;
 }
 /** Keep the full before/after available while showing only changed components by default. */
 function fieldComparison(f,option,field,old,next,fields){
  const sources=row=>componentSources(f,option,field,row,fields);
  if(!Array.isArray(next))return `<p class="field-diff">${inlineDiff(text(old),text(next))}</p>${sources(null)}`;
  const previous=Array.isArray(old)?old:[];
  if(field==='schedules'&&previous.length&&previous.length===next.length){
   // Match whole rows except attribution. Never call changed clocks or qualifications unchanged.
   const withoutScope=row=>Object.fromEntries(Object.entries(semantic(row)).filter(([key])=>!['scope','scope_ref'].includes(key)));
   const pairs=next.map(row=>({row,matches:previous.filter(value=>same(withoutScope(value),withoutScope(row)))}));
   if(pairs.every(p=>p.matches.length===1)&&new Set(pairs.map(p=>p.matches[0])).size===previous.length&&pairs.some(p=>!same(semantic(p.row),semantic(p.matches[0])))){
    const groups=new Map();
    for(const {row,matches:[before]} of pairs){
     if(same(semantic(before),semantic(row)))continue;
     const key=stable([before.scope,before.scope_ref||null,row.scope,row.scope_ref||null]);
     if(!groups.has(key))groups.set(key,{before,row,rows:[]});groups.get(key).rows.push(row);
    }
    const summary=[...groups.values()].map(({before,row,rows})=>{
     const unchanged=formatWeeklyIntervals(rows.flatMap(item=>item.intervals||[]))||(row.all_day?'H24':row.text||'Nessuna fascia numerica');
     const attribution=value=>display('schedules',{scope:value.scope})+(value.scope_ref?' (con collegamento specifico)':'');
     return `<div class="schedule-scope-change"><p><strong>Giorni e fasce invariati</strong> · ${escape(unchanged)}</p><p>Cambia solo l’attribuzione: <del>${escape(attribution(before))}</del> → <ins>${escape(attribution(row))}</ins>.</p>${row.scope==='unknown'?'<p class="small">Il revisore propone di lasciare da chiarire a quale servizio o attività si riferiscono questi orari.</p>':''}<details><summary>Fonti delle ${rows.length} voci e dettagli</summary>${rows.map(item=>`<div class="proposed-component"><p>${escape(display('schedules',item))}</p>${sources(item)}</div>`).join('')}</details></div>`;
    }).join('');
    return `${summary}<details class="complete-field-comparison"><summary>Confronto completo · prima / proposta</summary>${renderDiff(field,previous,next,escape)}</details>`;
   }
  }
  const changed=next.filter(row=>!previous.some(value=>stable(semantic(value))===stable(semantic(row))));
  if(field==='contacts')changed.sort((a,b)=>Number(previous.some(c=>c.channel===a.channel&&c.value===a.value))-Number(previous.some(c=>c.channel===b.channel&&c.value===b.value)));
  const removed=previous.filter(row=>!next.some(value=>stable(semantic(value))===stable(semantic(row))));
  const rowHtml=row=>{
   const sameContact=field==='contacts'&&previous.some(value=>value.channel===row.channel&&value.value===row.value);
   if(sameContact&&row.purpose&&row.purpose!=='unknown'){
    const prior=previous.find(c=>c.channel===row.channel&&c.value===row.value);
    const omitPurpose=({purpose,evidence,owner,...rest})=>rest;
    if(same(omitPurpose(prior),omitPurpose(row)))return '<p>Numero o recapito invariato · <strong>'+escape(row.display||row.value)+'</strong></p><p>Uso del recapito · <del>'+escape(prior.purpose&&prior.purpose!=='unknown'?prior.purpose:'Non indicato')+'</del> → <ins>'+escape(row.purpose)+'</ins></p>'+(prior.owner===row.owner?'':'<p class="small">Attribuzione · '+escape(display(field,prior).split(' · ').at(-1))+' → '+escape(display(field,row).split(' · ').at(-1))+'</p>')+sources(row);
   }
   const existingReferral=field==='conditions'&&row.type==='referral'&&previous.some(value=>value.type==='referral');
   const caption=STRUCTURED.includes(field)?display(field,row):String(row);
   const label=sameContact?'Precisazione del recapito':existingReferral?'Invio già presente · proposta di precisazione':'Valore proposto';
   return `<div class="proposed-component"><span class="component-change-kind">${label}</span><p class="component-value"><ins>${escape(caption.replace(/Ambito da chiarire \(scheda condivisa\):\s*/g,'').replace(/ · unknown(?= ·|$)/g,''))}</ins></p>${sources(row)}</div>`;
  };
  const compact=changed.slice(0,2).map(rowHtml).join('');
  const more=changed.length>2?`<details class="more-components"><summary>Altre ${changed.length-2} voci proposte</summary>${changed.slice(2).map(rowHtml).join('')}</details>`:'';
  const diff=STRUCTURED.includes(field)?renderDiff(field,previous,next,escape):`<div class="field-diff phone-diff">${removed.map(row=>`<del>− ${escape(row)}</del>`).join('')}${changed.map(row=>`<ins>+ ${escape(row)}</ins>`).join('')}</div>`;
  return `${compact}${more}${!changed.length?`<p class="small">${removed.length?'Proposta di rimozione: '+removed.length+' voci.':'Nessuna differenza nei valori.'}</p>`:''}<details class="complete-field-comparison"><summary>Confronto completo · prima / proposta</summary><p class="small">Il confronto mostra una modifica o una precisazione; non attesta che ogni valore precedente fosse errato.</p>${diff}</details>`;
 }
 function valueMarkup(field,value,empty='Non indicato'){
  if(Array.isArray(value)){
   if(!value.length)return '<p class="small">'+empty+'</p>';
   if(field==='schedules')return '<ul class="schedule-values">'+value.map(row=>'<li>'+escape(display(field,{...row,intervals:[]}))+
    (row.intervals?.length?'<div>'+weeklyHoursMarkup(row.intervals,escape)+'</div>':'')+'</li>').join('')+'</ul>';
   return '<ul>'+value.map(row=>'<li>'+escape(STRUCTURED.includes(field)?display(field,row):row)+'</li>').join('')+'</ul>';
  }
  return value?'<p>'+escape(value)+'</p>':'<p class="small">'+empty+'</p>';
 }
 function inlineProposal(field,current,next){
  if(same(semantic(current),semantic(next)))return '<p class="small">Nessuna variazione del valore.</p>';
  const list=value=>Array.isArray(value)?value:value?[value]:[];
  const previous=list(current),proposed=list(next);
  const caption=row=>STRUCTURED.includes(field)?display(field,row):String(row);
  const delta=(rows,other)=>[...new Set(rows.filter(row=>!other.some(value=>same(semantic(value),semantic(row)))).map(caption))];
  const removed=delta(previous,proposed),added=delta(proposed,previous);
  // A change to a link or other structured detail can leave the visible wording unchanged.
  const shared=new Set(removed.filter(value=>added.includes(value)));
  const deletions=removed.filter(value=>!shared.has(value)).map(value=>['del','−',value]);
  const additions=added.filter(value=>!shared.has(value)).map(value=>['ins','+',value]);
  const limit=deletions.length&&additions.length?3:6;
  const more=[...deletions.slice(limit),...additions.slice(limit)];
  const render=items=>items.map(([tag,sign,value])=>`<${tag} class="proposal-line"><b>${sign}</b><span class="proposal-line-text">${escape(value)}</span></${tag}>`).join('');
  return '<div class="proposal-lines" aria-label="Righe da rimuovere o aggiungere">'+render([...deletions.slice(0,limit),...additions.slice(0,limit)])+
   (more.length?`<details><summary>Altre righe della proposta (${more.length})</summary>${render(more)}</details>`:'')+
   [...shared].map(value=>`<p class="small">Dettagli della voce modificati · ${escape(value)}</p>`).join('')+'</div>';
 }
 function panel(f,draft,field,part,option,changes){
  const d=decision(f,draft),options=f.options;
  const {copy,notes}=publicCopy(changes),original={...f.dependencies,...changes};
  const fields=['accepted','amended'].includes(d.action)?draft.edits:{...f.dependencies,...copy};
  let old=f.dependencies[field],next=fields[field];
  if(field==='conditions'&&part){old=(old||[]).filter(row=>(row.type==='audience')===(part==='audience'));next=(next||[]).filter(row=>(row.type==='audience')===(part==='audience'));}
  if(option&&part&&same(semantic(old),semantic(next))&&!same(semantic(f.dependencies.conditions),semantic(fields.conditions)))return '';
  const raw=part?(original[field]||[]).filter(row=>(row.type==='audience')===(part==='audience')):original[field];
  const changedText=option&&notes.length&&!same(raw,next);
  const comparison=option?fieldComparison(f,option,field,old,next,fields)+(changedText?
   '<details class="editorial-note"><summary>Note interne e fonti della proposta originale · testo adattato</summary>'+fieldComparison(f,option,field,old,raw,original)+'</details>':''):'';
  const count=Object.keys(changes).length;
  const caption=part==='audience'?'Destinatari':part==='access'?'Accesso':labels[field]||field;
  const current=part?(draft.edits[field]||[]).filter(row=>(row.type==='audience')===(part==='audience')):draft.edits[field];
  const decided=['accepted','amended'].includes(d.action);
  const inlineEdit=option&&d.action==='pending'&&(field==='description'||popupFields.has(field));
  const alternative=option&&options.length>1?' · Alternativa '+(options.indexOf(option)+1):'';
  const blocked=f.stale||f.proof_scope_warnings?.length;
  const author=f.run_id==='reviewer-tools-pilot'?'Astra 6.3':f.producer==='revisore'||!f.producer?'Revisore':f.producer;
  const priority=f.priority==='high'?'Alta':'Bassa';
  const classification=option?({correction:'Correzione',integration:'Integrazione',removal:'Rimozione',improvement:'Miglioria'})[f.kind]||'Proposta':'Segnalazione';
  const actionsHtml=d.action==='pending'?(option?[option]:[]).map(o=>{
   const linked=Object.keys(changesOf(f,o)).length;
   const editHere=inlineEdit&&o===option;
   return `<button type="button" data-agent-action="accept" data-option="${escape(o.option_id)}" ${blocked?'disabled':''}>${publicCopy(changesOf(f,o)).notes.length?'Usa testo pulito in bozza · ':'Accogli '}${linked>1?'tutti i '+linked+' campi':inlineEdit?'la proposta del revisore':'questo campo'}${options.length>1?' · '+escape(o.option_id):''}</button>
   <button type="button" data-agent-action="amend" data-field="${escape(field)}" data-option="${escape(o.option_id)}" ${editHere?'data-dialog-edit':''} ${blocked?'disabled':''}>${editHere?'Applica modifiche in bozza':'Modifica proposta'}</button>`;
  }).join('')+(options.length?'':'<button type="button" data-agent-action="resolve">Risolto manualmente</button>')+
   '<button type="button" data-agent-action="reject">Rifiuta</button><button type="button" data-agent-action="defer">Rinvia</button>':
   '<button type="button" data-agent-action="reopen">Riapri decisione</button>';
  return `<article class="inline-proposal agent-finding field-proposal" data-agent-finding="${escape(f.finding_id)}" data-proposal-field="${escape(field)}">
   <div class="field-proposal-heading"><span class="proposal-author"><span class="proposal-avatar" aria-hidden="true">${escape(author[0].toUpperCase())}</span><strong>${escape(author)}</strong></span>
    <span class="proposal-priority priority-${priority==='Alta'?'high':'low'}">${classification} · Priorità ${priority.toLowerCase()}${escape(alternative)}</span>
    <div class="proposal-icon-bar">${d.action!=='pending'||f.stale?`<span class="proposal-state">${f.stale?'Superata':escape(actions[d.action])}</span>`:''}
     <button type="button" class="proposal-icon" data-proposal-dialog="reason" aria-haspopup="dialog" aria-label="Motivazione e fonti · ${escape(caption+alternative)}" title="Motivazione e fonti">?</button>
     <button type="button" class="proposal-icon" data-proposal-dialog="review" aria-haspopup="dialog" aria-label="Confronta e valuta · ${escape(caption+alternative)}" title="Confronta e valuta">✎</button></div>
   </div>
   ${option&&['pending','deferred'].includes(d.action)?inlineProposal(field,current,next):''}
   ${field==='address'&&option&&d.action!=='rejected'?'<p class="small">'+(saved(f.service_id).address_id&&saved(f.service_id).edits.address===next?'Nuovo indirizzo in coda per il geocoding.':'Al salvataggio, il nuovo indirizzo sarà messo in coda per il geocoding.')+' Solo per questo servizio. Gli altri restano alla sede attuale.</p>':''}
   ${blocked?'<p class="plan-blocked">Da riesaminare. Apri la motivazione per i dettagli.</p>':''}
   <dialog class="proposal-dialog" data-dialog="reason" aria-label="Motivazione e fonti · ${escape(caption)}">
    <header><h2>Motivazione · ${escape(caption)}</h2><div class="proposal-icon-bar"><button type="button" data-proposal-dialog="review">✎ Confronta e valuta</button><button type="button" data-close-proposal aria-label="Chiudi">×</button></div></header>
    <h3>${escape(f.title)}</h3><p>${escape(option?.explanation||f.explanation||'Motivazione non indicata dal revisore.')}</p>
    ${(f.proof_scope_warnings||[]).map(w=>`<p class="plan-blocked">Prova ritirata per ambito errato · ${escape(w.reason)}.</p>`).join('')}
    ${comparison}<details><summary>Prove della segnalazione</summary>${evidence(f)}</details>
   </dialog>
   <dialog class="proposal-dialog${field==='schedules'?' schedule-proposal-dialog':''}" data-dialog="review" aria-label="Confronta e valuta · ${escape(caption)}" data-proposal-actions>
    <header><h2>${escape(caption)}</h2><div class="proposal-icon-bar"><button type="button" data-proposal-dialog="reason">? Motivazione e fonti</button><button type="button" data-close-proposal aria-label="Chiudi">×</button></div></header>
    ${option?`<div class="proposal-side-by-side${field==='schedules'&&!(decided?old:current)?.length?' schedule-empty-current':''}">
      <section><h3>${decided?'Prima':'Attuale'}</h3>${valueMarkup(field,decided?old:current)}</section>
      <section><h3>${decided?'In bozza':'Proposta'}</h3>${inlineEdit&&popupFields.has(field)?`<div data-popup-editor="${field}" data-option="${escape(option.option_id)}"></div>`:inlineEdit?`<textarea data-proposal-text aria-label="Descrizione proposta" rows="8" maxlength="30000">${escape(next)}</textarea>`:valueMarkup(field,next,'Campo svuotato')}</section>
     </div>`:`<h3>${escape(f.title)}</h3><p>${escape(f.explanation)}</p>`}
    ${count>1?`<p class="small">Una sola decisione aggiorna insieme ${escape(Object.keys(changes).map(key=>labels[key]||key).join(', '))}.</p>`:''}
    ${d.action==='pending'?'<div class="agent-details"><label>Nota della decisione<input class="agent-note" value="'+escape(draft.agentNotes[f.finding_id]||'')+'" maxlength="3000" placeholder="Richiesta per modifica, rinvio o risoluzione manuale"></label></div>':''}
    ${option&&d.action==='pending'?'<button type="button" data-show-proposal-preview data-option="'+escape(option.option_id)+'">Anteprima nella scheda</button><div class="proposal-preview" hidden></div>':''}
    <p class="proposal-error" role="alert"></p><div class="proposal-tools">${actionsHtml}</div>
   </dialog>
  </article>`;
 }
 function render(root,raw,draft){
  if(!has(raw.id))return;
  const host=root.querySelector('#suggestion-items');
  const hasDescription=findings(raw.id).some(f=>f.options.some(option=>'description' in changesOf(f,option)));
  host.innerHTML=hasDescription?'<div class="current-field-value">'+valueMarkup('description',draft.edits.description)+'</div>':`<p class="field-diff">${inlineDiff(raw.r2_detail?.description||raw.description||'',draft.edits.description)}</p>`;
  let pending=0,deferred=0;
  const currentTargets=new Set();
  for(const finding of findings(raw.id)){
   const d=decision(finding,draft);if(d.action==='pending')pending++;if(d.action==='deferred')deferred++;
   const chosen=finding.options.find(o=>o.option_id===d.option_id)||finding.options[0];
   const options=d.action==='pending'&&finding.options.length?finding.options:[chosen];
   for(const option of options){
    const changes=option?changesOf(finding,option):{[finding.target]:finding.dependencies[finding.target]};
    for(const field of Object.keys(changes)){
     if(field==='phones'&&'contacts' in changes)continue;
     const parts=field==='conditions'?['access','audience'].filter(part=>[...(finding.dependencies.conditions||[]),...(changes.conditions||[])].some(row=>(row.type==='audience')===(part==='audience'))):[null];
     for(const part of parts){
      const selector=fieldSelector(field,part==='audience'?{type:'audience'}:null);
      const target=root.querySelector(selector)||root.querySelector('#sec-info');
      const html=panel(finding,draft,field,part,option,changes);
     if(!html)continue;
     if(!['name','address'].includes(field)&&!currentTargets.has(target)){
      currentTargets.add(target);
      const slotLabel='<p class="current-record-label">Valore in scheda</p>';
      if(['contacts','phones','schedules'].includes(field)&&target.querySelector?.('h3'))target.querySelector('h3').insertAdjacentHTML('afterend',slotLabel);
      else if(target.dataset?.proposalSlot&&target.previousElementSibling?.matches('ul.r2-facts,.r2-prestations,p'))target.previousElementSibling.insertAdjacentHTML('beforebegin',slotLabel);
      else target.insertAdjacentHTML('afterbegin',slotLabel);
     }
     target.insertAdjacentHTML(['name','address'].includes(field)?'afterend':'beforeend',html);
     }
    }
   }
  }
  document.getElementById('proposal-count').textContent=`${pending} segnalazioni in attesa${deferred?' · '+deferred+' rinviata/e':''}`;
 }
 function changeField(field,draft){
  for(const f of findings(draft.serviceId)){
   const d=decision(f,draft);if(!['accepted','amended'].includes(d.action))continue;
   const option=f.options.find(o=>o.option_id===d.option_id);
   if(option&&field in changesOf(f,option)&&!same(draft.edits[field],changesOf(f,option)[field]))draft.agentDecisions[f.finding_id]={...d,action:'amended'};
  }
 }
 function preparePopup(dialog,draft,concepts){
  const host=dialog.querySelector('[data-popup-editor]');
  if(!host||popupDrafts.has(dialog))return;
  const finding=findings(draft.serviceId).find(f=>f.finding_id===dialog.closest('[data-agent-finding]').dataset.agentFinding);
  const option=finding.options.find(o=>o.option_id===host.dataset.option);
  const changes=publicCopy(changesOf(finding,option)).copy;
  const baseline=structuredClone({...draft.edits,...changes});
  if('contacts' in changes)syncContacts(baseline,'contacts');
  else if('phones' in changes)syncContacts(baseline,'phones');
  const model={host,field:host.dataset.popupEditor,baseline,edits:structuredClone(baseline),concepts};
  popupDrafts.set(dialog,model);
  renderPopupEditor(model);
 }
 function renderPopupEditor(model){
  const expanded=[...model.host.querySelectorAll('[data-schedule-advanced][open]')].map(node=>node.dataset.scheduleAdvanced);
  model.host.innerHTML=renderEditors(model,escape,model.concepts,[model.field],true);
  for(const index of expanded){
   const details=model.host.querySelector('[data-schedule-advanced="'+index+'"]');
   if(details)details.open=true;
  }
 }
 function popupInput(event){
  const model=popupDrafts.get(event.target.closest('dialog'));
  if(!model||!model.host.contains(event.target))return;
  if(event.target.matches('[data-concept]'))editConcept(event,model,model.concepts);
  else if(editStructured(event,model)==='prestations'){
   const select=event.target.closest('fieldset').querySelector('[data-concept]');
   const row=model.edits.prestations[Number(event.target.dataset.row)];
   if(select)select.value=row.category+':'+row.label;
  }
 }
 function popupAction(event){
  const button=event.target.closest('[data-structured-action]');
  if(!button)return false;
  const dialog=event.target.closest('dialog'),model=popupDrafts.get(dialog);
  if(!model)return false;
  const error=dialog.querySelector('.proposal-error');
  error.textContent='';
  try{
   const scope=button.closest('.schedule-day-group');
   const groupIndex=scope?[...model.host.querySelectorAll('.schedule-day-group')].indexOf(scope):-1;
   structuredAction(event,model);
   renderPopupEditor(model);
   if(model.field==='schedules'){
    const groups=model.host.querySelectorAll('.schedule-day-group');
    const group=groups[Math.min(groupIndex,groups.length-1)];
    const sameDay=button.dataset.day&&group?.querySelector('[data-day="'+button.dataset.day+'"]:not(:disabled)');
    (sameDay||group?.querySelector('button:not(:disabled)')||
     model.host.querySelector('[data-structured-action="add-interval"],[data-structured-action="add-row"]'))?.focus({preventScroll:true});
   }
  }catch(cause){
   if(cause.message==='schedule_text_ambiguous'){
    error.textContent='Giorni e fasce non ricavabili con certezza. Compilali a mano oppure conserva l’indicazione testuale.';
    return true;
   }
   if(cause.message!=='linked_contact_in_use')throw cause;
   error.textContent='Il recapito è collegato a un orario. Rimuovi prima il collegamento.';
  }
  return true;
 }
 function popupChanges(dialog,changes){
  const model=popupDrafts.get(dialog);
  if(model){
   const edited={[model.field]:model.edits[model.field]};
   // Contact edits can also move positional references in the linked schedules.
   for(const field of ['phones','schedules']){
    if(!same(model.edits[field],model.baseline[field]))edited[field]=model.edits[field];
   }
   return {...changes,...edited};
  }
  const input=dialog.querySelector('[data-proposal-text]');
  return input?{...changes,description:input.value}:changes;
 }
 function projectedEdits(button,draft){
  const dialog=button.closest('dialog');
  const box=button.closest('[data-agent-finding]');
  const f=findings(draft.serviceId).find(f=>f.finding_id===box.dataset.agentFinding);
  const option=f?.options.find(o=>o.option_id===button.dataset.option);
  if(!option)return null;
  const changes=popupChanges(dialog,publicCopy(changesOf(f,option)).copy);
  const values=structuredClone({...draft.edits,...changes});
  if('contacts' in changes)syncContacts(values,'contacts');
  else if('phones' in changes)syncContacts(values,'phones');
  return values;
 }
 function handle(event,raw,draft){
  const control=event.target.closest('[data-agent-action]');if(!control)return null;
  const box=control.closest('[data-agent-finding]'),f=findings(raw.id).find(f=>f.finding_id===box.dataset.agentFinding);
  const action=control.dataset.agentAction,note=draft.agentNotes[f.finding_id]||'',d=decision(f,draft);
  if(['amend','defer','resolve'].includes(action)&&!note.trim()){
   const details=box.querySelector('.agent-details');details.open=true;details.querySelector('input').focus();return {error:'Inserisci una motivazione per modificare, rinviare o risolvere la segnalazione.'};
  }
  if(action==='accept'||action==='amend'){
   if(f.stale)return {error:'La proposta è superata: richiedi una nuova analisi.'};
   const option=f.options.find(o=>o.option_id===control.dataset.option);
   const {copy:changes,notes}=publicCopy(changesOf(f,option));
   const inlineEdit=action==='amend'&&control.hasAttribute?.('data-dialog-edit');
   const dialog=inlineEdit?control.closest('dialog'):null;

   if(d.action==='pending'&&Object.entries(changes).some(([field,value])=>!same(draft.edits[field],f.dependencies[field])&&!same(draft.edits[field],value)))return {error:'Il campo contiene altre modifiche: salvale e riesamina la proposta senza sovrascriverle.'};
   if(Object.entries(f.dependencies).some(([field,value])=>field in draft.edits&&!(field in changes)&&!same(draft.edits[field],value)))return {error:'Un dato usato dalla proposta contiene modifiche manuali: salva e riesamina il contesto.'};
   Object.assign(draft.edits,structuredClone(inlineEdit?popupChanges(dialog,changes):changes));
   if('contacts' in changes)syncContacts(draft.edits,'contacts');else if('phones' in changes)syncContacts(draft.edits,'phones');
   const reason=notes.length?[note,'Testo adattato per la scheda. Note e fonti conservate nella proposta originale.'].filter(Boolean).join(' ').slice(0,3000):note;
   draft.agentNotes[f.finding_id]=reason;
   draft.agentDecisions[f.finding_id]={action:action==='accept'&&!notes.length?'accepted':'amended',option_id:option.option_id,...(reason?{note:reason}:{})};
   return {changed:true,edit:action==='amend'&&!inlineEdit?(control.dataset.field||(f.target in changes?f.target:Object.keys(changes)[0])):null};
  }
  draft.agentDecisions[f.finding_id]={action:({reject:'rejected',defer:'deferred',resolve:'resolved',reopen:'pending'})[action],...(note?{note}:{})};
  return {changed:true};
 }
 function note(event,draft){const input=event.target.closest('.agent-note');if(!input)return false;draft.agentNotes[input.closest('[data-agent-finding]').dataset.agentFinding]=input.value;return true;}
 async function save(draft){
  if(!pendingSave)pendingSave={request_key:crypto.randomUUID(),service_id:draft.serviceId,expected_version:draft.agentVersion,edits:structuredClone(draft.edits),review:draft.review,
   decisions:Object.fromEntries(Object.entries(draft.agentDecisions).map(([id,d])=>[id,{...d,...(draft.agentNotes[id]?{note:draft.agentNotes[id]}:{})}]))};
  let response;
  try{response=await fetch('/api/queue/draft',{method:'POST',headers:{'Content-Type':'application/json','X-EGI-Prototype':'moderation'},body:JSON.stringify(pendingSave)});}catch{throw Error('Esito incerto: riprova il salvataggio originale prima di continuare.');}
  const result=await response.json();
  if(!response.ok){if(response.status>=500)throw Error('Esito incerto: riprova il salvataggio originale prima di continuare.');if(![401,403].includes(response.status))pendingSave=null;const messages={proposal_is_stale:'Il dato o il contesto è cambiato: la proposta non può essere applicata.',draft_version_conflict:'La scheda è stata modificata altrove. Riaprila per confrontare le modifiche.',decision_note_required:'Inserisci una motivazione per la modifica, il rinvio o la risoluzione.',undecided_findings:'Decidi o rinvia esplicitamente tutte le segnalazioni prima di concludere la revisione.',accepted_value_mismatch:'Il valore della bozza è diverso dalla proposta accolta.',name_required:'Inserisci il nome del servizio.',invalid_prestation_links:'Gli orari o altri campi rimandano a una prestazione rimossa: aggiorna insieme i collegamenti.',conflicting_phone_projection:'Contatti e telefoni non concordano: riesamina i recapiti.'};const invalid=result.error?.startsWith('invalid_structured_')?'Controlla i valori di '+(labels[result.error.replace('invalid_structured_','')]||'questo campo')+': ci sono dati incompleti o non validi.':null;const message=messages[result.error]||invalid||([401,403].includes(response.status)?'Sessione o permesso non disponibili. La bozza resta aperta.':'Salvataggio rifiutato. Controlla i valori e le decisioni.');throw Object.assign(Error(message),{code:result.error,status:response.status});}
  await load();
  if(saved(draft.serviceId).version!==result.version){pendingSave=null;throw Object.assign(Error('La bozza è stata salvata, ma esiste una versione successiva. Le tue modifiche restano aperte per il confronto.'),{code:'post_save_changed',status:409,receipt:result.receipt});}
  pendingSave=null;return result;
 }
 function history(id){return [...(saved(id).history||[]),...(state.history?.[id]||[]),...findings(id).flatMap(f=>f.events.map(e=>({label:f.title+' · '+(actions[e.decision.action]||e.decision.action)+(e.decision.note?' · '+e.decision.note:''),time:e.at})))].sort((a,b)=>a.time.localeCompare(b.time));}
 function sourceInfo(id){const reviewer=findings(id).length>0||Boolean(state.field_reviews?.[id]),identities=(state.identity_proposals||[]).filter(p=>p.service_ids.includes(id));return {reviewer,deduplicator:identities.length>0,reconcile:identities.some(p=>(!p.decision||p.plan_stale||p.decision.action==='deferred')&&(p.action==='needs_evidence'||p.stale||p.proof_scope_warnings?.length||p.related.some(r=>r.relation!=='compatible')))};}
 return {sourceInfo,reviewed,load,findings,has,saved,metadata,hydrate,issues,render,preparePopup,popupInput,popupAction,projectedEdits,handle,note,changeField,save,history,pending:()=>pendingSave!==null,state:()=>state,inBatch:(id,batch)=>state.review_batches?.[batch]?.service_ids.includes(id)||false,all:()=>state.findings};
}
