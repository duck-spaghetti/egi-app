/** "Lavora su": choose the catalogue or preparation every context section works in.
 *
 * The list comes from the authorized context allowlist and is read only when opened.
 * Choosing a preparation keeps the current section when it is one of the context's own;
 * catalogues are listed but stay unavailable until publication exists.
 */
import {localFetch} from './local-request.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fold=value=>String(value||'').toLocaleLowerCase('it').normalize('NFD').replace(/\p{M}/gu,'');
const SECTIONS=['/community/consulta','/community/catalogo','/community/contributi','/community/storico'];
const REASONS={publication_policy_unavailable:'Pubblicazione non ancora disponibile'};

let allowlist=null;
/** One request per page for the context allowlist; a failure lets the next caller retry. */
export function loadContexts(){
 allowlist??=localFetch('/api/community/contesti').then(response=>{if(!response.ok)throw Error('contexts');return response.json();})
  .catch(error=>{allowlist=null;throw error;});
 return allowlist;
}

/** Where a chosen preparation opens: the same context section, otherwise its overview. */
export function contextHref(preparation,location){
 const current=new URL(location.href);
 if(SECTIONS.includes(current.pathname)){
  const target=new URL(current.pathname,current.origin);
  for(const key of ['vista','formato'])if(current.searchParams.has(key))target.searchParams.set(key,current.searchParams.get(key));
  target.searchParams.set('preparation',preparation);
  return target.pathname+target.search;
 }
 return '/community/preparazioni/'+encodeURIComponent(preparation);
}

/** Group the allowlist: catalogues (published contexts), working preparations, archived ones. */
export function contextGroups(payload){
 const items=payload?.items||[];
 const catalogues=items.filter(item=>item.mode==='published').map(item=>({label:item.label,
  meta:`${(item.scope_counts?.services_total??0).toLocaleString('it-IT')} servizi pubblicati`,
  reason:item.readiness?.available===false?(REASONS[item.readiness.reason]||'Non ancora disponibile'):(item.scope_counts?.services_total?null:'Nessun servizio pubblicato')}));
 const preparations=items.filter(item=>item.mode==='trial'&&item.preparation_id).map(item=>({id:item.preparation_id,
  label:String(item.label||'').replace(/^Prova · /,''),
  meta:`${(item.scope_counts?.services_total??0).toLocaleString('it-IT')} schede`+(item.scope_counts?.active_proposals?` · ${item.scope_counts.active_proposals} proposte attive`:'')}));
 const archived=(payload?.library_only_entries||[]).map(item=>({id:item.preparation_id,label:item.label,meta:'Archivio · sola lettura',overview:true}));
 return {catalogues,preparations,archived};
}

export function mountContextPicker(root=document,location=globalThis.location){
 const host=root.querySelector('[data-context-picker-root]');
 if(!host)return null;
 const button=host.querySelector('[data-context-switch]'),panel=host.querySelector('[data-context-picker]');
 const list=host.querySelector('[data-context-list]'),search=host.querySelector('[data-context-search]');
 const current=host.dataset.currentPreparation;
 let groups=null,loading=null;

 function row(item,href){
  const body=`<strong>${escape(item.label)}</strong><small>${escape(item.reason||item.meta)}</small>`;
  const name=` data-name="${escape(fold(item.label))}"`;
  if(!href)return `<span class="egi-context-option" role="listitem" aria-disabled="true"${name}>${body}</span>`;
  return `<a class="egi-context-option" role="listitem" href="${escape(href)}"${item.id===current?' aria-current="true"':''}${name}>${body}</a>`;
 }
 function render(){
  const q=fold(search.value.trim());
  const show=rows=>rows.filter(item=>!q||fold(item.label).includes(q));
  const parts=[['Cataloghi',show(groups.catalogues).map(item=>row(item,null))],
   ['Preparazioni',show(groups.preparations).map(item=>row(item,contextHref(item.id,location)))],
   ['Archivio',show(groups.archived).map(item=>row(item,'/community/preparazioni/'+encodeURIComponent(item.id)))]];
  const html=parts.filter(([,rows])=>rows.length).map(([title,rows])=>`<p class="egi-context-group">${title}</p>${rows.join('')}`).join('');
  list.innerHTML=html||'<p class="egi-context-empty">Nessun risultato.</p>';
 }
 async function load(){
  list.innerHTML='<p class="egi-context-empty">Caricamento…</p>';
  try{
   groups=contextGroups(await loadContexts());
   render();
  }catch{
   loading=null;
   list.innerHTML='<p class="egi-context-empty">Elenco non disponibile. <button type="button" data-context-retry>Riprova</button></p>';
  }
 }
 function toggle(open){
  panel.hidden=!open;
  button.setAttribute('aria-expanded',String(open));
  if(!open)return;
  loading||=load();
  search.focus();
 }
 button.addEventListener('click',()=>toggle(panel.hidden));
 search.addEventListener('input',()=>{if(groups)render();});
 list.addEventListener('click',event=>{if(event.target.closest('[data-context-retry]'))loading=load();});
 host.addEventListener('keydown',event=>{if(event.key==='Escape'&&!panel.hidden){event.stopPropagation();toggle(false);button.focus();}});
 root.addEventListener('click',event=>{if(!panel.hidden&&!host.contains(event.target))toggle(false);});
 return {toggle};
}

/** Open reports of a preparation: a count label, or nothing when there are none. */
export function reportCountLabel(summary){
 const open=Number(summary?.open)||0;
 return open>0?{text:open.toLocaleString('it-IT'),title:open===1?'1 segnalazione aperta':`${open.toLocaleString('it-IT')} segnalazioni aperte`}:null;
}

/** Items left to evaluate in the moderation queue: a count label, or nothing when the queue is empty. */
export function moderationCountLabel(payload){
 const n=(payload?.items||[]).length;
 return n?{text:n.toLocaleString('it-IT'),title:n===1?'1 segnalazione da valutare':`${n.toLocaleString('it-IT')} segnalazioni da valutare`}:null;
}

/** Fill each counted navigation entry; an unavailable read leaves the entry without a number. */
export async function mountReportCount(root=document,fetcher=globalThis.fetch){
 await Promise.all([...root.querySelectorAll('[data-count-url]')].map(async link=>{
  const badge=link.querySelector('[data-nav-count]');
  if(!badge)return;
  try{
   const response=await fetcher(link.dataset.countUrl,{credentials:'same-origin'});
   if(!response.ok)return;
   const value=await response.json();
   const label=link.dataset.countKind==='moderation'?moderationCountLabel(value):reportCountLabel(value);
   if(!label)return;
   badge.textContent=label.text;badge.title=label.title;badge.setAttribute('aria-label',label.title);badge.hidden=false;
  }catch{/* The entry stays usable without its count. */}
 }));
}

/** Overview groups as in the structure prototype: catalogues, preparations, archive. */
export function contextCards(groups,reports={}){
 const card=(item,href,kind,state)=>{
  const label=href&&reportCountLabel(reports[item.id]);
  const body=`<span class="context-card-tags"><span class="kind kind-${kind[0]}">${escape(kind[1])}</span><span class="state">${escape(state)}</span></span>`+
   `<h3>${escape(item.label)}</h3><p>${escape(item.reason||item.meta)}</p>`+(label?`<p class="count">${escape(label.title)}</p>`:'');
  const name=` data-name="${escape(fold(item.label))}"`;
  return href?`<a class="context-card" href="${escape(href)}"${name}>${body}</a>`:`<span class="context-card" aria-disabled="true"${name}>${body}</span>`;
 };
 const open=id=>'/community/preparazioni/'+encodeURIComponent(id);
 const sections=[
  ['Cataloghi','Composti da una o più preparazioni pronte · la pubblicazione non è ancora disponibile',groups.catalogues.map(item=>card(item,null,['cat','Catalogo'],'Non pubblicato'))],
  ['Preparazioni','Raccolte di lavoro: quando sono pronte entrano nei cataloghi',groups.preparations.map(item=>card(item,open(item.id),['prep','Preparazione'],'In lavorazione'))],
  ['Archivio','Preparazioni archiviate, in sola lettura',groups.archived.map(item=>card(item,open(item.id),['archive','Archivio'],'Sola lettura'))]];
 return sections.filter(([,,cards])=>cards.length).map(([title,note,cards])=>
  `<section class="context-group"><div class="context-group-head"><h2>${title}</h2><small>${note}</small></div><div class="context-cards">${cards.join('')}</div></section>`).join('');
}

/** Show only the cards whose name matches; a group without matches disappears. */
export function filterContextCards(host,query){
 const q=fold(query.trim());let shown=0;
 for(const group of host.querySelectorAll('.context-group')){
  let visible=0;
  for(const card of group.querySelectorAll('.context-card')){const match=!q||card.dataset.name.includes(q);card.hidden=!match;visible+=match;}
  group.hidden=!visible;shown+=visible;
 }
 return shown;
}

/** Fill the general overview; without an allowlist the section stays hidden. */
export async function mountContextOverview(root=document,fetcher=globalThis.fetch){
 const host=root.querySelector('[data-context-overview]');
 if(!host)return;
 try{
  const groups=contextGroups(await loadContexts());
  const reports=Object.fromEntries(await Promise.all(groups.preparations.map(async item=>{
   try{const r=await fetcher(`/api/community/preparazioni/${encodeURIComponent(item.id)}/segnalazioni/riepilogo`,{credentials:'same-origin'});return [item.id,r.ok?await r.json():null];}
   catch{return [item.id,null];}})));
  const html=contextCards(groups,reports);
  if(!html)return;
  const cards=host.querySelector('[data-context-cards]'),none=host.querySelector('[data-context-none]');
  cards.innerHTML=html;host.hidden=false;
  host.querySelector('[data-context-filter]')?.addEventListener('input',event=>{none.hidden=filterContextCards(cards,event.target.value)>0;});
 }catch{/* The rest of the overview does not depend on this section. */}
}

/** The heading's subtitle: the counts of the verified preparation, never of another context. */
export async function mountContextTitle(root=document){
 const meta=root.querySelector('[data-context-title] [data-context-meta]');
 if(!meta)return;
 const id=meta.closest('[data-context-title]').dataset.preparation;
 try{
  const found=contextGroups(await loadContexts()).preparations.find(item=>item.id===id);
  if(found)meta.textContent=found.meta;
 }catch{/* The heading keeps its title and state. */}
}

/** The overview's short facts for one preparation, from its context entry and report summary. */
export function preparationBrief(payload,id,reports){
 const entry=(payload?.items||[]).find(item=>item.mode==='trial'&&item.preparation_id===id);
 if(!entry)return null;
 const n=value=>Number(value||0).toLocaleString('it-IT'),c=entry.scope_counts||{};
 const open=Number(reports?.open)||0;
 return {
  points:`${n(c.services_with_point)} con posizione sulla mappa · ${n(c.services_without_point)} senza`,
  proposals:`${n(c.active_proposals)} ${c.active_proposals===1?'proposta attiva':'proposte attive'}`,
  proposalsDetail:c.active_proposals?`Su ${n(c.services_with_active_proposals)} schede`:'Nessuna proposta da valutare',
  reports:reports?(open?`${n(open)} ${open===1?'segnalazione aperta':'segnalazioni aperte'}`:'Nessuna segnalazione aperta'):null,
  publication:entry.readiness?.available?'Pubblicabile':(REASONS[entry.readiness?.reason]||'Non ancora pubblicabile'),
 };
}

/** Fill the preparation overview; each fact keeps its neutral text when its read is unavailable. */
export async function mountPreparationBrief(root=document,fetcher=globalThis.fetch){
 const host=root.querySelector('[data-preparation-brief]');
 if(!host)return;
 const id=host.dataset.preparationBrief;
 const summary=await fetcher(`/api/community/preparazioni/${encodeURIComponent(id)}/segnalazioni/riepilogo`,{credentials:'same-origin'})
  .then(r=>r.ok?r.json():null).catch(()=>null);
 let brief=null;
 try{brief=preparationBrief(await loadContexts(),id,summary);}catch{/* Keep the neutral texts. */}
 if(!brief)return;
 const set=(key,value)=>{const node=host.querySelector(`[data-brief="${key}"]`);if(node&&value)node.textContent=value;};
 set('points',brief.points);set('proposals',brief.proposals);set('proposals-detail',brief.proposalsDetail);
 set('reports',brief.reports);set('publication',brief.publication);
}

if(typeof document!=='undefined'){mountContextPicker();mountReportCount();mountContextOverview();mountContextTitle();mountPreparationBrief();}
