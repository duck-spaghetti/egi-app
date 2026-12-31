/** Render the source grid, editable column rules and transient import preview. */
const addressParts=['street','number','postal_code','city']
const slots=field=>field==='address'?[field,...addressParts]:[field]
const eye='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>'

function sourceTag(column,format,esc){
 return `<span class="mapping-source-tag">${esc(column)}<small>${esc(format)}</small></span>`
}

export function sourceTable(table,esc){
 function cell(value){
  const text=String(value??'')
  if(text.length<=86&&!text.includes('\n'))return esc(text)
  return `<details><summary>${esc(text.slice(0,86).split('\n')[0])}…</summary><div>${esc(text)}</div></details>`
 }
 const format=table.format==='json'?'JSON':'CSV'
 return `<div class="row between wrap"><h3>Estratto originale · ${format}</h3><span class="muted">Valori del file · espandi le celle lunghe</span></div>
  <div class="source-preview" tabindex="0" role="region" aria-label="Estratto del ${format} scorrevole"><table>
   <thead><tr>${table.columns.map(c=>`<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
   <tbody>${table.sample.slice(0,4).map(row=>`<tr>${table.columns.map(c=>`<td>${cell(row[c])}</td>`).join('')}</tr>`).join('')}</tbody>
  </table></div>`
}

function inspectColumn(root,column,format,esc,fetchPage,trigger){
 const popup=document.createElement('dialog')
 popup.className='column-inspector'
 popup.setAttribute('aria-label','Valori originali di '+column)
 popup.innerHTML=`<header class="row between"><h3>${sourceTag(column,format,esc)}</h3>
  <button type="button" class="plain" aria-label="Chiudi valori della colonna">×</button></header>
  <p role="status">Caricamento…</p><div tabindex="0" role="region" aria-label="Valori originali" class="column-values">
  <ol></ol><button type="button" hidden>Carica altri valori</button></div>`
 root.append(popup)
 const [close,more]=popup.querySelectorAll('button')
 const status=popup.querySelector('[role=status]')
 const list=popup.querySelector('ol')
 let offset=0
 close.onclick=()=>popup.close()
 popup.addEventListener('close',()=>{popup.remove();if(trigger.isConnected)trigger.focus()},{once:true})
 async function load(){
  more.disabled=true
  try{
   const page=await fetchPage(column,offset)
   if(!popup.open)return
   list.insertAdjacentHTML('beforeend',page.rows.map(row=>`<li><small>Riga ${row.number}</small>
    ${row.value===null||row.value===''?'<em>Cella vuota</em>':`<span>${esc(row.value)}</span>`}</li>`).join(''))
   status.textContent=`Valori originali · ${list.children.length} di ${page.total} righe`
   offset=page.next_offset
   more.hidden=offset===null
  }catch(error){
   status.textContent=error.message
   more.hidden=false
  }finally{more.disabled=false}
 }
 more.onclick=load
 popup.showModal()
 void load()
}

export function associationEditor(root,table,fields,rules,esc,{readOnly,suggestions,changed,fetchColumn}){
 let selected
 const sources=root.querySelector('[data-source-columns]')
 const targets=root.querySelector('[data-egi-fields]')
 const acceptAll=root.querySelector('[data-accept-suggestions]')
 const format=table.format==='json'?'JSON':'CSV'

 function label(mode,index){
  return mode==='append'?'Aggiungi':(mode==='address'?'Ricava indirizzo':'Copia')+(index?' · Se le fonti precedenti sono vuote':'')
 }

 function linksFor(field,data){
  return slots(field).flatMap(slot=>(data[slot]||[]).map((link,index)=>({...link,slot,index})))
 }

 function hasRules(field){
  return slots(field).some(slot=>rules[slot]?.length)
 }

 function pending(field){
  return !hasRules(field)?linksFor(field,suggestions):[]
 }

 function accept(field){
  for(const slot of slots(field)){
   if(suggestions[slot])rules[slot]=structuredClone(suggestions[slot])
  }
 }

 function render(){
  sources.innerHTML=table.columns.map((column,index)=>{
   const count=Object.keys(fields).filter(field=>linksFor(field,rules).some(link=>link.column===column)).length
   return `<div class="mapping-source-row"><button type="button" class="mapping-source" data-source="${index}" aria-pressed="${selected===column}">
    ${sourceTag(column,format,esc)}<small>${count===1?'1 campo':count+' campi'}</small></button>
    <button type="button" class="plain" data-inspect="${index}" aria-label="Vedi valori di ${esc(column)}">${eye}</button></div>`
  }).join('')
  if(acceptAll)acceptAll.disabled=!Object.keys(fields).some(field=>pending(field).length)
  targets.innerHTML=Object.entries(fields).map(([field,name])=>{
   const links=linksFor(field,rules)
   const locked=readOnly
   const suggested=locked?[]:pending(field)
   const active=selected!==undefined&&links.some(link=>link.column===selected)
   const add=selected!==undefined&&!active&&(rules[field]?.length||0)<4
   return `<section class="mapping-target ${active?'mapping-linked':''}" data-target="${field}">
    <div class="row between"><h4>${esc(name)}</h4>${locked?'':`<button type="button" data-edit="add" ${add?'':'disabled'}
      aria-label="Aggiungi fonte a ${esc(name)}">+ Fonte</button>`}</div>
    ${links.length?links.map(({column,mode,slot,index})=>`<div class="mapping-link">
     ${sourceTag(column,format,esc)}
     ${!locked&&['contacts','offer','hours','description','access'].includes(field)?`<select data-mode data-index="${index}" aria-label="Uso di ${esc(column)} in ${esc(name)}">
      <option value="copy"${mode==='copy'?' selected':''}>${label('copy',index)}</option>
      <option value="append"${mode==='append'?' selected':''}>Aggiungi</option></select>`:`<small>${label(mode,index)}</small>`}
     ${locked?'':`<button type="button" data-edit="up" data-slot="${slot}" data-index="${index}" ${index?'':'disabled'}
       aria-label="Aumenta priorità di ${esc(column)} su ${esc(name)}">↑</button>
      <button type="button" data-edit="remove" data-slot="${slot}" data-index="${index}"
       aria-label="Rimuovi ${esc(column)} da ${esc(name)}">×</button>`}
    </div>`).join(''):suggested.length?`<div class="mapping-suggestion row between wrap">
     <div class="row wrap"><small>Suggerito</small>${suggested.map(link=>sourceTag(link.column,format,esc)).join('')}</div>
     <button type="button" data-edit="accept" aria-label="Accetta suggerimento per ${esc(name)}">Accetta</button>
    </div>`:'<small>Nessuna fonte associata</small>'}
   </section>`
  }).join('')
 }

 sources.onclick=event=>{
  const inspect=event.target.closest('button[data-inspect]')
  if(inspect)return inspectColumn(root,table.columns[Number(inspect.dataset.inspect)],format,esc,fetchColumn,inspect)
  const button=event.target.closest('button[data-source]')
  if(!button)return
  const choice=table.columns[Number(button.dataset.source)]
  selected=choice===selected?undefined:choice
  render()
  sources.querySelector(`[data-source="${button.dataset.source}"]`).focus()
 }
 if(!readOnly){
  if(acceptAll)acceptAll.onclick=()=>{
   for(const field of Object.keys(fields))if(pending(field).length)accept(field)
   changed()
   render()
   sources.querySelector('button')?.focus()
  }
  targets.onchange=event=>{
   const select=event.target.closest('select[data-mode]')
   if(!select)return
   const field=select.closest('[data-target]').dataset.target
   rules[field][Number(select.dataset.index)].mode=select.value
   changed()
  }
  targets.onclick=event=>{
   const button=event.target.closest('button[data-edit]')
   if(!button)return
   const field=button.closest('[data-target]').dataset.target
   if(button.dataset.edit==='accept')accept(field)
   else{
    const slot=button.dataset.slot||field
    const links=(rules[slot]??=[])
    const index=Number(button.dataset.index)
    if(button.dataset.edit==='add')links.push({column:selected,mode:field==='address'?'address':field==='contacts'&&links.length?'append':'copy'})
    if(button.dataset.edit==='remove')links.splice(index,1)
    if(button.dataset.edit==='up')[links[index-1],links[index]]=[links[index],links[index-1]]
    if(!links.length)delete rules[slot]
   }
   changed()
   render()
   const target=targets.querySelector(`[data-target="${field}"]`)
   const next=target.querySelector('button:not(:disabled)')||sources.querySelector('[aria-pressed=true]')
   next?.focus()
  }
 }
 render()
}

export function mappingPreview(root,preview,fields,esc,format){
 const show=(index,focus=false)=>{
  const row=preview.rows[index]
  root.innerHTML=`<h3>${preview.amended===undefined?'Anteprima importazione':'Anteprima modifiche'}</h3>
   <p>${preview.amended===undefined?'':`${preview.amended} righe aggiornate · ${preview.preserved} con valori conservati · `}${preview.count} righe selezionate · ${preview.rows.length} nel campione</p>
   <div class="row wrap" aria-label="Righe campione">${preview.rows.map((item,i)=>`<button type="button" data-sample="${i}"
    aria-pressed="${i===index}">Riga ${item.number}${item.scope?' · '+esc(item.scope):''}</button>`).join('')}</div>
   <div class="mapping-results" tabindex="0" role="region" aria-label="Valori proposti e riscontri"><table>
    <thead><tr><th scope="col">Campo EGI</th><th scope="col">Valore proposto</th><th scope="col">Fonte e riscontro</th></tr></thead>
    <tbody>${Object.entries(fields).map(([key,label])=>{
     const candidates=(key==='address'&&!row.fields.address?addressParts:[key]).map(part=>row.fields[part]).filter(Boolean)
     const value=candidates.map(field=>field.value).filter(Boolean).join(' ')
     const review=candidates.some(field=>field.status==='review')
     const preserved=candidates.some(field=>field.status==='preserved')
     const sources=[...new Map(candidates.flatMap(field=>field.sources||(field.column?[field]:[])).map(field=>[field.column,field])).values()]
     return `<tr><th scope="row">${esc(label)}</th><td>${value?esc(value):candidates.length&&!review?'Non trovato':''}${review?
      '<div><strong>Da verificare</strong></div>':preserved?'<div>Valore conservato</div>':candidates.length?'':'Non associato'}</td>
     <td>${sources.length?sources.map(field=>`${sourceTag(field.column,format,esc)}${field.excerpt_limited?
      '<small class="excerpt-note">Riscontro · primi 300 caratteri</small>':''}<div>${esc(field.excerpt)}${field.excerpt_limited?'…':''}</div>`).join(''):'—'}</td></tr>`
    }).join('')}</tbody></table></div>`
  root.querySelectorAll('[data-sample]').forEach(button=>{
   button.onclick=()=>show(Number(button.dataset.sample),true)
  })
  if(focus)root.querySelector('[aria-pressed=true]').focus()
 }
 show(0)
}
