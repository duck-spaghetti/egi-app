/** Version and evidence dialogs scoped to the current authorized preparation. */
const labels={name:'Nome',description:'Descrizione',original_language:'Lingua originale',contacts:'Recapiti',
 address:'Indirizzo',delivery_mode:'Modalità di erogazione',schedules:'Orari'}
const outcomes={missing:'Assente',partial:'Da completare',suspended:'Sospesa',held:'In attesa',
 added:'Aggiunta',unchanged:'Invariata',changed:'Modificata'}
const display=value=>value===undefined?'Assente':value===null?'Rimosso':typeof value==='object'?JSON.stringify(value):String(value)
function guarded({dialog,toast},work){
 return async event=>{
  const button=event.currentTarget
  button.disabled=true
  try{await work(event)}
  catch(e){
   if(dialog.open)dialog.querySelector('.error').textContent=e.message
   else toast(e.message)
  }finally{button.disabled=false}
 }
}

export function bindHistory(options){
 const {api,p,esc,modal,dialog,refresh,toast,main}=options
 const versions=p.history.filter(event=>event.version)
 for(const button of main.querySelectorAll('[data-compare]'))button.onclick=guarded(options,async()=>{
  const id=button.dataset.compare,index=versions.findIndex(event=>event.version===id)
  const prior=versions[index+1],query=new URLSearchParams({current:id})
  if(prior)query.set('previous',prior.version)
  const diff=await api('/'+p.id+'/compare?'+query)
  const lookup=new Map(p.rows.map(row=>[row.item_id,row.name||row.key]))
  modal('Confronto versioni',`<p>${prior?'Revisione '+prior.revision:'Inizio'} → Revisione ${versions[index].revision}</p>
   ${diff.map(row=>`<p class="delta"><b>${esc(lookup.get(row.item_id)||row.item_id.slice(0,8))}</b>
    · ${esc(outcomes[row.outcome]||row.outcome)}</p>`).join('')||'<p>Nessuna scheda nelle versioni confrontate.</p>'}`)
 })
 for(const button of main.querySelectorAll('[data-history]'))button.onclick=guarded(options,async()=>{
  const row=p.rows[Number(button.dataset.history)],events=[]
  for(;;){
   const page=await api('/'+p.id+'/history/'+row.item_id+'?offset='+events.length)
   events.push(...page)
   if(page.length<100)break
  }
  if(events[0]?.version!==row.version)throw Error('Scheda cambiata. Riapri il foglio per continuare.')
  modal('Cronologia della scheda',events.map((event,index)=>`<article class="box">
   <h3>${esc(event.body.name||row.key)} · ${index?'Versione precedente':'Attuale'}</h3>
   <p>${esc(new Date(event.at).toLocaleString('it'))} · ${esc(event.reason)}</p>
   ${[...new Set([...Object.keys(event.body),...Object.keys(row.body)])].map(key=>{
    const changed=index&&JSON.stringify(event.body[key])!==JSON.stringify(row.body[key])
    return `<label class="row">${changed?`<input type="checkbox" name="field-${index}" value="${esc(key)}">`:''}
      <strong>${esc(labels[key]||key)}</strong> ${esc(display(event.body[key]))}
      <small>${esc(event.origins[key]?.mode||'')}</small></label>`
   }).join('')}
   ${index?`<button data-recover="${index}">Anteprima recupero</button>`:''}</article>`).join(''))
  for(const action of dialog.querySelectorAll('[data-recover]'))action.onclick=guarded(options,async()=>{
   const index=Number(action.dataset.recover)
   const fields=[...dialog.querySelectorAll(`input[name=field-${index}]:checked`)].map(input=>input.value)
   if(!fields.length)throw Error('Seleziona almeno un campo da recuperare.')
   const plan=await api('/preview',{id:p.id,current:row.version,origin:events[index].version,fields})
   modal('Conferma recupero',`<p>Sarà creata una nuova revisione. L’anteprima è valida per 15 minuti.</p>
    ${Object.entries(plan.changes).map(([field,delta])=>`<div class="delta"><b>${esc(labels[field]||field)}</b><p>
     ${esc(delta.present?display(delta.before):'Assente')} → ${esc(delta.restored_present?display(delta.after):'Assente')}</p></div>`).join('')}
    <label>Motivazione<input name="reason" maxlength="500" required></label>
    <div class="actions"><button id="recover" class="primary">Recupera campi</button></div>`)
   dialog.querySelector('#recover').onclick=guarded(options,async()=>{
    const reason=dialog.querySelector('[name=reason]').value.trim()
    if(!reason)throw Error('Indica il motivo del recupero.')
    await api('/recover',{id:p.id,preview_id:plan.preview_id,reason})
    dialog.close()
    await refresh()
    toast('Campi recuperati')
   })
  })
 })
}

export function bindSources(options){
 const {api,p,esc,modal,dialog,refresh,toast,main}=options
 const base='/'+p.id+'/'
 const target=main.querySelector('#source-list')
 main.querySelector('#link-source').onclick=()=>{
  const request_id=crypto.randomUUID()
  modal('Collega acquisizione',`<p>Usa l’identificativo di un originale già acquisito e autorizzato.</p>
   <label>Identificativo acquisizione<input id="acquisition" required maxlength="36" autocomplete="off"></label>
   <div class="actions"><button class="primary" id="link">Collega al foglio</button></div>`)
  dialog.querySelector('#link').onclick=guarded(options,async()=>{
   const acquisition=dialog.querySelector('#acquisition').value.trim()
   await api('/link',{id:p.id,revision:p.rev,acquisition,request_id})
   dialog.close()
   await refresh()
   toast('Fonte collegata')
  })
 }
 main.querySelector('#sources').onclick=guarded(options,async()=>{
  const observations=[],runs=[]
  for(let offset=0;;offset+=100){
   const page=await api(base+'inputs?offset='+offset)
   observations.push(...page.observations)
   runs.push(...page.runs)
   if(page.observations.length<100&&page.runs.length<100)break
  }
  target.innerHTML=observations.map((item,index)=>`<div class="row between"><b>${esc(item.edition?.member||item.media_type)}</b>
    <span>${esc(new Date(item.acquired_at).toLocaleString('it'))}</span>
    <button data-source="${index}">Dettagli originale</button></div>`).join('')||'<p>Nessuna fonte consultabile.</p>'
  target.insertAdjacentHTML('beforeend',runs.map((run,i)=>`<div class="row between"><span>
   ${esc(run.code)} · ${esc(run.version)}</span><button data-run="${i}">Righe e riscontri</button></div>`).join(''))
  for(const button of target.querySelectorAll('[data-source]'))button.onclick=guarded(options,async()=>{
   const id=observations[Number(button.dataset.source)].acquisition_id
   const path=base+'originals/'+id,metadata=await api(path)
   modal('Originale',`<div class="stack"><p>${esc(metadata.media_type)} · ${metadata.size} byte</p>
    <p>SHA-256</p><code class="literal">${esc(metadata.sha256)}</code>
    ${metadata.reader?`<a class="btn" href="${document.body.dataset.desk}/api/worksheet${path}/download" download>Scarica originale</a>`:
     '<p>Lettore di archivio non disponibile. La ricevuta descrive il file atteso.</p>'}</div>`)
  })
  for(const button of target.querySelectorAll('[data-run]'))button.onclick=guarded(options,async()=>{
   const run=runs[Number(button.dataset.run)].run_id
   async function show(offset){
    const data=await api(base+'inputs?run='+run+'&offset='+offset)
    modal('Originale · righe e riscontri',data.records.map(item=>`<article class="box"><h3>${esc(item.key)}</h3>
     <pre class="literal">${esc(item.locator.quote)}</pre>
     ${item.assertions.map(a=>`<button data-passage="${esc(a.assertion_id)}">${esc(labels[a.field]||a.field)} · Vedi passaggio</button>`).join('')}
     </article>`).join('')+`<div class="actions">${offset?'<button id="previous">Precedenti</button>':''}
     ${data.records.length===100?'<button id="next">Successive</button>':''}</div>`)
    for(const action of dialog.querySelectorAll('[data-passage]'))action.onclick=guarded(options,async()=>{
     const result=await api(base+'passages/'+action.dataset.passage)
     const loc=result.locator
     modal('Riscontro',`<p>${esc(result.key)} · byte ${loc.start_byte}–${loc.end_byte}</p>
       <pre class="literal">${esc(loc.quote)}</pre>
       <p>${esc(result.assertion.field)} · ${esc(display(result.assertion.literal))}</p>
       <button id="back-to-rows">Torna alle righe</button>`)
     dialog.querySelector('#back-to-rows').onclick=guarded(options,()=>show(offset))
    })
    for(const [id,delta] of [['previous',-100],['next',100]]){
     const control=dialog.querySelector('#'+id)
     if(control)control.onclick=guarded(options,()=>show(offset+delta))
    }
   }
   await show(0)
  })
 })
}
