/**
 * Moderation queue: what is left to evaluate in the verified preparation, grouped by
 * service, entity or place as the page's Servizi/Enti/Luoghi switch shows. Choosing an
 * item opens the existing card editor unchanged; decisions are saved there as before.
 */
import {localFetch} from './local-request.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fold=value=>String(value||'').toLocaleLowerCase('it').normalize('NFD').replace(/\p{M}/gu,'');
const byName=(a,b)=>a.title.localeCompare(b.title,'it',{sensitivity:'base'});
const KIND_LABEL={agent:'Verifica agente',report:'Segnalazione'};

/** Day label in Italian, or nothing for an undated item. */
export function dayLabel(value){
 const date=value?new Date(value):null;
 return date&&!Number.isNaN(date.getTime())?date.toLocaleDateString('it-IT',{day:'numeric',month:'short',year:'numeric'}):'';
}

/**
 * Group open items. `by` is service, organization or address; `kind` all, agent or report.
 * Services keep their items; entity and place groups list their services.
 */
export function groupQueue(payload,by='service',kind='all',query=''){
 const services=payload?.services||{},q=fold(query.trim());
 const items=(payload?.items||[]).filter(item=>services[item.service]&&(kind==='all'||item.kind===kind));
 const perService=new Map();
 for(const item of items){
  if(!perService.has(item.service)){const s=services[item.service];perService.set(item.service,{id:item.service,title:s.name,items:[]});}
  perService.get(item.service).items.push(item);
 }
 const keysOf=id=>{
  const s=services[id];
  if(by==='organization')return [[fold(s.organization)||id,s.organization||s.name]];
  if(by==='address'){const places=s.places?.length?s.places:[{key:'address:'+fold(s.address),name:s.address||'Senza indirizzo'}];return places.map(p=>[p.key,p.name||p.address||'Senza indirizzo']);}
  return [[id,s.name]];
 };
 const groups=new Map();
 for(const service of perService.values()){
  for(const [key,title] of keysOf(service.id)){
   if(!groups.has(key))groups.set(key,{key,title,services:[]});
   groups.get(key).services.push(service);
  }
 }
 return [...groups.values()].map(group=>({...group,services:group.services.sort(byName),
   count:group.services.reduce((n,s)=>n+s.items.length,0)}))
  .filter(group=>!q||fold(group.title).includes(q)||group.services.some(s=>fold(s.title).includes(q)))
  .sort(byName);
}

function itemMarkup(item,selected){
 const meta=[item.producer,dayLabel(item.at)].filter(Boolean).join(' · ');
 return `<button type="button" class="mq-item${selected?' is-selected':''}" data-mq-item="${escape(item.id)}" data-mq-service="${escape(item.service)}"${selected?' aria-current="true"':''}>`+
  `<span class="mq-tags"><span class="mq-kind mq-kind-${item.kind}">${KIND_LABEL[item.kind]}</span>${item.priority==='high'?'<span class="mq-priority">Priorità alta</span>':''}</span>`+
  `<strong>${escape(item.title)}</strong><small>${escape(meta)}</small></button>`;
}

/** The list for one grouping; a service group shows its items directly. */
export function queueMarkup(groups,by,selected){
 if(!groups.length)return '<p class="mq-empty">Niente da valutare con questi filtri.</p>';
 return groups.map(group=>{
  const head=`<div class="mq-group-head"><strong>${escape(group.title)}</strong><span class="mq-count">${group.count}</span></div>`;
  const body=group.services.map(service=>(by==='service'?'':`<p class="mq-service">${escape(service.title)}</p>`)+
   service.items.map(item=>itemMarkup(item,item.id===selected)).join('')).join('');
  return `<section class="mq-group" aria-label="${escape(group.title)}">${head}${body}</section>`;
 }).join('');
}

export function mountModerationQueue(root=document,location=globalThis.location){
 const host=root.querySelector('[data-moderation-queue]');
 if(!host)return null;
 const legacy=root.querySelector('#moderation > section.catalogue');
 const list=host.querySelector('[data-mq-list]'),search=host.querySelector('[data-mq-search]'),total=host.querySelector('[data-mq-total]');
 const banner=root.querySelector('[data-mq-banner]');
 let payload=null,kind='all',by='service',selected=null;
 const current=()=>root.querySelector('#kinds [data-kind][aria-pressed="true"]')?.dataset.kind;
 const byOf=value=>value==='organization'||value==='address'?value:'service';

 function render(){
  if(!payload)return;
  const all=payload.items.length;
  total.textContent=all?`${all} da valutare`:'Niente da valutare';
  for(const button of host.querySelectorAll('[data-mq-kind]')){
   const n=button.dataset.mqKind==='all'?all:payload.items.filter(item=>item.kind===button.dataset.mqKind).length;
   button.querySelector('small').textContent=n;button.setAttribute('aria-pressed',String(button.dataset.mqKind===kind));
  }
  list.innerHTML=queueMarkup(groupQueue(payload,by,kind,search.value),by,selected);
 }
 function showReport(item){
  if(!banner)return;
  banner.hidden=item?.kind!=='report';
  if(item?.kind==='report')banner.innerHTML=`<strong>Segnalazione privata · ${escape(dayLabel(item.at))}</strong><p>${escape(item.text)}</p><a href="${escape(item.href)}">Gestisci segnalazione</a>`;
 }
 function choose(id,service){
  selected=id;render();
  showReport(payload.items.find(item=>item.id===id));
  document.dispatchEvent(new CustomEvent('egi:open-service',{detail:{id:service}}));
 }
 function setVisible(on){
  host.hidden=!on;if(legacy)legacy.hidden=on;
  host.closest('#moderation')?.classList.toggle('with-queue',on);
  const back=root.querySelector('[data-mq-back]');if(back)back.hidden=on;
 }
 async function load(){
  list.innerHTML='<p class="mq-empty">Caricamento delle segnalazioni…</p>';
  try{
   const response=await localFetch('/api/community/moderazione');
   if(!response.ok)throw Error('queue');
   payload=await response.json();render();
  }catch{list.innerHTML='<p class="mq-empty">Segnalazioni non disponibili. <button type="button" data-mq-retry>Riprova</button></p>';}
 }

 host.addEventListener('click',event=>{
  if(event.target.closest('[data-mq-retry]')){load();return;}
  const filter=event.target.closest('[data-mq-kind]');if(filter){kind=filter.dataset.mqKind;render();return;}
  const item=event.target.closest('[data-mq-item]');if(item)choose(item.dataset.mqItem,item.dataset.mqService);
 });
 search.addEventListener('input',render);
 root.querySelector('[data-mq-advanced]')?.addEventListener('click',()=>setVisible(false));
 root.querySelector('[data-mq-back]')?.addEventListener('click',()=>setVisible(true));
 // While the queue is shown, Servizi/Enti/Luoghi regroup it instead of leaving for the table.
 root.addEventListener('click',event=>{
  const button=event.target.closest('#kinds [data-kind]');
  if(!button||host.hidden||root.querySelector('#moderation')?.hidden)return;
  event.stopPropagation();event.preventDefault();
  for(const other of root.querySelectorAll('#kinds [data-kind]'))other.setAttribute('aria-pressed',String(other===button));
  by=byOf(button.dataset.kind);render();
 },true);

 by=byOf(current());
 if(new URLSearchParams(location.search).get('vista')==='coda'){
  setVisible(true);
 }else setVisible(false);
 load();
 return {render,choose,setVisible};
}

if(typeof document!=='undefined')mountModerationQueue();
