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
   const response=await localFetch('/api/community/contesti');
   if(!response.ok)throw Error('contexts');
   groups=contextGroups(await response.json());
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

if(typeof document!=='undefined')mountContextPicker();
