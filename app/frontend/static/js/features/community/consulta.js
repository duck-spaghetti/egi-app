/** Read-only Consulta: services, entities and places of the current catalogue.
 *
 * Lists are alphabetical with an index on the right (bars sized by entries, a click jumps,
 * a dock-style lens on hover). Opening an entry shows the map card for a service, the place
 * heading with its services, or an entity's services grouped by office.
 */
import {localFetch} from './local-request.js';
import {createPresentation} from '../services/presentation.js';
import {bindR2Evidence} from '../services/r2-card.js';
import {transportGroup} from '../transport/badges.js';

export const LETTERS=[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ','#'];
const VIEWS=['servizi','enti','luoghi'];
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fold=value=>String(value||'').toLocaleLowerCase('it').normalize('NFD').replace(/\p{M}/gu,'');
export const sortKey=value=>fold(value).replace(/[^a-z0-9 ]/g,'').trim();
export const letterOf=value=>{const first=sortKey(value)[0]?.toUpperCase()||'#';return /[A-Z]/.test(first)?first:'#';};
const anchor=letter=>'consulta-'+(letter==='#'?'num':letter);
const plural=(n,one,many)=>`${n.toLocaleString('it-IT')} ${n===1?one:many}`;
const byName=name=>(a,b)=>sortKey(name(a)).localeCompare(sortKey(name(b)));

/** Entries per letter, for the index bars. */
export function letterCounts(rows,name){
 const counts=Object.fromEntries(LETTERS.map(letter=>[letter,0]));
 for(const row of rows)counts[letterOf(name(row))]++;
 return counts;
}

/** Places of the given services, each with the services found there. */
export function placesOf(data,services){
 const found=new Map();
 for(const service of services)for(const key of service.places){
  if(!found.has(key))found.set(key,[]);
  found.get(key).push(service);
 }
 return [...found].map(([key,items])=>({key,...data.places[key],items})).sort(byName(placeTitle));
}
export const placeTitle=place=>place.name||place.address||'Luogo senza indirizzo';

/** Entities restricted to the given services, keeping only offices that still have some. */
export function organizationsOf(data,services){
 const ids=new Set(services.map(service=>service.id)),keep=list=>list.filter(id=>ids.has(id));
 return data.organizations.map(org=>{
  const children=org.children.map(child=>({...child,services:keep(child.services)})).filter(child=>child.services.length);
  const own=keep(org.services);
  return {...org,own,children,total:own.length+children.reduce((n,child)=>n+child.services.length,0)};
 }).filter(org=>org.total).sort(byName(org=>org.name));
}

/** Map list badges: nearest stop per mode, the same ranking the map uses. */
export function stopsMarkup(groups=[]){
 const shown=groups.slice(0,4);
 return shown.map(group=>{
  const name=group.stop_name===group.stop_name.toLocaleUpperCase('it')
   ?group.stop_name.toLocaleLowerCase('it').replace(/(^|[\s/])\p{L}/gu,part=>part.toLocaleUpperCase('it')):group.stop_name;
  const lines=group.lines.slice(0,4),more=group.lines.length-lines.length;
  return `<span class="summary-stop">${transportGroup(group.mode,lines,{expanded:false,collapse:false})}${more>0?`<span class="consulta-more">+${more}</span>`:''} <strong>${escape(name)}</strong> <small>${escape(group.distance_m)} m</small></span>`;
 }).join('');
}

export function mountConsulta(root=document){
 const page=root.querySelector('[data-consulta]');
 if(!page)return;
 const params=new URLSearchParams(location.search);
 const state={view:VIEWS.includes(params.get('vista'))?params.get('vista'):'servizi',format:params.get('formato')==='tabella'?'tabella':'schede',q:params.get('q')||'',detail:null,stack:[]};
 let data,renderer,services=new Map(),cards=new Map(),cardController;
 const dialog=root.getElementById('consulta-dialog');

 // No category stays null so rows and the card share the renderer's own fallback label.
 const category=label=>label?data.categories.find(c=>c.label===label)||{label}:null;
 const serviceRow=service=>{
  const prest=service.prestations.filter(p=>fold(p)!==fold(service.category));
  const here=service.places.length?Math.max(...service.places.map(key=>placeCount.get(key)||0)):0;
  const org=fold(service.organization)!==fold(service.name)?service.organization:'';
  return `<div class="service-list-item consulta-row" role="button" tabindex="0" data-open="service" data-id="${escape(service.id)}"><span class="marker-stripe" aria-hidden="true" style="background:${escape(category(service.category)?.color||'#555')}"></span><div class="poi-item"><span class="info">
   <span class="meta">${renderer.categoryBadge(category(service.category))}</span>
   <span class="service-list-title"><span class="name">${escape(service.name)}</span></span>
   ${prest.length?`<span class="consulta-prestations">${prest.slice(0,5).map(p=>`<span>${escape(p)}</span>`).join('')}${prest.length>5?`<small>+${prest.length-5}</small>`:''}</span>`:''}
   <span class="facility-name">${escape(service.address||'Indirizzo non indicato')}${here>1?`<span class="service-key"> · ${here} servizi qui</span>`:''}</span>
   ${org?`<span class="list-organiser">${escape(org)}</span>`:''}
   <span class="consulta-sources">${escape(service.sources.join(' · '))}</span>
  </span></div></div>`;
 };
 let placeCount=new Map();
 const placeHeading=place=>`<div class="place-title-row"><h3>${escape(placeTitle(place))}</h3></div>
  ${place.name&&place.address?`<p class="place-service-address">${escape(place.address)}</p>`:''}
  <div class="place-transit-summary transit-badge">${stopsMarkup(data.transit.places[place.key])||'<small>Nessuna fermata vicina nei dati</small>'}</div>
  <p class="place-service-count">${plural(place.items.length,'servizio','servizi')}</p>`;
 const placeCard=place=>`<article class="consulta-card place-card" role="button" tabindex="0" data-open="place" data-id="${escape(place.key)}">${placeHeading(place)}
  <ul class="consulta-names">${place.items.slice(0,4).map(s=>`<li><i style="background:${escape(category(s.category)?.color||'#555')}"></i>${escape(s.name)}</li>`).join('')}${place.items.length>4?`<li class="more">e altri ${place.items.length-4}</li>`:''}</ul></article>`;
 const orgCard=org=>{
  const all=[...org.own,...org.children.flatMap(c=>c.services)].map(id=>services.get(id));
  const cats=[...new Set(all.map(s=>s.category))],places=new Set(all.flatMap(s=>s.places)).size;
  return `<article class="consulta-card org-card" role="button" tabindex="0" data-open="org" data-id="${escape(org.name)}"><h3>${escape(org.name)}</h3>
   <p class="consulta-meta">${plural(org.total,'servizio','servizi')} · ${plural(places,'luogo','luoghi')}${org.children.length?` · ${plural(org.children.length,'sede o articolazione','sedi o articolazioni')}`:''}</p>
   <div class="consulta-badges">${cats.slice(0,4).map(c=>renderer.categoryBadge(category(c))).join('')}${cats.length>4?`<small>+${cats.length-4}</small>`:''}</div>
   ${org.children.length?`<ul class="consulta-children">${org.children.slice(0,6).map(c=>`<li><span>${escape(c.name)}</span><small>${plural(c.services.length,'servizio','servizi')}</small></li>`).join('')}${org.children.length>6?`<li class="more">e altre ${org.children.length-6}</li>`:''}</ul>`:''}</article>`;
 };
 const lettered=(rows,name,card)=>{let current='';return rows.map(row=>{const letter=letterOf(name(row));const head=letter!==current?(current=letter,`<h3 class="consulta-letter" id="${anchor(letter)}" data-letter="${letter}">${letter}</h3>`):'';return head+card(row);}).join('');};
 const index=(rows,name)=>{
  const counts=letterCounts(rows,name),max=Math.max(1,...Object.values(counts));
  return `<nav class="consulta-index" aria-label="Indice alfabetico">${LETTERS.map(l=>`<button type="button" data-letter-jump="${l}" ${counts[l]?'':'disabled'} title="${l} · ${counts[l]}" aria-label="${l}, ${plural(counts[l],'voce','voci')}"><span class="consulta-bar"><i style="width:${counts[l]?Math.max(6,counts[l]/max*100):0}%"></i></span><span class="consulta-index-letter">${l}</span></button>`).join('')}</nav>`;
 };

 function render(){
  const q=fold(state.q);
  const all=data.services.filter(s=>!q||fold(`${s.name} ${s.organization} ${s.address} ${s.category} ${s.prestations.join(' ')}`).includes(q)).sort(byName(s=>s.name));
  const places=placesOf(data,all),orgs=organizationsOf(data,all);
  placeCount=new Map(placesOf(data,data.services).map(p=>[p.key,p.items.length]));
  const counts={servizi:all.length,enti:orgs.length,luoghi:places.length};
  page.querySelectorAll('[data-view]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.view===state.view));b.querySelector('small').textContent=counts[b.dataset.view].toLocaleString('it-IT');});
  page.querySelectorAll('[data-format]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.format===state.format)));
  page.querySelector('[data-edit-link]').href='/community/catalogo?vista=dati#'+({servizi:'catalogo',enti:'enti',luoghi:'luoghi'}[state.view]);
  page.querySelector('[data-note]').textContent={servizi:'Servizi in ordine alfabetico, con le prestazioni offerte.',enti:'Enti in ordine alfabetico. Sedi e articolazioni sono ricavate dai nomi: da confermare.',luoghi:'Luoghi in ordine alfabetico, con le fermate più vicine.'}[state.view];
  let rows,name,body;
  if(state.view==='servizi'){
   rows=all;name=s=>s.name;
   const cells=s=>[`<strong>${escape(s.name)}</strong>`,escape(s.prestations.join(', ')||s.category),escape(s.organization),escape(s.address),escape(s.sources.join(', '))];
   body=state.format==='schede'?`<div class="consulta-list">${lettered(rows,name,serviceRow)}</div>`:tableRows(['Servizio','Prestazioni','Ente','Indirizzo','Fonti'],rows,name,cells,s=>`data-open="service" data-id="${escape(s.id)}"`);
  }else if(state.view==='luoghi'){
   rows=places;name=placeTitle;
   const cells=p=>[`<strong>${escape(placeTitle(p))}</strong>`,p.name?escape(p.address):'—',p.items.length,stopsMarkup(data.transit.places[p.key])||'—'];
   body=state.format==='schede'?`<div class="consulta-grid">${lettered(rows,name,placeCard)}</div>`:tableRows(['Luogo','Indirizzo','Servizi','Fermate vicine'],rows,name,cells,p=>`data-open="place" data-id="${escape(p.key)}"`);
  }else{
   rows=orgs;name=o=>o.name;
   const cells=o=>[`<strong>${escape(o.name)}</strong>`,o.children.length?escape(o.children.map(c=>c.name).join(', ')):'—',o.total,escape([...new Set([...o.own,...o.children.flatMap(c=>c.services)].map(id=>services.get(id).category))].join(', '))];
   body=state.format==='schede'?`<div class="consulta-grid">${lettered(rows,name,orgCard)}</div>`:tableRows(['Ente','Sedi e articolazioni','Servizi','Categorie'],rows,name,cells,o=>`data-open="org" data-id="${escape(o.name)}"`);
  }
  page.querySelector('[data-results]').innerHTML=rows.length?`<div class="consulta-body">${body}${index(rows,name)}</div><p class="consulta-total">${plural(rows.length,'voce','voci')}</p>`:'<p class="consulta-empty">Nessun risultato.</p>';
  const url=new URL(location.href);url.searchParams.set('vista',state.view);
  state.format==='tabella'?url.searchParams.set('formato','tabella'):url.searchParams.delete('formato');
  state.q?url.searchParams.set('q',state.q):url.searchParams.delete('q');
  history.replaceState(null,'',url);
  // The shared navigation is rendered once; keep its current entry on the shown view.
  root.querySelectorAll('a[href^="/community/consulta?vista="]').forEach(a=>{
   const current=new URL(a.href,location.href).searchParams.get('vista')===state.view;
   current?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current');
  });
  highlight();
 }
 function tableRows(head,rows,name,cells,open){
  let current='';
  return `<div class="consulta-table"><table><thead><tr>${head.map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>{
   const letter=letterOf(name(row));
   const sep=letter!==current?(current=letter,`<tr class="consulta-letter-row" id="${anchor(letter)}" data-letter="${letter}"><td colspan="${head.length}">${letter}</td></tr>`):'';
   return sep+`<tr role="button" tabindex="0" ${open(row)}>${cells(row).map(c=>`<td>${c}</td>`).join('')}</tr>`;
  }).join('')}</tbody></table></div>`;
 }

 // Detail pop-up: a service card, a place with its services, an entity with its services by office.
 function openDetail(kind,id,inside){
  if(inside&&state.detail)state.stack.push(state.detail);else if(!inside)state.stack=[];
  state.detail={kind,id};showDetail();
 }
 function showDetail(){
  const {kind,id}=state.detail;
  cardController?.abort();
  const bar=`<div class="consulta-dialog-bar">${state.stack.length?'<button type="button" data-back>← Indietro</button>':'<span></span>'}<button type="button" data-close>Chiudi</button></div>`;
  const list=items=>`<div class="consulta-list consulta-list-single">${items.map(serviceRow).join('')}</div>`;
  let body;
  if(kind==='service')body='<div id="detail-content" class="consulta-card-host"><p>Caricamento della scheda…</p></div>';
  else if(kind==='place'){
   const place=placesOf(data,data.services).find(p=>p.key===id);
   body=`<div class="consulta-place-detail place-card">${placeHeading(place)}</div>${list(place.items)}`;
  }else{
   const org=organizationsOf(data,data.services).find(o=>o.name===id);
   const groups=[[org.children.length?org.name:'',org.own],...org.children.map(c=>[c.name,c.services])].filter(g=>g[1].length);
   const places=new Set(groups.flatMap(g=>g[1]).flatMap(sid=>services.get(sid).places)).size;
   body=`<div class="consulta-org-detail"><h2>${escape(org.name)}</h2><p class="consulta-meta">${plural(org.total,'servizio','servizi')} · ${plural(places,'luogo','luoghi')}${org.children.length?` · ${plural(org.children.length,'sede o articolazione','sedi o articolazioni')} ricavate dai nomi`:''}</p>
    ${org.children.length?`<div class="consulta-jumps">${groups.map((g,i)=>`<a href="#consulta-group-${i}" data-jump>${escape(g[0])} <small>${g[1].length}</small></a>`).join('')}</div>`:''}</div>
    ${groups.map((g,i)=>`${g[0]?`<h3 class="consulta-group" id="consulta-group-${i}">${escape(g[0])}</h3>`:''}${list(g[1].map(sid=>services.get(sid)))}`).join('')}`;
  }
  dialog.className='consulta-dialog'+(kind==='service'?' is-card':'');
  dialog.innerHTML=bar+body;
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
  if(kind==='service')loadCard(id);
 }
 async function loadCard(id){
  const host=dialog.querySelector('#detail-content');
  try{
   if(!cards.has(id)){const response=await localFetch('/api/service?id='+encodeURIComponent(id));if(!response.ok)throw Error('service');cards.set(id,await response.json());}
   if(state.detail?.id!==id||!host.isConnected)return;
   // Some retained cards carry no category of their own; the catalogue summary has it.
   const raw={...cards.get(id)},service=services.get(id);
   if(!raw.category&&service?.category)raw.category=category(service.category);
   const poi=renderer.normalizePublicService(raw);
   host.innerHTML=renderer.renderServiceHeader(poi)+renderer.renderInfoSection(poi)+renderer.renderHoursSection(poi)+renderer.renderContactsSection(poi)+renderer.renderSourcesSection(poi);
   host.querySelector('.service-quick-actions')?.remove();
   cardController=new AbortController();
   bindR2Evidence(host,raw,cardController.signal);
  }catch{host.innerHTML='<p>Scheda non disponibile. Riprova.</p>';}
 }

 // Index: jump, dock-style lens computed on the untransformed layout, current letter.
 let lensFrame=0,lensY=0,lensNav=null;
 function lens(){
  lensFrame=0;
  const items=[...lensNav.children],h=items[0].offsetHeight,y=lensY-lensNav.getBoundingClientRect().top,reach=h*3;
  const scale=items.map(b=>1+0.6*Math.max(0,1-Math.abs(y-(b.offsetTop+h/2))/reach));
  let acc=0,atCursor=0;
  const mid=items.map((b,i)=>{const extra=h*(scale[i]-1),m=acc+extra/2;if(y>=b.offsetTop)atCursor=acc+extra*Math.min(1,Math.max(0,(y-b.offsetTop)/h));acc+=extra;return m;});
  items.forEach((b,i)=>{b.style.transform=`translateY(${(mid[i]-atCursor).toFixed(1)}px) scale(${scale[i].toFixed(3)})`;});
 }
 let ticking=false;
 function highlight(){
  if(ticking)return;ticking=true;
  requestAnimationFrame(()=>{
   ticking=false;
   const marks=[...page.querySelectorAll('[data-results] [data-letter]')],current=marks.filter(m=>m.getBoundingClientRect().top<140).pop()||marks[0];
   page.querySelectorAll('[data-letter-jump]').forEach(b=>b.toggleAttribute('aria-current',b.dataset.letterJump===current?.dataset.letter));
  });
 }

 page.addEventListener('mousemove',event=>{const nav=event.target.closest('.consulta-index');if(!nav)return;lensNav=nav;lensY=event.clientY;if(!lensFrame)lensFrame=requestAnimationFrame(lens);});
 page.addEventListener('mouseout',event=>{const nav=event.target.closest('.consulta-index');if(!nav||nav.contains(event.relatedTarget))return;cancelAnimationFrame(lensFrame);lensFrame=0;[...nav.children].forEach(b=>b.style.transform='');});
 window.addEventListener('scroll',highlight,{passive:true});
 const activate=event=>{
  const jump=event.target.closest('[data-letter-jump]');
  if(jump){root.getElementById(anchor(jump.dataset.letterJump))?.scrollIntoView({block:'start'});return;}
  const view=event.target.closest('[data-view]');if(view){state.view=view.dataset.view;render();window.scrollTo({top:0});return;}
  const format=event.target.closest('[data-format]');if(format){state.format=format.dataset.format;render();return;}
  const open=event.target.closest('[data-open]');if(open)openDetail(open.dataset.open,open.dataset.id,Boolean(open.closest('dialog')));
 };
 page.addEventListener('click',activate);
 dialog.addEventListener('click',event=>{
  if(event.target===dialog){dialog.close();return;}
  if(event.target.closest('[data-close]')){dialog.close();return;}
  if(event.target.closest('[data-back]')){state.detail=state.stack.pop();showDetail();return;}
  const jump=event.target.closest('[data-jump]');
  if(jump){event.preventDefault();dialog.querySelector(jump.getAttribute('href'))?.scrollIntoView({block:'start',behavior:'smooth'});return;}
  activate(event);
 });
 dialog.addEventListener('close',()=>{cardController?.abort();state.detail=null;state.stack=[];});
 root.addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&event.target.matches?.('[role=button][data-open]')){event.preventDefault();event.target.click();}});
 let searchTimer;
 const search=page.querySelector('[data-search]');
 search.value=state.q;
 search.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{state.q=search.value.trim();render();},250);});

 (async()=>{
  try{
   const response=await localFetch('/api/community/consulta');
   if(!response.ok)throw Error('consulta');
   data=await response.json();
   services=new Map(data.services.map(s=>[s.id,s]));
   renderer=createPresentation({snapshot:()=>({lang:'it',userLoc:null,categories:data.categories,languages:[],categoryTranslations:[]}),context:{profile:{timezone:'Europe/Rome'},view:{mode:'2d'}},translate:(key,values,fallback)=>fallback||key});
   page.querySelector('[data-transit-note]').hidden=data.transit.availability==='available';
   render();
  }catch{page.querySelector('[data-results]').innerHTML='<p class="consulta-empty">Consulta non disponibile. Ricarica la pagina per riprovare.</p>';}
 })();
}
