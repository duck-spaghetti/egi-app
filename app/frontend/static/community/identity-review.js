import {localFetch as fetch} from '../js/features/community/local-request.js';
/** Separate identity proposals and inspectable combined plans; never execute mergers. */
import {labels,stable} from './structured-fields.js';
import {provenanceDetails} from './provenance.js';
const kinds={address:'Indirizzi',organization:'Enti',service:'Servizi'};
const actions={alias:'Alias / normalizzazione',merge:'Fusione proposta',keep_separate:'Mantieni distinti',needs_evidence:'Servono altre prove'};
const relations={compatible:'Compatibile',overlapping:'Sovrapposta',conflict:'In conflitto',dependent:'Dipendente'};
const reviewDecisions={pending:'da valutare',accepted:'accolta nella bozza',amended:'modificata',rejected:'rifiutata',deferred:'rinviata',resolved:'risolta manualmente'};
const scopeNames={service:'Servizio',delivery:'Erogazione',contact:'Contatti',prestation:'Prestazione',activity:'Attività',enrolment:'Iscrizioni',location:'Sede',unknown:'Ambito da chiarire'};
const decisions={approved_plan:'Piano approvato · da applicare separatamente',rejected:'Rifiutata',deferred:'Rinviata'};
export function describeIdentity(field,value){
 if(value===null||value===undefined||value==='')return 'Non indicato';
 if(Array.isArray(value))return value.map(row=>typeof row==='string'?row:field==='contacts'?[({phone:'Telefono',email:'E-mail',website:'Sito web',other:'Altro canale'})[row.channel]||row.channel,row.display||row.value,row.purpose==='unknown_service'?'Uso da chiarire':row.purpose,({service:'Servizio',organization:'Ente',location:'Sede',delivery:'Erogazione',unknown:'Titolare da chiarire'})[row.owner]||row.owner].filter(Boolean).join(' · '):field==='prestations'?row.label:field==='schedules'?[scopeNames[row.scope]||row.scope,row.text,(row.intervals||[]).map(i=>`${['','Lun','Mar','Mer','Gio','Ven','Sab','Dom'][i.weekday]} ${i.start}–${i.end}`).join('; ')].filter(Boolean).join(' · '):field==='organization'?[row.name,row.role].filter(Boolean).join(' · '):row.text||row.state||row.label||'Voce conservata').join('\n')||'Nessuna voce';
 return typeof value==='object'?Object.values(value).filter(v=>typeof v==='string').join(' · '):String(value);
}
export function createIdentityReview({escape,agent,isDirty,renderCards,refresh,message}){
 let dialog,preview=null,proposal=null,choices=[],overrides={},pending=null,sequence=0,unbind=[];
 let refreshing=false;
 const proposals=()=>agent.state().identity_proposals||[];
 const forService=id=>proposals().filter(p=>p.service_ids.includes(id));
 function summary(p,index){
  const groups=new Map();
  for(const id of p.service_ids){
   const row=index.get(id),base=p.bases?.find(b=>b.service_id===id)?.fields;
   const subject=p.kind==='organization'?row?.organization:p.kind==='address'?row?.address:row?.name;
   const label=subject||describeIdentity(p.kind==='service'?'name':p.kind,base?.[p.kind==='service'?'name':p.kind]);
   if(!groups.has(label))groups.set(label,[]);
   groups.get(label).push(p.kind==='service'?row?.address||base?.address||id:row?.name||base?.name||id);
  }
  const subjects=[...groups].map(([label,names])=>'<li><strong>'+escape(label)+'</strong> · '+names.map(escape).join(' / ')+'</li>').join('');
  const target=p.kind==='service'?'name':p.kind,value=p.result.fields?.[target];
  const result=p.result.notes.split('Tutti gli ID')[0].trim();
  const why=p.explanation.split(/Blocchi originali|Fonti web separate/)[0].replace(result,'').trim();
  const button=(action,label)=>'<button data-identity-open="'+escape(p.proposal_id)+'" data-quick="'+action+'">'+label+'</button>';
  let quick='';
  if(!p.decision&&!p.stale&&!p.plan_stale&&!p.proof_scope_warnings?.length){
   if(['merge','alias'].includes(p.action))quick=button('approved_plan',p.action==='alias'?'Sì, unisci le varianti':'Sì, unisci')+button('rejected','No, tieni separati');
   if(p.action==='keep_separate')quick=button('approved_plan','Conferma separazione');
  }
  return '<ul>'+subjects+'</ul><p class="identity-result"><strong>'+actions[p.action]+'</strong> · '+(value?escape(describeIdentity(target,value))+' · ':'')+escape(result)+'</p><p class="identity-why"><strong>Perché</strong> · '+escape(why)+'</p>'+quick+(quick?'<small> Solo il piano locale. Nessuna fusione eseguita.</small>':'');
 }
 function render(id,hidden=false,subset=null,rows=[]){
  const index=new Map(rows.map(row=>[row.id,row]));
  const all=subset||forService(id);if(hidden||!all.length)return '';
  return `<details class="identity-lane" open><summary><strong>Deduplicatore</strong> · ${all.length} proposte di identità</summary>${all.map(p=>`<article class="identity-advice"><div class="row-tags"><span class="tag">${kinds[p.kind]}</span><span class="tag">${actions[p.action]}</span><span class="tag">${p.proof_scope_warnings?.length?'Prove da riesaminare':p.stale?'Base cambiata':p.plan_stale?'Piano da ricontrollare':p.decision?decisions[p.decision.action]:'Da valutare'}</span></div><h4>${escape(p.title)}</h4>${(p.proof_scope_warnings||[]).map(w=>`<p class="plan-blocked">Citazione storica ritirata per ambito errato: ${escape(w.reason)}. La riconciliazione richiede nuove prove e riesame.</p>`).join('')}${summary(p,index)}<p class="small">${p.service_ids.length} schede · ${p.related.length} proposte collegate · identificativi e prove conservati</p><button data-identity-open="${escape(p.proposal_id)}">Confronta e riconcilia</button><details><summary>Provenienza e limiti</summary><p>${escape(p.explanation)}</p><p>Autore: Deduplicatore · ${escape(p.producer)}<br>Ricevuta: ${escape(p.receipt)}</p><p>${escape(p.result.notes)}</p>${p.uncertainties.map(t=>`<p>${escape(t)}</p>`).join('')}${p.checklist?`<h5>Checklist del deduplicatore</h5><ol>${p.checklist.ordered_checklist.map(c=>`<li>${escape(c.step)} · ${c.status==='done'?'controllato':c.status==='partial'?'parziale':'non verificato'}</li>`).join('')}</ol><p><strong>Prove a favore:</strong> ${escape(p.checklist.support)}</p><p><strong>Controprove:</strong> ${escape(p.checklist.contrary)}</p><p class="small">Operatività attuale: ${p.checklist.coverage.current_operation==='verified'?'verificata':'non verificata'}</p>`:'<p>Checklist del deduplicatore non ancora ricevuta.</p>'}<details><summary>Prove originali (${p.evidence.length})</summary>${p.evidence.map(e=>`<pre>${escape(e.quote)}</pre><small>${escape(e.service_id)} · ${escape(e.evidence_id)}</small>`).join('')}</details>${provenanceDetails(p.assertions,agent.state().evidence_sources||{},escape)}<small>Regole: ${escape(p.rule_ids.join(', '))}</small></details></article>`).join('')}</details>`;
 }
 async function post(path,body){
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-EGI-Prototype':'moderation'},body:JSON.stringify(body)}),result=await response.json();
  if(!response.ok){const error=Error(result.error);error.status=response.status;throw error;}return result;
 }
 function init(){
  dialog=document.createElement('dialog');dialog.id='identity-dialog';dialog.setAttribute('aria-labelledby','identity-title');document.body.append(dialog);
  dialog.addEventListener('cancel',e=>{if(pending)e.preventDefault();else sequence++;});
  document.getElementById('identity-proposals').addEventListener('click',e=>{const b=e.target.closest('[data-identity-open]');if(!b)return;if(refreshing){message('Decisione registrata. Aggiornamento della coda…');return;}if(isDirty()||agent.pending()){message('Salva o scarta la bozza prima di aprire la riconciliazione.');return;}proposal=proposals().find(p=>p.proposal_id===b.dataset.identityOpen);choices=[];overrides={};load(b.dataset.quick);});
  dialog.addEventListener('change',e=>{
   if(e.target.matches('[data-reconcile-option]')){
    const link=preview.related.filter(l=>l.type==='reviewer')[Number(e.target.dataset.link)],option=link.options[Number(e.target.dataset.option)];
    choices=choices.filter(c=>c.finding_id!==link.finding_id);if(e.target.checked)choices.push({finding_id:link.finding_id,option_id:option.option_id});
    dialog.querySelectorAll(`[data-reconcile-option][data-link="${e.target.dataset.link}"]`).forEach(b=>b.checked=b===e.target&&e.target.checked);
    disableDecision();
   }
  });
  dialog.addEventListener('click',async e=>{
   if(e.target.closest('[data-identity-close]')){if(!pending){sequence++;dialog.close();unbind.forEach(f=>f());}return;}
   if(e.target.closest('[data-reconcile-update]')){await load();return;}
   const alternative=e.target.closest('[data-use-alternative]');
   if(alternative){const conflict=preview.conflicts[Number(alternative.dataset.conflict)];overrides[conflict.field]=structuredClone(conflict.alternatives[Number(alternative.dataset.alternative)].value);await load();return;}
   const union=e.target.closest('[data-use-union]');
   if(union){const conflict=preview.conflicts[Number(union.dataset.conflict)];overrides[conflict.field]=[...new Map(conflict.alternatives.flatMap(a=>a.value).map(v=>[stable(v),v])).values()];await load();return;}
   const manual=e.target.closest('[data-use-manual]');
   if(manual){const conflict=preview.conflicts[Number(manual.dataset.conflict)];overrides[conflict.field]=dialog.querySelector(`[data-manual-field="${conflict.field}"]`).value;await load();return;}
   const decision=e.target.closest('[data-identity-action]');if(decision)await commit(decision.dataset.identityAction);
  });
 }
 function disableDecision(){dialog.querySelectorAll('[data-identity-action]').forEach(n=>n.disabled=true);dialog.querySelector('[data-reconciliation-message]').textContent='Aggiorna il risultato combinato dopo la selezione.';}
 async function load(quick){
  if(pending)return;const ticket=++sequence;
  const note=dialog.open?dialog.querySelector('[data-identity-note]')?.value:'';
  dialog.innerHTML='<header><h2 id="identity-title">'+escape(proposal.title)+'</h2><button data-identity-close>Chiudi</button></header><p data-reconciliation-message role="status">Controllo delle versioni e dei conflitti…</p>';
  if(!dialog.open)dialog.showModal();
  try{
   const result=await post('/api/queue/reconciliation-preview',{proposal_id:proposal.proposal_id,reviewer_options:choices,overrides});
   if(ticket!==sequence)return;
   if(isDirty()||agent.pending()){dialog.close();message('La bozza è cambiata. Salvala prima della riconciliazione.');return;}
   preview=result;unbind.forEach(f=>f());unbind=[];
   const links=preview.related.filter(l=>l.type==='reviewer');
   dialog.innerHTML=`<header><div><span class="eyebrow">Deduplicatore · piano da esaminare</span><h2 id="identity-title">${escape(proposal.title)}</h2></div><button data-identity-close aria-label="Chiudi riconciliazione">×</button></header><p>${escape(proposal.explanation)}</p><p><strong>${actions[proposal.action]} · ${kinds[proposal.kind]}</strong></p><p class="plan-notice">Questa anteprima conserva le schede e gli identificativi originali. Approvare il piano non esegue fusioni e non accetta automaticamente le correzioni del revisore.</p><details class="reconciliation-links"><summary>Proposte del revisore da riconciliare (${links.length})</summary>${links.map((link,index)=>`<article><strong>${escape(link.title)}</strong><span class="tag relation-${link.relation}">${relations[link.relation]}</span><small>${escape(preview.members.find(m=>m.service_id===link.service_id)?.name)} · ${escape(reviewDecisions[link.decision.action]||link.decision.action)}</small>${link.options.map((option,i)=>`<label class="structured-check"><input type="checkbox" data-reconcile-option data-link="${index}" data-option="${i}" ${choices.some(c=>c.finding_id===link.finding_id&&c.option_id===option.option_id)?'checked':''} ${link.stale||!['pending','deferred','accepted'].includes(link.decision.action)?'disabled':''}>Includi nel piano: ${escape(option.explanation)}</label>`).join('')}${!link.options.length?'<p class="small">Segnalazione senza sostituzione applicabile: resta da valutare.</p>':''}</article>`).join('')}<button data-reconcile-update>Aggiorna risultato combinato</button></details>${preview.related.some(l=>l.type==='deduplicator')?`<details><summary>Altre proposte di identità collegate</summary>${preview.related.filter(l=>l.type==='deduplicator').map(l=>`<p><span class="tag">${relations[l.relation]}</span> ${escape(l.title)}</p>`).join('')}<p class="small">Valuta prima indirizzi e ruoli degli enti, poi l’identità del servizio. I piani discordanti richiedono decisioni separate.</p></details>`:''}${proposal.uncertainties.length?`<details class="retained-uncertainties" open><summary>Versioni e limiti da conservare</summary>${proposal.uncertainties.map(t=>`<p>${escape(t)}</p>`).join('')}</details>`:''}${provenanceDetails(preview.provenance?.identity_assertions,agent.state().evidence_sources||{},escape,'Provenienza proposta nel piano · nessuna approvazione trasferita')}<div class="identity-comparison" data-identity-cards></div><details><summary>Destinazione dei campi e provenienza</summary>${Object.entries(preview.origins).filter(([field])=>field!=='phones').map(([field,origin])=>`<details><summary>${escape(labels[field]||({organization:'Ente'})[field]||field)} · ${escape(preview.members.find(m=>m.service_id===origin.basis)?.name||origin.basis)}</summary>${origin.contributions.map(c=>`<p><strong>${escape(preview.members.find(m=>m.service_id===c.service_id)?.name)}</strong><br>${escape(describeIdentity(field,c.value))}</p>`).join('')}<p><strong>Risultato previsto</strong><br>${escape(describeIdentity(field,preview.result[field]))}</p></details>`).join('')}</details>${preview.conflicts.length?`<section class="plan-conflicts"><h3>Scelte da risolvere (${preview.conflicts.length})</h3>${preview.conflicts.map((c,index)=>`<article><strong>${escape(labels[c.field]||c.field)}</strong><p>${escape(c.reason)}</p>${c.alternatives.map((a,i)=>`<div><p>${escape(describeIdentity(c.field,a.value))}</p><button data-use-alternative data-conflict="${index}" data-alternative="${i}">Usa questa versione · ${escape(preview.members.find(m=>m.service_id===a.service_id)?.name||a.service_id)}</button></div>`).join('')}${c.alternatives.every(a=>Array.isArray(a.value))?`<button data-use-union data-conflict="${index}">Conserva tutte le versioni</button>`:c.field!=='operational_status'&&c.alternatives.every(a=>typeof a.value==='string')?`<label>Valore manuale<textarea data-manual-field="${c.field}">${escape(preview.result[c.field])}</textarea></label><button data-use-manual data-conflict="${index}">Usa il valore manuale</button>`:''}</article>`).join('')}</section>`:''}${preview.blocked.map(s=>`<p class="plan-blocked">${escape(s)}</p>`).join('')}<details><summary>Ordine delle decisioni e identificativi conservati</summary><ol>${preview.order.map(s=>`<li>${escape(s)}</li>`).join('')}</ol><p>Dopo una fusione reale servirà una nuova verifica delle proposte sulla nuova base; le vecchie decisioni restano nello storico.</p><ul>${preview.retained_ids.map(id=>`<li><code>${escape(id)}</code></li>`).join('')}</ul></details><label>Motivazione della decisione<textarea data-identity-note maxlength="3000"></textarea></label><p data-reconciliation-message role="status"></p><footer><button data-identity-action="approved_plan" class="primary" disabled>Approva il piano · senza applicarlo</button><button data-identity-action="rejected" disabled>Rifiuta proposta di identità</button><button data-identity-action="deferred" disabled>Rinvia</button></footer>`;
   if(!dialog.open)dialog.showModal();
   const host=dialog.querySelector('[data-identity-cards]');

   dialog.querySelectorAll('[data-identity-action]').forEach(button=>button.disabled=button.dataset.identityAction==='approved_plan'&&Boolean(preview.blocked.length||preview.conflicts.length));
   dialog.querySelector('[data-identity-note]').value=note||'';
   if(quick&&!preview.previous_receipt&&!preview.blocked.length&&(quick==='rejected'||(!preview.conflicts.length&&!Object.keys(proposal.result.fields||{}).length))){
    dialog.querySelector('[data-identity-note]').value=quick==='rejected'?'Mantieni separati i soggetti della proposta.':'Confermo il piano di identità senza modificare le schede. '+proposal.title;
    await commit(quick);return;
   }
   if(quick)dialog.querySelector('[data-reconciliation-message]').textContent='Esamina i campi e gli eventuali conflitti prima di decidere.';
   host.textContent='Caricamento delle schede…';
   try{
    const cards=await renderCards(preview);
    if(ticket!==sequence||!dialog.open)return;
    host.innerHTML=cards.html;unbind=cards.bind(host);
   }catch{host.textContent='Schede non disponibili. Riapri il confronto per riprovare.';}
  }catch(error){const text=error.message==='stale_reviewer_option'?'Una proposta è superata. Aggiorna la coda e richiedi una nuova analisi.':'Impossibile aggiornare il piano. Controlla i valori scelti e riprova; le decisioni sono conservate.';if(dialog.open&&dialog.querySelector('[data-reconciliation-message]')){dialog.querySelector('[data-reconciliation-message]').textContent=text;dialog.querySelectorAll('[data-identity-action]').forEach(button=>button.disabled=true);}else message(text);}
 }
 async function commit(action){
  const status=dialog.querySelector('[data-reconciliation-message]');
  if(!pending){const note=dialog.querySelector('[data-identity-note]').value.trim();if(!note){status.textContent='Inserisci la motivazione della decisione.';return;}pending={request_key:crypto.randomUUID(),proposal_id:proposal.proposal_id,reviewer_options:preview.reviewer_options,overrides:preview.overrides,preview_token:preview.preview_token,action,note};}
  dialog.querySelectorAll('input,select,textarea,button').forEach(n=>n.disabled=true);
  let receipt;
  try{receipt=await post('/api/queue/reconciliation-decision',pending);}catch(error){
   if(error.status&&error.status<500){pending=null;status.textContent='La base o il piano sono cambiati. Chiudi e riesamina la proposta.';dialog.querySelector('[data-identity-close]').disabled=false;}
   else{status.textContent='Esito incerto: riprova la stessa decisione per recuperarne la ricevuta.';const b=dialog.querySelector(`[data-identity-action="${pending.action}"]`);b.disabled=false;b.textContent='Riprova la decisione originale';}
   return;
  }
  pending=null;sequence++;dialog.close();unbind.forEach(f=>f());
  refreshing=true;message('Decisione registrata. Aggiornamento della coda…');
  try{await refresh();}catch{message('Piano salvato · ricevuta '+receipt.receipt+'. Aggiorna la coda per rileggerlo.');return;}
  finally{refreshing=false;}
  message('Decisione sul piano salvata · nessuna fusione eseguita · ricevuta '+receipt.receipt);
 }
 return {init,render,pending:()=>pending!==null};
}
