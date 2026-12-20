/** Explicit frozen union of existing authorized work, with durable server receipts. */
import {localFetch} from './local-request.js';
import {registerContextEditor} from './context-links.js';

/** Bind only the library union form; this does not own the catalogue selector or navigation. */
export function bindPreparationUnion(root=globalThis.document,location=globalThis.location) {
  const form=root?.getElementById('preparation-union');
  if(!form)return null;
  const preview=root.getElementById('union-preview'),message=root.getElementById('union-message');
  const fieldset=form.querySelector('fieldset'),more=root.getElementById('union-more');
  const initialOffset=Number(form.dataset.offset),initialLimit=Number(form.dataset.limit);
  let next=initialOffset===0?initialLimit:0,total=Number(form.dataset.total);
  let pending=null,confirmation=null,attempt=null,busy=false,dirty=false,disposed=false;
  const labels=new Map([...form.querySelectorAll('[name="parent"]')].map(node=>[node.value,node.dataset.title]));
  const base='/api/community/preparazioni/unioni';
  const text=(tag,value,parent=preview)=>{const node=root.createElement(tag);node.textContent=value;parent.append(node);return node;};
  const failure=response=>Object.assign(Error(response.status===409?'Le versioni o i permessi sono cambiati. Abbandona il tentativo e prepara una nuova anteprima.':
    response.status===422?'Le preparazioni non risultano compatibili o i dati sono incompleti. Controlla la selezione.':
    [401,403].includes(response.status)?'Sessione o permesso non disponibili. Il tentativo resta aperto.':
    'Esito non confermato. Riprova la stessa operazione prima di lasciare la pagina.'),{status:response.status});
  async function request(url,body) {
    const response=await localFetch(url,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    if(!response.ok)throw failure(response);
    return response.json();
  }
  function controls() {fieldset.disabled=busy;form.querySelectorAll('input').forEach(input=>input.disabled=Boolean(pending || attempt));form.querySelector('[type="submit"]').disabled=busy || Boolean(attempt);root.getElementById('union-cancel').disabled=busy;more.disabled=busy || Boolean(pending || attempt) || next>=total;}
  async function loadMore() {
    if(busy || pending || attempt || next>=total)return;
    busy=true;controls();
    try {
      const page=await request('/api/community/preparazioni?offset='+next+'&limit=50');
      if(disposed)return;
      total=page.total;next+=50;
      if(next===initialOffset)next+=initialLimit;
      for(const entry of page.items){
        if(entry.state!=='working' || !entry.capabilities.merge.available || labels.has(entry.preparation_id))continue;
        labels.set(entry.preparation_id,entry.title);
        const label=root.createElement('label'),input=root.createElement('input');
        input.type='checkbox';input.name='parent';input.value=entry.preparation_id;input.dataset.revision=String(entry.metadata_revision);input.dataset.title=entry.title;
        label.append(input,' Includi '+entry.title);root.getElementById('union-more-parents').append(label);
      }
      message.textContent='Elenco dei lavori aggiornato. Le selezioni precedenti sono conservate.';
    } catch(error) {message.textContent=error.message || 'Elenco non disponibile. Le selezioni precedenti sono conservate.';}
    finally {busy=false;controls();}
  }
  more.addEventListener('click',loadMore);
  async function read(id,offset=0) {
    const group=form.closest?.('details');if(group)group.open=true;
    const value=await request(base+'/'+encodeURIComponent(id)+'?offset='+offset);
    if(disposed)return;
    attempt=value;dirty=false;preview.hidden=false;preview.replaceChildren();
    text('h2','Anteprima della preparazione derivata');
    text('p',value.total+' schede conservate nelle versioni scelte. '+value.canonical_conflict_groups+' gruppi condividono un servizio canonico e richiedono una decisione esplicita.');
    const parents=text('ul','');
    for(const parent of value.parents)text('li',(labels.get(parent.preparation_id)||'Preparazione di origine')+' · revisione '+parent.expected_metadata_revision,parents);
    const origins=text('ul','');
    for(const row of value.items){
      const entry=text('li','',origins),link=text('a',(labels.get(row.parent_preparation_id)||'Preparazione di origine')+' · scheda nella versione scelta',entry);
      link.href='/community/preparazioni/'+row.parent_preparation_id+'?item='+row.parent_item_id+'&version='+row.parent_version_id;
    }
    for(const [label,next] of [['Origini precedenti',offset-50],['Origini successive',offset+50]]){
      if(next<0 || next>=value.total)continue;
      const button=text('button',label);button.type='button';button.addEventListener('click',()=>read(id,next).catch(error=>{message.textContent=error.message;}));
    }
    text('p','I genitori restano invariati. Ogni scheda di C avrà una propria versione e conserverà il riferimento all’origine.');
    if(value.state==='committed') {
      const link=text('a','Apri la preparazione derivata');link.href='/community/preparazioni/'+value.preparation_id;
      message.textContent='Creazione confermata. La preparazione è disponibile.';
    } else {
      const button=text('button','Conferma creazione della derivata');button.type='button';button.addEventListener('click',confirm);
    }
    controls();
  }
  async function confirm() {
    if(busy || !attempt || attempt.state==='committed')return;
    confirmation ||= {digest:attempt.digest,request_key:globalThis.crypto.randomUUID()};
    busy=true;controls();preview.querySelectorAll('button').forEach(button=>button.disabled=true);
    message.textContent='Conferma in corso. Attendi la ricevuta prima di lasciare la pagina.';
    try {
      await request(base+'/'+attempt.attempt_id+'/conferma',confirmation);
      await read(attempt.attempt_id);
    } catch(error) {message.textContent=error.message || 'Esito non confermato. Riprova la conferma originale.';}
    finally {busy=false;controls();preview.querySelectorAll('button').forEach(button=>button.disabled=false);}
  }
  async function prepare(event) {
    event?.preventDefault();if(busy || attempt)return;
    if(!pending) {
      const parents=[...form.querySelectorAll('[name="parent"]:checked')].map(node=>({preparation_id:node.value,expected_metadata_revision:Number(node.dataset.revision)}));
      const title=form.elements.title.value.trim();
      if(parents.length<2 || !title){message.textContent='Scegli almeno due preparazioni di lavoro e un nome per la derivata.';return;}
      pending={parents,title,request_key:globalThis.crypto.randomUUID()};
    }
    busy=true;controls();message.textContent='Preparazione dell’anteprima. Nessuna derivata è ancora stata creata.';
    try {
      const result=await request(base+'/anteprima',pending);
      // A reload can now recover the durable attempt without creating another C.
      const target=new URL(location.href);target.searchParams.set('unione',result.attempt_id);
      globalThis.history.replaceState(null,'',target.href);
      await read(result.attempt_id);
    } catch(error) {message.textContent=error.message || 'Esito non confermato. Riprova la stessa anteprima.';}
    finally {busy=false;controls();}
  }
  function cancel() {
    if(busy)return;
    if((dirty || pending || attempt) && !globalThis.confirm('Abbandonare questa unione? Le versioni e le eventuali ricevute già conservate restano nello storico.'))return;
    pending=null;confirmation=null;attempt=null;dirty=false;preview.replaceChildren();preview.hidden=true;message.textContent='';
    const target=new URL(location.href);target.searchParams.delete('unione');globalThis.history.replaceState(null,'',target.href);controls();
  }
  const beforeUnload=event=>{if(busy || dirty || pending && !attempt){event.preventDefault();event.returnValue='';}};
  const leaving=()=>{message.textContent='Completa il tentativo oppure scegli Abbandona unione prima di lasciare la pagina.';return false;};
  registerContextEditor({dirty:()=>busy || dirty || Boolean(pending && !attempt),save:leaving});
  // The list page has no current preparation, so it needs its own intention guard.
  const click=event=>{
    const link=event.target.closest?.('a[href]');
    if(!link || link.target==='_blank' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)return;
    if(busy || dirty || pending && !attempt){event.preventDefault();leaving();}
  };
  form.addEventListener('input',()=>{dirty=true;});form.addEventListener('submit',prepare);
  root.getElementById('union-cancel').addEventListener('click',cancel);root.addEventListener('click',click);
  globalThis.window?.addEventListener('beforeunload',beforeUnload);
  globalThis.window?.addEventListener('pagehide',()=>{disposed=true;root.removeEventListener('click',click);globalThis.window.removeEventListener('beforeunload',beforeUnload);},{once:true});
  controls();
  const resume=new URL(location.href).searchParams.get('unione');
  if(resume){busy=true;controls();read(resume).catch(error=>{message.textContent=error.message || 'Tentativo non disponibile.';}).finally(()=>{busy=false;controls();});}
  return {prepare,confirm,read,cancel};
}
if(globalThis.document)bindPreparationUnion();
