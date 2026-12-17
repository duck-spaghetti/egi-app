import {bindReportFields} from './report-fields.js';
import {localFetch,bindPreparationNavigation,reconnectLocalSession} from './local-request.js';
/** Keep an uncertain explicit submission retryable with the original immutable key. */
export function bindPrivateReport(root=document){
 const form=root.getElementById('private-report-form'),source=root.getElementById('private-report-bootstrap');
 if(!form||!source){const preparation=root.querySelector('[data-private-reports-preparation]')?.dataset.preparation;if(preparation)bindPreparationNavigation({root,preparation});return;}
 const target=JSON.parse(source.textContent),status=root.getElementById('private-report-status'),button=form.querySelector('[type="submit"]');
 let pending=null,busy=false,dirty=false;
 const fields=bindReportFields(form,target.management?target.targets:null);
 const reconnect=root.getElementById('private-report-reconnect');
 reconnect?.addEventListener('click',async()=>{try{await reconnectLocalSession();status.textContent='Sessione ricollegata. Conferma di nuovo lo stesso invio.';reconnect.hidden=true;}catch{status.textContent='Sessione non disponibile. Il testo resta aperto.';}});
 form.addEventListener('input',()=>{dirty=true;});
 globalThis.addEventListener?.('beforeunload',event=>{if(dirty||busy){event.preventDefault();event.returnValue='';}});
 bindPreparationNavigation({root,preparation:target.preparation_id,beforeLeave:async()=>{
  if(busy)return false;
  if((dirty||pending)&&!globalThis.confirm(pending?'L’esito dell’invio non è confermato e potrebbe essere già registrato. Vuoi lasciare la pagina?':'Vuoi lasciare la pagina e scartare il testo non inviato?'))return false;
  dirty=false;return true;
 }});
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!form.reportValidity())return;
  pending||={item_id:target.item_id,viewed_version_id:target.viewed_version_id,message:form.elements.message.value,request_key:globalThis.crypto.randomUUID(),...(target.management?{classification:fields.read()}:{})};
  busy=true;button.disabled=true;fields.lock(true);status.textContent='Invio della segnalazione privata…';
  try{
   const response=await localFetch(target.submit_path||'/api/community/preparazioni/'+target.preparation_id+'/segnalazioni',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});
   const receipt=await response.json();
   if(!response.ok){
    if([401,403].includes(response.status)&&reconnect)reconnect.hidden=false;
    if(response.status>=500||[401,403].includes(response.status))throw Error('Invio non confermato. Il testo resta aperto: riprova lo stesso invio dopo aver ripristinato la sessione.');
    pending=null;throw Error('Segnalazione non registrata. Controlla il testo e il contesto prima di riprovare.');
   }
   dirty=false;pending=null;form.hidden=true;status.textContent='Segnalazione privata registrata. Ricevuta: '+receipt.receipt+'. La versione della scheda non è stata modificata.';
   if(receipt.management_href){const url=new URL(receipt.management_href,globalThis.location.href);if(url.origin===globalThis.location.origin&&url.pathname.startsWith('/community/preparazioni/')){const link=root.createElement('a');link.href=url.href;link.textContent='Consulta stato e decisioni della segnalazione';status.after(link);}}
  }catch(error){status.textContent=error.message;}
  finally{busy=false;button.disabled=false;fields.lock(Boolean(pending));button.textContent=pending?'Riprova lo stesso invio':'Invia segnalazione privata';}
 });
 button.disabled=false;
}
if(globalThis.document)bindPrivateReport();
