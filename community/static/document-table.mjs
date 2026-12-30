/** Choose a verified original, preserve the column recipe and inspect source passages. */
export const fields={name:'Nome servizio',organization:'Ente',street:'Via',number:'Civico',city:'Comune',
 offer:'Prestazione',description:'Descrizione',hours:'Orari',access:'Accesso'}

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
export async function matchOriginal(file,{api,data,sheet,esc,link,target}){
 if(!file)return
 const token=crypto.randomUUID()
 target.dataset.request=token
 target.textContent='Verifico i fogli disponibili…'
 if(file.size>8*1024*1024)throw Error('Per il confronto locale scegli un file fino a 8 MB.')
 const bytes=await crypto.subtle.digest('SHA-256',await file.arrayBuffer())
 const digest=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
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
 const {main,p,esc,api}=options
 const container=main.querySelector('#mapping-sources')
 try{
  const candidates=await acquisitions(api,p.id)
  if(!container.isConnected)return
  container.innerHTML=candidates.map((entry,i)=>{
   const mapped=p.rows.some(row=>row.body.extensions?.document?.acquisition_id===entry.acquisition_id)
   return `<div class="row between wrap delta"><strong>${esc(entry.edition.member)}</strong>
    <div class="row wrap"><a class="btn" href="${esc(downloadHref(p,entry.acquisition_id))}" download>Scarica originale</a>
    <button class="${mapped?'':'primary'}" data-map-file="${i}">${mapped?'Consulta associazioni':'Associa colonne'}</button></div></div>`
  }).join('')
  for(const button of container.querySelectorAll('[data-map-file]')){
   button.onclick=guarded(options,()=>association(options,candidates[Number(button.dataset.mapFile)].acquisition_id))
  }
 }catch{
  container.textContent='Per consultare gli originali servono i permessi sulla preparazione e sulla fonte.'
 }
}

export async function association(options,id){
 const {p,api,esc,modal,dialog,refresh,toast}=options
 const documentRow=p.rows.find(row=>row.body.extensions?.document?.acquisition_id===id)
 const table=await api('/'+p.id+'/originals/'+encodeURIComponent(id)+'/table')
 const columns=documentRow?.body.extensions.document.columns||table.mapping
 const request_id=crypto.randomUUID()
 modal('Associa colonne',`<p>${table.count} righe di dati · L’originale resta intatto.</p>
  <div class="source-preview" tabindex="0"><table><thead><tr>${table.columns.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead>
  <tbody>${table.sample.slice(0,4).map(row=>`<tr>${table.columns.map(c=>`<td>${esc(row[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
  <form class="doc-fields">${Object.entries(fields).map(([field,label])=>`<label>${label}
    <select name="${field}" ${documentRow?'disabled':''} ${field==='name'?'required':''}>
     <option value="">Non usare</option>${table.columns.map(c=>`<option value="${esc(c)}" ${columns[field]===c?'selected':''}>${esc(c)}</option>`).join('')}
    </select></label>`).join('')}
   <div class="row actions wide"><button type="button" class="plain" data-action="close">${documentRow?'Chiudi':'Annulla'}</button>
    ${documentRow?'':'<button type="submit" class="primary">Prepara schede</button>'}</div>
  </form>`)
 dialog.classList.add('doc-dialog')
 const form=dialog.querySelector('form')
 form.onsubmit=event=>{
  event.preventDefault()
  if(documentRow)return
  const mapping=Object.fromEntries([...new FormData(form)].filter(([,v])=>v))
  const selected=Object.values(mapping)
  if(new Set(selected).size!==selected.length){
   dialog.querySelector('.error').textContent='Seleziona una colonna diversa per ogni campo.'
   return
  }
  const button=form.querySelector('button[type=submit]')
  guarded(options,async()=>{
   const result=await api('/columns',{id:p.id,acquisition:id,request_id,sha256:table.sha256,columns:mapping,delimiter:table.delimiter})
   dialog.close()
   await refresh()
   toast(result.count+' schede da verificare')
  })({currentTarget:button})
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
