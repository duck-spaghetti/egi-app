import {escapeHtml} from '../../format.js';

/** Read-only attributed EGI views. Formatting consumes existing typed/display values, never source HTML or mappings. */
export const elementKindLabel=kind=>({organization:'Organizzazione',location:'Sede',service:'Offerta',context:'Contesto',unclassified:'Elemento da classificare'}[kind]||kind);
const present=f=>f.occurrence.state==='present'&&f.effective!==false;
const unique=values=>[...new Set(values.filter(Boolean))];
const counted=(n,singular,plural)=>`${n} ${n===1?singular:plural}`;
const hasContent=value=>Array.isArray(value)?value.some(hasContent):value&&typeof value==='object'?Object.values(value).some(hasContent):value!==null&&value!==undefined&&value!=='';
const deliveryLabels={in_person:'In presenza',online:'Online',telephone:'Per telefono',itinerant:'Itinerante'};
const factDisplay=fact=>fact.field==='delivery_mode'?(deliveryLabels[fact.occurrence.value]||fact.display):fact.display;
const chip=(label,kind='')=>`<span class="service-chip ${kind}">${escapeHtml(label)}</span>`;
const warning=member=>member.facts.some(f=>f.mapping_state==='current_mapping_in_review')?'<p class="preview-review-warning">Alcune corrispondenze attuali sono in revisione: non sono usate nei filtri affidabili. Tutti i risultati originali sono nei dettagli.</p>':'';

/** A summary may combine visible duplicates only; original occurrences/context/evidence remain independently available. */
function grouped(facts){
 const groups=new Map();for(const fact of facts.filter(present)){
  const display=factDisplay(fact),key=JSON.stringify([fact.field,display]);if(!groups.has(key))groups.set(key,{display,facts:[]});groups.get(key).facts.push(fact);
 }return [...groups.values()];
}

function scopeDetail(fact){
 const names=(fact.scope_details||[]).map(c=>c.label);
 return `<li><strong>${escapeHtml(fact.scope_label)}</strong>${names.length?` — ${names.map(escapeHtml).join(' / ')}`:''}<small>Osservazione ${escapeHtml(fact.occurrence_id)} · ${fact.occurrence.origin==='source'?'Fonte':'Interpretazione'}${fact.occurrence.language?' · lingua '+escapeHtml(fact.occurrence.language):''}</small>${fact.occurrence.evidence?.length?`<small>${fact.occurrence.evidence.length} citazioni conservate: ${fact.occurrence.evidence.map(e=>escapeHtml(e.record_id)).join(' · ')}</small>`:''}${fact.occurrence.value?.text?`<p class="source-hours-text">${escapeHtml(fact.occurrence.value.text)}</p>`:''}</li>`;
}

function factGroups(facts){
 return grouped(facts).map(group=>`<article class="preview-fact"><p class="source-hours-text">${escapeHtml(group.display)}</p><small>${group.facts.length>1?`${group.facts.length} osservazioni con la stessa sintesi · ambiti da confrontare`:escapeHtml(group.facts[0].scope_label)}</small><details class="preview-observations"><summary>Testi e ambiti: ${counted(group.facts.length,'osservazione','osservazioni')}</summary><ul>${group.facts.map(scopeDetail).join('')}</ul><p>Valori strutturati integrali, note ed evidenze nei dettagli della fonte.</p></details></article>`).join('');
}

/** Display approval only for the exact existing member set; source values remain independently unverified. */
function editorialApproval(raw){
 const group=raw.source_values?.group,approval=group?.editorial_approval,keys=raw.source_locator||[];
 if(group?.operator_approved!==true||approval?.status!=='human_approved'||approval.row_id!==raw.id||!approval.authority?.quote||!approval.authority.date||!approval.authority.source_chat)return null;
 const members=new Set(approval.member_keys);return members.size===keys.length&&new Set(keys).size===members.size&&keys.every(key=>members.has(key))&&(raw.preview_members||[]).length===keys.length&&new Set(raw.preview_members.map(member=>member.entry_key)).size===members.size&&raw.preview_members.every(member=>members.has(member.entry_key))?approval:null;
}
function approvalNotice(raw){
 const approval=editorialApproval(raw);return approval?`<aside class="source-note preview-editorial-approval"><strong>Unificazione editoriale approvata</strong><p>${counted(approval.member_keys.length,'osservazione originale conservata','osservazioni originali conservate')} · ${escapeHtml(approval.authority.date)} · ${escapeHtml(approval.authority.source_chat)}</p><p>È approvato il raggruppamento delle schede. Fatti, coordinate e ambiti degli orari restano da verificare.</p><details><summary>Decisione umana e riferimenti</summary><p>${escapeHtml(approval.authority.quote)}</p><small>${escapeHtml(approval.authority.approval_ref?.sha256||'')}</small></details></aside>`:'';
}

/** Main source panels contain source prose and scoped practical facts, not a flattened technical dump. */
export function renderSourceInformation(raw,{unitMode=false}={}){
 const members=raw.preview_members||[];
 return `<section class="detail-section service-section" id="${unitMode?'sec-unit-facts':'sec-info'}"><h3>${unitMode?'Dati degli elementi della fonte':'Informazioni dalle fonti'}</h3>${approvalNotice(raw)}<p class="source-note">${unitMode?counted(members.length,'elemento della fonte','elementi della fonte'):counted(members.length,'scheda fonte','schede fonte')} · proposta locale non verificata. Ogni valore mantiene il proprio ambito.</p>${renderAddressAlternatives([{raw}])}<div class="preview-source-grid">${members.map(member=>{
  const prose=member.facts.filter(f=>['description','text'].includes(f.field)&&f.presentation!=='record_evidence');
  const practical=member.facts.filter(f=>['condition','cost','delivery_mode','language','operational_status'].includes(f.field)&&hasContent(f.occurrence.value));
  const native=member.facts.filter(f=>f.field==='native_category');
  const contextFacts=member.contexts.filter(c=>c.bound_claim_ids?.length||c.facts.some(f=>present(f)&&['description','text','condition','cost','classification'].includes(f.field)));
  return `<article class="preview-source-card" data-preview-member="${escapeHtml(member.entry_key)}"><header><small>${escapeHtml(member.source)}${unitMode?' · '+escapeHtml(elementKindLabel(member.kind)):''}</small><h4>${escapeHtml(member.title)}</h4></header>
   <div class="service-chips">${member.owner_needs.map(t=>chip(t.label)).join('')}${member.owner_offers.map(t=>chip(t.label,'preview-offering')).join('')}</div>${warning(member)}${member.owner_audiences.length?`<h5>Per chi</h5><div class="service-chips">${member.owner_audiences.map(t=>chip(t.label)).join('')}</div>`:''}${member.owner_access.length?`<h5>Accesso</h5><div class="service-chips">${member.owner_access.map(t=>chip(t.label)).join('')}</div>`:''}
   ${unitMode?factGroups(member.facts.filter(f=>f.field==='address')):''}${member.facts.some(f=>f.preference)?'<p class="source-note">Rappresentazione preferita dal produttore; le alternative e il metodo restano integrali nei dettagli. La preferenza non verifica la sede né risolve il suo ambito.</p>':''}${factGroups(prose)}${practical.length?`<h5>Accesso e indicazioni</h5>${factGroups(practical)}`:''}
   ${native.length?`<details><summary>Categorie della fonte e profili interpretati</summary>${grouped(native).map(g=>`<p>${escapeHtml(g.display)} · ${unique(g.facts.map(f=>f.occurrence.origin==='source'?'Fonte':'Profilo interpretato')).join(' / ')}</p>`).join('')}</details>`:''}
   ${contextFacts.length?`<details class="preview-contexts"><summary>${counted(contextFacts.length,'contesto o attività della fonte','contesti e attività della fonte')}</summary>${contextFacts.map(c=>`<section><h5>${escapeHtml(c.title)}</h5>${factGroups(c.facts.filter(f=>['description','text','condition','cost'].includes(f.field)&&f.presentation!=='record_evidence'))}${renderContextTaxonomy(c,member)}</section>`).join('')}</details>`:''}
   ${member.source_url?`<a href="${escapeHtml(member.source_url)}" target="_blank" rel="noopener noreferrer">Apri scheda e originali in Community</a>`:'<p class="source-note">Versione consultabile qui. Nessun aggiornamento automatico della bozza Community precedente.</p>'}
   <details data-source-advanced="${escapeHtml(member.entry_key)}"><summary>Tutti i valori strutturati, ambiti, note e citazioni (${counted(member.facts.length,'occorrenza','occorrenze')})</summary><pre class="source-evidence"></pre></details>
   ${member.other_languages.length?`<p class="source-note">${member.other_languages.length} altre occorrenze tradotte: originali integrali e lingue disponibili in Community.</p>`:''}
  </article>`;
 }).join('')}</div>${renderComparisonLinks(raw)}</section>`;
}

/** Context targets are shown as scoped claims, never promoted to general service properties. */
function renderContextTaxonomy(context,member){
 const facts=[...context.facts,...member.facts.filter(f=>context.bound_claim_ids?.includes(f.occurrence_id))];
 const labels=unique(facts.filter(f=>f.field==='classification'&&present(f)).flatMap(f=>(f.target_labels||[]).map(t=>`${t.label}${f.occurrence.value.status!=='mapped'?' · proposta/non assegnato':f.mapping_state==='current_mapping_in_review'?' · in revisione':''}`)));
 return labels.length?`<p class="source-note">Classificazioni proprie del contesto: ${labels.map(escapeHtml).join(' · ')}</p>`:'';
}

/** Equal hour summaries retain every independent course/intake/owner observation. */
export function renderSourceHours(raw){
 const members=raw.preview_members||[],approval=editorialApproval(raw);
 const sourcePanels=members.map(member=>{
  const facts=[...member.facts.filter(f=>f.field==='schedule'),...member.contexts.flatMap(c=>c.facts.filter(f=>f.field==='schedule'))];
  return `<section><h4>${escapeHtml(member.source)} · ${escapeHtml(member.title)}</h4>${facts.some(present)?factGroups(facts):'<p>Orari non indicati in questa scheda.</p>'}</section>`;
 }).join('');
 const facts=members.flatMap(member=>member.facts.filter(f=>f.field==='schedule'&&present(f)));
 // A visual union is eligible only for owner observations with an explicitly unresolved timetable purpose.
 const summary=approval&&facts.length&&facts.every(f=>f.occurrence.value.scope==='unknown'&&(!f.occurrence.applies_to||f.occurrence.applies_to.state==='owner'));
 const sorted=summary?facts.slice().sort((a,b)=>(a.occurrence.value.intervals?.[0]?.weekday??8)-(b.occurrence.value.intervals?.[0]?.weekday??8)):[];
 return `<section class="detail-section service-section" id="sec-orari"><h3>Orari e periodi delle fonti</h3><p class="source-note">Ogni orario conserva il proprio ambito. Nessuna apertura attuale dedotta.</p>${summary?`<div class="preview-editorial-hours"><h4>Fasce riportate nelle osservazioni riunite</h4><p>Riepilogo di ${counted(facts.length,'occorrenza originale','occorrenze originali')}. Scopo dell’orario da chiarire: queste fasce non attestano un’apertura operativa verificata.</p>${factGroups(sorted)}</div><details><summary>Orari nelle ${counted(members.length,'osservazione originale','osservazioni originali')}</summary>${sourcePanels}</details>`:sourcePanels}</section>`;
}

/** Existing Community comparison is the only editing/merge seam; this native view remains read-only. */
export function comparisonUrl(left,right,sourceUrl){
 const url=new URL(sourceUrl);url.searchParams.delete('inspect');url.searchParams.set('compare_left',left);url.searchParams.set('compare_right',right);return url.href;
}
export function renderComparisonLinks(raw){
 const pairs=raw.preview_compare_pairs||[],url=raw.preview_members?.[0]?.source_url;if(!pairs.length||!url)return '';
 return `<details class="preview-comparisons"><summary>Confronta le ${raw.preview_members.length} schede fonte e proponi una risoluzione</summary><ul>${pairs.map(pair=>`<li><a href="${escapeHtml(comparisonUrl(pair.left,pair.right,url))}" target="_blank" rel="noopener noreferrer">${escapeHtml(pair.label)}</a></li>`).join('')}</ul><p>Apri due schede complete in Community; nessuna fonte viene eliminata e nessuna decisione viene salvata automaticamente.</p></details>`;
}

/** Materialize complete member JSON only when the operator opens the advanced inspection. */
export function bindSourceInspection(root,raw){
 for(const panel of root.querySelectorAll('[data-source-advanced]')){
  const member=raw.preview_members?.find(m=>m.entry_key===panel.dataset.sourceAdvanced);if(!member)continue;
  panel.addEventListener('toggle',()=>{if(panel.open&&!panel.dataset.loaded){panel.querySelector('pre').textContent=JSON.stringify(member,null,2);panel.dataset.loaded='1';}});
 }
}


/** Observed coordinates are alternatives, never a new selected/verified service geometry. */
export function renderAddressAlternatives(items){
 const groupKeys=new Set(items.map(item=>item.preview_address_group_key).filter(Boolean)),group=groupKeys.size===1?[...groupKeys][0]:null,places=items.flatMap(p=>(p.raw?.preview_places||[]).filter(a=>!group||a.address_key===group));
 if(!places.length)return '';
 const positions=new Map(),groups=new Set();for(const place of places){groups.add(place.address_key);const key=JSON.stringify([place.latitude,place.longitude]);if(!positions.has(key))positions.set(key,{...place,sources:new Set()});for(const origin of place.coordinate_origins||[])positions.get(key).sources.add(origin.source);}
 const incomplete=places.some(p=>!p.complete_address);
 return `<details class="preview-address-alternatives"><summary>${counted(groups.size,'gruppo di indirizzo','gruppi di indirizzo')}${incomplete?' incompleto da verificare':''} · ${counted(positions.size,'posizione osservata','posizioni osservate')}</summary><p>Nessuna posizione è preferita o verificata. Le etichette sono disposte per leggibilità; coordinate e ambiti delle fonti restano distinti.${incomplete?' Coincidenza testuale o geografica non dimostra lo stesso luogo.':''}</p><ul>${[...positions.values()].map(point=>`<li>${escapeHtml(point.address)} · ${point.latitude}, ${point.longitude}<small>${[...point.sources].map(escapeHtml).join(' · ')}</small></li>`).join('')}</ul></details>`;
}

/** Manual source comparison also covers distinct cards and pairs inside the same source. */
export function renderAddressComparison(items){
 if(items.some(item=>item.raw?.preview_unit))return '';
 const members=[...new Map(items.flatMap(item=>(item.raw?.preview_members||[]).map(member=>[member.entry_key,{...member,offer_labels:(item.raw.offers||[]).map(o=>o.label)}]))).values()];
 if(members.length<2)return '';
 const options=members.map(member=>`<option value="${escapeHtml(member.entry_key)}">${escapeHtml(member.source+' · '+member.title+(member.offer_labels.length?' · '+member.offer_labels.join(' / '):''))}</option>`).join('');
 return `<details class="preview-address-comparison"><summary>Confronta due schede fonte a questo indirizzo</summary><p>La stessa sede può ospitare servizi differenti. Scegli le schede da ispezionare; nessuna decisione viene salvata automaticamente.</p><label>Prima scheda<select data-preview-compare-left>${options}</select></label><label>Seconda scheda<select data-preview-compare-right>${options}</select></label><button type="button" data-preview-compare-open>Apri il confronto in Community</button></details>`;
}

export function bindAddressComparison(root,items){
 const box=root.querySelector('.preview-address-comparison');if(!box)return;
 const left=box.querySelector('[data-preview-compare-left]'),right=box.querySelector('[data-preview-compare-right]'),button=box.querySelector('[data-preview-compare-open]');
 right.selectedIndex=1;const update=()=>{button.disabled=left.value===right.value;};left.onchange=right.onchange=update;update();
 button.onclick=()=>{if(button.disabled)return;const member=items.flatMap(item=>item.raw?.preview_members||[]).find(m=>m.entry_key===left.value);if(member)window.open(comparisonUrl(left.value,right.value,member.source_url),'_blank','noopener,noreferrer');};
}


/** Equal contact literals share a visible row, retaining every original owner/scope/evidence observation. */
export function renderSourceContacts(raw,renderContact){
 return `<section class="detail-section service-section" id="sec-contatti"><h3>Contatti delle fonti</h3>${(raw.preview_members||[]).map(member=>{
  const facts=[...member.facts,...member.contexts.flatMap(c=>c.facts)].filter(f=>f.field==='contact'&&present(f)),groups=new Map();
  for(const fact of facts){const value=fact.occurrence.value,key=JSON.stringify([value.channel,value.literal||value.normalized]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(fact);}
  return `<section><h4>${escapeHtml(member.source)} · ${escapeHtml(member.title)}</h4>${groups.size?[...groups.values()].map(observations=>{
   const value=observations[0].occurrence.value,literal=value.literal||value.normalized||'',normalized=unique(observations.map(f=>f.occurrence.value.normalized)),telephone=['phone','whatsapp'].includes(value.channel),dial=telephone&&normalized.length===1&&/^\+?[0-9]{6,15}$/.test(normalized[0])?normalized[0]:null;
   const contact={type:value.channel,value:literal,label:literal,dial};
   return `<article class="preview-contact">${telephone&&!dial?`<p>${escapeHtml(literal)}</p><small>Numero testuale o composto: da verificare. Nessuna composizione automatica.</small>`:renderContact(contact)}<small>${counted(observations.length,'osservazione della fonte','osservazioni della fonte')}</small><details><summary>Ambiti e prove del contatto</summary><ul>${observations.map(scopeDetail).join('')}</ul></details></article>`;
  }).join(''):'<p>Contatti non indicati in questa scheda.</p>'}</section>`;
 }).join('')}</section>`;
}
