/** Bind the column cursor, local geocoder and operator job panel to one worksheet. */
import {guarded} from './document-table.mjs'
import {geographicEvidence,proposedContacts} from './service-card.mjs'

const fieldNames={addressLine:'address',terms:'offer',labels:'offer'}
const outcomes={changed:'Proposta',unchanged:'Invariato',missing:'Vuoto',review:'Da verificare',unsupported:'Nessuna regola disponibile',
 found:'Posizione trovata',failed:'Ricerca non riuscita',unavailable:'Servizio non disponibile',outside_coverage:'Fuori copertura',
 missing_number:'Civico mancante',review_address:'Indirizzo da verificare',protected:'Posizione riservata',stale:'Riga modificata',ambiguous:'Più posizioni possibili',
 deferred:'In attesa'}
const statuses={queued:'In coda',running:'In corso',finished:'Terminato'}
const ref=row=>({item:row.item_id,version:row.version})
const resultRef=row=>({item:row.item,version:row.version})

export function worksheetTools(options,root,state,getShown,getSelected,rememberChange){
 const {api,p,esc,modal,dialog,refresh,toast}=options
 const tools=root.querySelector('#worksheet-tools')
 const button=root.querySelector('.worksheet-tools-button')
 const cancel=root.querySelector('[data-wand-cancel]')
 let mode=false
 function setMode(active){
  mode=active
  root.classList.toggle('has-wand',active)
  if(active)document.addEventListener('keydown',escape,true)
  else document.removeEventListener('keydown',escape,true)
  cancel.hidden=!active
  for(const heading of root.querySelectorAll('th[data-tool-column]')){
   if(heading.querySelector('button'))continue
   if(active)heading.tabIndex=0
   else heading.removeAttribute('tabindex')
  }
 }
 tools.querySelector('[data-wand]').onclick=()=>{
  tools.hidePopover()
  setMode(true)
  root.querySelector('th[data-tool-column]')?.focus()
 }
 cancel.onclick=()=>{setMode(false);button.focus()}
 function escape(event){
  if(!root.isConnected){setMode(false);return}
  if(mode&&event.key==='Escape'){
   event.preventDefault()
   event.stopPropagation()
   cancel.click()
  }
 }
 root.addEventListener('focusin',()=>setMode(mode))
 function choose(event){
  if(!mode||event.target.closest('.grip'))return
  const heading=event.target.closest('th[data-tool-column]')
  if(!heading)return
  event.preventDefault()
  event.stopImmediatePropagation()
  setMode(false)
  const column=heading.dataset.toolColumn
  const working=state.tab!=='raw'
  return openWand(working?(fieldNames[column]||column):column,heading,working?'working':'original')
 }
 function openWand(column,trigger,view='working'){
  const chosen=getSelected()
  const scope=chosen.length?chosen:getShown()
  if(scope.length>200){toast('Seleziona fino a 200 righe.');return}
  const rows=scope.map(ref)
  return showWand({id:p.id,rows,column,view},trigger)
 }
 root.addEventListener('click',choose,true)
 root.addEventListener('keydown',event=>{
  if(['Enter',' '].includes(event.key))choose(event)
 },true)

 async function showWand(body,heading,settings={}){
  if(!body.rows.length){toast('Nessuna riga disponibile.');return}
  modal('Bacchetta magica','<p>Preparo l’anteprima…</p>')
  try{
   const {rows,saved_day_dash}=await api('/tools/wand/preview',body)
   if(!root.isConnected||!dialog.open||!dialog.textContent.includes('Preparo l’anteprima…'))return
   const field=rows.find(row=>row.field)?.field||heading.dataset.toolColumn
   const proposals=rows.filter(row=>row.status==='changed')
   const ambiguous=rows.some(row=>row.parsed?.some(part=>part.ambiguous))
   const dashOptions=(value,empty)=>[['',empty],['list','Solo i giorni indicati'],['range','Da… a… (giorni inclusi)']]
    .map(([id,label])=>`<option value="${id}"${value===id?' selected':''}>${label}</option>`).join('')
   const form=rows.map((row,i)=>{
    const empty=row.status==='missing'&&!row.original
    const hasDash=row.parsed?.some(part=>part.ambiguous)
    const result=field==='Contatti'&&row.parsed?.length?proposedContacts(row.parsed):row.parsed?.length?`<ul class="worksheet-tool-parsed nativeService">${row.parsed.map(field=>
     `<li class="r2-hours-row"><strong>${esc(field.label)}</strong><span>${esc(field.value)}</span>${field.note&&!hasDash?`<small>${esc(field.note)}</small>`:''}</li>`).join('')}</ul>`:
     `<div class="worksheet-tool-value">${esc(row.value||'—')}</div>`
    return `<tr${empty?' class="empty-value"':''}><td class="worksheet-wand-source"><strong>${esc(row.name)}</strong>${empty?'<span class="muted"> · —</span>':`<button type="button" class="worksheet-tool-value worksheet-wand-original"
     aria-label="Testo originale · ${esc(row.name)}" aria-expanded="false">${esc(row.original||'—')}</button>`}</td>
     <td><small>${esc(row.status==='ambiguous'?'Trattino ambiguo':outcomes[row.status]||row.status)}</small>${empty?'':result}
     ${hasDash?`<label class="worksheet-day-choice">Trattino in questa riga
      <select aria-label="Trattino · ${esc(row.name)}" data-row-dash="${esc(row.item)}">${dashOptions(body.row_day_dashes?.[row.item]||'', 'Usa la regola generale')}</select></label>`:''}
     ${row.status==='changed'?`<label><input type="checkbox" value="${i}"${settings.excluded?.has(row.item)?'':' checked'}> Applica questa proposta</label>`:''}</td></tr>`
   }).join('')
   const rule=body.day_dash||saved_day_dash||''
   modal('Bacchetta magica',`<p>${rows.length} righe in anteprima · ${proposals.length} proposte</p>
    ${ambiguous?`<fieldset class="worksheet-day-question"><legend>Il trattino indica solo i giorni scritti o un intervallo?</legend>
     <label>Per le righe di questa anteprima <select data-day-dash>${dashOptions(rule,'Da decidere')}</select></label>
     <label class="row"><input type="checkbox" data-remember-dash ${settings.remember?'checked':''}> Ricorda la scelta per la preparazione</label>
     <button type="button" data-preview-dash>Aggiorna anteprima</button></fieldset>`:''}
    <div class="worksheet-tool-compare worksheet-wand-compare"><table><thead><tr><th>Valori originali</th>
    <th>${esc(field)} · Campo EGI</th></tr></thead><tbody>${form}</tbody></table></div>
    <div class="row actions"><button data-action="close" type="button" class="plain">Torna al foglio</button>
    ${proposals.length?'<button type="button" class="primary" data-apply-wand>Applica al foglio</button>':''}</div>
    ${proposals.length||ambiguous?'':'<p>Nessuna modifica da applicare.</p>'}`)
   const compare=dialog.querySelector('.worksheet-wand-compare')
   let expanded
   function collapse(){
    if(!expanded)return
    expanded.setAttribute('aria-expanded','false')
    expanded=null
   }
   function onClick(event){
    if(!compare.isConnected){document.removeEventListener('click',onClick,true);return}
    const cell=event.target.closest('.worksheet-wand-original')
    const reopen=cell&&compare.contains(cell)&&cell!==expanded
    collapse()
    if(reopen){expanded=cell;cell.setAttribute('aria-expanded','true')}
   }
   document.addEventListener('click',onClick,true)
   dialog.addEventListener('close',()=>document.removeEventListener('click',onClick,true),{once:true})
   compare.onkeydown=event=>{
    if(event.key==='Escape'&&expanded){event.preventDefault();event.stopPropagation();collapse()}
   }
   const apply=dialog.querySelector('[data-apply-wand]')
   const refreshDash=dialog.querySelector('[data-preview-dash]')
   const getDashes=()=>Object.fromEntries([...dialog.querySelectorAll('[data-row-dash]')].filter(node=>node.value)
    .map(node=>[node.dataset.rowDash,node.value]))
   const exclude=()=>new Set([...dialog.querySelectorAll('tbody input:not(:checked)')].map(node=>rows[Number(node.value)].item))
   const remember=()=>!!dialog.querySelector('[data-remember-dash]')?.checked
   if(refreshDash)refreshDash.onclick=()=>void showWand({...body,day_dash:dialog.querySelector('[data-day-dash]').value||null,
    row_day_dashes:getDashes()},heading,{remember:remember(),excluded:exclude()})
   const request_id=crypto.randomUUID()
   if(apply)apply.onclick=guarded(options,async()=>{
    const chosen=[...dialog.querySelectorAll('tbody input:checked')].map(node=>resultRef(rows[Number(node.value)]))
    if(!chosen.length)throw Error('Seleziona almeno una proposta.')
    const selectedRule=dialog.querySelector('[data-day-dash]')?.value||''
    if(ambiguous&&(selectedRule!==rule||JSON.stringify(getDashes())!==JSON.stringify(body.row_day_dashes||{})))
     throw Error('Aggiorna l’anteprima prima di applicare la nuova interpretazione.')
    if(remember()&&!selectedRule)throw Error('Scegli una regola generale da ricordare.')
    const saved=await api('/tools/wand/apply',{...body,rows:chosen,request_id,
     day_dash:ambiguous?selectedRule||null:null,remember_day_dash:remember()})
    rememberChange(chosen,saved)
    dialog.close()
    await refresh()
    toast('Proposte salvate nella copia di lavoro')
   })
  }catch(error){if(dialog.open)dialog.querySelector('.error').textContent=error.message}
 }

 function openGeocoder(){
  tools.hidePopover()
  const picked=new Set(getSelected().map(row=>row.item_id))
  const rows=getShown()
  const labels=rows.map((row,index)=>`<label class="row"><input type="checkbox" value="${index}"
    ${picked.has(row.item_id)?'checked':''}> ${esc(row.name||'Riga '+row.row)}</label>`).join('')
  modal('Geocoder',`<p>Scegli le righe per verificare l’indirizzo, cercare le coordinate e trovare le fermate e le linee vicine.</p>
   <div class="row between"><button type="button" data-geo-all>Seleziona visibili</button>
    <small data-geo-count aria-live="polite"></small></div>
   <div class="worksheet-geo-selection">${labels||'<p>Nessuna riga visibile.</p>'}</div>
   <p>Catalogo locale di Roma · fino a 200 righe per lavoro.</p>
   <div class="row actions"><button data-action="close" type="button" class="plain">Annulla</button>
   <button type="button" class="primary" data-start-geocoder>▶ Avvia</button></div>`)
  const list=dialog.querySelector('.worksheet-geo-selection')
  const count=dialog.querySelector('[data-geo-count]')
  const submit=dialog.querySelector('[data-start-geocoder]')
  const checked=()=>[...list.querySelectorAll('input:checked')].map(node=>rows[Number(node.value)])
  function updateCount(){
   const size=checked().length
   count.textContent=size===1?'1 riga selezionata':size+' righe selezionate'
   submit.disabled=size<1||size>200
  }
  list.onchange=updateCount
  dialog.querySelector('[data-geo-all]').onclick=()=>{
   const all=checked().length===rows.length
   list.querySelectorAll('input').forEach(node=>{node.checked=!all})
   updateCount()
  }
  updateCount()
  const request_id=crypto.randomUUID()
  submit.onclick=guarded(options,async()=>{
   const selection=checked()
   if(selection.length<1||selection.length>200)throw Error('Scegli da 1 a 200 righe.')
   await api('/tools/geocoder',{id:p.id,rows:selection.map(ref),request_id})
   dialog.close()
   toast('Geocoding aggiunto a Lavori in coda')
   clearTimeout(timer)
   void poll()
  })
 }
 tools.querySelector('[data-geocoder]').onclick=openGeocoder

 const panel=document.createElement('aside')
 panel.className='worksheet-floating-preview worksheet-job-panel'
 panel.setAttribute('aria-label','Lavori in coda')
 panel.hidden=true
 panel.innerHTML=`<div class="worksheet-floating-controls"><button type="button" data-job-move aria-label="Sposta coda (anche con le frecce)">⠿</button>
  <div class="worksheet-floating-caption"><strong>Lavori in coda</strong></div>
  <button type="button" data-job-min aria-label="Minimizza coda">−</button>
  <button type="button" data-job-close aria-label="Chiudi coda">×</button></div>
  <div class="worksheet-job-body" aria-live="polite"></div><small class="worksheet-min-label" hidden>Coda lavori</small>`
 root.append(panel)
 const content=panel.querySelector('.worksheet-job-body')
 const frame=panel.querySelector('.worksheet-floating-controls')
 const min=panel.querySelector('[data-job-min]')
 const move=panel.querySelector('[data-job-move]')
 let timer,loading=false,jobs=[],drag
 const operator=document.querySelector('.operator-menu-button')
 const indicator=document.querySelector('.worksheet-job-indicator')||document.createElement('button')
 indicator.type='button'
 indicator.className='worksheet-job-indicator'
 indicator.innerHTML='<span aria-hidden="true" class="worksheet-job-icon">◷</span><span class="worksheet-job-spin" hidden></span><span class="worksheet-job-badge" hidden></span>'
 operator?.before(indicator)
 const seen=state.reviewedJobs??=new Set()
 function updateIndicator(){
  const active=jobs.some(job=>job.status!=='finished')
  const unread=jobs.filter(job=>job.status==='finished'&&!seen.has(job.id)).length
  indicator.querySelector('.worksheet-job-spin').hidden=!active
  indicator.querySelector('.worksheet-job-icon').hidden=active
  const badge=indicator.querySelector('.worksheet-job-badge')
  badge.hidden=!unread
  badge.textContent=String(unread)
  const status=[active?'geocoding in corso':'',unread?unread+' risultati pronti':''].filter(Boolean).join(' · ')
  indicator.setAttribute('aria-label',status?'Lavori in coda · '+status:'Lavori in coda')
  indicator.title=indicator.getAttribute('aria-label')
 }
 updateIndicator()
 function place(x,y){
  const bounds=panel.getBoundingClientRect()
  panel.style.setProperty('--preview-x',Math.max(8,Math.min(x,innerWidth-bounds.width-8))+'px')
  panel.style.setProperty('--preview-y',Math.max(8,Math.min(y,innerHeight-bounds.height-8))+'px')
 }
 frame.onpointerdown=event=>{
  if(event.button!==0||event.target.closest('button:not([data-job-move])'))return
  const bounds=panel.getBoundingClientRect()
  drag=[event.clientX-bounds.x,event.clientY-bounds.y]
  frame.setPointerCapture(event.pointerId)
 }
 frame.onpointermove=event=>{if(drag)place(event.clientX-drag[0],event.clientY-drag[1])}
 frame.onlostpointercapture=()=>{drag=null}
 move.onkeydown=event=>{
  const offset={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]}[event.key]
  if(!offset)return
  event.preventDefault()
  const bounds=panel.getBoundingClientRect()
  place(bounds.x+offset[0],bounds.y+offset[1])
 }
 min.onclick=()=>{
  const minimized=panel.classList.toggle('is-minimized')
  content.hidden=minimized
  panel.querySelector('.worksheet-min-label').hidden=!minimized
  frame.querySelector('.worksheet-floating-caption').hidden=minimized
  min.textContent=minimized?'+':'−'
  min.setAttribute('aria-label',minimized?'Ripristina coda':'Minimizza coda')
 }
 panel.querySelector('[data-job-close]').onclick=()=>{panel.hidden=true;indicator.setAttribute('aria-expanded','false');indicator.focus()}
 async function poll(){
  if(loading||!root.isConnected)return
  loading=true
  try{
   if(document.hidden||dialog.open)return
   const result=await api('/tools/'+p.id+'/jobs')
   if(!root.isConnected)return
   const signature=list=>JSON.stringify(list.map(job=>[job.id,job.status,job.completed]))
   if(!content.children.length||signature(result)!==signature(jobs)){
    content.innerHTML=result.length?result.map((job,i)=>`<div class="worksheet-job">
     <button type="button" class="plain worksheet-job-discard" data-discard-job="${i}" aria-label="Scarta elaborazione Geocoder">×</button>
     <strong>Geocoder</strong><span> · ${statuses[job.status]} · ${job.completed}/${job.total}</span>
     ${job.status==='finished'?`<button type="button" data-job="${i}">Rivedi risultati</button>`:''}</div>`).join(''):
     '<p>Nessun lavoro per questa preparazione.</p>'
   }
   jobs=result
   if(!panel.hidden){const {x,y}=panel.getBoundingClientRect();place(x,y)}
   updateIndicator()
  }catch(error){content.textContent=error.message}
  finally{
   loading=false
   if(root.isConnected)timer=setTimeout(poll,panel.hidden&&!jobs.some(job=>job.status!=='finished')?4500:1500)
  }
 }
 content.onclick=event=>{
  const discard=event.target.closest('[data-discard-job]')
  if(discard){
   const job=jobs[Number(discard.dataset.discardJob)]
   if(!job)return
   modal('Scarta elaborazione','<p>Scarta questo lavoro e i suoi risultati in coda.</p><div class="row actions"><button data-action="close" type="button" class="plain">Annulla</button><button type="button" data-confirm-discard>Scarta</button></div>')
   dialog.querySelector('[data-confirm-discard]').onclick=guarded(options,async()=>{
    await api('/tools/jobs/discard',{id:p.id,job_id:job.id})
    dialog.close()
    clearTimeout(timer)
    void poll()
   })
   return
  }
  const selected=event.target.closest('[data-job]')
  if(selected)guarded(options,async()=>{
   const job=jobs[Number(selected.dataset.job)]
   if(job){
    const details=await api('/tools/'+p.id+'/jobs/'+job.id)
    seen.add(job.id)
    updateIndicator()
    showJob(details)
   }
  })({currentTarget:selected})
 }
 function tone(status){
  if(status==='found')return 'positive'
  if(['ambiguous','missing_number','review_address','deferred'].includes(status))return 'attention'
  if(['failed','missing','unavailable'].includes(status))return 'negative'
  return 'neutral'
 }
 function showJob(job){
  if(!job)return
  const outcomeLabel=status=>status==='missing'?'Civico non trovato in ANNCSU':outcomes[status]||status
  const byStatus=new Map()
  for(const row of job.rows)byStatus.set(row.status,(byStatus.get(row.status)||0)+1)
  const located=byStatus.get('found')||0
  const withLines=job.rows.filter(row=>row.lines?.length).length
  const unavailable=job.rows.filter(row=>row.point&&row.transport!=='available').length
  const noStops=job.rows.filter(row=>row.point&&row.transport==='available'&&!row.lines?.length).length
  const metrics=[['Posizioni trovate',located,'positive','found'],['Con linee vicine',withLines,'positive','lines'],
   ...[...byStatus].filter(([key])=>key!=='found').map(([key,count])=>[outcomeLabel(key),count,tone(key),key]),
   ['Stime sulla via',job.rows.filter(row=>row.estimated).length,'attention','estimated'],
   ['Posizioni senza fermate vicine',noStops,'neutral','no-stops'],['Dati trasporto non disponibili',unavailable,'negative','transport-unavailable']]
  const summary=`<details class="worksheet-geo-summary" open><summary>Riepilogo · ${job.rows.length} righe elaborate</summary>
   <table aria-label="Conteggi geocoding"><tbody>${metrics.map(([label,count,color,key],i)=>
   (i<2||count)?`<tr><th scope="row">${count?`<button type="button" class="plain" data-geo-filter="${esc(key)}" aria-pressed="false">${esc(label)}</button>`:esc(label)}</th><td><span class="worksheet-geo-tag ${color}">${count}</span></td></tr>`:'' ).join('')}</tbody></table>
   ${!job.rows.some(row=>row.point)?'<p>La ricerca di fermate e linee richiede una posizione.</p>':''}</details>`
  const rows=job.rows.map((row,i)=>`<tr tabindex="-1" data-geo-row="${i}"><td><strong>${esc(row.name)}</strong><div>${esc(row.address)}</div></td>
   <td><span class="worksheet-geo-tag ${tone(row.status)}">${esc(outcomeLabel(row.status))}</span>
   ${row.estimated?'<span class="worksheet-geo-tag attention">Stima sulla via</span>':''}
   ${row.alternatives?.length?`<fieldset class="worksheet-geo-options"><legend>Scegli il nome completo della via</legend>
     ${row.alternatives.map((address,j)=>row.editable?`<label class="row"><input type="radio" name="geo-${i}" value="${j}" data-geo-choice="${i}"> ${esc(address)}</label>`:
      `<div>${esc(address)}</div>`).join('')}<div data-geo-detail="${i}" aria-live="polite"></div>
     ${row.editable?`<button type="button" class="plain" data-geo-clear="${i}" hidden>Rimuovi scelta</button>`:''}</fieldset>`:''}
   ${row.point?`${geographicEvidence(row)}${row.editable?`<label class="row"><input type="checkbox" value="${i}" data-geo-accept> ${row.estimated?'Conserva stima':'Conserva riscontro'}</label>`:''}`:''}</td></tr>`).join('')
  modal('Risultati geocoding',`${summary}<div class="worksheet-geo-active-filter row" hidden><span aria-live="polite"></span><button type="button" class="plain" data-geo-reset>Mostra tutti</button></div><div class="worksheet-tool-compare"><table>
   <thead><tr><th>Indirizzo del foglio</th><th>Riscontro locale</th></tr></thead><tbody>${rows}</tbody></table></div>
   <div class="row actions"><button type="button" data-action="close" class="plain">Chiudi</button>
   ${job.rows.some(row=>(row.point||row.alternatives?.length)&&row.editable)?'<button type="button" data-accept-geo class="primary">Applica al foglio</button>':''}</div>`)
  const strip=dialog.querySelector('.worksheet-geo-active-filter')
  const metricsButtons=[...dialog.querySelectorAll('[data-geo-filter]')]
  const resultRows=[...dialog.querySelectorAll('[data-geo-row]')]
  let activeFilter=''
  function setFilter(key){
   activeFilter=key
   let visible=0
   job.rows.forEach((row,index)=>{
    const matches=!key|| (key==='lines'?row.lines?.length:key==='estimated'?row.estimated:
     key==='no-stops'?row.point&&row.transport==='available'&&!row.lines?.length:
     key==='transport-unavailable'?row.point&&row.transport!=='available':row.status===key)
    resultRows[index].hidden=!matches
    if(matches)visible++
   })
   for(const metric of metricsButtons)metric.setAttribute('aria-pressed',String(metric.dataset.geoFilter===key))
   strip.hidden=!key
   const label=metricsButtons.find(metric=>metric.dataset.geoFilter===key)?.textContent
   strip.querySelector('span').textContent=key?`${label} · ${visible} di ${job.rows.length}`:''
   dialog.querySelector('.worksheet-tool-compare').scrollTop=0
  }
  for(const metric of metricsButtons)metric.onclick=()=>setFilter(activeFilter===metric.dataset.geoFilter?'':metric.dataset.geoFilter)
  strip.querySelector('[data-geo-reset]').onclick=()=>setFilter('')
  const apply=dialog.querySelector('[data-accept-geo]')
  const request_id=crypto.randomUUID()
  const accepted=new Map()
  for(const choice of dialog.querySelectorAll('[data-geo-choice]'))choice.onchange=async()=>{
   const index=Number(choice.dataset.geoChoice)
   const row=job.rows[index]
   const detail=dialog.querySelector('[data-geo-detail="'+index+'"]')
   accepted.delete(index)
   detail.nextElementSibling.hidden=false
   detail.textContent='Verifico il civico…'
   try{
    const result=await api('/tools/geocoder/choice',{id:p.id,job_id:job.id,...resultRef(row),choice:Number(choice.value)})
    if(!detail.isConnected||!choice.checked)return
    if(result.status==='found'){
     accepted.set(index,Number(choice.value))
     detail.innerHTML=geographicEvidence({...row,...result})
    }else detail.textContent=outcomeLabel(result.status)
   }catch(error){if(detail.isConnected&&choice.checked)detail.textContent=error.message}
  }
  for(const clear of dialog.querySelectorAll('[data-geo-clear]'))clear.onclick=()=>{
   const index=Number(clear.dataset.geoClear)
   const checked=dialog.querySelector('[data-geo-choice="'+index+'"]:checked')
   if(checked)checked.checked=false
   accepted.delete(index)
   clear.previousElementSibling.replaceChildren()
   clear.hidden=true
  }
  if(apply)apply.onclick=guarded(options,async()=>{
   const chosen=[...dialog.querySelectorAll('[data-geo-accept]:checked')].map(node=>resultRef(job.rows[Number(node.value)]))
   const pending=[...dialog.querySelectorAll('[data-geo-choice]:checked')].some(node=>!accepted.has(Number(node.dataset.geoChoice)))
   if(pending)throw Error('Attendi la verifica del civico scelto o scegli un altro indirizzo.')
   const choices={}
   for(const [index,value] of accepted){
    const row=job.rows[index]
    chosen.push(resultRef(row))
    choices[row.item]=value
   }
   if(!chosen.length)throw Error('Seleziona almeno un riscontro.')
   const saved=await api('/tools/geocoder/apply',{id:p.id,job_id:job.id,rows:chosen,choices,request_id})
   rememberChange(chosen,saved)
   dialog.close()
   await refresh()
   toast('Riscontri salvati nella copia di lavoro')
  })
 }
 indicator.setAttribute('aria-expanded','false')
 indicator.onclick=()=>{
  panel.hidden=!panel.hidden
  indicator.setAttribute('aria-expanded',String(!panel.hidden))
  if(!panel.hidden)move.focus()
  clearTimeout(timer)
  void poll()
 }
 timer=setTimeout(poll,500)
 return {refreshGrid(){setMode(mode)},openCourseLevels(){return openWand('course_levels',root.querySelector('[data-doc=course-levels]'))}}
}

/** Review preparation-level offerings and their row-specific additions or exceptions. */

export function offeringChoices(row,rule){
 const {excluded_rule,additions=[]}=row.body.extensions.worksheet_prestations||{}
 return {excluded:!!rule&&excluded_rule===rule.id,additions}
}

export function worksheetInterview(options){
 const {api,dialog,esc,modal,p,refresh,toast}=options
 async function read(path,body){
  try{return await api(path,body)}
  catch(error){
   if(error.status!==503)throw error
   return api(path,body)
  }
 }
 const data=read('/tools/'+p.id+'/interview').catch(error=>({error}))
 const rule=data.then(result=>result.rule||null)
 async function open(){
  const {rule:current,offers,error}=await data
  if(error)throw error
  if(!offers)throw Error('Ricarica il foglio per aggiornare la tassonomia.')
  let selected=offers.find(term=>term.code===current?.offer)
  let answeredNo=!!current&&!current.label
  const questions=[question]
  let index=0
  let choice=answeredNo?'no':selected?'yes':''

  function navigation(){
   return `<nav class="interview-navigation" aria-label="Navigazione domande">
    <button type="button" data-step="-1" aria-label="Domanda precedente" ${index?'':'disabled'}>‹</button>
    <output aria-label="Domanda ${index+1} di ${questions.length}">${index+1}/${questions.length}</output>
    <button type="button" data-step="1" aria-label="Domanda successiva" ${index+1<questions.length?'':'disabled'}>›</button>
   </nav>`
  }

  function question(){
   modal('Intervista',`${navigation()}<h3 class="interview-question">Il dataset contiene lo stesso tipo di prestazioni?</h3>
    <form class="stack">
     <div class="interview-answers" role="group" aria-label="Risposta">
      <button type="button" data-answer="no" aria-pressed="${choice==='no'}">No, sono diverse</button>
      <button type="button" data-answer="yes" aria-pressed="${choice==='yes'}">Sì, seleziona prestazione</button>
     </div>
     <button type="button" data-taxonomy-trigger popovertarget="interview-taxonomy" ${selected?'':'hidden'}>
      ${esc(selected?.label||'Scegli dalla tassonomia')}</button>
     <div id="interview-taxonomy" popover class="operator-menu interview-taxonomy">
      <label>Cerca nella tassonomia<input type="search" data-offer-search></label>
      <div class="interview-offer-list" data-offers></div>
     </div>
     <div class="row actions"><button data-action="close" type="button" class="plain">Chiudi intervista</button>
     <button type="submit" class="primary" ${answeredNo||selected?'':'disabled'}>Vedi anteprima</button></div>
    </form>`)
   dialog.querySelectorAll('[data-step]').forEach(button=>{
    button.onclick=()=>{index+=Number(button.dataset.step);questions[index]()}
   })
   const form=dialog.querySelector('form')
   const submit=form.querySelector('[type=submit]')
   const picker=form.querySelector('[popover]')
   const trigger=form.querySelector('[data-taxonomy-trigger]')
   const search=form.querySelector('[data-offer-search]')
   const results=form.querySelector('[data-offers]')
   toggleChoices()
   function toggleChoices(){
    trigger.hidden=choice!=='yes'||!selected
    for(const button of form.querySelectorAll('[data-answer]'))button.setAttribute('aria-pressed',String(button.dataset.answer===choice))
    submit.disabled=!answeredNo&&!selected
   }
   function renderOffers(){
    const query=search.value.trim().toLocaleLowerCase('it')
    const matches=offers.filter(term=>(term.label+' '+term.category).toLocaleLowerCase('it').includes(query))
    results.innerHTML=matches.map(term=>`<button type="button" data-term="${esc(term.code)}">
     ${esc(term.label)}<small>${esc(term.category)}</small></button>`).join('')||'<p>Nessuna prestazione trovata.</p>'
   }
   renderOffers()
   search.oninput=renderOffers
   picker.addEventListener('toggle',event=>{if(event.newState==='open')search.focus()})
   results.onclick=event=>{
    const button=event.target.closest('[data-term]')
    if(!button)return
    selected=offers.find(term=>term.code===button.dataset.term)
    trigger.textContent=selected.label
    picker.hidePopover()
    toggleChoices()
    submit.focus()
   }
   for(const button of form.querySelectorAll('[data-answer]'))button.onclick=()=>{
    choice=button.dataset.answer
    answeredNo=choice==='no'
    if(answeredNo)selected=undefined
    toggleChoices()
    if(!answeredNo)picker.showPopover()
   }
   const run=guarded(options,async()=>{
    const command={id:p.id,revision:p.rev,offer:answeredNo?null:selected.code}
    const result=await read('/tools/interview/preview',command)
    if(!form.isConnected||!dialog.open)return
    modal('Anteprima risposta',`<p><strong>${esc(result.label||'No, sono diverse')}</strong></p>
     <p>${result.label?`${result.inherited} di ${result.total} schede erediteranno la prestazione.`:
       'Le schede avranno prestazioni individuali.'}</p>
     <div class="row actions"><button type="button" data-interview-back>Modifica risposta</button>
      <button type="button" class="primary" data-interview-confirm>${result.label?'Conferma prestazione comune':'Salva risposta'}</button></div>`)
    const request_id=crypto.randomUUID()
    dialog.querySelector('[data-interview-back]').onclick=question
    dialog.querySelector('[data-interview-confirm]').onclick=guarded(options,async()=>{
     await api('/tools/interview/apply',{...command,inherited:result.inherited,request_id})
     dialog.close()
     await refresh()
     toast(result.label?'Prestazione comune salvata':'Risposta salvata')
    })
   })
   form.onsubmit=event=>{event.preventDefault();void run({currentTarget:submit})}
  }
  questions[index]()
 }

 async function edit(row,back){
  const current=await rule
  const draft=offeringChoices(row,current)
  modal('Prestazioni della scheda',`<form class="worksheet-offer-editor">
   ${current?.label?`<fieldset><legend>Dalla preparazione</legend>
    <label class="row"><input type="checkbox" name="inherit" ${draft.excluded?'':'checked'}> ${esc(current.label)}</label>
   </fieldset>`:''}
   <fieldset><legend>Aggiunte alla scheda</legend><div class="stack" data-offer-list></div>
    <div class="row"><input aria-label="Nuova prestazione individuale" maxlength="120" data-offer-new placeholder="Es. Corso per la patente">
     <button type="button" data-offer-add>Aggiungi prestazione</button></div>
   </fieldset>
   <div class="row actions"><button type="button" data-offer-back>Torna alla scheda</button>
    <button type="submit" class="primary">Salva prestazioni</button></div>
  </form>`)
  const form=dialog.querySelector('form')
  const additions=[...draft.additions]
  const list=form.querySelector('[data-offer-list]')
  const input=form.querySelector('[data-offer-new]')
  const submit=form.querySelector('[type=submit]')
  const request_id=crypto.randomUUID()
  function render(){
   list.innerHTML=additions.map((label,i)=>`<div class="row between"><span>${esc(label)}</span>
    <button type="button" data-remove-offer="${i}" aria-label="Rimuovi ${esc(label)}">×</button></div>`).join('')
  }
  function add(){
   const value=input.value.trim()
   if(!value)return
   if(/[;\x00-\x1f]/.test(value))throw Error('Indica una sola prestazione per volta.')
   const labels=[current?.label,...additions].filter(Boolean).map(label=>label.toLocaleLowerCase('it'))
   if(labels.includes(value.toLocaleLowerCase('it')))throw Error('La prestazione è già presente.')
   if(additions.length>=20)throw Error('Puoi aggiungere fino a 20 prestazioni alla scheda.')
   additions.push(value)
   input.value=''
   render()
  }
  render()
  list.onclick=event=>{
   const button=event.target.closest('[data-remove-offer]')
   if(button){additions.splice(Number(button.dataset.removeOffer),1);render();input.focus()}
  }
  form.querySelector('[data-offer-add]').onclick=guarded(options,()=>{add();input.focus()})
  form.querySelector('[data-offer-back]').onclick=guarded(options,back)
  const save=guarded(options,async()=>{
   add()
   await api('/tools/interview/card',{id:p.id,item:row.item_id,version:row.version,rule:current?.id||null,
    excluded:form.elements.inherit?.checked===false,additions,request_id})
   dialog.close()
   await refresh()
   toast('Prestazioni della scheda salvate')
  })
  form.onsubmit=event=>{event.preventDefault();void save({currentTarget:submit})}
 }

 return {rule,open,edit}
}
