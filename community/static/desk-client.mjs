/** Shared controls for the authenticated desk. Keep all untrusted text out of HTML. */
export const $=selector=>document.querySelector(selector)
export const desk=document.body.dataset.desk
export const cid=$('#catalog-select')?.value
export const params=new URLSearchParams(location.search)
const base=desk+'/api/editorial/'
const messages={
 401:'La sessione è scaduta. Accedi di nuovo da Community.',
 403:'Non hai accesso a questa operazione o la sessione è scaduta.',
 404:'Questi dati non sono disponibili.',
 409:'La versione è cambiata. Riapri la scheda e controlla le modifiche prima di procedere.',
 422:'Impossibile salvare questi dati. Controlla i campi e la selezione.',
 429:'Troppe richieste. Riprova tra poco.'
}
function failure(error){
 return messages[error]||'Operazione non confermata. Riapri la pagina per verificarne lo stato.'
}
export function flash(text,success=false){
 const note=$('#desk-message')
 note.textContent=text
 note.className=success?'success':''
 note.hidden=!text
}
export function guard(action){
 return async(...args)=>{
  flash('')
  try{await action(...args)}
  catch(e){flash(failure(e))}
 }
}
async function request(path,payload){
 const options={cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'}
 if(payload)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json',
  'X-EGI-CSRF':document.body.dataset.csrf},body:JSON.stringify(payload)})
 const response=await fetch(base+path,options)
 if(!response.ok)throw response.status
 return response.json()
}
export const get=path=>request(cid+'/'+path)
export const post=(path,body)=>request(path,{...(path==='create'?{}:{catalogue_id:cid}),...body})
export const stamp=value=>new Date(value).toLocaleString('it-IT',{dateStyle:'short',timeStyle:'short'})
export const short=id=>id?.slice(0,8)||'—'
export function el(tag,text='',style=''){
 const node=document.createElement(tag)
 if(style)node.className=style
 if(text)node.textContent=text
 return node
}
export function button(text,action,style=''){
 const b=el('button',text,style)
 b.type='button'
 b.onclick=guard(action)
 return b
}
export function actions(...nodes){
 const row=el('div','','desk-actions')
 row.append(...nodes.filter(Boolean))
 return row
}
export function link(text,href){
 const a=el('a',text,'btn')
 a.href=href
 return a
}
export function group(title){
 const block=el('section','','desk-section')
 block.append(el('h3',title))
 return block
}
export function address(path,values={}){
 const query=new URLSearchParams({catalogue_id:cid,...values})
 for(const key of ['lang','territory_id'])if(params.has(key)&&!query.has(key))query.set(key,params.get(key))
 return desk+'/'+path+'?'+query
}
export function record(title,subtitle,select){
 const row=button('',()=>{highlight(row);return select()},'record')
 row.append(el('strong',title),el('small',subtitle))
 return row
}
export function highlight(row){
 for(const other of document.querySelectorAll('#groups .record'))other.removeAttribute('aria-current')
 row.setAttribute('aria-current','true')
 $('#review').scrollTop=0
}
export const reason={name:'reason',label:'Motivazione',type:'textarea',limit:1000}
export function dialog(title,fields,submit,perform,done,description=''){
 const popup=$('#service-detail'),form=el('form')
 popup.className='desk-modal'
 popup.setAttribute('aria-label',title)
 popup.replaceChildren(form)
 form.append(el('h2',title))
 if(description)form.append(el('p',description))
 for(const field of fields){
  const label=el('label',field.label)
  const input=el(field.type==='textarea'?'textarea':field.options?'select':'input')
  if(field.options)for(const [id,title] of field.options)input.add(new Option(title,id))
  if(input.tagName==='INPUT')input.type=field.type||'text'
  if(field.type==='textarea')input.rows=field.rows||3
  input.name=field.name
  if(field.type==='checkbox')input.checked=Boolean(field.value)
  else{
   input.required=!field.optional
   input.maxLength=field.limit||4000
   if(field.type==='number')input.step='any'
   if(field.pattern)input.pattern=field.pattern
   if(field.value!=null)input.value=field.value
  }
  label.append(input)
  form.append(label)
 }
 const send=el('button',submit,'primary'),back=button('Annulla',()=>popup.close()),note=el('p','','desk-error')
 send.type='submit'
 note.setAttribute('role','alert')
 note.hidden=true
 form.append(note,actions(back,send))
 popup.oncancel=event=>{if(send.disabled)event.preventDefault()}
 form.onsubmit=async event=>{
  event.preventDefault()
  const data=Object.fromEntries(new FormData(form))
  for(const field of fields)if(field.type==='checkbox')data[field.name]=Boolean(data[field.name])
  back.disabled=send.disabled=true
  note.hidden=true
  let result
  try{result=await perform(data)}
  catch(error){
   back.disabled=send.disabled=false
   note.hidden=false
   note.textContent=failure(error)
   return
  }
  popup.close()
  form.reset()
  popup.replaceChildren()
  await guard(done)(result)
 }
 popup.showModal()
}
export function confirmAction(title,label,operation,body,done,hint){
 dialog(title,[reason],label,values=>post(operation,{...body,...values}),done,hint)
}
