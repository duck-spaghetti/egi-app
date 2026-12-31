/** Attach versioned operations to the retained Community library and dialogs. */
import {bindHistory,bindSources} from './worksheet-tools.mjs'
import {chooseOriginal,connectOriginals} from './document-table.mjs'
import {reviewedGrid} from './reviewed-grid.mjs'
import {editService} from './document-form.mjs'
const kinds={organization:'Ente',location:'Luogo',record:'Solo fonte',service:'Servizio'}
const states={partial:'Da completare',ready:'Pronta',held:'In attesa',suspended:'Sospesa'}
const events={create:'Creazione',freeze:'Versione salvata',save:'Modifica',trash:'Spostamento nel cestino',restore:'Ripristino',link:'Fonte collegata',recover:'Recupero'}
const field=(key,label,value,esc)=>`<label>${label}<input name="${key}" value="${esc(value)}" maxlength="200" required></label>`

/** Keep only a worksheet identifier between visits. Recheck access on every opening. */
export function renderPrivateSheet(options){
 const menuActions=document.querySelector('#worksheet-menu-actions')
 if(menuActions){menuActions.hidden=true;menuActions.replaceChildren()}
 const {p,api,sheet,main,dialog,modal,toast,refresh,esc,link,library,sheetMode,params,stats}=options
 const selected=params.get('version')
 const current=sheet(p)
 const saved=selected?p.history.find(event=>event.version===selected):null
 const goBack=link('‹ Preparazioni',library,'plain')
 const history=`<details class="box"><summary>Cronologia · ${p.history.length}</summary>${p.history.map(event=>
  `<p>${event.revision} · ${esc(events[event.action]||event.action)} · ${esc(new Date(event.at).toLocaleString('it'))}
  ${event.version?link('Consulta versione',current+'?version='+encodeURIComponent(event.version),'plain'):''}
  ${event.version&&sheetMode==='1'?`<button class="plain" data-compare="${esc(event.version)}">Confronta</button>`:''}</p>`).join('')}</details>`
 if(sheetMode!=='1'){
  main.innerHTML=`<section class="page">${goBack}<div class="row between"><h1>${esc(p.displayName)}</h1>
   ${link('Apri foglio →',current,'btn primary')}</div><article class="box">${stats(p)}</article>${history}</section>`
  return
 }
 localStorage.setItem('lastSheet',p.id)
 if(!selected&&!params.has('riepilogo')&&p.rows.length&&p.rows.every(row=>row.kind==='service'&&row.body.extensions?.document)){
  return reviewedGrid(options)
 }
 const newItems=`<div class="row wrap"><button type="button" class="primary" data-add="organization">＋ Aggiungi ente</button>
 <button type="button" data-add="record">Aggiungi riga di lavoro</button></div>`
 main.innerHTML=`<section class="page private-sheet">
  <div class="row between wrap">${goBack}<div class="row wrap"><span class="badge">Privata · Revisione ${saved?.revision??p.rev}</span>
   ${selected?link('Torna alla copia di lavoro',current,'btn primary'):'<button type="button" id="freeze" class="primary">Salva versione</button>'}</div></div>
  <h1>${esc(p.displayName)}</h1>
  <p class="intro">${selected?'Versione salvata in sola lettura.':p.version?'Le modifiche alla copia di lavoro non cambiano la versione salvata.':'Preparazione salvata. Le modifiche restano private fino alla pubblicazione.'}</p>
  ${selected?'':`<article class="box stack"><div class="row between wrap"><h2>Originale</h2>
   <div class="row wrap">${document.body.dataset.archive&&!p.rows.length?
    '<button type="button" class="primary" id="upload-source">Carica CSV o JSON</button>':''}
    <button type="button" id="link-source">Collega originale</button>
    <button type="button" id="sources">Consulta fonti</button></div></div>
   <div id="mapping-sources" aria-live="polite"><p>Controllo degli originali collegati…</p></div><div id="source-list"></div></article>`}
  <article class="box">${stats(p)}
   ${params.has('riepilogo')&&!selected?link('Torna al foglio →',current,'btn primary'):''}</article>
  <article class="box stack"><div class="row between wrap"><h2>Schede EGI</h2>${p.rows.length&&!selected?newItems:''}</div>
  ${p.rows.length?`<div class="sheet-records">${p.rows.map((row,index)=>`<div class="row between">
    <strong class="grow">${esc(row.name||row.key)}</strong><span>${esc(kinds[row.kind])}</span>
    <span class="badge">${esc(states[row.status])}</span>
    ${selected?'':`<button type="button" class="plain" data-history="${index}">Cronologia scheda</button>`}
    <button type="button" data-open="${index}" aria-label="Apri scheda ${esc(row.name||row.key)}">Consulta →</button></div>`).join('')}</div>`:
    `<div class="empty stack"><h3>Il foglio è vuoto</h3>${selected?'':`<p>Puoi aggiungere un ente o conservare una riga di lavoro senza pubblicarla.</p>${newItems}`}</div>`}
  </article>
  ${history}
 </section>`
 bindHistory(options)
 if(!selected){
  const upload=main.querySelector('#upload-source')
  if(upload)upload.onclick=()=>chooseOriginal(options)
  bindSources(options)
  connectOriginals(options)
 }
 const freeze=main.querySelector('#freeze')
 if(freeze){
  const request_id=crypto.randomUUID()
  freeze.onclick=async()=>{
   freeze.disabled=true
   try{
    await api('/freeze',{request_id,id:p.id,rev:p.rev})
    await refresh()
    toast('Versione privata salvata')
   }catch(error){freeze.disabled=false;toast(error.message)}
  }
 }
 for(const button of main.querySelectorAll('[data-add]'))button.onclick=()=>editor(button.dataset.add)
 for(const button of main.querySelectorAll('[data-open]'))button.onclick=()=>{
  const row=p.rows[Number(button.dataset.open)]
  if(!selected&&['organization','record'].includes(row.kind))return editor(row.kind,row)
  if(!selected&&row.kind==='service'&&row.body.extensions?.document)return editService(options,row)
  modal(kinds[row.kind],`<h3>${esc(row.name)}</h3><pre class="literal">${esc(JSON.stringify(row.body,null,2))}</pre>`)
 }
 /** Submit the exact previous item version and preserve every unedited property. */
 function editor(kind,row){
  const body=row?.body||{}
  const organization=kind==='organization'
  const title=organization?'Nome dell’ente':'Nome della riga'
  const key=row?.key||crypto.randomUUID()
  const request_id=crypto.randomUUID()
  modal(row?'Modifica scheda':organization?'Aggiungi ente':'Aggiungi riga di lavoro',`<form id="private-entry" class="stack">
    ${field('name',title,body.name||'',esc)}
    <label>Descrizione<textarea name="description" rows="4" maxlength="3000">${esc(body.description||'')}</textarea></label>
    ${organization?`<label>Stato<select name="status">${Object.entries(states).map(([id,label])=>
       `<option value="${id}" ${id===row?.status?'selected':''}>${label}</option>`).join('')}</select></label>`:''}
    <div class="row actions"><button type="button" class="plain" data-action="close">Annulla</button>
    <button class="primary" type="submit">Salva scheda</button></div>
  </form>`)
  const form=dialog.querySelector('form')
  form.elements.name.focus()
  let dirty=false
  const guard=event=>{if(dirty){event.preventDefault();event.returnValue=''}}
  window.addEventListener('beforeunload',guard)
  form.oninput=()=>{dirty=true}
  dialog.addEventListener('close',()=>window.removeEventListener('beforeunload',guard),{once:true})
  form.onsubmit=async event=>{
   event.preventDefault()
   const fields=new FormData(form)
   const next={...body,name:fields.get('name').trim()}
   const description=fields.get('description').trim()
   if(description)next.description=description
   else delete next.description
   if(organization)next.original_language??='it'
   const change={key,kind,body:next,state:fields.get('status')||'partial',expected:row?.version||null}
   const submit=form.querySelector('[type=submit]')
   submit.disabled=true
   try{
    await api('/save',{request_id,id:p.id,rows:[change],reason:row?'Correzione scheda':'Nuova scheda'})
    dirty=false
    dialog.close()
    await refresh()
    toast('Scheda salvata')
   }catch(error){
    if(dialog.open)dialog.querySelector('.error').textContent=error.message
    else toast(error.message)
   }finally{submit.disabled=false}
  }
 }
}
