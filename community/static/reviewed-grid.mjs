/** Reuse the standalone grid, keyboard controls and rendering with a catalogue-bound worksheet. */
import {drawGrid} from './operator-grid.mjs'
import {association,guarded,originals} from './document-table.mjs'
import {floatingPreview} from './worksheet-preview.mjs'
import {offeringChoices,worksheetInterview,worksheetTools} from './worksheet-tools-menu.mjs'
import {civicDisplay,contactLists} from './service-card.mjs'

const filters={all:'Tutte le schede',ready:'Pronte',work:'Da lavorare',evidence:'Offerta',later:'Rinviate'}
const views={egi:'Schede EGI',work:'Copia di lavoro',raw:'Originale'}
const settings=new Map()

function display(row){
 const ext=row.body.extensions
 const form=ext.worksheet
 const deferred=ext.deferred
 const state=row.status==='ready'?'ready':deferred?'later':'evidence'
 const labels=(form.offer||'').split(';').map(x=>x.trim()).filter(Boolean)
 const additions=offeringChoices(row,null).additions
 const terms=additions.length?additions:labels
 const geo=ext.worksheet_geocoding
 const workingAddress=form.address||[form.street,form.number,form.postal_code,form.city].filter(Boolean).join(' ')
 const accepted=!ext.document.protected&&geo?.address===workingAddress?geo:null
 const point=accepted?.point
 const civic=point?.address_fields
 const postal=accepted?.postal_code||civic?.zip||form.postal_code||workingAddress.match(/\b(\d{5})\s+[^\d,]+$/)?.[1]
 const stops=accepted?.lines||[]
 const stopCount=new Set(stops.map(line=>line.stop_id||line.stop_name)).size
 const addressLine=ext.document.protected?'Posizione esclusa':point?civicDisplay(workingAddress):workingAddress
 return {...row,...form,terms,state,addressLine,geo:point?(point.precision==='street'?'Stima ANNCSU sulla via':'Riscontro ANNCSU'):'',
  street:civic?.street?civicDisplay(civic.street):form.street,number:civic?.civic||(accepted?.estimated&&accepted.requested_civic?accepted.requested_civic+' · non verificato':form.number),
  city:civic?.city?civicDisplay(civic.city):form.city,postal_code:postal,
  stops:stopCount?`${stopCount} ${stopCount===1?'fermata':'fermate'} · ${[...new Set(stops.map(line=>line.code).filter(Boolean))].join(', ')}`:'',
  coordinates:point?`${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`:'',
  why:filters[state],...contactLists(ext,row.body.contacts),labels,
  organization:form.organization||'',source:ext.document.record,contacts:form.contacts||[],modeLabel:row.body.places?.length?'In presenza':''}
}

function visible(row,key){
 return key==='all'||key===row.state||key==='work'&&row.state!=='ready'
}

export function reviewedGrid(options){
 const {main,p,api,esc,link,library,sheet,groups,labels,names,toast,refresh,params}=options
 const interview=worksheetInterview(options)
 const description=groups.find(([,field])=>field==='description')
 const sheetGroups=groups.flatMap(group=>{
  const [,field]=group
  if(field==='description')return []
  if(field==='addressLine')return [[group[0],field,[...group[2],['CAP','postal_code'],['Coordinate','coordinates']]]]
  if(field==='terms'&&description)return [[group[0],field,[...group[2],['Livelli dei corsi','course_levels']]],['Descrizione',...description.slice(1)]]
  return [group]
 })
 const rows=p.rows.map(display)
 const lookup=new Map(rows.map(row=>[row.key,{prep:p,row,index:0}]))
 const ready=rows.filter(r=>r.state==='ready').length
 const state=settings.get(p.id)||{tab:'egi',group:params.get('group')==='later'?'work':'all',q:'',open:[],x:0,y:0,
  selected:[],widths:{},filters:innerWidth>=900,guide:true,detail:0}
 settings.set(p.id,state)
 const base=sheet(p)
 let shown=[],raw=[],preview,toolbox
 const btn=(title,command,cls='')=>`<button type="button" class="${cls}" data-doc="${esc(command)}">${esc(title)}</button>`
 const history=state.workingHistory??={past:[],future:[],revision:p.rev}
 if(history.revision!==p.rev){
  history.past=[]
  history.future=[]
  history.revision=p.rev
 }
 function rememberChange(chosen,result){
  const before=new Set(chosen.map(row=>row.item))
  const versions=new Map(result.items.map(item=>[item.key,item.item_version]))
  const changed=rows.filter(row=>before.has(row.item_id)&&versions.has(row.key))
   .map(row=>({item:row.item_id,before:row.version,after:versions.get(row.key)}))
  if(changed.length)history.past.push(changed)
  if(history.past.length>25)history.past.shift()
  history.future=[]
  history.revision=result.revision
 }
 async function replay(redo){
  const from=redo?history.future:history.past
  const to=redo?history.past:history.future
  const step=from.at(-1)
  if(!step||history.revision!==p.rev)return
  const heads=new Map(rows.map(row=>[row.item_id,row.version]))
  const result=await api('/tools/history',{id:p.id,request_id:crypto.randomUUID(),operation:redo?'redo':'undo',
   rows:step.map(row=>({item:row.item,version:heads.get(row.item),restore:redo?row.after:row.before}))})
  from.pop()
  to.push(step)
  history.revision=result.revision
  await refresh()
  toast(redo?'Modifica ripetuta':'Modifica annullata')
 }
 function section(){
  const menu=document.querySelector('#operator-menu')
  const menuActions=menu?.querySelector('#worksheet-menu-actions')
  if(menuActions){
   menuActions.hidden=false
   menuActions.innerHTML=btn('Salva versione','freeze')
   menuActions.querySelectorAll('button').forEach(button=>{
    button.onclick=guarded(options,()=>{
     menu.hidePopover()
     document.querySelector('.operator-menu-button').focus()
     return action(button.dataset.doc)
    })
   })
  }
  const controls=Object.entries(filters).map(([key,title])=>{
   const count=rows.filter(r=>visible(r,key)).length
   return count||state.group===key?`<button data-doc="group:${key}" aria-pressed="${state.group===key}" class="${state.group===key?'on':''}">
    <span>${title}</span><b>${count}</b></button>`:''
  })
  const tabs=Object.entries(views).map(([k,label])=>btn(label,'view:'+k,state.tab===k?'on':'')).join('')
  const m=rows.length-ready
  main.innerHTML=`<div class="sheet reviewed">
   <div class="sheetTop row between wrap">
    <div class="row grow">${link('‹',library,'btn close')}
    <small>${rows.length} schede · <strong class="good">${ready} pronte</strong> · ${m} da lavorare · Revisione ${p.rev}</small></div>
    <div class="row wrap">${menuActions?'':btn(state.guide?'Disattiva guida':'Attiva guida','guide')}
      ${menuActions?'':btn('Salva versione','freeze','primary')}
      ${p.version?link('Cataloghi →',document.body.dataset.desk+'/cataloghi','btn'):''}
    </div></div>
   ${state.guide?`<div class="guide row"><div class="grow"><strong>${m?'Verifica l’offerta · '+m:'Schede pronte'}</strong>
    <small>${m?'Apri la scheda con l’occhio e controlla i dati prima di confermare.':'Salva una versione per confrontarla con un catalogo.'}</small></div>
    ${m?btn('Mostra righe','group:work','primary'):''}</div>`:''}
   <div class="tools">${btn('Filtri','filters',state.filters?'active':'')}<div class="tabs">${tabs}</div>
    <input type="search" aria-label="Cerca nel foglio" value="${esc(state.q)}" placeholder="Cerca nel foglio">
    <div class="grow"></div>
    <button type="button" class="worksheet-history-button" data-doc="undo" aria-label="Annulla" title="Annulla ultima modifica"${history.past.length?'':' disabled'}>↶</button>
    <button type="button" class="worksheet-history-button" data-doc="redo" aria-label="Ripeti" title="Ripeti modifica"${history.future.length?'':' disabled'}>↷</button>
    <button type="button" class="worksheet-tools-button" popovertarget="worksheet-tools">Strumenti
     <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
    </button>
    <div id="worksheet-tools" class="operator-menu worksheet-tools-popover" popover><button type="button" data-wand>Bacchetta magica</button><button type="button" data-geocoder>Geocoder</button>
     ${btn('Associa colonne','mapping')}${btn('Intervista','interview')}${btn('Individua informazioni','information')}${btn(state.guide?'Disattiva guida':'Attiva guida','guide')}</div>
    <button type="button" data-wand-cancel hidden>Annulla bacchetta</button>
    ${link('Riepilogo',base+'?riepilogo=1','plain')}</div>
   <div id="bulk"></div><div class="workspace">
    ${state.filters?`<aside class="filters"><div class="row between"><h3>Filtri</h3>${btn('×','filters','plain close')}</div>
     ${controls.slice(0,3).join('')}<div class="eyebrow">Da controllare</div>${controls.slice(3).join('')}
     ${m?btn('Verifica prossima scheda','next-review'):''}
     ${btn('Proponi livelli dei corsi','course-levels')}</aside>`:''}
    <div class="grid"></div></div>
   <div class="foot row between"><span id="shown"></span><span>${state.tab==='raw'?'Originale in sola lettura':'Salvato · Privato'}</span></div></div>`
  const root=main.querySelector('.sheet')
  toolbox=worksheetTools(options,root,state,()=>shown,()=>shown.filter(row=>state.selected.includes(row.row)),rememberChange)
  state.preview??={item:null,minimized:false}
  preview=floatingPreview({...options,interview},root,state.preview)
  const pinned=p.rows.find(row=>row.item_id===state.preview.item)
  if(pinned)void preview.show(pinned)
  const follow=event=>{
   if(!preview.isOpen())return
   const row=event.target.closest('.grid tbody tr[data-row]')
   if(row)void preview.show(p.rows[Number(row.dataset.row)-1])
  }
  root.onfocusin=follow
  root.onclick=event=>{
   follow(event)
   const target=event.target.closest('button[data-doc],button[data-action]')
   if(!target)return
   event.stopPropagation()
   guarded(options,()=>action(target.dataset.doc||target.dataset.action))({currentTarget:target})
  }
  root.querySelector('[type=search]').oninput=event=>{
   state.q=event.target.value
   state.y=0
   state.selected=[]
   grid()
  }
  root.onchange=event=>{
   if(event.target.matches('table input')){
    state.selected=event.target.id==='all'?event.target.checked?shown.map(r=>r.row):[]:
     [...root.querySelectorAll('tbody input:checked')].map(e=>Number(e.value))
    bulk()
   }
  }
  grid()
 }

 function grid(){
  const q=state.q.toLocaleLowerCase('it')
  shown=rows.filter(row=>visible(row,state.group)&&(!q||JSON.stringify(
   state.tab==='raw'?raw[row.row-1]:row.body.extensions.worksheet).toLocaleLowerCase('it').includes(q)))
  const g=main.querySelector('.grid')
  const remember=()=>{state.x=g.scrollLeft;state.y=g.scrollTop}
  drawGrid({g,visible:shown,raw,p,u:state,groups:sheetGroups,labels,names,decorated:r=>r,lookup,save:remember,remember})
  toolbox.refreshGrid()
  main.querySelector('#shown').textContent=shown.length+(shown.length===1?' scheda':' schede')
  bulk()
 }

 function bulk(){
  const selected=new Set(state.selected)
  const nodes=main.querySelectorAll('.grid tbody input')
  for(const node of nodes){
   node.checked=selected.has(Number(node.value))
   node.disabled=state.tab==='raw'
   node.closest('tr').classList.toggle('chosen',node.checked)
  }
  const all=main.querySelector('#all')
  if(all){
   all.checked=shown.length>0&&shown.every(row=>selected.has(row.row))
   all.disabled=state.tab==='raw'
  }
  main.querySelector('#bulk').innerHTML=selected.size?`<div class="bulk row wrap"><strong class="grow">${selected.size} selezionate</strong>
    ${btn('Rinvia','defer')}${btn('Riprendi','resume')}${btn('Deseleziona','clear','plain')}</div>`:''
 }

 async function setAside(defer){
  const before=rows.filter(r=>state.selected.includes(r.row))
  if(before.some(r=>r.status!=='partial'))throw Error('Seleziona solo le schede ancora da verificare.')
  const batch=before.map(r=>{
   const extensions={...r.body.extensions,deferred:defer}
   return {key:r.key,kind:'service',body:{...r.body,extensions},state:'partial',expected:r.version}
  })
  const result=await api('/save',{id:p.id,request_id:crypto.randomUUID(),rows:batch,reason:defer?'Rinvio':'Ripresa'})
  rememberChange(before.map(row=>({item:row.item_id})),result)
  state.selected=[]
  await refresh()
 }

 async function action(command){
  const [name,value]=command.split(':')
  if(name==='undo'||name==='redo')return replay(name==='redo')
  if(name==='peek'){
   const row=p.rows[Number(value.split(',')[1])-1]
   return preview.isOpen()?preview.show(row):preview.openModal(row)
  }
  if(name==='expand'){
   const i=Number(value)
   state.open=state.open.includes(i)?state.open.filter(k=>k!==i):[...state.open,i]
   return grid()
  }
  if(['guide','mapping','interview','information'].includes(name))main.querySelector('#worksheet-tools')?.hidePopover()
  if(name==='interview')return interview.open()
  if(name==='information'){
   const {findInformation}=await import('./worksheet-information.mjs')
   return findInformation(options,shown,shown.filter(row=>state.selected.includes(row.row)))
  }
  if(name==='course-levels')return toolbox.openCourseLevels()
  if(name==='next-review'){
   const next=shown.find(row=>row.state==='evidence')||rows.find(row=>row.state==='evidence')
   if(next)return preview.openModal(p.rows[next.row-1])
   toast('Nessuna scheda da verificare. Puoi riprendere le schede rinviate.')
   return
  }
  if(name==='guide')state.guide=!state.guide
  if(name==='filters')state.filters=!state.filters
  if(name==='group'||name==='view'){
   if(value==='raw')raw=await originals(options)
   if(name==='group'){state.group=value;state.q=''}
   else state.tab=value
   state.x=state.y=0
   state.selected=[]
  }
  if(name==='mapping')return association(options,rows[0].body.extensions.document.acquisition_id)
  if(name==='defer'||name==='resume')return setAside(name==='defer')
  if(name==='clear'){state.selected=[];return bulk()}
  if(name==='freeze'){
   const request_id=state.intent||crypto.randomUUID()
   state.intent=request_id
   await api('/freeze',{id:p.id,rev:p.rev,request_id})
   state.intent=null
   await refresh()
   toast('Versione privata salvata')
   return
  }
  section()
 }
 if(state.tab==='raw')state.tab='egi'
 state.selected=[]
 section()
 const sheetRoot=main.querySelector('.sheet.reviewed')
 const reviewItem=params.get('review_item')
 if(reviewItem){
  const row=p.rows.find(item=>item.item_id===reviewItem)
  params.delete('review_item')
  window.history.replaceState(null,'',location.pathname+(params.size?'?'+params:''))
  if(row)void preview.openModal(row).catch(error=>toast(error.message))
 }
 void interview.rule.then(rule=>{
  if(!rule||!sheetRoot?.isConnected)return
  for(const row of rows){
   const choices=offeringChoices(row,rule)
   row.terms=[...(choices.excluded||!rule.label?[]:[rule.label]),...choices.additions]
   row.categories=choices.excluded||!rule.category?[]:[rule.category]
  }
  if(main.querySelector('.sheet.reviewed')===sheetRoot)grid()
 })
}
