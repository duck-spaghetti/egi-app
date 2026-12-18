/** Edit a derived private item with the existing CM widgets and a scoped version CAS. */
import {renderEditors,editStructured,structuredAction,editConcept,syncContacts} from '/static/community/structured-fields.js';
import {localFetch,reconnectLocalSession} from './local-request.js';
import {registerContextEditor} from './context-links.js';

/** Bind a single private work version; parent source keys never identify its writer. */
export function bindPreparationItem(root=globalThis.document) {
  const form=root?.getElementById('preparation-item-editor');
  if(!form)return null;
  const bootstrap=JSON.parse(root.getElementById('preparation-item-bootstrap').textContent);
  let item=bootstrap.item,dirty=false,busy=false,pending=null;
  const draft={edits:{...bootstrap.baseline,...item.draft.edits}},concepts=bootstrap.concepts;
  const controls=root.getElementById('preparation-item-controls'),message=root.getElementById('preparation-item-message');
  const fieldset=root.getElementById('preparation-item-fields');
  const url='/api/community/preparazioni/'+item.preparation_id+'/schede/'+item.item_id;
  const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const states={active:'Attivo',temporarily_closed:'Temporaneamente chiuso',inactive:'Inattivo',defunct:'Cessato',unknown:'Non noto'};
  form.elements.review.value=item.draft.review || 'Da esaminare';
  function fields() {
    controls.innerHTML='<label>Nome del servizio<input data-field="name" required value="'+escape(draft.edits.name)+'"></label>'+
      '<label>Descrizione<textarea data-field="description">'+escape(draft.edits.description)+'</textarea></label>'+
      (root.querySelector('[data-preparation-sites]')?'<p>Gli indirizzi appartengono alle sedi: scegli esplicitamente il legame da modificare.</p>':'<label>Indirizzo visualizzato<input data-field="address" value="'+escape(draft.edits.address)+'"></label>')+
      '<label>Stato del servizio<select data-field="operational_status">'+Object.entries(states).map(([key,label])=>'<option value="'+key+'" '+(draft.edits.operational_status===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
      '<label>Telefoni · uno per riga<textarea data-field="phones">'+escape(draft.edits.phones.join('\n'))+'</textarea></label>'+renderEditors(draft,escape,concepts);
  }
  function availability() {fieldset.disabled=busy || Boolean(pending);form.querySelector('[type="submit"]').disabled=busy;}
  controls.addEventListener('input',event=>{
    try {
      if(event.target.matches('[data-concept]')){if(editConcept(event,draft,concepts))dirty=true;return;}
      const field=editStructured(event,draft);
      if(!field && event.target.dataset.field){
        const key=event.target.dataset.field;
        draft.edits[key]=key==='phones'?event.target.value.split('\n').map(value=>value.trim()).filter(Boolean):event.target.value;
        syncContacts(draft.edits,key);
      }
      dirty=true;
    } catch {message.textContent='Il valore ha collegamenti con altri campi. Riesamina contatti, prestazioni e orari insieme.';dirty=true;}
  });
  controls.addEventListener('click',event=>{
    try {
      const field=structuredAction(event,draft);if(!field)return;
      dirty=true;fields();controls.querySelector('[data-editor="'+field+'"]').open=true;
    } catch {message.textContent='La voce ha collegamenti o un orario ambiguo: controlla i campi prima di rimuoverla o convertirla.';}
  });
  form.addEventListener('input',()=>{dirty=true;});
  async function save(event) {
    event?.preventDefault();if(busy)return false;
    if(!pending && !form.reportValidity())return false;
    pending ||= {expected_item_version:item.item_version_id,changes:structuredClone(draft.edits),
      review:form.elements.review.value,reason:form.elements.reason.value,request_key:globalThis.crypto.randomUUID()};
    busy=true;availability();message.textContent='Salvataggio in corso…';
    try {
      const response=await localFetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});
      if(!response.ok){
        if(response.status>=500)throw Error('Esito incerto: riprova il salvataggio originale prima di continuare.');
        if(![401,403].includes(response.status))pending=null;
        if([401,403].includes(response.status)){
          message.textContent='Sessione o permesso non disponibili. La bozza resta aperta.';
          const button=root.createElement('button');button.type='button';button.textContent='Ricollega sessione';
          button.onclick=async()=>{try{await reconnectLocalSession();message.textContent='Sessione ricollegata. Riprova il salvataggio originale.';}catch{message.textContent='Sessione non disponibile. La bozza resta aperta.';}};
          message.append(' ',button);return false;
        }
        throw Error(response.status===409?'La versione è cambiata. Le modifiche restano aperte per il confronto.':'Salvataggio rifiutato. Controlla valori, collegamenti e motivo.');
      }
      const receipt=await response.json();
      const current=await localFetch(url);
      if(!current.ok)throw Error('Salvataggio non ancora riconciliato. Riprova la stessa richiesta.');
      const value=await current.json();
      if(value.item_version_id!==receipt.item_version_id){pending=null;throw Error('Salvataggio registrato, ma esiste una versione successiva. Le tue modifiche restano aperte per il confronto.');}
      item=value;pending=null;dirty=false;root.getElementById('preparation-item-title').textContent=draft.edits.name;root.getElementById('preparation-item-number').textContent=String(value.version);root.getElementById('preparation-item-version').textContent=value.item_version_id;message.textContent=(item.source_key?'Versione salvata nella preparazione':'Versione privata salvata')+' · ricevuta '+receipt.receipt;return true;
    } catch(error) {message.textContent=error.message || 'Esito incerto. Riprova la stessa richiesta.';return false;}
    finally {busy=false;availability();}
  }
  form.addEventListener('submit',save);
  registerContextEditor({dirty:()=>dirty || Boolean(pending),save});
  const beforeUnload=event=>{if(dirty || pending || busy){event.preventDefault();event.returnValue='';}};
  globalThis.window?.addEventListener('beforeunload',beforeUnload);
  globalThis.window?.addEventListener('pagehide',()=>globalThis.window.removeEventListener('beforeunload',beforeUnload),{once:true});
  fields();return {save};
}
if(globalThis.document)bindPreparationItem();
