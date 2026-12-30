import {changes as diffParts} from './moderation-diff.mjs?v=22.11'
import {publishedCard} from './operator-card.mjs?v=22.6'
import {bindSections,attachFields} from './service-card.mjs?v=22.6'
import {prepareFilters,bindExport} from './filters.mjs'
import {evidence} from './evidence.mjs?v=22.6'
import {initial,compareTitles,indexResults} from './alphabet.mjs?v=22.9'
import {symbolFor} from './categories.mjs'
import {escapeHtml} from '/static/js/format.js'
const esc=x=>escapeHtml(String(x??''))
function authorLine(author,title){
 const name=String(author||'Anonimo').trim()||'Anonimo'
 const tone=Array.from(name).reduce((h,c)=>(h*31+c.codePointAt(0))%360,0)
 return `<div class="byline"><span class="avatar" aria-hidden="true" style="--hue:${tone}">${esc(Array.from(name)[0].toLocaleUpperCase('it'))}</span><span><b>${esc(name)}</b> · ${esc(title)}</span></div>`
}
function inlineDiff(key,before,after){
 const parts=diffParts(before,after)
 const rows=Array.isArray(before) && Array.isArray(after)
 const text=parts.map(({kind,text})=>{
  if(kind==='same')return rows?`<span>${esc(text)}</span>`:esc(text)
  return `<${kind}>${esc(text)}</${kind}>`
 }).join('')
 const note=parts.every(p=>p.kind==='same')?'Nessuna variazione testuale':String(after??'')===''?'Rimozione del valore':''
 return `<div class="diffText${rows?key==='schedules'?' diffSchedules':' diffLabels':''}">${text}</div>${note?'<small>'+note+'</small>':''}`
}
const $=q=>document.querySelector(q)
const dialog=$('dialog')
const params=new URLSearchParams(location.search)
const normalize=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
const matches=(q,s)=>normalize(q).trim().split(/\s+/).every(t=>normalize(s).includes(t))
const tags=items=>items.map(t=>`<span class="tag">${esc(t)}</span>`).join('')
const fields=(obj,labels)=>Object.entries(labels).filter(([k])=>obj[k]).map(([k,l])=>`<h4>${l}</h4><p>${esc(obj[k])}</p>`).join('')
function popup(title,html){
 dialog.className=''
 dialog.onscroll=null
 dialog.setAttribute('aria-label',title)
 dialog.scrollTop=0
 dialog.innerHTML=`<div class="row between"><h2>${esc(title)}</h2><button aria-label="Chiudi">×</button></div>${html}`
 dialog.querySelector('button').onclick=()=>dialog.close()
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
async function api(url,data){
 const r=await fetch(url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
 const result=await r.json()
 if(!r.ok)throw Error(typeof result.detail==='string'?result.detail:'Controlla i valori inseriti e riprova.')
 return result
}
function tabs(selector,entries,selected,change){
 const node=$(selector)
 node.innerHTML=Object.entries(entries).map(([k,v])=>`<button data-key="${k}" aria-pressed="${k===selected}">${esc(v)}</button>`).join('')
 node.onclick=e=>{if(e.target.dataset.key)change(e.target.dataset.key)}
}
function report(){
 const form=$('#report'),receipt=crypto.randomUUID()
 form.onsubmit=e=>{
  e.preventDefault()
  const data=Object.fromEntries(new FormData(form))
  if(!!data.lat!==!!data.lng){form.querySelector('details').open=true;popup('Coordinate incomplete','Indica latitudine e longitudine oppure lascia entrambi i campi vuoti.');return}
  if(!data.lat){delete data.lat;delete data.lng}
  popup('Controlla la segnalazione',fields(data,{name:'Servizio',address:'Indirizzo',description:'Descrizione',access:'Accesso',lat:'Latitudine',lng:'Longitudine'})+'<div class="actions"><button id="back">Modifica</button><button class="primary" id="send">Invia segnalazione</button></div><p role="alert"></p>')
  $('#back').onclick=()=>dialog.close()
  $('#send').onclick=async e=>{
   e.target.disabled=true
   try{
    await api('/api/community/segnalazioni',{...data,receipt})
    dialog.close()
    form.innerHTML=`<h2>Segnalazione ricevuta</h2><p>Un operatore la verificherà prima della pubblicazione.</p><p>Ricevuta · ${receipt}</p><a class="btn" href="/community/segnala">Segnala un altro servizio</a>`
   }catch(error){e.target.disabled=false;dialog.querySelector('[role=alert]').textContent=error.message}
  }
 }
}
async function directory(){
 const root=$('#directory'),mapping=root.dataset.map==='1'
 const queryScope=new URLSearchParams()
 const integrated=document.body.dataset.unified
 if(integrated)for(const key of ['lang','territory_id'])if(params.has(key))queryScope.set(key,params.get(key))
 const endpoint='/api/cataloghi/'+root.dataset.id
 const data=await api(endpoint+(queryScope.size?'?'+queryScope:''))
 const {rows}=data
 if(integrated){
  if(data.release_id!==root.dataset.release){location.reload();return}
  const stamp=identity=>JSON.stringify([identity.release_id,identity.public_sequence,identity.policy_version])
  let checking=false
  async function revalidate(){
   if(checking||document.hidden)return
   checking=true
   try{
    const sequence=await api(endpoint+'?view=sequence')
    if(stamp(data)!==stamp(sequence)){dialog.close();root.replaceChildren();location.reload()}
   }catch{
    dialog.close()
    root.textContent='Catalogo non disponibile. Riapri la pagina per riprovare.'
   }finally{checking=false}
  }
  window.addEventListener('focus',revalidate)
  window.addEventListener('pageshow',event=>{if(event.persisted)void revalidate()})
  document.addEventListener('visibilitychange',revalidate)
 }
 const results=$('#results'),query=$('#query')
 let view=params.get('vista')==='table'?'table':'cards',kind=params.get('tipo')||'delivery',map,entries
 query.value=params.get('q')||''
 const filters=prepareFilters(rows,query,params,render)
 const groups={delivery:[],org:[],place:[],other:[]}
 const byOrg=new Map(),byPlace=new Map()
 function add(group,key,title,i){
  if(!group.has(key))group.set(key,{title,ids:[]})
  group.get(key).ids.push(i)
 }
 rows.forEach((r,i)=>{
  r.search=[r.name,r.organization,r.place,r.address,r.category,...r.offers].join(' ')
  groups[r.id?'delivery':'other'].push({title:r.name,ids:[i]})
  if(r.organization)add(byOrg,normalize(r.organization.trim()),r.organization,i)
  if(r.location_id)add(byPlace,r.location_id,r.place||r.address,i)
 })
 groups.org=[...byOrg.values()];groups.place=[...byPlace.values()]
 for(const group of Object.values(groups))group.sort(compareTitles)
 if(!Object.hasOwn(groups,kind))kind='delivery'
 function open(entry){
  if(entry.ids.length===1){
   const i=entry.ids[0],r=rows[i]
   map?.select({card:i,projection:r})
   dialog.className='cardPreview'
   dialog.setAttribute('aria-label',r.name)
   dialog.innerHTML=`<div class="row previewBar"><strong class="grow">Scheda servizio</strong><button aria-label="Chiudi">×</button></div>${publishedCard(r)}`
   dialog.querySelector('button').onclick=()=>dialog.close()
   if(integrated&&r.version){
    const target=new URLSearchParams(queryScope)
    target.set('catalogue_id',root.dataset.id)
    target.set('version',r.version)
    if(r.binding_id)target.set('binding',r.binding_id)
    const link=document.createElement('a')
    link.href='/community/segnala?'+target
    link.className='btn'
    link.textContent='Segnala una correzione'
    dialog.querySelector('.previewBar button').before(link)
   }
   if(!dialog.open)dialog.showModal()
   bindSections(dialog)
  }else{
   popup(entry.title,entry.ids.map(i=>`<button class="record" data-item="${i}"><strong>${esc(rows[i].name)}</strong>${esc(rows[i].address)}</button>`).join(''))
   dialog.querySelectorAll('[data-item]').forEach(el=>el.onclick=()=>open({ids:[+el.dataset.item]}))
  }
 }
 results.onclick=e=>{const el=e.target.closest('[data-index]');if(el)open(entries[+el.dataset.index])}
 function render(){
  const q=query.value
  const url=new URLSearchParams({q,tipo:kind,vista:view})
  if(integrated)for(const [key,value] of queryScope)url.set(key,value)
  const accepts=filters(url)
  const included=rows.map(row=>accepts(row)&&matches(q,row.search))
  const filter=g=>g.filter(x=>x.ids.some(i=>included[i]))
  const labels={delivery:'Erogazioni',org:'Enti',place:'Luoghi'}
  if(groups.other.length)labels.other='Sede da verificare'
  tabs('#kinds',Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v+'  '+filter(groups[k]).length])),kind,k=>{kind=k;render()})
  if(!mapping)tabs('#views',{cards:'Schede',table:'Tabella'},view,k=>{view=k;render()})
  history.replaceState(null,'','?'+url)
  $('#switch').search='?'+url
  entries=filter(groups[kind]).map(g=>({...g,ids:g.ids.filter(i=>included[i])}))
  const ids=new Set(entries.flatMap(e=>e.ids))
  map?.filter(ids)
  const exportIds=[...ids].map(i=>rows[i].id).filter(Boolean)
  bindExport(root.dataset.id,exportIds,popup,queryScope)
  $('#total').textContent=(entries.length===1?'1 risultato':entries.length+' risultati')+(exportIds.length?'':' · Nessuna erogazione esportabile')+(mapping?' · '+[...ids].filter(i=>!rows[i].point).length+' senza posizione':'')
  results.scrollTop=0
  let previous
  const table=!mapping&&view==='table'
  const html=entries.map(({title,ids},n)=>{
   const r=rows[ids[0]],grouped=['org','place'].includes(kind)
   const meta=grouped?ids.length+' schede · '+r.name:[r.organization,r.address].filter(Boolean).join(' · ')
   const letter=initial(title)
   const heading=table||previous===letter?'':`<h2 id="letter${n}">${letter}</h2>`
   previous=letter
   if(table)return `<tr id="line${n}"><td><button class="plain" data-index="${n}">${esc(title)}</button></td><td>${esc(grouped?meta:r.organization)}</td><td>${esc(r.address)}</td><td>${esc(r.offers.join(' · '))}</td></tr>`
   const [icon,color]=symbolFor(r.category)
   const badge=!r.category?"":`<span class="category"><img alt="" src="${esc(document.body.dataset.assets)}/egi/categories/${icon}.svg">${esc(r.category)}</span>`
   const offers=tags([...new Set(ids.flatMap(i=>rows[i].offers))].slice(0,6))
   const details=grouped?esc(meta):[r.address,r.organization].filter(Boolean).map(x=>'<span>'+esc(x)+'</span>').join('')
   return heading+`<button class="record" data-index="${n}" style="--accent:${grouped?'#c2bbad':color}">
    ${grouped?'':badge}<strong>${esc(title)}</strong>${offers?'<div>'+offers+'</div>':''}${details}
    ${!grouped&&r.source?'<small>'+esc(r.source)+'</small>':''}</button>`

  }).join('')
  results.innerHTML=!html?'<p>Nessun risultato.</p>':table?`<table><thead><tr><th>Nome</th><th>${kind==='delivery'?'Ente':'Schede'}</th><th>Indirizzo</th><th>Prestazioni</th></tr></thead><tbody>${html}</tbody></table>`:html
  indexResults($('#letters'),results,entries,table)
 }
 query.oninput=render;render()
 if(mapping){
  const {makeTestMap}=await import('./egi-map.mjs')
  const points=groups.place.map(g=>({card:g.ids[0],members:g.ids,projection:{...rows[g.ids[0]],place:g.title}}))
  map=await makeTestMap(points,x=>open({ids:x.members,title:x.projection.place}),$('#credit'))
  map.filter(new Set(entries.flatMap(e=>e.ids)))
 }
}
const names={name:'Nome',address:'Indirizzo',organization:'Ente',prestations:'Prestazioni',description:'Descrizione',conditions:'Indicazioni di accesso',access:'Accesso',schedules:'Orari',contacts:'Contatti',phones:'Telefoni',costs:'Costi',lat:'Latitudine',lng:'Longitudine'}
async function queue(){
 let all=await api('/api/coda?'+params),kind='all',selection,groups,whole=false
 const panel=$('#review'),list=$('#groups'),query=$('#query')
 function render(){
  const found=all.filter(g=>matches(query.value,[...Object.values(g.fields),...g.items.flatMap(i=>[i.title,i.author])].join(' ')))
  const later=found.reduce((n,g)=>n+g.items.filter(i=>i.deferred).length,0)
  const filtered=found.map(g=>({...g,items:g.items.filter(i=>i.deferred===(kind==='later'))})).filter(g=>g.items.length)
  const count=k=>filtered.filter(g=>k==='all'||k==='later'||g.kind===k).reduce((n,g)=>n+g.items.length,0)
  tabs('#kinds',{all:'Tutte '+count('all'),agent:'Verifica agente '+count('agent'),report:'Segnalazioni '+count('report'),later:'Rimandate '+later},kind,k=>{kind=k;render()})
  groups=filtered.filter(g=>kind==='all'||kind==='later'||g.kind===kind)
  $('#total').textContent=(kind==='later'?'Rimandate · ':'Da valutare · ')+count(kind)
  if(!groups.some(g=>g.items.some(i=>i.id===selection))){
   whole=true
   selection=groups[0]?.items[0].id
  }
  list.innerHTML=groups.map(g=>`<div class="cluster" data-service="${esc(g.items[0].id)}"><h3><button aria-pressed="${whole&&g.items.some(i=>i.id===selection)}">${esc(g.fields.name)} <small>${g.items.length}</small></button></h3>${g.items.map(i=>`<button data-fid="${esc(i.id)}" aria-pressed="${!whole&&selection===i.id}"><small>${g.kind==='agent'?'Verifica agente':'Segnalazione'} ${i.priority==='high'?' · Priorità alta':''}</small><b>${esc(i.title)}</b>${esc(i.author)} · ${esc(i.date)}</button>`).join('')}</div>`).join('')
  const group=groups.find(g=>g.items.some(i=>i.id===selection))
  panel.onscroll=null
  if(!group){panel.innerHTML='<h2>Nessuna proposta in coda</h2>';return}
  const {fields:f,items}=group
  const seen=new Set()
  function decision(i){
   return `<div class="decision"><span>${i.stale?'Valori cambiati. Da riesaminare.':group.kind==='report'?'Crea il foglio senza pubblicare':Object.keys(i.changes).map(k=>names[k]).join(' · ')}</span>${group.kind==='agent'?`<button data-proof="${esc(i.id)}">Evidenze · ${i.evidence?.length||0}</button>`:''}<button data-do="defer">${i.deferred?'Riprendi':'Rimanda'}</button><button data-do="rejected">Rifiuta</button><button class="primary" data-do="accepted" ${i.stale?'disabled':''}>Accetta proposta</button></div>`
  }
  const blocks={}
  for(const key of Object.keys(names)){
   const changes=items.filter(i=>Object.hasOwn(i.changes,key))
   if(!changes.length)continue
   blocks[key]=changes.map(i=>{
    const [before,after]=i.changes[key],first=!seen.has(i.id);seen.add(i.id)
    return `<div class="delta ${!whole&&i.id===selection?'focus':''}" data-for="${esc(i.id)}">${authorLine(i.author,i.title)}
     ${inlineDiff(key,before,after)}
     ${first?'<p>'+esc(i.why)+'</p>':''}
     ${group.kind==='agent'&&first?decision(i):''}</div>`
   }).join('')
  }
  panel.innerHTML=publishedCard(f)+fields(f,{lat:'Latitudine',lng:'Longitudine'})+(group.kind==='report'?`<details><summary>Localizza la sede</summary><form id="locate" class="row"><label>Latitudine<input name="lat" value="${esc(f.lat)}" type="number" step="any" min="-90" max="90" required></label><label>Longitudine<input name="lng" type="number" value="${esc(f.lng)}" step="any" min="-180" max="180" required></label><button>Riassegna</button></form></details>`+decision(items[0]):'')
  attachFields(panel,blocks)
  bindSections(panel)
 }
 list.onclick=e=>{
  const cluster=e.target.closest('[data-service]');if(!cluster)return
  const el=e.target.closest('[data-fid]')
  whole=!el
  selection=el?.dataset.fid||cluster.dataset.service
  render()
  list.querySelector('[aria-pressed=true]')?.focus({preventScroll:true})
  panel.querySelector('.focus')?.scrollIntoView({block:'start'})
 }
 panel.onsubmit=async e=>{
  e.preventDefault()
  const item=all.flatMap(g=>g.items).find(i=>i.id===selection)
  try{
   await api('/api/coda/'+item.id+'/posizione',{...Object.fromEntries(new FormData(e.target)),revision:item.revision})
   all=await api('/api/coda?'+params);render()
  }catch(error){popup('Posizione da verificare',esc(error.message))}
 }
 panel.onclick=async e=>{
  const proof=e.target.dataset.proof
  if(proof){
   const item=groups.flatMap(g=>g.items).find(i=>i.id===proof)
   return popup('Evidenze · '+item.title,evidence(item))
  }
  const outcome=e.target.dataset.do;if(!outcome)return
  const id=e.target.closest("[data-for]")?.dataset.for||selection
  panel.querySelectorAll('button').forEach(b=>b.disabled=true)
  try{
   const item=all.flatMap(g=>g.items).find(i=>i.id===id)
   const url='/api/coda/'+encodeURIComponent(id)
   const r=outcome==='defer'?await api(url+'/rinvio',{deferred:!item.deferred}):await api(url,{outcome,revision:item.revision})
   all=await api('/api/coda?'+params);render()
   if(r.preparation)popup('Segnalazione accettata',`<a class="btn primary" href="/community/preparazioni/${r.preparation}/foglio">Apri foglio →</a>`)
  }catch(error){popup('Decisione da verificare',esc(error.message));render()}
 }
 query.oninput=render;render()
}
try{
 if($('#report'))report()
 if($('#directory'))await directory()
 if($('#review'))await queue()
}catch(e){$('#toast').hidden=false;$('#toast').textContent=e.message;console.error(e)}
