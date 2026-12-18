/** Register only explicit private report events; the service writer is never called. */
import {localFetch,bindPreparationNavigation,reconnectLocalSession} from './local-request.js';
import {bindReportFields} from './report-fields.js';
import {bindReportEntries} from './report-entries.js';

export function bindReportManagement(root=document){
 const node=root.getElementById('report-management-bootstrap');if(!node)return null;
 const target=JSON.parse(node.textContent),form=root.getElementById('report-management-form');
 const entries=bindReportEntries(root,target);
 if(!form){bindPreparationNavigation({root,preparation:target.preparation_id});return null;}
 const fields=bindReportFields(form,target.targets),status=root.getElementById('report-management-status'),button=form.querySelector('[type="submit"]'),reconnect=root.getElementById('report-management-reconnect');
 const resolution=form.elements.resolution_version_id,action=form.elements.action;
 let pending=null,busy=false,dirty=false,refused=false,offset=0;
 function sync(){resolution.required=action.value==='resolve';resolution.closest('label').hidden=action.value!=='resolve';root.getElementById('report-resolution-more').hidden=action.value!=='resolve';}
 action.addEventListener('change',sync);sync();
 form.addEventListener('input',()=>{dirty=true;});
 globalThis.addEventListener?.('beforeunload',event=>{if(dirty||busy||pending||entries.dirty()||entries.busy()||entries.pending()){event.preventDefault();event.returnValue='';}});
 bindPreparationNavigation({root,preparation:target.preparation_id,beforeLeave:async()=>{
  if(busy||entries.busy())return false;
  if((dirty||pending||entries.dirty()||entries.pending())&&!globalThis.confirm((pending||entries.pending())?'L’esito potrebbe essere già registrato. Vuoi lasciare la pagina?':'Vuoi scartare l’azione privata non inviata?'))return false;
  dirty=false;entries.discard();return true;
 }});
 reconnect?.addEventListener('click',async()=>{try{await reconnectLocalSession();status.textContent='Sessione ricollegata. Nessuna azione è stata inviata automaticamente.';reconnect.hidden=true;}catch{status.textContent='Sessione non disponibile. La bozza resta aperta.';}});
 root.getElementById('report-resolution-more')?.addEventListener('click',async()=>{
  if(busy||pending||refused)return;
  try{
   const response=await localFetch(target.versions_path+'?offset='+(offset+50)+'&limit=50',{cache:'no-store'});if(!response.ok)throw Error('versions');
   const value=await response.json();offset=value.offset;const selected=resolution.value;
   const placeholder=root.createElement('option');placeholder.value='';placeholder.textContent='Scegli la versione risolutiva';resolution.replaceChildren(placeholder);
   for(const row of value.items){const option=root.createElement('option');option.value=row.version_id;option.textContent='Versione '+row.version+(row.current?' · Corrente':'');resolution.append(option);}
   if(selected&&!value.items.some(row=>row.version_id===selected)){const option=root.createElement('option');option.value=selected;option.textContent='Versione già scelta';resolution.append(option);}
   resolution.value=selected;root.getElementById('report-resolution-more').disabled=value.offset+value.items.length>=value.total;
  }catch{status.textContent='Versioni non disponibili. Nessuna revisione alternativa è stata scelta.';}
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||refused||!form.reportValidity())return;
  pending||={expected_event_seq:target.event_seq,action:action.value,classification:fields.read(),resolution_version_id:action.value==='resolve'?resolution.value:null,reason:form.elements.reason.value,request_key:crypto.randomUUID()};
  busy=true;button.disabled=true;fields.lock(true);status.textContent='Registrazione dell’azione privata…';
  try{
   const response=await localFetch(target.event_path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});
   const receipt=await response.json();
   if(!response.ok){
    if([401,403].includes(response.status)&&reconnect)reconnect.hidden=false;
    if(response.status>=500||[401,403].includes(response.status))throw Error('Esito non confermato. Ripeti manualmente la stessa azione dopo aver ripristinato la sessione.');
    pending=null;refused=response.status===409;throw Error(refused?'La segnalazione è cambiata. Ricarica lo stato prima di un’altra azione.':'Azione non registrata. Verifica i dati prima di riprovare.');
   }
   pending=null;dirty=false;form.hidden=true;status.textContent='Azione privata registrata. Ricevuta: '+receipt.receipt+'. Scheda e pubblicato non sono stati modificati.';
   const link=root.createElement('a');link.href=globalThis.location.href;link.textContent='Ricarica stato e storico';status.after(link);
  }catch(error){status.textContent=error.message;}
  finally{busy=false;button.disabled=refused;fields.lock(Boolean(pending));button.textContent=pending?'Ripeti la stessa richiesta':'Registra azione privata';}
 });
 button.disabled=false;return {pending:()=>Boolean(pending)};
}
if(globalThis.document)bindReportManagement();
