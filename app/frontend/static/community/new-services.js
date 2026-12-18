import {localFetch as fetch} from '../js/features/community/local-request.js';
/** Review candidate services before adding them to the working catalogue. */
export function setupNewServices({document,rows,agent,escape,waitForQueue}){
 const button=document.getElementById('open-new-services');
 const dialog=document.getElementById('new-services-dialog');
 let candidates=[],selected=null,saving=false;

 function header(title){
  return `<header><h2>${escape(title)}</h2><button type="button" data-new-close aria-label="Chiudi nuove schede">×</button></header>`;
 }

 function renderList(){
  selected=null;
  dialog.innerHTML=header('Nuova scheda')+
   (candidates.length?`<ul class="candidate-list">${candidates.map((item,index)=>`<li>
    <button type="button" data-candidate-index="${index}">${escape(item.draft.name)}</button>
    <small>${item.draft_record?'In bozza':'Da valutare'} · ${escape(item.draft.organization)}</small>
   </li>`).join('')}</ul>`:'<p>Nessuna proposta di nuova scheda.</p>');
 }

 function renderCandidate(item){
  selected=item;
  const draft=item.draft_record,fields=draft?.fields||item.draft;
  const sources=agent.state().evidence_sources||{};
  dialog.innerHTML=header(fields.name)+
   `<button type="button" data-new-back>← Tutte le nuove schede</button>
    <p class="candidate-status">${draft?'In bozza':'Da valutare'} · Nuova scheda</p>
    <p>${escape(fields.description)}</p>
    <dl class="candidate-fields"><div><dt>Ente proposto</dt><dd>${escape(fields.organization)}</dd></div>
    <div><dt>Sede</dt><dd>${escape(fields.address||'Da verificare')}</dd></div>
    <div><dt>Prestazione proposta</dt><dd>${escape(fields.concept_key.split(':').at(-1))}</dd></div></dl>
    <h3>Perché una nuova scheda</h3><p>${escape(item.why_new)}</p>
    <h3>Schede simili già controllate</h3><ul>${item.similar.map(match=>{
     const row=rows.find(entry=>entry.id===match.service_id);
     return `<li><button type="button" data-card="${escape(match.service_id)}">${escape(row?.name||match.service_id)}</button>
       <small>${escape(match.note)}</small></li>`;
    }).join('')}</ul>
    <h3>Fonti</h3>
    ${(draft?.evidence||item.evidence).map(proof=>{
     const source=sources[proof.source_id],url=source?.final_url||proof.url;
     return `<article class="candidate-evidence">
       ${url&&/^https?:\/\//i.test(url)?`<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(url)}</a>`:''}
       <blockquote>${escape(proof.quote)}</blockquote>
       ${source?`<button type="button" data-source-capture="${escape(proof.source_id)}">Apri copia acquisita · ${escape(source.acquired_at?.slice(0,10))}</button>`:''}
       <a href="/api/source-original?id=${encodeURIComponent(proof.source_id)}" download>Scarica originale</a>
      </article>`;
    }).join('')}
    <h3>Da verificare</h3><ul>${item.checks.map(check=>'<li>'+escape(check)+'</li>').join('')}</ul>
    <p class="candidate-message" role="status">${draft?'Bozza salvata · operatività da verificare.':''}</p>
    ${draft?'':`<button type="button" class="primary" data-new-accept>Accetta in bozza</button>`}`;
 }

 async function load(){
  dialog.innerHTML=header('Nuova scheda')+'<p role="status">Caricamento delle proposte…</p>';
  dialog.showModal();
  try{
   const response=await fetch('/api/queue/new-services');
   if(!response.ok)throw Error('queue');
   candidates=await response.json();
   if(dialog.open)renderList();
  }catch{
   if(dialog.open)dialog.innerHTML=header('Nuova scheda')+'<p role="alert">Coda non disponibile. Riapri Nuova scheda per riprovare.</p>';
  }
 }

 async function accept(){
  if(!selected||saving)return;
  const candidate=selected,control=dialog.querySelector('[data-new-accept]');
  saving=true;control.disabled=true;
  const message=dialog.querySelector('.candidate-message');
  message.textContent='Creazione della bozza…';
  try{
   const response=await fetch('/api/queue/new-service-draft',{
    method:'POST',headers:{'Content-Type':'application/json','X-EGI-Prototype':'moderation'},
    body:JSON.stringify({id:candidate.id})
   });
   if(!response.ok)throw Error('draft');
   candidate.draft_record=await response.json();
   if(dialog.open&&selected===candidate)renderCandidate(candidate);
  }catch{message.textContent='Bozza non confermata. Puoi riprovare senza creare duplicati.';}
  finally{saving=false;control.disabled=false;}
 }

 button.onclick=load;
 dialog.addEventListener('click',async event=>{
  const target=event.target;
  if(target.closest('[data-new-close],[data-card]')){dialog.close();return;}
  if(target.closest('[data-new-back]')){renderList();return;}
  const entry=target.closest('[data-candidate-index]');
  if(entry){
   const item=candidates[Number(entry.dataset.candidateIndex)];
   renderCandidate(item);
   try{await waitForQueue();if(dialog.open&&selected===item&&!saving)renderCandidate(item);}
   catch{/* Existing source links remain available if a saved draft carries the URL. */}
   return;
  }
  if(target.closest('[data-new-accept]'))await accept();
 });
}
