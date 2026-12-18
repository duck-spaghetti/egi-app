/** Record independent proposal outcomes through the existing private queue. */
import {localFetch,reconnectLocalSession} from './local-request.js';

export function bindReportEntries(root,target){
 const states=[];
 for(const form of root.querySelectorAll('[data-report-entry-form]')){
  const entry=Number(form.dataset.entryIndex),sequence=Number(form.dataset.entrySequence);
  const button=form.querySelector('[type="submit"]'),status=form.querySelector('[data-entry-status]'),reconnect=form.querySelector('[data-entry-reconnect]');
  const state={pending:null,busy:false,dirty:false,refused:false};states.push(state);
  const lock=()=>{for(const control of [form.elements.outcome,form.elements.reason])control.disabled=state.busy||Boolean(state.pending);button.disabled=state.busy||state.refused;button.textContent=state.pending?'Ripeti la stessa richiesta':'Registra esito del campo';};
  form.addEventListener('input',()=>{state.dirty=true;});
  reconnect?.addEventListener('click',async()=>{try{await reconnectLocalSession();status.textContent='Sessione ricollegata. Ripeti manualmente la richiesta.';reconnect.hidden=true;}catch{status.textContent='Sessione non disponibile. La proposta resta aperta.';}});
  form.addEventListener('submit',async event=>{
   event.preventDefault();if(state.busy||state.refused||(!state.pending&&!form.reportValidity()))return;
   state.pending||={expected_event_seq:sequence,outcome:form.elements.outcome.value,reason:form.elements.reason.value,request_key:crypto.randomUUID()};
   state.busy=true;lock();status.textContent='Registrazione esito del campo…';
   try{
    const response=await localFetch(target.entry_path+'/'+entry+'/eventi',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(state.pending)});
    const receipt=await response.json();
    if(!response.ok){
     if([401,403].includes(response.status))reconnect.hidden=false;
     if(response.status>=500||[401,403].includes(response.status))throw Error('Esito non confermato. Ripeti manualmente la stessa richiesta.');
     state.pending=null;state.refused=response.status===409;
     throw Error(state.refused?'Lo stato del campo è cambiato. Ricarica prima di un’altra decisione.':'Esito non registrato. Verifica i dati prima di riprovare.');
    }
    if(receipt.preparation_id!==target.preparation_id||receipt.report_id!==target.report_id||receipt.entry_index!==entry||receipt.event_seq!==sequence+1||receipt.outcome!==state.pending.outcome||typeof receipt.receipt!=='string')throw Error('Ricevuta non confermata. Ripeti manualmente la stessa richiesta.');
    form.closest('[data-report-entry]').querySelector('[data-entry-current]').textContent=target.entry_outcomes[receipt.outcome];
    state.pending=null;state.dirty=false;form.hidden=true;
    const note=root.createElement('p');note.textContent='Esito del campo registrato. Ricevuta: '+receipt.receipt+'. La scheda non è stata modificata.';
    const link=root.createElement('a');link.href=globalThis.location.href;link.textContent='Ricarica stato e storico';note.append(' ',link);form.after(note);
   }catch(error){status.textContent=error.message;}
   finally{state.busy=false;lock();}
  });lock();
 }
 for(const button of root.querySelectorAll('[data-entry-history-more]')){
  const container=button.closest('[data-report-entry]'),history=container.querySelector('[data-entry-history]'),status=container.querySelector('[data-entry-history-status]');
  const seen=new Set([...history.querySelectorAll('[data-entry-event]')].map(node=>node.dataset.entryEvent));
  button.addEventListener('click',async()=>{
   if(button.disabled)return;button.disabled=true;
   try{
    const response=await localFetch(target.entry_path+'/'+button.dataset.entryIndex+'/eventi?offset='+button.dataset.entryOffset+'&limit=50',{cache:'no-store'});
    if(!response.ok)throw Error('history');const value=await response.json();
    if(value.preparation_id!==target.preparation_id||value.report_id!==target.report_id||value.entry_index!==Number(button.dataset.entryIndex)||!Array.isArray(value.items))throw Error('history');
    for(const event of value.items){if(seen.has(event.event_id))continue;seen.add(event.event_id);const article=root.createElement('article');for(const text of [event.outcome_label,event.created_at,event.reason,event.actor_id+' · '+event.event_id]){const p=root.createElement('p');p.textContent=text;article.append(p);}history.append(article);}
    button.dataset.entryOffset=String(value.offset+value.items.length);button.hidden=value.offset+value.items.length>=value.total;status.textContent='';
   }catch{status.textContent='Storico non disponibile. Gli esiti già caricati restano visibili.';}
   finally{button.disabled=false;}
  });
 }
 return {busy:()=>states.some(s=>s.busy),dirty:()=>states.some(s=>s.dirty),pending:()=>states.some(s=>s.pending),discard:()=>{for(const s of states)s.dirty=false;}};
}
