/** Reuse the standalone grid, keyboard controls and rendering with a catalogue-bound worksheet. */
import {drawGrid} from './operator-grid.mjs'
import {association,guarded,originals} from './document-table.mjs'
import {editService} from './document-form.mjs'

const filters={all:'Tutte le schede',ready:'Pronte',work:'Da lavorare',evidence:'Offerta',later:'Rinviate'}
const views={egi:'Schede EGI',work:'Copia di lavoro',raw:'Originale'}
const settings=new Map()

function display(row){
 const ext=row.body.extensions
 const form=ext.worksheet
 const deferred=ext.deferred
 const state=row.status==='ready'?'ready':deferred?'later':'evidence'
 const terms=(form.offer||'').split(';').map(x=>x.trim()).filter(Boolean)
 const addressLine=ext.document.protected?'Posizione esclusa':[form.street,form.number,form.city].filter(Boolean).join(' ')
 return {...row,...form,terms,state,addressLine,why:filters[state],phone:[],email:[],site:[],labels:terms,
  organization:form.organization||'',source:ext.document.record,contacts:[],modeLabel:row.body.places?.length?'In presenza':''}
}

function visible(row,key){
 return key==='all'||key===row.state||key==='work'&&row.state!=='ready'
}

export function reviewedGrid(options){
 const {main,p,api,esc,link,library,sheet,groups,labels,names,toast,refresh,params}=options
 const rows=p.rows.map(display)
 const lookup=new Map(rows.map(row=>[row.key,{prep:p,row,index:0}]))
 const ready=rows.filter(r=>r.state==='ready').length
 const state=settings.get(p.id)||{tab:'egi',group:params.get('group')==='later'?'work':'all',q:'',open:[],x:0,y:0,
  selected:[],widths:{},filters:innerWidth>=900,guide:true,detail:0}
 settings.set(p.id,state)
 const base=sheet(p)
 let shown=[],raw=[]
 const btn=(title,command,cls='')=>`<button type="button" class="${cls}" data-doc="${esc(command)}">${esc(title)}</button>`
 function section(){
  const controls=Object.entries(filters).map(([key,title])=>{
   const count=rows.filter(r=>visible(r,key)).length
   return count||state.group===key?`<button data-doc="group:${key}" aria-pressed="${state.group===key}" class="${state.group===key?'on':''}">
    <span>${title}</span><b>${count}</b></button>`:''
  })
  const tabs=Object.entries(views).map(([k,label])=>btn(label,'view:'+k,state.tab===k?'on':'')).join('')
  const m=rows.length-ready
  main.innerHTML=`<div class="sheet reviewed">
   <div class="sheetTop row between wrap"><div class="grow">
    <div class="row">${link('‹',library,'btn close')}<h1>${esc(p.displayName)}</h1></div>
    <small>${rows.length} schede · <strong class="good">${ready} pronte</strong> · ${m} da lavorare · Revisione ${p.rev}</small></div>
    <div class="row wrap">${btn(state.guide?'Disattiva guida':'Attiva guida','guide',state.guide?'guided':'')}
      ${state.undo?btn('↶ Annulla','undo'):''}
      ${btn('Salva versione','freeze','primary')}
      ${p.version?link('Cataloghi →',document.body.dataset.desk+'/cataloghi','btn'):''}
    </div></div>
   ${state.guide?`<div class="guide row"><div class="grow"><strong>${m?'Verifica l’offerta · '+m:'Schede pronte'}</strong>
    <small>${m?'Apri la scheda con l’occhio e controlla i dati prima di confermare.':'Salva una versione per confrontarla con un catalogo.'}</small></div>
    ${m?btn('Mostra righe','group:work','primary'):''}</div>`:''}
   <div class="tools">${btn('Filtri','filters',state.filters?'active':'')}<div class="tabs">${tabs}</div>
    <input type="search" aria-label="Cerca nel foglio" value="${esc(state.q)}" placeholder="Cerca nel foglio">
    <div class="grow"></div>${btn('Associa colonne','mapping')}
    ${link('Riepilogo',base+'?riepilogo=1','plain')}</div>
   <div id="bulk"></div><div class="workspace">
    ${state.filters?`<aside class="filters"><div class="row between"><h3>Filtri</h3>${btn('×','filters','plain close')}</div>
     ${controls.slice(0,3).join('')}<div class="eyebrow">Da controllare</div>${controls.slice(3).join('')}</aside>`:''}
    <div class="grid"></div></div>
   <div class="foot row between"><span id="shown"></span><span>${state.tab==='raw'?'Originale in sola lettura':'Salvato · Privato'}</span></div></div>`
  const root=main.querySelector('.sheet')
  root.onclick=event=>{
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
  drawGrid({g,visible:shown,raw,p,u:state,groups,labels,names,decorated:r=>r,lookup,save:remember,remember})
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

 async function setAside(undo,defer){
  const before=rows.filter(r=>state.selected.includes(r.row))
  if(!undo&&before.some(r=>r.status!=='partial'))throw Error('Seleziona solo le schede ancora da verificare.')
  const batch=undo?state.undo:before.map(r=>{
   const extensions={...r.body.extensions,deferred:defer}
   return {key:r.key,kind:'service',body:{...r.body,extensions},state:'partial',expected:r.version}
  })
  const result=await api('/save',{id:p.id,request_id:crypto.randomUUID(),rows:batch,
    reason:undo?'Annullamento':defer?'Rinvio':'Ripresa'})
  state.undo=undo?null:before.map(r=>({key:r.key,kind:'service',body:r.body,state:r.status,
    expected:result.items.find(item=>item.key===r.key).item_version}))
  state.selected=[]
  await refresh()
 }

 async function action(command){
  const [name,value]=command.split(':')
  if(name==='peek')return editService(options,p.rows[Number(value.split(',')[1])-1])
  if(name==='expand'){
   const i=Number(value)
   state.open=state.open.includes(i)?state.open.filter(k=>k!==i):[...state.open,i]
   return grid()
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
  if(name==='defer'||name==='resume'||name==='undo')return setAside(name==='undo',name==='defer')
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
}
