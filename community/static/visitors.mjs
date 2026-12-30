/** Keep the private draft in this tab. The only network operations are explicit commands. */
const endpoint='/api/community/segnalazioni'
const states={received:'Ricevuta',reviewing:'In valutazione',accepted:'Accolta',archived:'Archiviata'}
const statusForm=document.querySelector('#visitor-status')
const form=document.querySelector('#visitor-form')
const dialog=document.querySelector('#service-detail')
const ttl=24*60*60*1000
const prefix='egi.visitor.v1.'

async function command(path,payload){
 const response=await fetch(endpoint+path,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify(payload),cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'})
 if(!response.ok)throw response.status
 const data=await response.json()
 if(!Object.hasOwn(states,data.status))throw Error()
 return states[data.status]
}

function message(error){
 if(error===429)return 'Troppe richieste. Attendi prima di riprovare.'
 if(error===409)return 'I dati sono cambiati. Controlla il servizio prima di effettuare un nuovo invio.'
 if(error===422||error===413)return 'Verifica i campi e gli indirizzi web inseriti.'
 if(error===403||error===404)return 'Questo invio non è disponibile. Verifica il catalogo e la versione del servizio.'
 return 'Invio non confermato. Riprova qui per evitare duplicati.'
}

statusForm.onsubmit=async event=>{
 event.preventDefault()
 const button=statusForm.querySelector('button'),note=statusForm.querySelector('p')
 button.disabled=true
 note.textContent='Verifica in corso…'
 try{note.textContent=await command('/stato',{code:statusForm.elements.code.value.trim()})}
 catch(error){note.textContent=error===429?message(error):'Ricevuta non disponibile. Controlla il codice e riprova.'}
 finally{button.disabled=false;statusForm.reset()}
}

function node(tag,text){
 const element=document.createElement(tag)
 element.textContent=text
 return element
}

function setup(){
 const {version,binding}=form.dataset
 const controls=form.elements
 const note=document.querySelector('#visitor-note')
 const catalogues=controls.catalogue_id
 const key=prefix+[new URLSearchParams(location.search).get('catalogue_id')||'',version,binding].join('.')
 let pending,timer
 function forget(){
  clearTimeout(timer)
  pending=null
  try{sessionStorage.removeItem(key)}catch{}
 }
 function persist(values,request){
  const expires=Date.now()+ttl
  try{
   sessionStorage.setItem(key,JSON.stringify({values,expires,request}))
   clearTimeout(timer)
   timer=setTimeout(()=>{forget();note.textContent='La bozza è scaduta.'},ttl)
   return true
  }catch{return false}
 }
 function toggle(){
  const option=catalogues.selectedOptions[0]
  if(!version){
   const choices=controls.kind.options
   choices[0].disabled=option?.dataset.new!=='1'
   choices[1].disabled=option?.dataset.general!=='1'
   if(choices[controls.kind.selectedIndex]?.disabled)controls.kind.value=choices[0].disabled?'general':'new_service'
  }
  const active=controls.kind.value==='new_service'
  document.querySelector('#service-data').hidden=!active
  for(const name of ['name','address','access'])controls[name].disabled=!active
  controls.name.required=active
  form.querySelector('[type=submit]').disabled=!catalogues.value||(!version&&controls.kind.selectedOptions[0]?.disabled)
 }
 function read(){
  const values=Object.fromEntries(new FormData(form))
  const data={catalogue_id:catalogues.value,kind:values.kind}
  if(version)data.version=version
  if(binding)data.binding=binding
  for(const name of ['name','address','access','text'])if(values[name]?.trim())data[name]=values[name].trim()
  if(values.email)data.contact={email:values.email.trim(),consent:Boolean(values.consent)}
  if(values.urls.trim())data.urls=values.urls.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
  for(const key of ['lat','lon'])if(values[key])data[key]=Number(values[key])
  return {values,data}
 }
 function preview(){
  const {values,data}=read()
  if(data.contact&&!data.contact.consent){note.textContent='Conferma il consenso o rimuovi il recapito.';return}
  if(('lat' in data)!==('lon' in data)){note.textContent='Inserisci entrambe le coordinate.';return}
  if(!data.name&&!data.text&&!data.urls?.length){note.textContent='Inserisci una descrizione o un riferimento.';return}
  if(data.urls?.length>10){note.textContent='Puoi inserire fino a dieci indirizzi web.';return}
  if(pending&&JSON.stringify(data)!==JSON.stringify(pending.data)){
   note.textContent='Un invio precedente è ancora incerto. Ripristina la bozza o scartala prima di modificarla.'
   return
  }
  const back=node('button','Modifica'),send=node('button','Invia segnalazione'),feedback=node('p','')
  feedback.setAttribute('role','status')
  back.onclick=()=>dialog.close()
  send.className='primary'
  dialog.className='box'
  dialog.replaceChildren(node('h2','Controlla la segnalazione'),node('h3',catalogues.selectedOptions[0].textContent))
  for(const value of [data.name,data.address,data.access,data.text,...(data.urls||[]),
   data.lat!=null?[data.lat,data.lon].join(', '):'',data.contact?'Recapito privato · '+data.contact.email:'']){
   if(value)dialog.append(node('p',value))
  }
  dialog.append(back,send,feedback)
  dialog.oncancel=event=>{if(send.disabled)event.preventDefault()}
  send.onclick=async()=>{
   back.disabled=send.disabled=true
   feedback.textContent='Invio in corso…'
   if(!pending){
    const code=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
     .replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
    pending={data,code,request_id:crypto.randomUUID()}
    persist(values,pending)
   }
   const intent=pending
   try{
    await command('',{...intent.data,code:intent.code,request_id:intent.request_id})
    forget()
    form.reset()
    const receipt=node('code',intent.code)
    receipt.id='visitor-receipt'
    receipt.tabIndex=0
    const more=node('a','Segnala ancora')
    more.className='btn'
    more.href=location.pathname+location.search
    form.replaceChildren(node('h2','Segnalazione ricevuta'),
     node('p','Conserva il codice privato per controllare lo stato. Non sarà mostrato di nuovo.'),receipt,more)
    dialog.close()
    receipt.focus()
   }catch(error){
    if([403,404,409,413,422].includes(error)){forget();persist(values,null)}
    feedback.textContent=message(error)
    back.disabled=send.disabled=false
   }
  }
  dialog.showModal()
 }
 catalogues.onchange=controls.kind.onchange=toggle
 document.querySelector('#save-draft').onclick=()=>{
  if(pending){note.textContent='Riprova l’invio in sospeso o scartalo prima di aggiornare la bozza.';return}
  note.textContent=persist(read().values,null)?'Bozza salvata in questa scheda per 24 ore.':'Impossibile salvare in questo browser.'
 }
 document.querySelector('#discard').onclick=()=>{
  forget()
  form.reset()
  toggle()
  note.textContent='Bozza scartata.'
 }
 form.onsubmit=event=>{event.preventDefault();preview()}
 try{
  const keys=Object.keys(sessionStorage).filter(k=>k.startsWith(prefix))
  for(const item of keys){
   const draft=JSON.parse(sessionStorage.getItem(item))
   const remaining=draft.expires-Date.now()
   if(!(remaining>0&&remaining<=ttl)){sessionStorage.removeItem(item);continue}
   if(item!==key)continue
   for(const [name,value] of Object.entries(draft.values)){
    if(name==='consent')controls.consent.checked=true
    else if(controls[name]&&controls[name].type!=='hidden')controls[name].value=value
   }
   pending=draft.request
   timer=setTimeout(forget,remaining)
   note.textContent=pending?'Invio non confermato. Controlla e riprova senza modificare i dati.':'Bozza recuperata.'
  }
 }catch{forget()}
 toggle()
}

if(form)setup()
