/** Separate private adoption, review, activation and the restoration of prior content. */
import {$,get,post,el,group,actions,button,link,record,stamp,short,guard,flash,dialog,
 address,params,reason,confirmAction,cid} from './desk-client.mjs'

import {decisions,selection} from './reconciliation.mjs'

const list=$('#groups'),panel=$('#review')
const statuses={added:'Aggiunta',removed:'Rimossa',changed:'Modificata',unchanged:'Invariata'}
let state,generation=0

function renderCards(rows,working=false){
 const block=group((working?'Selezione privata':'Anteprima')+' · '+(rows.length===1?'1 erogazione':rows.length+' erogazioni'))
 if(!rows.length)block.append(el('p','Nessuna erogazione nella selezione.'))
 for(const r of rows){
  const card=el('details')
  card.append(el('summary',r.name+(r.address?' · '+r.address:'')))
  for(const field of ['organization','description','place','hours','access','contacts','source']){
   if(r[field])card.append(el('p',r[field]))
  }
  card.append(el('small','Versione '+short(r.version)))
  if(working)card.append(actions(button('Ritira servizio',()=>confirmAction('Ritira servizio','Ritira subito',
   'withdraw',{listing_id:r.service_id,version:r.version},async()=>{await refresh();flash('Ritiro registrato.',true)},
   'Il ritiro riguarda tutte le erogazioni di questo servizio e ha effetto immediato.'))))
  block.append(card)
 }
 return block
}

function policy(){
 const settings=state.policy
 dialog('Segnalazioni dei visitatori',[
  {type:'checkbox',name:'enabled',label:'Apri le segnalazioni per il catalogo',value:settings.enabled},
  {type:'checkbox',name:'new_service',label:'Nuovi servizi',value:settings.new_service},
  {type:'checkbox',name:'general',label:'Segnalazioni generiche',value:settings.general},reason
 ],'Salva impostazioni',values=>post('policy',{...values,revision:settings.revision}),()=>refresh(),
 'Le correzioni sono disponibili quando gli invii sono aperti. Allegati e IA pubblica restano disattivati.')
}

function freeze(restore=null){
 const {active_release,revision}=state.catalogue
 const body={request_id:crypto.randomUUID(),revision,previous:active_release,restore}
 confirmAction(restore?'Ripristina una pubblicazione precedente':'Prepara pubblicazione','Crea versione da verificare',
  'candidate',body,result=>refresh({release:result.release_id}),restore?
  'Sarà creata una nuova versione da approvare. Le restrizioni correnti rimangono valide.':
  'La versione resterà privata fino alla revisione e all’attivazione.')
}

async function current(){
 const token=++generation
 const info=state.catalogue
 const work=await get('snapshot')
 if(token!==generation)return
 panel.replaceChildren(el('h2',info.title),el('p','Revisione di lavoro '+info.revision+' · '+
  (info.active_release?'Versione pubblica '+short(info.active_release):'Non ancora pubblicato')))
 panel.append(actions(link('Apri coda',address('coda')),button('Impostazioni segnalazioni',policy),
  info.active_release&&link('Consulta pubblicazione →','/community/cataloghi/'+cid)))
 const adopted=group('Preparazioni')
 if(!state.sheets.length)adopted.append(el('p','Nessuna preparazione disponibile.'))
 for(const sheet of state.sheets){
  const adoptions=info.adoptions.filter(a=>a.preparation_id===sheet.id)
  const pending=adoptions.find(a=>a.status==='pending'),active=adoptions.find(a=>a.status==='applied')
  const box=el('div','','delta')
  box.append(el('strong',sheet.title),el('p','Revisione '+sheet.revision+
    (active&&!active.detached?' · '+(active.selected===1?'1 adottata':active.selected+' adottate'):' · Non adottata')))
  const buttons=actions()
  if(sheet.intake)buttons.append(button('Salva versione Segnalazioni',()=>{
   confirmAction('Salva versione Segnalazioni','Salva versione','intake-freeze',
    {revision:sheet.revision,request_id:crypto.randomUUID()},async()=>{await refresh();flash('Versione privata salvata.',true)},
    'Le proposte non accolte non possono essere pubblicate.')
  }))
  else buttons.append(link('Apri foglio',address('preparazioni/'+sheet.id+'/foglio')))
  if(pending)buttons.append(button('Esamina confronto',()=>comparison(pending.adoption_id),'primary'))
  else{
   if(sheet.version&&(!sheet.intake||sheet.version!==active?.version_id))buttons.append(button('Aggiungi pronte',()=>stage(sheet),'primary'))
   if(!sheet.intake&&active&&!active.detached)buttons.append(button('Scollega',()=>stage(sheet,active.version_id)))
  }
  box.append(buttons)
  adopted.append(box)
 }
 panel.append(adopted,renderCards(work.rows,true),actions(button('Prepara pubblicazione',()=>freeze(),'primary'),
  button('Cronologia delle decisioni',()=>trail())))
}

function stage(sheet,detach=null){
 const request_id=crypto.randomUUID()
 const body={request_id,preparation_id:sheet.id,version:detach||sheet.version,
  revision:state.catalogue.revision,detach:Boolean(detach)}
 if(!sheet.intake&&!detach)return selection(state,sheet,body,stage=>refresh({adoption:stage.adoption_id}))
 dialog(detach?'Scollega preparazione':'Aggiungi pronte',[],'Confronta',()=>post('stage',body),
  stage=>refresh({adoption:stage.adoption_id}),sheet.title+' · Versione '+short(body.version)+
  (detach?'. Controlla i servizi che perderanno supporto.':'. Confronta le schede pronte con il catalogo. Il resto rimane nel foglio.'))
}

async function comparison(id){
 const token=++generation
 const data=await get('adoptions/'+id)
 for(let offset=100;data.cases.length===offset||data.changes.length===offset;offset+=100){
  const more=await get('adoptions/'+id+'?offset='+offset)
  if(more.token!==data.token)throw 409
  data.cases.push(...more.cases)
  data.changes.push(...more.changes)
 }
 if(token!==generation)return
 const body={adoption_id:id,token:data.token}
 const cases=await decisions(state,data,body,()=>comparison(id))
 if(token!==generation)return
 panel.replaceChildren(el('h2','Confronto con il catalogo'),
  el('p',(data.selected===1?'1 selezionata':data.selected+' selezionate')+' · '+(data.pending===1?'1 decisione in sospeso':data.pending+' decisioni in sospeso')))
 if(!data.current)panel.append(el('p','Confronto superato. Annullalo e confronta di nuovo.','delta focus'))
 for(const change of data.changes)panel.append(el('p',
  (statuses[change.status]||change.status)+' · '+short(change.item_id)+' · '+short(change.previous)+' → '+short(change.item_version),'delta'))
 panel.append(...cases)
 const cancel=button('Annulla confronto',()=>confirmAction('Annulla confronto','Annulla confronto','cancel',body,()=>refresh()))
 const apply=button('Adotta nel catalogo',()=>confirmAction('Adotta nel catalogo','Conferma adozione','apply',body,
  async()=>{await refresh();flash('Selezione privata aggiornata.',true)},
  'La pubblicazione attuale non cambia.'),'primary')
 panel.append(actions(cancel,data.current&&!data.pending&&apply))
}

async function preview(release){
 const token=++generation
 const id=release.release_id,previous=release.previous
 const changes=[]
 for(;;){
  const search=new URLSearchParams({offset:changes.length})
  if(previous)search.set('previous',previous)
  const page=await get('releases/'+id+'?'+search)
  changes.push(...page)
  if(page.length<100)break
 }
 const mode=release.activation?'history':'preview'
 const view=await get('snapshot?mode='+mode+'&release='+id)
 if(token!==generation)return
 panel.replaceChildren(el('h2','Versione '+short(id)),el('p',stamp(release.created_at)+' · '+release.reason),
  el('p','Precedente · '+short(previous)),renderCards(view.rows))
 const delta=group('Confronto con la versione precedente')
 for(const item of changes)delta.append(el('p',(statuses[item.status]||item.status)+' · '+
  short(item.listing_id)+' · '+short(item.before)+' → '+short(item.after),'delta'))
 panel.append(delta)
 const approval=release.approval
 if(approval)panel.append(el('p',(approval.approved?'Approvata':'Respinta')+' · '+approval.reason,'delta focus'))
 if(release.activation){
  if(id!==state.catalogue.active_release)panel.append(actions(button('Ripristina questa versione',()=>freeze(id))))
  return
 }
 const body={release_id:id,prior_approval:approval?.approval_id||null}
 const done=()=>refresh({release:id})
 const review=approved=>confirmAction('Revisione della versione',approved?'Approva':'Respingi',
  'review',{...body,approved},done,'Controlla le differenze e il contenuto della versione prima di decidere.')
 const activate=()=>confirmAction('Pubblica la versione','Conferma pubblicazione','activate',
  {release_id:id,approval_id:approval.approval_id,previous},async()=>{await refresh();flash('Versione pubblicata.',true)},
  'Questa versione sarà visibile su Map e Community.')
 panel.append(actions(button('Respingi versione',()=>review(false)),button('Approva versione',()=>review(true)),
  approval?.approved&&button('Pubblica versione',activate,'primary')))
}

async function trail(){
 const token=++generation
 const history=await get('history')
 if(token!==generation)return
 panel.replaceChildren(el('h2','Cronologia delle decisioni'))
 for(const event of history){
  panel.append(el('p',stamp(event.created_at)+' · '+event.action+' · '+event.reason,'delta'))
  if(event.action==='withdraw'&&event.details.withdrawal_id){
   panel.append(actions(button('Riammetti servizio',()=>confirmAction('Riammetti servizio','Riammetti',
    'reinstate',{withdrawal_id:event.details.withdrawal_id},()=>refresh(),'Il supporto della scheda sarà ricontrollato.'))))
  }
 }
}

async function refresh(focus={}){
 const token=++generation
 const info=await get('overview')
 if(token!==generation)return
 state=info
 list.replaceChildren(record('Selezione di lavoro','Revisione '+state.catalogue.revision,current))
 for(const item of state.catalogue.adoptions.filter(a=>a.status==='pending')){
  list.append(record('Confronto in corso',item.pending+' in sospeso',()=>comparison(item.adoption_id)))
 }
 list.append(el('h3','Versioni'))
 for(const release of state.releases){
  const label=release.release_id===state.catalogue.active_release?'Pubblicata':
   release.activation?'Precedente':release.approval?.approved?'Approvata':release.approval?'Respinta':'Da verificare'
  list.append(record(label+' · '+(release.listings===1?'1 servizio':release.listings+' servizi'),stamp(release.created_at)+' · '+short(release.release_id),()=>preview(release)))
 }
 if(focus.adoption)return comparison(focus.adoption)
 const selected=state.releases.find(r=>r.release_id===focus.release)
 if(selected)return preview(selected)
 await current()
}
export async function start(){
 await refresh({adoption:params.get('adoption'),release:params.get('release')})
}
