import {localFetch as fetch} from '../js/features/community/local-request.js';
/** Exact-value source links, distinct from old citations and unaccepted interpretations. */
import {stable,labels,STRUCTURED,display,fieldSelector} from './structured-fields.js';
const basisNames={reported_fact:'Fatto riportato dalla fonte',interpretation:'Interpretazione dell’agente',editorial_synthesis:'Sintesi editoriale',approved_assumption:'Assunzione approvata'};
const subjects={service:'servizio',location:'sede',organization:'ente',delivery:'erogazione',prestation:'prestazione',contact:'contatto',unknown:'ambito da chiarire'};
export function semantic(value){
 if(Array.isArray(value))return value.map(semantic);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='evidence').map(([key,v])=>[key,semantic(v)]));
 return value;
}
export function assertionMatches(fields,assertion){
 try{
  if(!(assertion.field in fields))return false;
  let value=semantic(fields[assertion.field]);
  let expected=assertion.value,row=assertion.component.row;
  const referenced=(item,resolve)=>item&&typeof item==='object'&&item.contact_refs?.length?{...item,contact_refs:item.contact_refs.map(resolve)}:item;
  if(row?.contact_refs?.length){
   const context=assertion.reference_context;
   if(!context||row.contact_refs.some(ref=>!(ref in context)))return false;
   const source=ref=>context[ref];
   const current=ref=>{
    if(typeof ref!=='string'||!/^\/contacts\/(0|[1-9]\d*)$/.test(ref))throw Error('invalid_contact_reference');
    const contact=semantic(fields.contacts?.[Number(ref.split('/').pop())]);
    if(!contact||fields.contacts.filter(item=>stable(semantic(item))===stable(contact)).length!==1)throw Error('ambiguous_contact_reference');
    return contact;
   };
   row=referenced(row,source);value=value.flatMap(item=>{try{return [referenced(item,current)];}catch{return [];}});
   const path=assertion.component.path;
   if(path==='')expected=referenced(expected,source);
   else if(path==='/contact_refs')expected=expected.map(source);
   else if(path.startsWith('/contact_refs/'))expected=source(expected);
  }
  if(row!==null){if(!Array.isArray(value))return false;const rows=value.filter(v=>stable(v)===stable(row));if(rows.length!==1)return false;value=rows[0];}
  const path=assertion.component.path;if(path!==''&&!path.startsWith('/'))return false;
  for(const key of path?path.slice(1).split('/').map(k=>k.replace(/~1/g,'/').replace(/~0/g,'~')):[])value=value[key];
  return stable(value)===stable(expected);
 }catch{return false;}
}
export function describeAssertion(assertion){
 const field=assertion.field,value=assertion.component.row??assertion.value;
 if(STRUCTURED.includes(field)&&value&&typeof value==='object'&&!Array.isArray(value))return display(field,value);
 if(typeof value==='string')return value;
 if(Array.isArray(value))return value.length?value.map(v=>typeof v==='string'?v:STRUCTURED.includes(field)?display(field,v):JSON.stringify(v)).join('; '):'Nessuna voce';
 return JSON.stringify(value);
}
function sourceHost(url){
 try{return new URL(url).hostname.replace(/^www\./,'');}catch{return 'Fonte web';}
}
// Dated editions are identified by their retained content, independently of download time.
const datedEditions=new Map([
 ['f9122a8d7d1bd3d32300c7ad3c830ae6c292da83100f85f25a66ee1e7bf9446d','Carta dei servizi della mensa · aggiornata il 29/09/2023']
]);
export function sourceCurrency(source,proof,today=new Date().toISOString().slice(0,10)){
 const edition=datedEditions.get(source.sha256||proof.sha256);
 if(edition)return 'Fonte storica · '+edition+'. Serve una conferma recente per orari, accesso e disponibilità.';
 const {published_at,valid_from,valid_to,note}=source.publication||{};
 if(valid_to&&valid_to.slice(0,10)<today)return 'Fonte storica · validità dichiarata terminata il '+valid_to+'.';
 if(valid_from&&valid_from.slice(0,10)>today)return 'Validità futura dichiarata dal '+valid_from+'.';
 const date=published_at?'Pubblicazione dichiarata il '+published_at:'Pubblicazione non datata';
 return date+' · '+(valid_to?'validità dichiarata fino al '+valid_to:'attualità da verificare')+'. '+(note||'');
}
function proofHtml(proof,sources,escape){
 const source=sources[proof.source_id],web=Boolean(source),url=source?.final_url;
 return `<article class="assertion-proof"><strong>${web?'Nuova acquisizione web':'Originale conservato'}</strong>${web?`<p><a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(sourceHost(url))} · pagina attuale</a> · acquisita ${escape(source.acquired_at)}</p><p class="source-currency">${escape(sourceCurrency(source,proof))}</p><p class="small">La data di acquisizione riguarda la copia conservata.</p>`:`<p class="small">${escape(proof.source)}</p>`}<blockquote>${escape(proof.selected_quote??proof.text)}</blockquote>${web?`<button type="button" data-source-capture="${escape(proof.source_id)}">Consulta il testo acquisito</button> <a class="source-download" href="/api/source-original?id=${encodeURIComponent(proof.source_id)}" download>Scarica l’originale acquisito</a>${proof.pdf_pages?.length?`<p class="small">Pagina PDF: ${escape(proof.pdf_pages.join(', '))}. Il testo estratto conserva la pagina; il layout va esaminato nell’originale.</p>`:''}`:''}<details><summary>Riferimento e integrità</summary><p>${escape(proof.artifact)} · ${escape(proof.locator)}${proof.original_start!==undefined?` · caratteri ${proof.original_start}–${proof.original_end}`:''}</p><small>SHA256 originale ${escape(proof.sha256)}${proof.text_sha256?`<br>SHA256 testo derivato ${escape(proof.text_sha256)}`:''}</small>${web?`<p>Corpo della risposta conservato per questo URL; non è una copia dell’intero sito.</p><p>Data della pubblicazione: ${escape(source.publication?.published_at||'non indicata')} · validità: ${escape(source.publication?.valid_from||'non definita')} – ${escape(source.publication?.valid_to||'non definita')}</p><p>${escape(source.publication?.note||'')}</p><p class="small">Date di pubblicazione/validità riportate dall’agente; acquisizione e hash verificati dal ricevitore.</p>`:''}</details></article>`;
}
export function assertionHtml(assertion,sources,escape,status='Valore proposto · da esaminare'){
 const scope=assertion.scope;
 if(assertion.reference_context_status==='unavailable')status='Collegamento al recapito da verificare · asserzione storica';
 if(assertion.proof_scope_status==='withdrawn'||assertion.proof_integrity&&assertion.proof_integrity!=='verified')status='Prova non più valida per questo ambito o copia non verificata · asserzione storica da riesaminare';
 return `<article class="value-assertion"><p class="small">${escape(status)} · <strong>${escape(basisNames[assertion.basis]||assertion.basis)}</strong></p><p><strong>${escape(labels[assertion.field]||({organization:'Ente',identity:'Identità'})[assertion.field]||assertion.field)}</strong>: ${escape(describeAssertion(assertion))}</p><p class="small">Ambito: ${escape(subjects[scope.subject]||scope.subject)}${scope.channel?' · '+escape(scope.channel):''}${scope.valid_from||scope.valid_to?' · '+escape(scope.valid_from||'?')+' – '+escape(scope.valid_to||'?'):''}</p><p>${escape(assertion.explanation)}</p>${assertion.supports.map(p=>proofHtml(p,sources,escape)).join('')}${assertion.contrary.length?`<details class="contrary-proof"><summary>Prove contrarie (${assertion.contrary.length})</summary>${assertion.contrary.map(p=>proofHtml(p,sources,escape)).join('')}</details>`:''}${assertion.uncertainties.length?`<p><strong>Incertezza:</strong> ${escape(assertion.uncertainties.join(' · '))}</p>`:''}<details><summary>Traccia della proposta</summary><p>${escape(assertion.assertion_id)} · ${escape(assertion.proposal.id)}<br>Ricevuta ${escape(assertion.receipt)}</p><p>Regole: ${escape(assertion.rule_ids.join(', ')||'nessuna assunzione citata')}</p>${scope.subject_id?`<p>Soggetto: ${escape(scope.subject_id)}</p>`:''}${scope.place_id?`<p>Sede: ${escape(scope.place_id)}</p>`:''}${scope.prestation_id?`<p>Prestazione: ${escape(scope.prestation_id)}</p>`:''}</details></article>`;
}
/** Show each acquired quotation once, retaining assertion-level distinctions in the trace. */
export function componentProvenance(assertions,sources,escape){
 if(!assertions?.length)return '';
 const unique=items=>[...new Map(items.map(proof=>[JSON.stringify([proof.source_id,proof.registry_evidence_id,proof.locator,proof.selected_quote??proof.text]),proof])).values()];
 const basis=[...new Set(assertions.map(a=>basisNames[a.basis]||a.basis))];
 const literal=assertions.find(a=>a.component.path==='/value'&&typeof a.value==='string')?.value;
 const digits=literal?.replace(/\D/g,'');
 const supports=unique(assertions.flatMap(a=>a.supports));
 if(digits?.length>=6)supports.sort((a,b)=>Number(!(a.selected_quote??a.text??'').replace(/\D/g,'').includes(digits))-Number(!(b.selected_quote??b.text??'').replace(/\D/g,'').includes(digits)));
 const contrary=unique(assertions.flatMap(a=>a.contrary));
 const warnings=assertions.filter(a=>a.proof_scope_status==='withdrawn'||a.reference_context_status==='unavailable'||a.proof_integrity&&a.proof_integrity!=='verified');
 return `${warnings.length?'<p class="plan-blocked">Collegamento o ambito della prova da riesaminare; non attesta il valore attuale.</p>':''}<p class="small"><strong>${escape(basis.join(' · '))}</strong></p>${supports.map(proof=>proofHtml(proof,sources,escape)).join('')}${contrary.length?`<details class="contrary-proof"><summary>Prove contrarie (${contrary.length})</summary>${contrary.map(proof=>proofHtml(proof,sources,escape)).join('')}</details>`:''}<details class="component-assertion-trace"><summary>Interpretazione e traccia delle asserzioni (${assertions.length})</summary>${assertions.map(a=>`<article><p><strong>${escape(basisNames[a.basis]||a.basis)}</strong> · ${escape(describeAssertion(a))}</p><p>${escape(a.explanation)}</p>${a.uncertainties.length?`<p>Incertezza: ${escape(a.uncertainties.join(' · '))}</p>`:''}<small>${escape(a.assertion_id)} · ricevuta ${escape(a.receipt)} · ${escape(a.scope.subject)}</small></article>`).join('')}</details>`;
}
export function provenanceDetails(assertions,sources,escape,status){
 if(!assertions?.length)return '';
 return `<details class="assertion-provenance"><summary>Fonti dei valori proposti · ${assertions.length} ${assertions.length===1?'asserzione':'asserzioni'}</summary>${assertions.map(a=>assertionHtml(a,sources,escape,status)).join('')}</details>`;
}
export function draftLinks(draft,state){
 const links=[],seen=new Set(),decisions=draft.agentDecisions||{};
 for(const link of state.drafts?.[draft.serviceId]?.provenance_links||[]){
  seen.add(link.assertion.assertion_id);
  const decision=decisions[link.finding_id];
  if(link.active&&decision&&['accepted','amended'].includes(decision.action)&&decision.option_id===link.option_id&&assertionMatches(draft.edits,link.assertion)){links.push({...link,status:'Valore accolto nella bozza salvata'});seen.add(link.assertion.assertion_id);}
 }
 for(const assertion of (state.findings||[]).filter(f=>f.service_id===draft.serviceId).flatMap(f=>f.assertions||[]).concat(Object.values(state.assertions||{}))){
  const proposal=assertion.proposal,decision=decisions[proposal.id];
  if(assertion.service_id!==draft.serviceId||proposal.kind!=='finding'||seen.has(assertion.assertion_id)||!decision||!['accepted','amended'].includes(decision.action)||decision.option_id!==proposal.option_id||!assertionMatches(draft.edits,assertion))continue;
  const persisted=state.findings?.find(f=>f.finding_id===proposal.id)?.decision;
  const newDecision=stable(persisted)!==stable(decision);
  links.push({assertion,status:newDecision?'Accolta nella bozza · da salvare':'Provenienza ricevuta dopo la decisione · da riesaminare'});seen.add(assertion.assertion_id);
 }
 return links;
}
/** Summarize the retained web captures that support values visible on this card. */
export function webCitationIndex(fields,links,sources,findings=[]){
 const pages=new Map(),references=new Map();
 function add(sourceId,field){
  const source=sources[sourceId];
  if(!source)return;
  let url;
  try{url=new URL(source.final_url);}catch{return;}
  if(!['http:','https:'].includes(url.protocol))return;
  url.hash='';
  if(!pages.has(url.href))pages.set(url.href,{number:pages.size+1,fields:new Set(),copies:new Map()});
  const page=pages.get(url.href);
  if(field)page.fields.add(labels[field]||field);
  page.copies.set(sourceId,source.acquired_at);
  references.set(sourceId,page.number);
 }
 for(const finding of findings){
  for(const proof of finding.evidence||[])add(proof.source_id);
  for(const assertion of finding.assertions||[]){
   for(const proof of [...(assertion.supports||[]),...(assertion.contrary||[])])add(proof.source_id);
  }
 }
 for(const {assertion} of links){
  if(!citableWebAssertion(fields,assertion))continue;
  for(const proof of assertion.supports||[])add(proof.source_id,assertion.field);
 }
 return {pages,references};
}
function citableWebAssertion(fields,assertion){
 return assertion.proof_scope_status!=='withdrawn'&&assertion.reference_context_status!=='unavailable'&&
  (!assertion.proof_integrity||assertion.proof_integrity==='verified')&&assertionMatches(fields,assertion);
}
function shortFreshness(source,today){
 const edition=datedEditions.get(source.sha256);
 if(edition)return 'Fonte storica · '+edition;
 const {published_at,valid_from,valid_to}=source.publication||{};
 const date=value=>value.slice(0,10);
 const labels=[];
 if(published_at)labels.push('Pubblicata il '+date(published_at));
 if(valid_from)labels.push('Valida dal '+date(valid_from));
 if(valid_to)labels.push((date(valid_to)<today?'Validità scaduta il ':'Valida fino al ')+date(valid_to));
 return labels.join(' · ');
}
export function cardWebSources(fields,links,sources,escape,findings=[],index=webCitationIndex(fields,links,sources,findings)){
 const {pages}=index;
 if(!pages.size)return '';
 const today=new Date().toISOString().slice(0,10);
 return '<div class="card-web-sources"><h4>Risorse web della revisione</h4><ul>'+
  [...pages].map(([url,page])=>{
   const freshness=[...new Set([...page.copies.keys()].map(id=>shortFreshness(sources[id],today)).filter(Boolean))];
   const status=page.fields.size?'Collegata ai valori mostrati · '+[...page.fields].join(' · '):'Consultata dal revisore';
   const copies=[...page.copies].map(([id,date])=>`<button type="button" data-source-capture="${escape(id)}">Copia acquisita${date?' · '+escape(date.slice(0,10)):''}</button>`).join(' ');
   return `<li><span class="web-source-number">[Web ${page.number}]</span> <a class="source-url" href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(url)}</a>
    <small>${escape(freshness.join(' / ')||'Pubblicazione e validità non indicate')}</small>
    <details class="web-source-details"><summary>${page.copies.size===1?'Copia e dettagli':'Copie e dettagli'}</summary><small>${escape(status)}</small>${copies}</details></li>`;
  }).join('')+'</ul></div>';
}
export function decorateValueProvenance(root,fields,links,sources,escape,index){
 root.querySelectorAll('[data-value-provenance],.web-value-reference').forEach(n=>n.remove());
 const groups=new Map();
 for(const link of links){
  const assertion=link.assertion;if(!assertionMatches(fields,assertion))continue;
  const key=assertion.field+'|'+stable(assertion.component.row),group=groups.get(key)||[];group.push(link);groups.set(key,group);
 }
 for(const group of groups.values()){
  const assertion=group[0].assertion;
  const host=root.querySelector(fieldSelector(assertion.field,assertion.component.row))||root.querySelector('#sec-info')||root;
  const node=document.createElement('details');node.className='value-provenance';node.dataset.valueProvenance=assertion.assertion_id;
  const caption=describeAssertion(assertion);node.innerHTML=`<summary>Fonti del valore · ${escape(labels[assertion.field]||assertion.field)} · ${escape(caption.length>100?caption.slice(0,100)+'…':caption)}${group.length>1?' · '+group.length+' asserzioni':''}</summary>${group.map(link=>assertionHtml(link.assertion,sources,escape,link.status)).join('')}`;
  if(['name','address'].includes(assertion.field))host.after(node);else host.append(node);
  if(index)addWebValueReference(root,host,node,fields,group,caption,index.references);
 }
}
function addWebValueReference(root,host,details,fields,group,caption,references){
 const numbers=new Set();
 for(const {assertion} of group){
  if(!citableWebAssertion(fields,assertion))continue;
  for(const proof of assertion.supports||[]){
   const number=references.get(proof.source_id);
   if(number)numbers.add(number);
  }
 }
 if(!numbers.size)return;
 const markers=[...numbers].sort((a,b)=>a-b).map(n=>'[Web '+n+']').join(' ');
 const {field,component}=group[0].assertion;
 let target=null;
 if(field==='description'){
  target=root.querySelector('.current-field-value > p')||root.querySelector('#suggestion-items > p');
  if(!target&&fields.description)target=[...root.querySelectorAll('p.source-hours-text')].find(
   paragraph=>paragraph.textContent.trim()===fields.description.trim()
  );
 }
 if(field==='contacts'&&component.row){
  const key=row=>JSON.stringify([row.channel,row.value]);
  const keys=[...new Set((fields.contacts||[]).map(key))];
  const rows=root.querySelectorAll('#sec-contatti .r2-contact-row');
  target=[...rows].find(row=>row.dataset.contactKey===key(component.row));
  if(!target&&rows.length===keys.length&&!rows[0]?.dataset.contactKey)target=rows[keys.indexOf(key(component.row))];
 }
 if(['name','address'].includes(field))target=host;
 const button=document.createElement('button');
 button.type='button';
 button.className='r2-evidence web-value-reference';
 button.textContent=markers;
 button.setAttribute('aria-label','Apri le fonti web del valore · '+caption);
 button.addEventListener('click',()=>{
  details.open=true;
  const summary=details.querySelector('summary');
  summary.focus({preventScroll:true});
  summary.scrollIntoView({block:'nearest'});
 });
 if(target)target.append(' ',button);
 else details.querySelector('summary').append(' ',markers);
}
export function provenanceHistory(entry,sources,escape){
 const links=entry?.provenance_links||[],changes=(entry?.history||[]).filter(e=>e.changes&&Object.keys(e.changes).length);
 if(!links.length&&!changes.length)return '';
 return `<details class="provenance-history"><summary>Valori e fonti conservati</summary>${changes.slice().reverse().map(e=>`<details><summary>${escape(e.time)} · valori modificati</summary>${Object.entries(e.changes).map(([field,change])=>`<p><strong>${escape(labels[field]||field)}</strong></p><pre>Prima: ${escape(JSON.stringify(semantic(change.before),null,2))}\nDopo: ${escape(JSON.stringify(semantic(change.after),null,2))}</pre>`).join('')}</details>`).join('')}${links.map(link=>assertionHtml(link.assertion,sources,escape,link.integrity==='unavailable_or_changed'?'Copia della prova non disponibile o modificata · richiede verifica':link.active?'Valore accolto · ancora corrispondente':'Valore storico · non attesta il valore attuale')).join('')}</details>`;
}
export function bindSourceControls(root,getSources,escape){
 let dialog=null;
 root.addEventListener('click',async event=>{
  const button=event.target.closest('[data-source-capture]');if(!button)return;
  const id=button.dataset.sourceCapture,source=getSources()[id];if(!source)return;
  dialog?.remove();dialog=document.createElement('dialog');dialog.className='provenance-dialog';dialog.setAttribute('aria-label','Testo della fonte acquisita');
  const shown=dialog;dialog.innerHTML=`<header><h2>Fonte acquisita</h2><button type="button" aria-label="Chiudi fonte acquisita">×</button></header><p>Caricamento della copia conservata…</p>`;document.body.append(dialog);dialog.querySelector('button').onclick=()=>dialog.close();dialog.showModal();
  const page=async start=>{
   const end=Math.min(start+20000,source.text_length);
   try{const response=await fetch('/api/source?id='+encodeURIComponent(id)+'&start='+start+'&end='+end),result=await response.json();if(!response.ok)throw Error('capture_unavailable');if(shown!==dialog)return;
    dialog.innerHTML=`<header><h2>Testo della fonte acquisita</h2><button type="button" aria-label="Chiudi fonte acquisita">×</button></header><p>${escape(source.final_url)}<br>Acquisizione: ${escape(source.acquired_at)}</p><p class="small">Testo derivato dalla risposta originale conservata. Caratteri ${start}–${end} di ${source.text_length}.</p><pre>${escape(result.text)}</pre><footer>${start?'<button type="button" data-capture-prev>Precedenti</button>':''}${end<source.text_length?'<button type="button" data-capture-next>Successivi</button>':''}</footer>`;
    dialog.querySelector('[aria-label="Chiudi fonte acquisita"]').onclick=()=>dialog.close();dialog.querySelector('[data-capture-prev]')?.addEventListener('click',()=>page(Math.max(0,start-20000)));dialog.querySelector('[data-capture-next]')?.addEventListener('click',()=>page(end));
   }catch{if(shown===dialog)dialog.querySelector('p').textContent='Copia non disponibile o integrità cambiata. La citazione e la decisione restano conservate; occorre una verifica.';}
  };await page(0);
 });
}
