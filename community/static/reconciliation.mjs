/** Review exact private versions and resolve pairs without assuming that a shared site implies identity. */
import {desk,post,el,group,actions,button,short,dialog,reason,confirmAction} from './desk-client.mjs'

const captions={
 name:'Nome servizio',original_language:'Lingua originale',organizations:'Ente',places:'Sede',
 delivery_mode:'Modalità',description:'Descrizione',prestations:'Prestazioni',application_process:'Accesso',
 schedules:'Orari',contacts:'Contatti',audience:'Destinatari',fees:'Costi',urls:'Link'
}
const kinds={duplicate:'Possibile doppione',identity:'Identità esistente',changed:'Modifica',missing:'Supporto rimosso',disputed:'Dati discordanti'}

async function version(sheet,version){
 const query=new URLSearchParams({uid:sheet.id,version})
 const response=await fetch(desk+'/api/worksheet?'+query,{cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'})
 if(!response.ok)throw response.status
 const [result]=(await response.json()).preps
 if(!result||result.id!==sheet.id)throw 409
 return result.rows.filter(row=>row.status==='ready'&&row.kind==='service').map(row=>({...row,source:sheet.title}))
}

async function members(state,includePending){
 const members=new Map()
 const records=state.catalogue.adoptions.filter(a=>!a.detached&&(a.status==='applied'||includePending===a.adoption_id))
 for(const a of records){
  const sheet=state.sheets.find(s=>s.id===a.preparation_id)
  if(!sheet||sheet.intake||!a.version_id)continue
  for(const row of await version(sheet,a.version_id))members.set(row.version,row)
 }
 return members
}

const title=row=>row.name+' · '+row.source+' · '+short(row.version)

export async function selection(state,sheet,body,done){
 const ready=await version(sheet,body.version)
 const prior=await members(state)
 const previous=[...prior.values()].filter(r=>!ready.some(candidate=>candidate.item_id===r.item_id))
 const fields=ready.map((r,i)=>({name:'pick'+i,label:title(r),type:'checkbox',value:true}))
 if(!ready.length){
  dialog('Nessuna scheda pronta',[],'Chiudi',async()=>{},()=>{},
   'Controlla le offerte nel foglio e salva una nuova versione prima del confronto.')
  return
 }
 const available=new Map([...previous,...ready].map(r=>[r.item_id,r]))
 if(available.size>1){
  const option=row=>[row.item_id,title(row)]
  const none=['','Nessun confronto aggiuntivo']
  fields.push({name:'first',label:'Confronta anche questa scheda',optional:true,options:[none,...ready.map(option)]},
   {name:'second',label:'Con questa offerta',optional:true,options:[none,...[...available.values()].map(option)]})
 }
 dialog('Aggiungi pronte',fields,'Confronta',values=>{
  const selected=ready.filter((row,i)=>values['pick'+i])
  const pins=selected.map(row=>row.version)
  const {first,second}=values
  if(!pins.length)throw 422
  if(first||second){
   const valid=new Set([...previous,...selected].map(r=>r.item_id))
   if(first===second||!valid.has(first)||!valid.has(second))throw 422
  }
  return post('stage',{...body,pins,pairs:first?[[first,second]]:[]})
 },done,sheet.title+' · Versione '+short(body.version)+'. Seleziona le schede da adottare. Le altre restano nel foglio. '+
  'Puoi richiedere un confronto aggiuntivo tra due offerte senza unirle.')
}

function present(row,key){
 const v=row.body[key],flat=row.body.extensions?.worksheet
 if(key==='places'&&flat)return [flat.street,flat.number,flat.city].filter(Boolean).join(' ')
 if(key==='organizations'&&flat?.organization)return flat.organization
 if(key==='schedules'&&flat?.hours)return flat.hours
 if(key==='prestations'&&Array.isArray(v))return v.map(item=>item.label||item.code).join(' · ')
 if(key==='delivery_mode')return ({in_person:'In presenza',unknown:'Non indicata',online:'Online'})[v]||v
 return typeof v==='string'?v:JSON.stringify(v)
}

function basis(choices,path,from,value){
 choices[path]={mode:'source',from}
 if(path==='places')for(const place of value){
  const fields={location_revision:place.location_revision,...place.specific}
  for(const [key,field] of Object.entries(fields))basis(choices,'places.'+place.binding_id+'.'+key,from,field)
 }
 if(path==='schedules'||path.endsWith('.schedules'))value.forEach((schedule,i)=>{
  const prefix=path+'.'+(i+1)
  choices[prefix]={mode:'source',from}
  for(const day of schedule.days||[])(day.intervals||[]).forEach((_,n)=>{
   choices[prefix+'.day.'+day.weekday+'.interval.'+(n+1)]={mode:'source',from}
  })
 })
}

function unite(pair,body,done){
 const all=[...new Set(pair.flatMap(row=>Object.keys(row.body)))].filter(k=>k!=='extensions')
 const fields=all.map((key,i)=>{
  const options=pair.filter(row=>Object.hasOwn(row.body,key)).map(row=>[row.version,row.source+' · '+present(row,key)])
  if(!['name','original_language'].includes(key))options.push(['omit','Non includere'])
  return {name:'field'+i,label:captions[key]||key,options:[['','Scegli una fonte'],...options]}
 })
 dialog('Unisci le offerte',[...fields,reason],'Conferma unione',data=>{
  const service=Object.create(null),choices=Object.create(null)
  for(const [i,key] of all.entries()){
   const pin=data['field'+i]
   if(pin==='omit')continue
   const row=pair.find(r=>r.version===pin)
   if(!row||!Object.hasOwn(row.body,key))throw 422
   service[key]=row.body[key]
   basis(choices,key,pin,service[key])
  }
  return post('resolve',{...body,decision:'same',items:pair.map(r=>r.item_id),body:service,choices,reason:data.reason})
 },done,'Scegli la fonte di ciascun campo. Le due schede restano intatte. Puoi annullare il confronto prima dell’adozione.')
}

export async function decisions(state,data,body,done){
 const fragments=[]
 const known=data.cases.length?await members(state,body.adoption_id):new Map()
 for(const issue of data.cases){
  const a=known.get(issue.left_version),b=known.get(issue.right_version)
  const row=group(kinds[issue.kind]||'Confronto')
  row.append(el('p',a?title(a):short(issue.left_item)),el('p',b?title(b):short(issue.right_item||issue.listing_id)))
  if(issue.decision_id)row.append(el('p','Decisione registrata','success'))
  else if(data.current&&['duplicate','identity'].includes(issue.kind)){
   const items=issue.right_item?[issue.left_item,issue.right_item]:[issue.left_item]
   const distinct=()=>confirmAction('Tieni separate le offerte','Conferma distinzione','resolve',
    {...body,decision:'distinct',items,target:issue.kind==='identity'?issue.listing_id:null},done,
    'La decisione riguarda solo queste versioni in questo catalogo.')
   row.append(actions(button('Tieni separate',distinct),
    a&&b&&button('Unisci',()=>unite([a,b],body,done),'primary')))
  }else if(data.current)row.append(el('p','Questa modifica richiede il riesame dell’intero gruppo.'))
  fragments.push(row)
 }
 return fragments
}
