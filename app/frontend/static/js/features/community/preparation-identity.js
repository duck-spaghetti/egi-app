/** Explicit private identity decisions; never merge canonical records or copy a winner's values. */
import {localFetch} from './local-request.js';
import {registerContextEditor} from './context-links.js';

/** Bind a comparison to exact current work versions and preserve uncertain decision requests. */
export function bindPreparationIdentity(root=globalThis.document) {
  const form=root?.getElementById('preparation-identity');if(!form)return null;
  const pid=form.dataset.preparation,base='/api/community/preparazioni/'+pid;
  const message=root.getElementById('identity-message'),comparison=root.getElementById('identity-comparison');
  let busy=false,dirty=false,pending=null,generation=0,ready='';
  const controls=()=>{form.querySelector('fieldset').disabled=busy || Boolean(pending);form.querySelector('[type="submit"]').disabled=busy;root.getElementById('identity-discard').disabled=busy || Boolean(pending);};
  const option=name=>form.elements[name].selectedOptions[0];
  async function compare() {
    const revision=++generation;ready='';comparison.replaceChildren();
    const selected=['kept','retired'].map(name=>({name,id:form.elements[name].value,version:option(name).dataset.version}));
    for(const entry of selected){
      if(!entry.id)continue;
      try {
        const response=await localFetch(base+'/schede/'+entry.id+'?version='+entry.version);
        if(!response.ok)throw Error();const value=await response.json();if(revision!==generation)return;
        const article=root.createElement('article'),title=root.createElement('h3'),description=root.createElement('p'),link=root.createElement('a');
        title.textContent=(entry.name==='kept'?'Da conservare: ':'Da ritirare: ')+(value.draft.edits?.name || value.original.name);
        description.textContent=value.draft.edits?.address ?? value.original.place?.address ?? 'Sede non indicata';
        link.textContent='Consulta questa versione';link.target='_blank';link.rel='noopener';link.href='/community/preparazioni/'+pid+'?item='+entry.id+'&version='+entry.version;
        article.append(title,description,link);comparison.append(article);
      } catch {if(revision===generation)message.textContent='Confronto non disponibile. Riprova prima di confermare la decisione.';}
    }
    if(revision===generation && selected.every(entry=>entry.id) && comparison.children.length===2)ready=JSON.stringify(selected);
  }
  form.addEventListener('change',event=>{dirty=true;if(event.target.matches('select'))compare();});form.addEventListener('input',()=>{dirty=true;});
  async function confirm(event) {
    event?.preventDefault();if(busy)return false;
    if(!pending){
      if(!form.reportValidity())return false;
      if(form.elements.kept.value===form.elements.retired.value){message.textContent='Scegli due schede diverse.';return false;}
      const selected=['kept','retired'].map(name=>({name,id:form.elements[name].value,version:option(name).dataset.version}));
      if(ready!==JSON.stringify(selected)){message.textContent='Attendi il confronto delle versioni scelte prima di confermare.';return false;}
      if(!globalThis.confirm('Confermi il ritiro della scheda scelta dalla sola preparazione derivata? Le versioni e le origini restano conservate.'))return false;
      pending={kept:form.elements.kept.value,retired:form.elements.retired.value,
        kept_version:option('kept').dataset.version,retired_version:option('retired').dataset.version,
        reason:form.elements.reason.value,request_key:globalThis.crypto.randomUUID()};
    }
    busy=true;controls();
    try {
      const response=await localFetch(base+'/identita',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(pending)});
      if(!response.ok){
        if(response.status>=500 || [401,403].includes(response.status))throw Error('Esito non confermato o sessione non disponibile. Riprova la stessa decisione; le scelte restano aperte.');
        pending=null;throw Error(response.status===409?'Le versioni sono cambiate. Riesamina le schede; la scelta non è stata applicata.':'Decisione rifiutata. Controlla schede e motivo.');
      }
      const value=await response.json();dirty=false;pending=null;
      message.textContent='Decisione registrata. '+(value.canonical_identity_resolved?'Conflitto sullo stesso servizio risolto nella derivata.':'La decisione privata non risolve identità canoniche differenti.');
      const link=root.createElement('a');link.textContent='Ricarica la preparazione';link.href='/community/preparazioni/'+pid;message.append(' ',link);
      form.hidden=true;return true;
    } catch(error) {message.textContent=error.message || 'Esito incerto. Riprova la stessa decisione.';return false;}
    finally {busy=false;controls();}
  }
  form.addEventListener('submit',confirm);
  root.getElementById('identity-discard').addEventListener('click',()=>{if(busy || pending)return;form.reset();generation++;ready='';comparison.replaceChildren();dirty=false;message.textContent='Scelta non confermata scartata.';});
  registerContextEditor({dirty:()=>dirty || busy || Boolean(pending),save:()=>{message.textContent='Conferma esplicitamente la decisione oppure scarta la scelta prima di lasciare la pagina.';return false;}});
  const beforeUnload=event=>{if(dirty || busy || pending){event.preventDefault();event.returnValue='';}};
  globalThis.window?.addEventListener('beforeunload',beforeUnload);
  globalThis.window?.addEventListener('pagehide',()=>{generation++;globalThis.window.removeEventListener('beforeunload',beforeUnload);},{once:true});
  return {confirm};
}
if(globalThis.document)bindPreparationIdentity();
