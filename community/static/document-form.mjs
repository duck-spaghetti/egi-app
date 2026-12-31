/** Connect a row's human review, documentary choices and address checks to its exact head. */
import {fields,guarded,recordFor,downloadHref} from './document-table.mjs'
import {appliedContacts,bindSections,civicDisplay,geographicEvidence,mappedContacts,mappedWebsite,proposedContacts,renderServiceCard} from './service-card.mjs'

import {offeringChoices} from './worksheet-tools-menu.mjs'

const reason='<label class="wide">Motivazione<input name="reason" maxlength="500" required></label>'

/** Render the exact working revision for either worksheet preview surface. */
export async function servicePreviewHTML(options,row,rule,sections=[]){
 const {p,api,esc}=options
 if(rule===undefined)rule=await options.interview?.rule
 const ext=row.body.extensions
 const {worksheet,document:doc,worksheet_geocoding:geo,worksheet_tool_origins:origins}=ext
 const origin=field=>origins?.[field]?.tool==='wand-v1'?'Elaborato con Bacchetta magica':'↑ Indicazione originale'
 const workingAddress=worksheet.address||[worksheet.street,worksheet.number,worksheet.postal_code,worksheet.city].filter(Boolean).join(' ')
 const savedPosition=!doc.protected&&geo?.address===workingAddress&&geo?.point
 const {address,original_address}=await api('/'+p.id+'/document-preview/'+row.item_id+'/'+row.version)
 const body=row.body
 const literal=(label,value,field)=>value?`<div class="worksheet-original" ${field?`data-review-field="${field}"`:''}>${label?`<h4>${label}</h4>`:''}${value.length>600?
  `<details><summary>${esc(value.slice(0,160).split('\n')[0])}…</summary><div class="worksheet-original-value">${esc(value)}</div></details>`:
  `<div class="worksheet-original-value">${esc(value)}</div>`}<small>${origin(field)}</small></div>`:''
 const structuredContacts=(body.contacts||[]).filter(contact=>contact.channel!=='other')
 const extractedContacts=appliedContacts(ext)
 const mapped=mappedContacts(ext).filter(contact=>![...structuredContacts,...extractedContacts].some(existing=>existing.value===contact.value))
 const structuredSchedules=(body.schedules||[]).flatMap(schedule=>{
  const intervals=(schedule.days||[]).flatMap(day=>(day.intervals||[]).map(time=>({
   weekday:day.weekday+1,start:time.opens,end:time.closes,overnight:!!time.end_day_offset,
  })))
  return intervals.length?[{scope:'service',intervals}]:[]
 })
 const detail={
  prestations:(body.prestations||[]).map(item=>({...item,label:item.label||item.code})),
  description:doc.confirmed&&body.description!==worksheet.description?body.description:'',
  conditions:doc.confirmed&&body.application_process!==worksheet.access&&body.application_process?
   [{type:'access',text:body.application_process}]:[],
  schedules:structuredSchedules,
  contacts:structuredContacts.map(contact=>({...contact,channel:contact.channel==='web'?'website':contact.channel,evidence:[]})),
 }
 const website=mappedWebsite(ext)
 const websiteAddon=website&&![...structuredContacts,...extractedContacts,...mapped].some(contact=>contact.value===website)?
  `<div class="worksheet-original">${proposedContacts([{label:'Sito',value:website}])}<small>Dalla fonte · ${esc(ext.worksheet_website?.column||doc.columns?.site||'Siti')}</small></div>`:''
 const offers=offeringChoices(row,rule)
 const inherited=!offers.excluded&&rule?.label?rule.label:null
 const courseLevels=(worksheet.course_levels||'').split('; ').filter(Boolean)
 const workingOffers=(rule?.label||offers.additions.length)?`<div class="worksheet-original" data-review-field="prestations">
   <h4>Prestazioni della scheda</h4>
   ${rule?.label?`<div>${esc(rule.label)}</div><small>${offers.excluded?'Dalla preparazione · Esclusa per questa scheda':'Dalla preparazione'}</small>`:''}
   ${offers.additions.map(label=>`<div>${esc(label)}</div><small>Aggiunta alla scheda</small>`).join('')}
  </div>`:''
 const addons={
  info:literal('Ente',!doc.organization&&worksheet.organization,'organization')+workingOffers+
   (courseLevels.length?`<div class="worksheet-original" data-review-field="course_levels"><h4>Livelli dei corsi</h4><div>${courseLevels.map(esc).join(', ')}</div></div>`:'')+
   literal(rule?'Testo importato sulle prestazioni':'Prestazioni',(rule||!detail.prestations.length)&&worksheet.offer,'offer')+
   literal('Descrizione',!detail.description&&worksheet.description,'description')+literal('Accesso',!detail.conditions.length&&worksheet.access,'access')+
   literal('Destinatari',worksheet.audience,'audience')+literal('Costi',worksheet.cost,'cost'),
  orari:literal('',!structuredSchedules.length&&worksheet.hours,'hours'),
  contatti:(!structuredContacts.length&&extractedContacts.length?
   `<div class="worksheet-original">${proposedContacts(extractedContacts)}<small>${origin('contacts')}</small></div>`:
   literal('',!structuredContacts.length&&worksheet.contacts,'contacts'))+websiteAddon+
   (mapped.length?`<div class="worksheet-original">${proposedContacts(mapped)}<small>Dalle colonne associate</small></div>`:''),
  arrivare:literal('Indirizzo',original_address,'address')+(savedPosition?`<div class="worksheet-original">
   <h4>Riscontro geografico privato</h4>${geographicEvidence(geo)}</div>`:''),
 }
 const visible=new Set(sections)
 if(addons.info||detail.prestations.length||detail.description||detail.conditions.length)visible.add('info')
 if(addons.orari||detail.schedules.length)visible.add('orari')
 if(addons.contatti||detail.contacts.length)visible.add('contatti')
 if(address||original_address||doc.protected)visible.add('arrivare')
 const poi={id:row.item_id,title:row.name,category:inherited?{id:0,label:inherited,slug:rule.offer||'prestazione'}:null,onsite:!doc.protected&&!!(address||original_address),
  address:doc.protected?'Posizione riservata':savedPosition?civicDisplay(address):address,raw:{name:row.name,data_status:'egi_canonical_provisional',
   organizers:doc.organization&&worksheet.organization?[{name:worksheet.organization}]:[],
   offers:inherited?[{label:inherited}]:[],sources:[],r2_detail:detail}}
 return renderServiceCard(poi,{}, {visible,additions:addons})
}

/** Show a card and let the toolbar switch its body to the worksheet review form. */
function bindCardEditor(options,{scroll,edit,back,error,row,onEditing=()=>{},onSaved}){
 let preview,scrollTop
 edit.onclick=guarded(options,async()=>{
  const selected=row()
  const render=await prepareServiceEditor(options,selected)
  if(!edit.isConnected||edit.hidden||row()!==selected)return
  preview=[...scroll.childNodes]
  scrollTop=scroll.scrollTop
  scroll.onscroll=null
  error.textContent=''
  render(scroll,{back:()=>back.click(),onSaved,error})
  const identity=preview.find(node=>node.matches?.('.nativeService'))?.querySelector('.service-identity')
  if(identity)scroll.querySelector('.service-head').prepend(identity.cloneNode(true))
  scroll.scrollTop=0
  edit.hidden=true
  back.hidden=false
  onEditing(true)
  back.focus({preventScroll:true})
 })
 back.onclick=()=>{
  if(scroll.querySelector('[type=submit]:disabled'))return
  scroll.replaceChildren(...preview)
  bindSections(scroll)
  scroll.scrollTop=scrollTop
  error.textContent=''
  preview=null
  back.hidden=true
  edit.hidden=false
  onEditing(false)
  edit.focus({preventScroll:true})
 }
}

/** Open the Map-style card in a dialog or reuse its content on the worksheet. */
export async function previewService(options,row,pin){
 const {modal,dialog}=options
 const rule=await options.interview?.rule
 const html=await servicePreviewHTML(options,row,rule)
 modal('',`<div class="worksheet-preview-toolbar" role="toolbar" aria-label="Strumenti anteprima">
  <span>Riga ${row.row} · ${row.status==='ready'?'Pronta':'Da verificare'}</span>
  <div class="worksheet-preview-actions"><button type="button" data-pin-sheet>Tieni sul foglio</button>
  <button type="button" data-edit-sheet>Modifica scheda</button>
  ${rule||row.body.extensions.worksheet_prestations?.additions?.length?'<button type="button" data-edit-offers>Gestisci prestazioni</button>':''}
  <button type="button" data-back hidden>← Anteprima</button></div></div>
  <div class="worksheet-preview-scroll" tabindex="0" role="region" aria-label="Contenuto scheda">${html}</div>`)
 dialog.classList.add('doc-dialog','worksheet-card-preview')
 dialog.setAttribute('aria-label',row.name||'Scheda')
 const toolbar=dialog.querySelector('.worksheet-preview-toolbar')
 const header=dialog.firstElementChild
 toolbar.querySelector('.worksheet-preview-actions').append(header.querySelector('button'))
 header.remove()
 const scroll=dialog.querySelector('.worksheet-preview-scroll')
 const pinButton=dialog.querySelector('[data-pin-sheet]')
 bindSections(scroll)
 pinButton.onclick=()=>pin(row,html)
 const editOffers=dialog.querySelector('[data-edit-offers]')
 if(editOffers)editOffers.onclick=guarded(options,()=>options.interview.edit(row,()=>previewService(options,row,pin)))
 bindCardEditor(options,{scroll,edit:dialog.querySelector('[data-edit-sheet]'),back:dialog.querySelector('[data-back]'),
  error:dialog.querySelector('.error'),row:()=>dialog.open?row:null,onEditing:editing=>{pinButton.hidden=editing;if(editOffers)editOffers.hidden=editing},
  onSaved:()=>dialog.close()})
 toolbar.querySelector('button').focus({preventScroll:true})
}

function commitForm(options,callback){
 const {dialog}=options
 const form=dialog.querySelector('form')
 const submit=form.querySelector('button[type=submit]')
 const run=guarded(options,()=>callback(Object.fromEntries(new FormData(form))))
 form.onsubmit=event=>{
  event.preventDefault()
  run({currentTarget:submit})
 }
 return form
}

export async function editService(options,row){
 const render=await prepareServiceEditor(options,row)
 const {dialog,modal,esc,p}=options
 modal(row.name||'Scheda da verificare',`<p>Riga ${row.row} · ${esc(p.displayName)} · ${row.status==='ready'?'Pronta':'Da verificare'}</p><div data-review></div>`)
 dialog.classList.add('doc-dialog')
 render(dialog.querySelector('[data-review]'),{onSaved:()=>dialog.close(),error:dialog.querySelector('.error')})
}

async function prepareServiceEditor(options,row){
 const {esc,api,toast,refresh,p}=options
 const {worksheet,document:doc}=row.body.extensions
 const source=await recordFor(options,row)
 const rule=await options.interview?.rule
 const offers=offeringChoices(row,rule)
 const hasSelectedOffering=offers.additions.length>0||!!rule?.label&&!offers.excluded
 const original=source.subject.normalized
 const request_id=crypto.randomUUID()
 const combinedAddress=Object.hasOwn(worksheet,'address')
 const addressParts=['street','number','postal_code','city']
 const addressKeys=combinedAddress?['address']:addressParts
 const editable=Object.keys(fields).filter(key=>combinedAddress?!addressParts.includes(key):key!=='address')
 const input=key=>{
  const required=key==='name'||key==='offer'&&!hasSelectedOffering
  const attrs=`name="${key}" maxlength="${key==='contacts'?2048:4000}" ${required?'required':''}`
  const val=esc(worksheet[key])
  const multiline=['contacts','description','hours','offer'].includes(key)
  const field=multiline?`<textarea ${attrs} rows="2">${val}</textarea>`:`<input ${attrs} value="${val}">`
  return `<label class="${multiline||key==='address'?'wide':''}">${fields[key]}${field}<small data-basis="${key}"></small></label>`
 }
 const proof=`<details class="proof"><summary>Originale · Vedi passaggio</summary>
  <blockquote>${esc(source.locator.quote)}</blockquote>
  <small>Byte ${source.locator.start_byte}–${source.locator.end_byte} · </small>
  <a download href="${esc(downloadHref(p,doc.acquisition_id))}">Scarica originale</a></details>`
 const protection=`<label class="row wide"><input name="protected" type="checkbox" ${doc.protected?'checked':''}>
   Posizione riservata · escludi la sede dal servizio</label>`
 const hoursHint='<small class="wide">Scrivi un intervallo settimanale, ad esempio “Martedì 9-12”. Lascia vuoto se l’orario è da verificare.</small>'
 return (root,{back,onSaved,error})=>{
  const positionAction=row.status==='ready'&&row.body.places?.length
  const actions=`<div class="row actions wide wrap">
    <button class="plain" type="button" ${back?'data-cancel-edit':'data-action="close"'}>Annulla</button>
    ${positionAction?'<button id="review-position" type="button">Verifica indirizzo</button>':''}
    <button class="primary" type="submit">${row.status==='ready'?'Salva correzione':'Conferma offerta'}</button>
   </div>`
  const section=(title,html)=>`<section class="service-section"><h3>${title}</h3><div class="doc-fields">${html}</div></section>`
  root.innerHTML=back?`<form class="nativeService worksheet-card-editor">
   <header class="service-head">${input('name')}</header>
   <div class="cardBody">
    ${section('Informazioni',input('organization')+input('offer')+input('description')+input('access'))}
    ${section('Orari',input('hours')+hoursHint)}
    ${section('Contatti',input('contacts'))}
    ${section('Come arrivare',addressKeys.map(input).join('')+protection)}
    ${proof}${reason}
   </div>${actions}</form>`:
   `${proof}<form id="document-review" class="doc-fields">${editable.map(input).join('')}${protection}${hoursHint}${reason}${actions}</form>`
  const form=root.querySelector('form')
  if(back)form.querySelector('[data-cancel-edit]').onclick=back
  form.onsubmit=async event=>{
   event.preventDefault()
   const submit=event.submitter||form.querySelector('[type=submit]')
   if(submit.disabled)return
   const {reason,protected:hide,...content}=Object.fromEntries(new FormData(form))
   submit.disabled=true
   error.textContent=''
   try{
    if(!hide&&(combinedAddress?!content.address.trim():!content.street.trim()||!content.city.trim()))
     throw Error('Indica l’indirizzo della sede con il comune.')
    if(!Object.values(content).some(v=>v.trim()))throw Error('Verifica i campi della scheda.')
    await api('/confirm',{id:p.id,item:row.item_id,expected:row.version,request_id,values:content,reason,protected:!!hide,
     ...(options.interview?{offering_rule:rule?.id||null}:{})})
    onSaved()
    await refresh()
    toast('Scheda pronta · La pubblicazione non è cambiata.')
   }catch(e){error.textContent=e.message}
   finally{submit.disabled=false}
  }
  const position=form.querySelector('#review-position')
  if(position)position.onclick=guarded(options,()=>newPosition(options,row))
  function annotate(){
   if(position)position.disabled=editable.some(k=>(worksheet[k]||'')!==form.elements.namedItem(k).value)
     ||!!doc.protected!==form.elements.namedItem('protected').checked
   for(const key of editable){
    const value=form.elements.namedItem(key).value.trim()
    const supported=original[key]===value&&source.assertions.some(a=>a.field===doc.columns[key])
    const label=form.querySelector('[data-basis="'+key+'"]')
    const basis=doc.derived?.includes(key)?'Ricavato da':'Dalla fonte'
    label.textContent=value?supported?basis+' · '+doc.columns[key]:'Modifica senza riscontro nella fonte':''
    label.className=supported?'good':'proof'
   }
  }
  form.oninput=annotate
  annotate()
 }
}

async function newPosition(options,row){
 const {api,p,esc,modal,dialog}=options
 const site=row.body.places[0]
 const base={id:p.id,item:row.item_id}
 const job=await api('/position',{...base,expected:row.version,binding:site.binding_id,
  address:row.body.extensions.document.address_id,request_id:crypto.randomUUID()})
 const address=[job.address.line1,job.address.city].filter(Boolean).join(', ')
 modal('Verifica indirizzo',`<p>${esc(address)}</p>
  ${job.address.original?`<small>Originale · ${esc(job.address.original)}</small>`:''}
  <form class="doc-fields">
   <label>Latitudine<input type="number" step="any" min="-90" max="90" name="latitude" required></label>
   <label>Longitudine<input type="number" step="any" min="-180" max="180" name="longitude" required></label>
   <label>Precisione<select name="accuracy"><option value="manual">Manuale</option>
    <option value="entrance">Ingresso</option><option value="street">Via</option>
    <option value="approximate">Approssimativa</option><option value="no_match">Nessun riscontro</option></select></label>
   <label>Fonte del riscontro<input name="attribution" maxlength="500" required></label>
   <div class="wide row actions"><button class="primary" type="submit">Registra riscontro</button></div>
  </form>`)
 const form=commitForm(options,async data=>{
  const found=data.accuracy!=='no_match'
  const evidence={...base,job:job.job_id}
  const result=await api('/observe',{...evidence,latitude:found?Number(data.latitude):null,
   longitude:found?Number(data.longitude):null,accuracy:data.accuracy,attribution:data.attribution})
  reviewPosition(options,address,data,{...evidence,observation:result.observation_id})
 })
 form.elements.accuracy.onchange=()=>{
  for(const k of ['latitude','longitude'])form.elements[k].disabled=form.elements.accuracy.value==='no_match'
 }
}

function reviewPosition(options,address,data,body){
 const {api,modal,dialog,esc,refresh,toast}=options
 modal('Valuta riscontro',`<p>${esc(address)}</p><p>${esc(data.attribution)} ·
  ${data.accuracy==='no_match'?'Nessun riscontro':esc(data.latitude+', '+data.longitude)}</p>
  <form class="doc-fields"><label class="wide">Decisione
   <select name="decision" required><option value="">Scegli una decisione</option>
    <option value="yes">Approva</option><option value="no">Rifiuta</option></select></label>
   ${reason}<div class="actions wide row"><button type="submit" class="primary">Conferma decisione</button></div>
  </form>`)
 commitForm(options,async values=>{
  await api('/position-review',{...body,approve:values.decision==='yes',reason:values.reason})
  dialog.close()
  await refresh()
  toast('Verifica registrata')
 })
}
