/** Choose a verified original, preserve the column recipe and inspect source passages. */
import {associationEditor,mappingPreview,sourceTable} from './column-mapping.mjs'

export const fields={name:'Nome servizio',organization:'Ente',address:'Indirizzo',street:'Via',number:'Civico',
 postal_code:'CAP',city:'Comune',offer:'Prestazione',description:'Descrizione',hours:'Orari',contacts:'Contatti',access:'Accesso'}
const mappingFields={name:fields.name,organization:fields.organization,address:fields.address,offer:fields.offer,
 description:fields.description,hours:fields.hours,contacts:fields.contacts,access:fields.access}
const groupings={seat:'Una riga di lavoro per sede',organization:'Vorrei raggruppare più sedi per ente',
 course:'Vorrei distinguere i corsi'}

function tablePath(p,id){
 return '/'+p.id+'/originals/'+encodeURIComponent(id)+'/table'
}

async function fileDigest(file){
 if(!file.size||file.size>8*1024*1024||!/[.](csv|json)$/i.test(file.name))
  throw Error('Scegli un CSV o JSON non vuoto fino a 8 MB.')
 const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
 return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
}

async function acquisitions(api,id){
 const observations=[]
 for(let offset=0;;offset+=100){
  const page=await api('/'+id+'/inputs?offset='+offset)
  observations.push(...page.observations)
  if(page.observations.length<100)break
 }
 return observations.filter(o=>['csv','json'].includes(o.edition?.format))
}

/** Compare a local fingerprint only with authorized, previously committed acquisitions. */
export async function matchOriginal(file,{api,data,sheet,esc,link,target,scoped,openTrash}){
 target.replaceChildren()
 delete target.dataset.request
 if(!file)return
 const token=crypto.randomUUID()
 target.dataset.request=token
 target.textContent='Verifico i fogli disponibili…'
 const digest=await fileDigest(file)
 const matches=[]
 let incomplete=false
 for(const p of data.preps.filter(x=>!x.trashed)){
  if(!target.isConnected||target.dataset.request!==token)return
  try{
   for(const entry of await acquisitions(api,p.id)){
    const info=await api('/'+p.id+'/originals/'+entry.acquisition_id)
    if(info.sha256===digest&&info.size===file.size){
     matches.push(link('Riprendi '+p.displayName+' →',sheet(p),'btn primary'))
     break
    }
   }
  }catch{incomplete=true}
 }
 if(target.dataset.request!==token)return
 target.innerHTML=matches.length?`<p>Originale riconosciuto · ${esc(file.name)}</p>${matches.join(' ')}`:
  incomplete?'Alcune fonti non sono consultabili. Nessuna corrispondenza verificata.':
   'Nessun originale corrispondente tra i fogli accessibili. Il file non è stato inviato.'
 if(document.body.dataset.archive){
  const confirm=document.createElement('button')
  confirm.className='primary'
  confirm.type='button'
  let force=matches.length>0
  confirm.textContent=force?'Carica comunque':'Carica originale'
  const note=document.createElement('p')
  if(!matches.length){
   note.textContent=target.textContent
   target.replaceChildren(note)
  }
  target.append(confirm)
  if(matches.length)target.append(note)
  let request=token
  confirm.onclick=async()=>{
   if(confirm.disabled||target.dataset.request!==token)return
   const picker=document.getElementById('known-file')
   picker.disabled=confirm.disabled=true
   note.textContent='Controllo dei permessi e della copia in archivio…'
   try{
    const p=await uploadOriginal(file,digest,request,{force})
    if(p.archived){
     force=true
     request=crypto.randomUUID()
     confirm.textContent='Carica comunque'
     note.textContent='Puoi creare una nuova preparazione con questo CSV.'
     if(p.trashedTitle){
      note.textContent+=' La preparazione precedente è nel Cestino.'
      const trash=document.createElement('button')
      trash.type='button'
      trash.textContent='Apri Cestino'
      trash.onclick=openTrash
      target.append(trash)
     }
     return
    }
    if(target.isConnected&&target.dataset.request===token)
     location.assign(scoped(sheet(p)+'?'+new URLSearchParams({importazione:p.acquisition})))
   }catch(error){
    note.textContent=error.message
   }finally{
    picker.disabled=confirm.disabled=false
   }
  }
 }
}

/** Reuse the same intent and bytes on an uncertain response. */
async function uploadOriginal(file,digest,key,{force=false,preparation}={}){
 const {desk,csrf}=document.body.dataset
 const route=preparation?'/'+encodeURIComponent(preparation.id)+'/upload':'/upload'
 const response=await fetch(desk+'/api/worksheet'+route,{
  method:'POST',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',body:file,
  headers:{'Content-Type':'application/octet-stream','X-EGI-CSRF':csrf,'X-EGI-Request':key,
           'X-EGI-Filename':encodeURIComponent(file.name),'X-EGI-SHA256':digest,
           ...(force?{'X-EGI-Upload-Again':'1'}:{}),
           ...(preparation?{'X-EGI-Revision':preparation.rev}:{})}
 }).catch(()=>null)
 if(response?.ok)return response.json()
 if(response?.status===409){
  const result=await response.json().catch(()=>null)
  if(result?.detail?.code==='original_in_trash')return {archived:true,trashedTitle:result.detail.title}
  if(result?.detail?.code==='original_already_archived')return {archived:true}
 }
 const reasons={403:'Non hai accesso alla fonte. Controlla la sessione e i permessi.',
  409:'La consegna è cambiata. Verifica prima il foglio e le fonti in libreria.',
  413:'Il file supera il limite di 8 MB.',422:'Controlla nome, formato e codifica UTF-8 del file.'}
 throw Error(reasons[response?.status]||'Caricamento non confermato. Riprova con lo stesso file.')
}

export function chooseOriginal(options){
 const {dialog,modal,p,sheet,scoped}=options
 modal('Carica CSV o JSON',`<form class="stack">
  <label>File CSV o JSON<input type="file" name="original" accept=".csv,.json" required></label>
  <div class="row actions"><button type="submit" class="primary">Carica e continua</button></div>
 </form>`)
 const form=dialog.querySelector('form')
 let selected
 let request
 form.onsubmit=event=>{
  event.preventDefault()
  const file=form.elements.original.files[0]
  if(!file)return
  if(selected!==file){selected=file;request=crypto.randomUUID()}
  void guarded(options,async()=>{
   const digest=await fileDigest(file)
   const result=await uploadOriginal(file,digest,request,{preparation:p})
   location.assign(scoped(sheet(p)+'?'+new URLSearchParams({importazione:result.acquisition})))
  })({currentTarget:form.querySelector('[type=submit]')})
 }
}

export function guarded(options,callback){
 return async event=>{
  const button=event.currentTarget
  if(button.disabled)return
  button.disabled=true
  try{await callback(event)}
  catch(e){
   const box=options.dialog.querySelector('.error')
   if(options.dialog.open&&box)box.textContent=e.message
   else options.toast(e.message)
  }finally{button.disabled=false}
 }
}

export function downloadHref(p,id){
 return document.body.dataset.desk+'/api/worksheet/'+p.id+'/originals/'+encodeURIComponent(id)+'/download'
}

export async function connectOriginals(options){
 const {main,p,esc,api,params,dialog}=options
 const container=main.querySelector('#mapping-sources')
 try{
  const candidates=await acquisitions(api,p.id)
  if(!container.isConnected)return
  container.innerHTML=candidates.map((entry,i)=>{
   const mapped=p.rows.some(row=>row.body.extensions?.document?.acquisition_id===entry.acquisition_id)
   return `<div class="row between wrap delta"><div><strong>${esc(entry.edition.member)}</strong>
    <p class="muted" data-file-state="${i}">${mapped?'Importazione confermata':'Originale collegato · lettura in corso…'}</p></div>
    <div class="row wrap"><a class="btn" href="${esc(downloadHref(p,entry.acquisition_id))}" download>Scarica originale</a>
    <button type="button" class="${mapped?'':'primary'}" data-map-file="${i}" data-mapped="${mapped}">${mapped?'Consulta associazioni':'Continua importazione'}</button></div></div>`
  }).join('')||'<p>Nessun originale CSV o JSON collegato. Collega un originale per continuare l’importazione.</p>'
  for(const button of container.querySelectorAll('[data-map-file]')){
   const index=Number(button.dataset.mapFile)
   const entry=candidates[index]
   if(button.dataset.mapped==='true'){
    button.onclick=guarded(options,()=>association(options,entry.acquisition_id))
    continue
   }
   const status=container.querySelector('[data-file-state="'+index+'"]')
   const load=guarded(options,async()=>{
    status.textContent='Originale collegato · lettura in corso…'
    try{
     const table=await api(tablePath(p,entry.acquisition_id))
     status.textContent='Originale collegato · '+table.count+' righe leggibili'
     button.textContent='Continua importazione'
     button.onclick=guarded(options,()=>interview(options,entry,table))
     if(params.get('importazione')===entry.acquisition_id){
      params.delete('importazione')
      history.replaceState(null,'',location.pathname+(params.size?'?'+params:''))
      if(!dialog.open&&container.isConnected)interview(options,entry,table)
     }
    }catch(error){
     status.textContent='Originale collegato · '+error.message
     button.textContent='Riprova lettura'
     button.onclick=load
    }
   })
   void load({currentTarget:button})
  }
 }catch{
  container.textContent='Per consultare gli originali servono i permessi sulla preparazione e sulla fonte.'
 }
}

function interview(options,entry,table,answers={scope:'',grouping:'seat'}){
 const {dialog,esc,modal}=options
 const groups=Object.entries(table.scopes)
 modal('Come vuoi importare il file?',`<p><b>${esc(entry.edition.member)}</b> · ${table.count} righe leggibili</p>
  <form class="stack">
   ${groups.length?`<label>Quali sedi vuoi importare?
    <select name="scope"><option value="">Tutte (${table.count})</option>${groups.map(([scope,count])=>
     `<option value="${esc(scope)}">${esc(scope)} (${count})</option>`).join('')}</select></label>`:''}
   <label>Come vuoi lavorare sulle schede?
    <select name="grouping">${Object.entries(groupings).map(([key,label])=>
     `<option value="${key}">${label}</option>`).join('')}</select></label>
   <p class="muted">Domande facoltative. Le schede vengono create dopo la conferma delle associazioni.</p>
   <div class="row actions wrap"><button type="button" id="skip-interview">Salta e vai al mapping</button>
    <button type="submit" class="primary">Continua al mapping</button></div>
  </form>`)
 const form=dialog.querySelector('form')
 if(form.elements.scope)form.elements.scope.value=answers.scope
 form.elements.grouping.value=answers.grouping
 const openMapping=async (selection)=>{
  const {scope}=selection
  const url=tablePath(options.p,entry.acquisition_id)
  const filtered=scope?await options.api(url+'?'+new URLSearchParams({scope})):table
  if(filtered.sha256!==table.sha256)throw Error('L’originale è cambiato. Riapri l’importazione.')
  await association(options,entry.acquisition_id,{entry,table,filtered,selection})
 }
 dialog.querySelector('#skip-interview').onclick=guarded(options,()=>openMapping({scope:'',grouping:'seat'}))
 form.onsubmit=event=>{
  event.preventDefault()
  const selection={scope:form.elements.scope?.value||'',grouping:form.elements.grouping.value}
  void guarded(options,()=>openMapping(selection))({currentTarget:form.querySelector('[type=submit]')})
 }
}

export async function association(options,id,plan,editMapping=false){
 const {p,api,esc,modal,dialog,refresh,toast}=options
 const documentRow=p.rows.find(row=>row.body.extensions?.document?.acquisition_id===id)
 const saved=documentRow?.body.extensions.document
 const selection=plan?.selection||saved?.interview
 const scope=selection?.scope
 const table=plan?.filtered||await api(tablePath(p,id)+(scope?'?'+new URLSearchParams({scope}):''))
 const columns=saved?.columns||table.mapping
 const suggestions=Object.fromEntries(Object.entries(columns).map(([field,column])=>
  [field,[{column,mode:field==='address'?'address':'copy'}]]))
 const extension=documentRow?.body.extensions
 const rules=saved?structuredClone(extension.worksheet_mapping?.associations||saved.associations||suggestions):{}
 for(const source of (extension?.worksheet_mapping?.associations?rules.site:extension?.worksheet_website?.associations||rules.site)||[]){
  const contacts=rules.contacts??=[]
  if(!contacts.some(link=>link.column===source.column))contacts.push({column:source.column,mode:'append'})
 }
 delete rules.site
 if(!saved&&suggestions.site){
  suggestions.contacts=[...(suggestions.contacts||[]),...suggestions.site.map(source=>({...source,mode:'append'}))]
  delete suggestions.site
 }
 const format=table.format==='json'?'JSON':'CSV'
 let lastRequest
 modal(documentRow&&!editMapping?'Associazioni usate':'Associa colonne',`
  <p>${esc(plan?.entry.edition.member||saved?.original_name||'Originale')} · <strong>${table.count} righe ${documentRow?'importate':'da importare'}</strong></p>
  ${scope?`<p>Ambito: ${esc(scope)}</p>`:''}
  ${selection?.grouping&&selection.grouping!=='seat'?`<p>Preferenza: ${esc(groupings[selection.grouping])}. Il foglio avrà una riga di lavoro per sede.</p>`:''}
  <form class="column-mapping">
   <div data-mapping-editor>
    ${!documentRow&&table.descriptions_to_review?`<p>${table.descriptions_to_review} descrizioni contengono riferimenti ai cookie. Controlla la colonna prima di associarla.</p>`:''}
    ${sourceTable(table,esc)}
    ${editMapping?'<p class="muted">Seleziona una colonna e aggiungila a un campo EGI. L’anteprima mostra i valori che cambiano e quelli già lavorati.</p>':documentRow?'':`<div class="row between wrap"><p class="muted">Seleziona una colonna e aggiungila ai campi EGI, oppure accetta le associazioni suggerite.</p>
     <button type="button" data-accept-suggestions>Accetta suggerimenti</button></div>`}
    <div class="mapping-columns">
     <section><h3>Colonne del ${format}</h3><div data-source-columns></div></section>
     <section><h3>Campi EGI</h3><div data-egi-fields></div></section>
    </div>
   </div>
   <div data-mapping-preview hidden></div>
   <p class="muted" data-preview-status role="status" hidden></p>
   <div class="row actions wrap">${plan?'<button type="button" id="back-to-interview">Torna alle domande</button>':
    `<button type="button" class="plain" data-action="close">${documentRow?'Chiudi':'Annulla'}</button>`}
    ${documentRow&&!editMapping?'<button type="button" class="primary" data-edit-mapping>Modifica associazioni</button>':
    `<button type="button" id="preview-mapping">Anteprima</button><button type="submit" class="primary">${editMapping?'Salva associazioni':'Conferma e apri il foglio'}</button>`}</div>
  </form>`)
 dialog.classList.add('doc-dialog','mapping-dialog')
 const form=dialog.querySelector('form')
 const editor=form.querySelector('[data-mapping-editor]')
 const result=form.querySelector('[data-mapping-preview]')
 const status=form.querySelector('[data-preview-status]')
 const previewButton=form.querySelector('#preview-mapping')
 const confirm=form.querySelector('[type=submit]')
 const back=form.querySelector('#back-to-interview')
 if(back)back.onclick=()=>interview(options,plan.entry,plan.table,selection)
 const edit=form.querySelector('[data-edit-mapping]')
 if(edit)edit.onclick=guarded(options,()=>association(options,id,plan,true))
 let viewed
 function command(){
  if(!rules.name?.length)throw Error('Associa una colonna al campo Nome servizio.')
  return {id:p.id,acquisition:id,sha256:table.sha256,associations:rules,delimiter:table.delimiter,
   ...(editMapping?{revision:p.rev}:{}),
   ...(selection?{scope:scope||null,grouping:selection.grouping}:{})}
 }
 associationEditor(editor,table,mappingFields,rules,esc,{readOnly:!!documentRow&&!editMapping,suggestions:saved?{}:suggestions,
  fetchColumn(column,offset){
   const query=new URLSearchParams({column,offset})
   if(scope)query.set('scope',scope)
   if(table.delimiter)query.set('delimiter',table.delimiter)
   return api(tablePath(p,id).replace(/\/table$/,'/column')+'?'+query)
  },changed(){
  if(viewed){status.textContent='Associazioni modificate. Aggiorna l’anteprima.';status.hidden=false}
 }})
 if(documentRow&&!editMapping)return

 function showPreview(show){
  editor.hidden=show
  result.hidden=!show
  previewButton.textContent=show?'Modifica associazioni':'Anteprima'
  dialog.scrollTop=0
 }
 previewButton.onclick=guarded(options,async()=>{
  if(!result.hidden){showPreview(false);return}
  const body=command()
  const intent=JSON.stringify(body)
  confirm.disabled=true
  dialog.querySelector('.error').textContent=''
  try{
   const sample=await api('/columns/preview',body)
   if(!form.isConnected||!dialog.open||intent!==JSON.stringify(command()))return
   const previewFields=editMapping?Object.fromEntries(Object.entries(mappingFields).filter(([field])=>
    sample.rows.some(row=>row.fields[field]||(field==='address'&&['street','number','city','postal_code'].some(key=>row.fields[key]))))):mappingFields
   mappingPreview(result,sample,previewFields,esc,format)
   viewed=intent
   status.hidden=true
   showPreview(true)
   result.querySelector('[aria-pressed=true]').focus()
  }finally{confirm.disabled=false}
 })
 form.onsubmit=event=>{
  event.preventDefault()
  if(confirm.disabled)return
  void guarded(options,async()=>{
   const body=command()
   const intent=JSON.stringify(body)
   if(editMapping&&intent!==viewed)throw Error('Controlla l’anteprima prima di salvare.')
   if(lastRequest?.intent!==intent)lastRequest={intent,id:crypto.randomUUID()}
   previewButton.disabled=true
   try{
    const outcome=await api('/columns',{...body,request_id:lastRequest.id})
    dialog.close()
    await refresh()
    toast(editMapping?'Associazioni aggiornate':outcome.count+' schede da verificare')
   }finally{previewButton.disabled=false}
  })({currentTarget:confirm})
 }
}

/** Recheck evidence on each opening. Do not retain source text after the sheet is closed. */
export async function recordFor({p,api},row){
 const doc=row.body.extensions.document
 const page=await api('/'+p.id+'/inputs?'+new URLSearchParams({run:doc.run_id,offset:doc.ordinal}))
 const record=page.records[0]
 if(!record||record.key!==row.key||record.locator.acquisition_id!==doc.acquisition_id){
  throw Error('La fonte non è più disponibile.')
 }
 return record
}

export async function originals({p,api}){
 const runs=new Set(p.rows.map(row=>row.body.extensions.document.run_id))
 const documents=new Map()
 for(const run of runs){
  const records=[]
  for(let offset=0;;offset+=100){
   const page=await api('/'+p.id+'/inputs?'+new URLSearchParams({run,offset}))
   records.push(...page.records)
   if(page.records.length<100)break
  }
  const header=records.find(r=>r.key.endsWith('/header'))?.record.literal
  for(const record of records){
   const literal=record.record.literal
   documents.set(record.key,Array.isArray(literal)&&header?
    Object.fromEntries(header.map((k,i)=>[k,literal[i]])):literal)
  }
 }
 if(p.rows.some(row=>!documents.has(row.key)))throw Error('Una fonte non è più consultabile.')
 return p.rows.map(row=>documents.get(row.key))
}
