/** Review original evidence and apply only the offering changes the operator approved. */
import {guarded} from './document-table.mjs'

const key=(row,offer)=>`${row.item}:${offer.code}`
export function findInformation(options,visible,selected){
 const {api,dialog,esc,modal,p,refresh,toast}=options
 const picked=new Set((selected.length?selected:visible).map(row=>row.item_id))

 function selectRows(){
  modal('Individua informazioni',`<form class="stack">
   <label>Campo da elaborare<select name="field"><option value="prestations">Prestazioni</option></select></label>
   <fieldset class="information-scope"><legend>Schede da analizzare</legend>
    <div class="row between wrap"><div class="row wrap">
     <button type="button" data-select-sample>Seleziona tutte</button>
     <button type="button" data-clear-sample>Deseleziona tutte</button></div><small data-sample-count aria-live="polite"></small></div>
    <div class="information-sample">${visible.map(row=>`<label class="information-pick">
     <input type="checkbox" value="${esc(row.item_id)}" ${picked.has(row.item_id)?'checked':''}>
     <span>${esc(row.name)} <small>Riga ${row.row}</small></span></label>`).join('')}</div>
   </fieldset>
   <div class="row actions"><button data-action="close" type="button" class="plain">Annulla</button>
    <button type="submit" class="primary">Rivedi nell’Intervista</button></div>
  </form>`)
  const form=dialog.querySelector('form')
  const submit=form.querySelector('[type=submit]')
  const inputs=[...form.querySelectorAll('input[type=checkbox]')]
  function update(){
   form.querySelector('[data-sample-count]').textContent=`${picked.size} di ${visible.length} schede selezionate`
   for(const input of inputs)input.checked=picked.has(input.value)
   form.querySelector('[data-select-sample]').disabled=picked.size===visible.length
   form.querySelector('[data-clear-sample]').disabled=picked.size===0
   submit.disabled=picked.size===0
  }
  form.onchange=event=>{
   const input=event.target
   if(input.type!=='checkbox')return
   if(input.checked)picked.add(input.value)
   else picked.delete(input.value)
   update()
  }
  form.querySelector('[data-clear-sample]').onclick=()=>{picked.clear();update()}
  form.querySelector('[data-select-sample]').onclick=()=>{for(const row of visible)picked.add(row.item_id);update()}
  update()
  const run=guarded(options,async()=>{
   const slice=visible.filter(row=>picked.has(row.item_id))
   const body={id:p.id,field:form.elements.field.value,rows:slice.map(row=>({item:row.item_id,version:row.version}))}
   const data=await api('/tools/information/preview',body)
   if(form.isConnected&&dialog.open)review(data,body)
  })
  form.onsubmit=event=>{event.preventDefault();void run({currentTarget:submit})}
 }

 function review(data,body){
  const proposals=new Map()
  const rowNumbers=new Map(visible.map(row=>[row.item_id,row.row]))
  const items=data.rows.flatMap(row=>row.offers.map(offer=>({row,offer})))
  const decisions=new Map()
  const extensions=new Map()
  for(const entry of items.filter(item=>item.offer.status==='proposal')){
   const context=[...new Set(entry.offer.evidence.flatMap(evidence=>evidence.context))].sort().join(' · ')
   const group=entry.offer.code+'|'+context
   if(!proposals.has(group))proposals.set(group,{context,entries:[]})
   proposals.get(group).entries.push(entry)
  }
  const groups=[...proposals.values()].sort((a,b)=>b.entries.length-a.entries.length)
  let index=0
  const prepared=()=>items.filter(({row,offer})=>decisions.get(key(row,offer))==='accept'||extensions.has(key(row,offer)))
  const identity=row=>`${esc(row.name)} <small>Riga ${rowNumbers.get(row.item)}</small>`
  const proof=offer=>offer.evidence.map(source=>`<div class="information-proof"><small>${esc(source.field)}</small><blockquote>${esc(source.quote)}</blockquote></div>`).join('')
  const receipt=items.filter(item=>['present','excluded'].includes(item.offer.status))
  const known=receipt.length?`<details class="information-known"><summary>Prestazioni già presenti o escluse (${receipt.length})</summary>
   <ul>${receipt.map(({row,offer})=>`<li><strong>${identity(row)}</strong> · ${esc(offer.label)} ·
     ${offer.status==='excluded'?'Esclusa dalla scheda':offer.inherited?'Già presente · Dalla preparazione':'Già presente'}${proof(offer)}</li>`).join('')}</ul>
    </details>`:''
  function render(){
   const group=groups[index]
   const term=group?.entries[0].offer
   const missing=term?items.filter(({offer})=>offer.code===term.code&&offer.status==='missing'):[]
   modal('Intervista · Prestazioni',`
    ${group?`<nav class="interview-navigation" aria-label="Navigazione domande">
     <button type="button" data-question-step="-1" aria-label="Domanda precedente" ${index?'':'disabled'}>‹</button>
     <output>${index+1}/${groups.length}</output>
     <button type="button" data-question-step="1" aria-label="Domanda successiva" ${index+1<groups.length?'':'disabled'}>›</button>
    </nav>
    <h3>Confermi «${esc(term.label)}» per ${group.entries.length===1?'questa scheda':`queste ${group.entries.length} schede`}?</h3>
    ${group.context?`<p>${esc(group.context)}</p>`:''}
    <div class="row wrap information-actions">
     <button type="button" data-group-decision="accept">Accetta per il gruppo</button>
     <button type="button" data-group-decision="reject">Scarta per il gruppo</button>
     <button type="button" data-skip-question>Salta domanda</button>
    </div>
    <ol class="information-results">${group.entries.map(({row,offer},i)=>`<li>
     <div class="row between wrap"><strong>${identity(row)}</strong>
     <select data-row-decision="${i}" aria-label="Decisione · ${esc(row.name)}">
      ${[['review','Da verificare'],['accept','Accetta'],['reject','Scarta']].map(([value,label])=>
       `<option value="${value}" ${decisions.get(key(row,offer))===value?'selected':''}>${label}</option>`).join('')}
     </select></div>${proof(offer)}</li>`).join('')}</ol>
    ${missing.length?`<details class="information-known"><summary>Estendi a schede prive di riscontro (${missing.length})</summary>
     <div class="information-sample">${missing.map(({row,offer},i)=>`<label class="information-pick">
      <input type="checkbox" data-extend="${i}" ${extensions.has(key(row,offer))?'checked':''}>
      <span>Aggiungi a ${identity(row)}</span></label>`).join('')}</div></details>`:''}`
    :'<p>Nessuna nuova prestazione dichiarata nelle schede selezionate.</p>'}
    ${known}
    <div class="row actions wrap">
     <button type="button" data-back-sample>Schede selezionate</button>
     <button type="button" class="primary" data-review-changes>Rivedi modifiche</button>
    </div>`)
   const summary=dialog.querySelector('[data-review-changes]')
   function update(){
    const count=prepared().length
    summary.disabled=!count
    summary.textContent=count?`Rivedi modifiche (${count})`:'Rivedi modifiche'
   }
   for(const button of dialog.querySelectorAll('[data-question-step]'))button.onclick=()=>{
    index+=Number(button.dataset.questionStep)
    render()
   }
   for(const select of dialog.querySelectorAll('[data-row-decision]'))select.onchange=()=>{
    const {row,offer}=group.entries[Number(select.dataset.rowDecision)]
    decisions.set(key(row,offer),select.value)
    update()
   }
   for(const button of dialog.querySelectorAll('[data-group-decision]'))button.onclick=()=>{
    for(const {row,offer} of group.entries)decisions.set(key(row,offer),button.dataset.groupDecision)
    for(const select of dialog.querySelectorAll('[data-row-decision]'))select.value=button.dataset.groupDecision
    update()
   }
   const skip=dialog.querySelector('[data-skip-question]')
   if(skip)skip.onclick=()=>{
    for(const {row,offer} of group.entries)decisions.delete(key(row,offer))
    for(const {row,offer} of missing)extensions.delete(key(row,offer))
    index=Math.min(index+1,groups.length-1)
    render()
   }
   for(const input of dialog.querySelectorAll('[data-extend]'))input.onchange=()=>{
    const {row,offer}=missing[Number(input.dataset.extend)]
    if(input.checked)extensions.set(key(row,offer),true)
    else extensions.delete(key(row,offer))
    update()
   }
   dialog.querySelector('[data-back-sample]').onclick=selectRows
   summary.onclick=changes
   update()
  }

  function changes(){
   const approved=prepared()
   const byRow=new Map()
   for(const entry of approved){
    const row=entry.row
    if(!byRow.has(row.item))byRow.set(row.item,{row,entries:[]})
    byRow.get(row.item).entries.push(entry.offer)
   }
   modal('Modifiche previste',`<p>${approved.length===1?'1 aggiunta':approved.length+' aggiunte'} su ${byRow.size===1?'1 scheda':byRow.size+' schede'}.</p>
    <ul class="information-results">${[...byRow.values()].map(({row,entries})=>`<li><strong>${identity(row)}</strong>
     <ul>${entries.map(offer=>`<li>Aggiungi ${esc(offer.label)}${extensions.has(key(row,offer))?' · Estensione senza riscontro':''}</li>`).join('')}</ul></li>`).join('')}</ul>
    <div class="row actions"><button type="button" data-back-answers>Torna all’Intervista</button>
     <button type="button" class="primary" data-apply-information>Applica al foglio</button></div>`)
   dialog.querySelector('[data-back-answers]').onclick=render
   const request_id=crypto.randomUUID()
   dialog.querySelector('[data-apply-information]').onclick=guarded(options,async()=>{
    const choices=approved.map(({row,offer})=>({item:row.item,code:offer.code,extend:extensions.has(key(row,offer))}))
    await api('/tools/information/apply',{...body,rule:data.rule,choices,request_id})
    dialog.close()
    await refresh()
    toast('Prestazioni aggiunte al foglio')
   })
  }

  render()
 }

 selectRows()
}
