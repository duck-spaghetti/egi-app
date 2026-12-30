/** Browse all current assignments and review a single pinned report at a time. */
import {$,get,post,el,group,actions,button,link,record,stamp,short,guard,flash,dialog,
 address,params,reason,confirmAction} from './desk-client.mjs'

const kinds={new_service:'Nuovo servizio',general:'Segnalazione generica',listing:'Correzione',
 comparison:'Confronto',preparation:'Preparazione',source:'Cambio di fonte'}
const status={open:'Da valutare',deferred:'Rinviata',dismissed:'Archiviata',accepted:'Accolta',resolved:'Risolta'}
const labels={defer:'Rinvia',resume:'Riprendi',dismiss:'Archivia',reopen:'Riapri',accept:'Accogli',resolve:'Risolvi'}
const panel=$('#review'),list=$('#groups'),scope=$('#scope'),search=$('#query')
const nameField={name:'name',label:'Nome del servizio',limit:180}
let summaries=[],filter='open',generation=0,selection=0

function render(){
 const query=search.value.toLocaleLowerCase('it').trim()
 const visible=summaries.filter(row=>{
  if(filter==='open'&&!row.open||filter==='deferred'&&!row.deferred||filter==='closed'&&(row.open||row.deferred))return false
  return ((kinds[row.kind]||row.kind)+' '+stamp(row.created_at)).toLocaleLowerCase('it').includes(query)
 })
 $('#total').textContent=visible.length===1?'1 segnalazione':visible.length+' segnalazioni'
 list.replaceChildren()
 for(const row of visible){
  const count=row.open===1?'1 aperta':row.open?row.open+' aperte':row.deferred?'Rinviata':'Archiviata'
  const card=record(kinds[row.kind]||row.kind,stamp(row.created_at)+' · '+count,()=>inspect(row.report_id))
  if(params.get('report')===row.report_id)card.setAttribute('aria-current','true')
  list.append(card)
 }
 if(!visible.length)list.append(el('p','Nessuna segnalazione con questi filtri.','muted'))
 for(const button of document.querySelectorAll('[data-filter]'))button.setAttribute('aria-pressed',String(filter===button.dataset.filter))
}

async function refresh(report){
 const sequence=++generation
 selection++
 panel.replaceChildren(el('p','Scegli una segnalazione per valutarla.','muted'))
 list.replaceChildren()
 const rows=[],value=scope.value
 const query=new URLSearchParams(['general','all'].includes(value)?{scope:value}:{scope:'territory',territory:value})
 for(;;){
  query.set('offset',String(rows.length))
  const batch=await get('inbox?'+query)
  if(sequence!==generation)return
  rows.push(...batch)
  if(batch.length<100)break
 }
 summaries=rows
 render()
 if(report)await inspect(report)
}

async function inspect(id){
 const selected=++selection
 const path='inbox/'+id
 panel.replaceChildren(el('p','Caricamento…','muted'))
 const data=await get(path)
 if(selected!==selection)return
 params.set('report',id)
 history.replaceState(null,'','?'+params)
 render()
 const common={report_id:id,revision:data.revision}
 const done=async()=>{await refresh(id);flash('Decisione registrata.',true)}
 const title=kinds[data.kind]||data.kind
 const header=el('div')
 header.append(el('small',stamp(data.created_at)+' · Revisione '+data.revision),el('h2',title))
 const assigned=data.routes?.filter(row=>!row.retired_at).map(row=>row.territory_id?short(row.territory_id):'Generale')
 header.append(el('p','Assegnazione · '+(assigned?.join(', ')||'—'),'muted'))
 if(data.listing_version)header.append(el('p','Versione indicata · '+short(data.listing_version)+
   (data.binding_id?' · Sede '+short(data.binding_id):'')))
 if(data.listing_changed)header.append(el('p','La scheda è cambiata. Verifica la versione indicata prima di intervenire.','delta focus'))
 panel.replaceChildren(header)
 const related=actions()
 if(data.visitor_parent)related.append(button('Apri segnalazione originale',()=>inspect(data.visitor_parent)))
 if(data.visitor_child)related.append(button('Apri segnalazione collegata',()=>inspect(data.visitor_child)))
 related.append(button('Localizza la sede',()=>dialog('Localizza la sede',[
  {name:'lat',type:'number',label:'Latitudine',value:data.latitude},
  {name:'lon',type:'number',label:'Longitudine',value:data.longitude},reason
 ],'Riassegna',values=>post('relocate',{...common,...values,lat:Number(values.lat),lon:Number(values.lon)}),done,
 'Le aree verranno ricalcolate a partire dalle coordinate.')))
 const contact=el('p','','delta')
 contact.hidden=true
 related.append(button('Mostra recapito privato',async()=>{
  if(!contact.hidden){contact.hidden=true;contact.textContent='';return}
  const result=await get(path+'/contact')
  if(selected!==selection)return
  const lines=['name','phone','email'].map(key=>result.contact?.[key]).filter(Boolean)
  contact.textContent=lines.join(' · ')||'Recapito non disponibile.'
  contact.hidden=false
 }))
 panel.append(related,contact)
 for(const entry of data.entries){
  const section=group(entry.body.name||'Indicazione '+entry.ordinal)
  section.append(el('small',status[entry.state]||entry.state))
  const input=entry.body.visitor_input||{}
  for(const text of [entry.body.address,entry.body.access,entry.body.description,input.text,...(input.urls||[])]){
   if(text)section.append(el('p',text,'delta'))
  }
  const args={...common,entry_id:entry.entry_id}
  const controls=actions()
  function decision(action,version){
   controls.append(button(labels[action],()=>confirmAction(labels[action]+' segnalazione',labels[action],
    'decision',{...args,decision:action,version},done,action==='accept'?'La scheda resta privata fino all’adozione e alla pubblicazione.':''),
    action==='accept'?'primary':''))
  }
  const prepared=data.history.some(change=>change.action==='prepare')
  if(prepared){
   try{
    const item=await get(path+'/item')
    if(selected!==selection)return
    controls.append(link('Apri preparazione →',address('preparazioni/'+item.preparation_id+'/foglio')))
    if(entry.state==='open'&&item.state==='ready'){
     section.append(el('p','Scheda verificata · '+item.body.name+' · '+short(item.version),'delta focus'))
     decision('accept',item.version)
    }
   }catch(error){
    if(error!==403&&error!==404)throw error
    section.append(el('p','Preparazione privata non accessibile. Controlla i permessi o il cestino.','delta'))
   }
  }
  if(entry.state==='open'){
   if(data.kind==='new_service'){
    const pastAcceptance=data.history.some(change=>change.action==='accept')
    if(!prepared&&!pastAcceptance){
     controls.append(button('Crea preparazione',()=>{
      const request_id=crypto.randomUUID()
      dialog('Crea preparazione',[reason],'Crea foglio privato',
       values=>post('prepare',{...args,...values,request_id}),done,
       'Puoi riprendere la verifica in un foglio indipendente. L’originale resta in Segnalazioni.')
     }))
    }
    if(data.requires_preparation){
     section.append(el('p',pastAcceptance?
      'La proposta era già stata accolta in Segnalazioni. Per correggerla serve chi l’ha presentata.':
      'Crea un foglio privato per verificare la proposta e conservare l’originale.','delta'))
    }else controls.append(button('Verifica e correggi',async()=>{
     const item=await get(path+'/item')
     if(selected===selection)correct(item,args,done)
    },'primary'))
    if(!prepared&&!data.requires_preparation&&data.history.some(change=>change.action==='correction')){
     const item=await get(path+'/item')
     if(selected!==selection)return
     if(item.state==='ready'){
      section.append(el('p','Scheda verificata · '+item.body.name+' · '+short(item.version),'delta focus'))
      decision('accept',item.version)
     }
    }
   }
   if(data.kind==='general'&&!data.visitor_child)controls.append(button('Trasforma in proposta',()=>{
    const request_id=crypto.randomUUID()
    dialog('Trasforma in proposta',[nameField,reason],'Crea proposta collegata',
     values=>post('route',{...common,request_id,...values}),result=>refresh(result.report_id),
     'La proposta resta collegata alla segnalazione e alla sua ricevuta.')
   },'primary'))
   if(!['new_service','comparison'].includes(data.kind))decision('resolve')
   decision('defer')
   decision('dismiss')
  }else if(entry.state==='deferred')decision('resume')
  else{
   decision('reopen')
   if(!prepared&&entry.state==='accepted')controls.append(link('Apri Segnalazioni →',address('cataloghi',{intake:'1'})))
  }
  section.append(controls)
  panel.append(section)
 }
 if(data.history.length){
  const trail=group('Cronologia')
  for(const row of data.history.slice().reverse())trail.append(el('p',
   (labels[row.action]||({relocate:'Riassegnazione',correction:'Correzione',prepare:'Preparazione creata'})[row.action]||row.action)+' · '+row.reason,'delta'))
  panel.append(trail)
 }
 panel.scrollTop=0
}

function correct(item,args,done){
 const request_id=crypto.randomUUID()
 const web=item.body.contacts?.find(c=>c.channel==='web'&&c.is_public)
 dialog('Verifica e correggi',[
  {...nameField,value:item.body.name},
  {name:'description',label:'Descrizione del servizio',type:'textarea',optional:true,value:item.body.description},
  {name:'web',label:'Indirizzo web pubblico',type:'url',pattern:'https?://.+',value:web?.value},
  reason
 ],'Salva correzione',data=>{
  const body={name:data.name,original_language:'it',delivery_mode:'online',
   contacts:[{channel:'web',value:data.web,is_public:true}]}
  if(data.description.trim())body.description=data.description.trim()
  return post('correct',{...args,request_id,expected:item.version,reason:data.reason,body})
 },done,'Scheda per un servizio in italiano erogato online. Verifica il recapito pubblico. I dati del visitatore restano privati.')
}

export async function start(){
 const add=$('#new-proposal')
 add.hidden=false
 add.onclick=()=>{
  const request_id=crypto.randomUUID()
  dialog('Proponi un servizio',[nameField],'Invia alla coda',data=>post('manual',{...data,request_id}),
   async result=>{filter='open';scope.value='all';search.value='';await refresh(result.report_id)},
   'La proposta entra nella preparazione privata Segnalazioni del catalogo scelto.')
 }
 const info=await get('overview')
 for(const t of info.catalogue.territories)scope.add(new Option(t.name||short(t.territory_id),t.territory_id))
 scope.onchange=guard(()=>refresh())
 search.oninput=render
 for(const button of document.querySelectorAll('[data-filter]'))button.onclick=()=>{
  filter=button.dataset.filter
  render()
 }
 await refresh(params.get('report'))
}
