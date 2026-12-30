/** Connect a row's human review, documentary choices and address checks to its exact head. */
import {fields,guarded,recordFor,downloadHref} from './document-table.mjs'

const reason='<label class="wide">Motivazione<input name="reason" maxlength="500" required></label>'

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
 const {dialog,esc,modal,api,toast,refresh,p}=options
 const {worksheet,document:doc}=row.body.extensions
 const source=await recordFor(options,row)
 const original=source.subject.normalized
 const request_id=crypto.randomUUID()
 const input=(key,label)=>{
  const required=['name','offer'].includes(key)
  const attrs=`name="${key}" maxlength="4000" ${required?'required':''}`
  const val=esc(worksheet[key])
  const field=key==='description'?`<textarea ${attrs} rows="2">${val}</textarea>`:`<input ${attrs} value="${val}">`
  return `<label class="${key==='description'?'wide':''}">${label}${field}<small data-basis="${key}"></small></label>`
 }
 modal(row.name||'Scheda da verificare',`<p>Riga ${row.row} · ${esc(p.displayName)} · ${row.status==='ready'?'Pronta':'Da verificare'}</p>
 <details class="proof"><summary>Originale · Vedi passaggio</summary>
  <blockquote>${esc(source.locator.quote)}</blockquote>
  <small>Byte ${source.locator.start_byte}–${source.locator.end_byte} · </small>
  <a download href="${esc(downloadHref(p,doc.acquisition_id))}">Scarica originale</a></details>
 <form id="document-review" class="doc-fields">
  ${Object.entries(fields).map(([k,label])=>input(k,label)).join('')}
  <label class="row wide"><input name="protected" type="checkbox" ${doc.protected?'checked':''}>
   Posizione riservata · escludi la sede dal servizio</label>
  <small class="wide">Scrivi un intervallo settimanale, ad esempio “Martedì 9-12”. Lascia vuoto se l’orario è da verificare.</small>
  ${reason}
  <div class="row actions wide wrap">
    <button class="plain" type="button" data-action="close">Annulla</button>
    ${row.status==='ready'&&row.body.places?.length?'<button id="review-position" type="button">Verifica indirizzo</button>':''}
    <button class="primary" type="submit">${row.status==='ready'?'Salva correzione':'Conferma offerta'}</button>
  </div>
 </form>`)
 dialog.classList.add('doc-dialog')
 const form=commitForm(options,async values=>{
  const {reason,protected:hide,...content}=values
  if(!hide&&(!content.street.trim()||!content.city.trim()))throw Error('Indica la via e il comune della sede.')
  if(!Object.values(content).some(v=>v.trim()))throw Error('Verifica i campi della scheda.')
  await api('/confirm',{id:p.id,item:row.item_id,expected:row.version,request_id,values:content,reason,protected:!!hide})
  dialog.close()
  await refresh()
  toast('Scheda pronta · La pubblicazione non è cambiata.')
 })
 const position=dialog.querySelector('#review-position')
 if(position)position.onclick=guarded(options,()=>newPosition(options,row))
 function annotate(){
  if(position)position.disabled=Object.keys(fields).some(k=>(worksheet[k]||'')!==form.elements.namedItem(k).value)
    ||!!doc.protected!==form.elements.namedItem('protected').checked
  for(const key of Object.keys(fields)){
   const value=form.elements.namedItem(key).value.trim()
   const supported=original[key]===value&&source.assertions.some(a=>a.field===doc.columns[key])
   const label=form.querySelector('[data-basis="'+key+'"]')
   label.textContent=value?supported?'Dalla fonte · '+doc.columns[key]:'Modifica senza riscontro nella fonte':''
   label.className=supported?'good':'proof'
  }
 }
 form.oninput=annotate
 annotate()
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
