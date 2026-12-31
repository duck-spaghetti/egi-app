/** Group Community findings by card and review them in the shared service preview. */
import {$,desk,el,button,link,group,actions,guard,flash,dialog,reason,params} from './desk-client.mjs'
import {changes as diffParts} from './moderation-diff.mjs'
import {servicePreviewHTML} from './document-form.mjs'
import {bindSections,renderServiceCard} from './service-card.mjs'
import {escapeHtml as esc} from '/static/js/format.js'

const root=desk+'/api/reviewer', worksheetRoot=desk+'/api/worksheet'
const kind=$('#reviewer-kind'),scope=$('#reviewer-scope'),type=$('#reviewer-type')
const reports=$('#reviewer-reports'),panel=$('#reviewer-detail')
const label={catalogue:'Catalogo',preparation:'Preparazione'}
const states={open:'Da valutare',deferred:'Rinviato',dismissed:'Scartato',resolved:'Risolto'}
const types={correction:'Correzione',alert:'Alert'}
const fields={
 name:['Nome servizio','info','.service-title'], organization:['Ente','info','.service-summary'],
 description:['Descrizione','info'], offer:['Prestazioni','info','[data-map-field-group="prestations"]'],
 prestations:['Prestazioni','info','[data-map-field-group="prestations"]'],
 course_levels:['Livelli dei corsi','info'], access:['Accesso','info','[data-map-field-group="conditions"]'],
 application_process:['Accesso','info','[data-map-field-group="conditions"]'],
 eligibility:['Destinatari','info','[data-map-field-group="conditions"]'], audience:['Destinatari','info'],
 fees:['Costi','info','[data-map-field-group="costs"]'], cost:['Costi','info'],
 hours:['Orari','orari','[data-map-field-group="schedules"]'], schedules:['Orari','orari','[data-map-field-group="schedules"]'],
 contacts:['Contatti','contatti'], phone:['Telefono','contatti'], phones:['Telefoni','contatti'],
 email:['Email','contatti'], site:['Siti','contatti'], website:['Sito web','contatti'],
 address:['Indirizzo','arrivare'], street:['Via','arrivare'], number:['Civico','arrivare'],
 city:['Comune','arrivare'], postal_code:['CAP','arrivare'], coordinates:['Coordinate','arrivare'],
}
const fieldInfo=key=>Object.hasOwn(fields,key)?fields[key]:[key.replaceAll('_',' '),'info']
let available=[],rows=[],generation=0,selection=0,active
let pendingRead=Promise.resolve()

async function request(path,data,base=root){
 const options={cache:'no-store',redirect:'error'}
 if(data)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json',
  'X-EGI-CSRF':document.body.dataset.csrf},body:JSON.stringify(data)})
 async function send(){
  let response=await fetch(base+path,options)
  // Read snapshots can conflict when another request refreshes the same session.
  if(!data&&response.status===409)response=await fetch(base+path,options)
  if(!response.ok)throw response.status
  return response.json()
 }
 if(data)return send()
 const result=pendingRead.then(send)
 pendingRead=result.catch(()=>{})
 return result
}
const scopes=()=>available.filter(target=>kind.value==='all'||target.kind===kind.value)
const path=target=>'/'+target.kind+'/'+target.id
const matches=finding=>type.value==='all'||finding.kind===type.value

function destinations(){
 const old=scope.value
 scope.replaceChildren(new Option('Tutte le destinazioni',''),...scopes().map(target=>new Option(target.title,target.id)))
 if(scopes().some(target=>target.id===old))scope.value=old
}

async function list(preferredReport){
 const ticket=++generation
 selection++
 panel.replaceChildren()
 reports.replaceChildren(el('p','Caricamento…','muted'))
 const chosen=scopes().filter(target=>!scope.value||target.id===scope.value)
 const incoming=[]
 for(const target of chosen){
  if(ticket!==generation)return
  try{
   for(const row of await request(path(target)))incoming.push({row,target})
  }catch(error){
   if(ticket!==generation)return
   if(error===403||error===404)continue
   reports.replaceChildren(el('p','Impossibile caricare i rilievi.','muted'),
    button('Riprova',()=>list(preferredReport)))
   return
  }
 }
 if(ticket!==generation)return
 rows=incoming.sort((a,b)=>b.row.created_at.localeCompare(a.row.created_at))
 await showGroups(preferredReport)
}

async function showGroups(preferredReport){
 const cards=new Map()
 for(const {row,target} of rows){
  const findings=row.findings.filter(matches)
  if(!findings.length)continue
  const key=target.kind+'/'+target.id+'/'+row.item
  if(!cards.has(key))cards.set(key,{key,name:row.name,target,reports:[]})
  cards.get(key).reports.push({id:row.report_id,findings})
 }
 reports.replaceChildren()
 for(const card of cards.values()){
  const entry=el('section','','reviewer-card-group')
  const heading=el('h3')
  const choose=button('',()=>inspect(card),'reviewer-card-title')
  choose.append(el('strong',card.name))
  if(!scope.value)choose.append(el('small',card.target.title))
  heading.append(choose)
  entry.append(heading)
  const findings=el('ul','','reviewer-finding-list')
  for(const finding of card.reports.flatMap(report=>report.findings)){
   const item=el('li')
   const open=button('',()=>inspect(card,finding.id),'reviewer-finding-link')
   open.dataset.finding=finding.id
   const title=el('span','','reviewer-finding-title')
   title.append(el('span',types[finding.kind],'badge reviewer-kind is-'+finding.kind),
    el('span',fieldInfo(finding.field)[0]))
   open.append(title,el('small',states[finding.state]||finding.state))
   item.append(open)
   findings.append(item)
  }
  entry.append(findings)
  card.element=entry
  reports.append(entry)
 }
 const preferred=[...cards.values()].find(card=>card.reports.some(report=>report.id===preferredReport))
 const chosen=preferred||cards.get(active)||cards.values().next().value
 if(chosen)await inspect(chosen)
 else{
  selection++
  active=null
  reports.append(el('p','Nessun rilievo per questi filtri.','muted'))
  panel.replaceChildren()
 }
}

function cataloguePreview(card,sections){
 const address=card.place?.address?.display||card.place?.address?.line||card.place?.name||''
 const conditions=[...(card.conditions||[])]
 for(const [type,text] of [['access',card.application_process],['audience',card.eligibility]]){
  if(text&&!conditions.some(condition=>condition.text===text))conditions.push({type,text})
 }
 const detail={...card,conditions,prestations:(card.prestations||[]).map(offer=>({...offer,label:offer.label||offer.code})),
  contacts:(card.contacts||[]).map(contact=>({...contact,channel:contact.channel==='web'?'website':contact.channel,evidence:contact.evidence||[]}))}
 const poi={id:card.id,title:card.name,address,onsite:!!address,raw:{name:card.name,
  data_status:'egi_canonical_provisional',sources:[],r2_detail:detail,organizers:card.organizations||[]}}
 if(detail.schedules?.length)sections.add('orari')
 if(detail.contacts.length)sections.add('contatti')
 if(address)sections.add('arrivare')
 return renderServiceCard(poi,{}, {visible:sections})
}

async function inspect(card,focusId){
 const ticket=++selection
 active=card.key
 for(const entry of reports.children)entry.classList.toggle('is-selected',entry===card.element)
 for(const entry of reports.querySelectorAll('.reviewer-card-title')){
  if(card.element.contains(entry))entry.setAttribute('aria-current','true')
  else entry.removeAttribute('aria-current')
 }
 for(const entry of reports.querySelectorAll('.reviewer-finding-link')){
  if(entry.dataset.finding===focusId)entry.setAttribute('aria-current','location')
  else entry.removeAttribute('aria-current')
 }
 panel.replaceChildren(el('p','Caricamento…','muted'))
 const {target}=card
 const snapshots=[]
 for(const report of card.reports){
  if(ticket!==selection)return
  snapshots.push(await request(path(target)+'/'+report.id))
 }
 if(ticket!==selection)return
 const {worksheet,card:listing,item_id}=snapshots[0]
 const findings=snapshots.flatMap(data=>data.entries.filter(entry=>matches(entry.body)).map(entry=>({data,entry})))
 const sections=new Set(['info',...findings.map(({entry})=>fieldInfo(entry.body.field)[1])])
 let html=''
 if(worksheet?.body?.extensions?.document&&worksheet.body.extensions.worksheet){
  const api=async url=>{
   try{return await request(url,null,worksheetRoot)}
   catch(error){
    if(![403,404,409].includes(error))throw error
    return {address:'',original_address:''}
   }
  }
  html=await servicePreviewHTML({p:{id:target.id},api,esc},worksheet,worksheet.rule,sections)
 }else if(listing||worksheet){
  html=cataloguePreview(listing||worksheet.body,sections)
 }
 if(ticket!==selection)return
 panel.replaceChildren()
 const toolbar=el('div','','reviewer-preview-toolbar')
 toolbar.append(el('small',label[target.kind]+' · '+target.title,'muted'))
 if(target.kind==='preparation'){
  toolbar.append(link('Apri scheda',desk+'/preparazioni/'+target.id+'/foglio?review_item='+encodeURIComponent(item_id)))
 }
 panel.append(toolbar)
 if(html)panel.insertAdjacentHTML('beforeend',html)
 else panel.append(el('h2',card.name),el('p','Anteprima della scheda non disponibile.','muted'))
 const tails=new Map()
 for(const {data,entry} of findings){
  const field=entry.body.field
  const [,section,selector]=fieldInfo(field)
  const targetNode=panel.querySelector('[data-review-field="'+CSS.escape(field)+'"]')||
   (selector&&panel.querySelector(selector))
  const host=panel.querySelector('#sec-'+section)||panel.querySelector('#sec-info')||panel
  const note=findingBox(card,data,entry)
  const last=tails.get(targetNode)
  if(last)last.after(note)
  else if(targetNode){
   const anchor=targetNode.matches('h4')&&targetNode.nextElementSibling?targetNode.nextElementSibling:targetNode
   anchor.after(note)
  }else host.append(note)
  if(targetNode)tails.set(targetNode,note)
 }
 if(html)bindSections(panel)
 else panel.scrollTop=0
 if(focusId){
  const selected=document.getElementById('reviewer-finding-'+focusId)
  selected?.focus({preventScroll:true})
  if(selected)panel.scrollTop+=selected.getBoundingClientRect().top-panel.getBoundingClientRect().top-50
 }
}

function findingBox(card,data,entry){
 const {target}=card
 const finding=entry.body, correction=finding.kind==='correction'
 const section=group((correction?'Correzione puntuale':'Alert')+' · '+fieldInfo(finding.field)[0])
 section.classList.add('reviewer-finding','is-'+finding.kind)
 section.id='reviewer-finding-'+entry.entry_id
 section.dataset.report=data.report_id
 section.tabIndex=-1
 section.append(el('p',(entry.model||'Revisore EGI · modello non registrato')+' · '+
  (states[entry.state]||entry.state),'reviewer-attribution'))
 if(entry.stale)section.append(el('p','Da riverificare · il valore o il riscontro è cambiato.','note'))
 section.append(el('p',finding.reason))
 if(correction){
  const diff=el('dl','','reviewer-diff')
  const before=el('dd','','reviewer-before'),after=el('dd','','reviewer-after')
  if(!finding.before)before.append('Campo vuoto')
  for(const {kind,text} of diffParts(finding.before,finding.after)){
   if(kind==='same'){before.append(text);after.append(text)}
   else if(kind==='del')before.append(el('del',text))
   else after.append(el('ins',text))
  }
  diff.append(el('dt','Prima'),before,el('dt','Dopo'),after)
  section.append(diff)
 }
 const sources=el('details')
 sources.append(el('summary','Riscontri originali'))
 for(const source of finding.citations){
  sources.append(el('p',source.column+' · '+source.record,'muted'),el('blockquote',source.quote))
 }
 section.append(sources)
 const controls=actions()
 function action(decision,title,isApply=false){
  controls.append(button(title,()=>{
   const request_id=crypto.randomUUID()
   dialog(title,[reason],title,values=>request('/decision',{kind:target.kind,scope:target.id,report:data.report_id,entry:entry.entry_id,
    revision:data.revision,request_id,decision,reason:values.reason}),async result=>{
     await list(data.report_id)
     flash(result.status==='stale'?'Da riverificare · la scheda o la fonte è cambiata.':'Decisione registrata.',result.status!=='stale')
    },isApply?'La correzione verrà salvata nella scheda di lavoro.':'')
  },isApply?'primary':''))
 }
 if(entry.state==='open'){
  if(correction&&!entry.stale)action('apply','Applica correzione',true)
  action('defer','Rinvia')
  action('dismiss','Scarta')
 }else if(entry.state==='deferred')action('resume','Riprendi')
 section.append(controls)
 return section
}

export async function start(){
 available=await request('/scopes')
 const target=available.find(row=>row.id===params.get('review_scope'))
 if(target)kind.value=target.kind
 destinations()
 if(target)scope.value=target.id
 kind.onchange=guard(async()=>{destinations();await list()})
 scope.onchange=guard(()=>list())
 type.onchange=guard(()=>showGroups())
 await list(params.get('review_report'))
}
