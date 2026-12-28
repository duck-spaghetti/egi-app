// Moderation groups only rows which can pass their last check. Never transfer an
// unassigned activity to an existing service merely because the address matches.
export function pendingText(text,saved){
 // Keep qualifiers and unreviewed words verbatim. Cover overlaps once.
 const covered=Array(text.length).fill(false)
 for(const {quote} of saved){
  const i=text.indexOf(quote)
  if(quote&&i>=0&&i===text.lastIndexOf(quote))covered.fill(true,i,i+quote.length)
 }
 return text.split('').map((ch,i)=>covered[i]?'':ch).join('').split(/[.,;]+/).map(x=>x.trim()).filter(Boolean)
}

export function categoryHint(paths){
 const labels=[...new Set(paths.map(pair=>pair.filter(Boolean).join(' / ')))]
 return labels.length>1?'Categoria da verificare · '+labels.join(' oppure '):labels[0]
}

export function readingQueue({data,root,esc,sheet,modal,api,refresh,inspect}){
 const dlg=document.querySelector('dialog')
 const groups=[],notes=[],other=new Map()
 const source=(p,r)=>esc(p.source)+' · '+r.row
 const pill=(m)=>esc(m.term)+' <small> · '+esc(categoryHint(data.terms[m.term]))+'</small>'
 const quote=m=>'<span>«'+esc(m.quote)+'» → <b>'+pill(m)+'</b></span>'
 for(const p of data.preps){
  const rows=[]
  for(const r of p.rows){
   if(!r.protected&&!r.restrictedSite&&r.sharedWith&&r.state==='evidence'&&(r.sharedExcerpt||r.terms.some(t=>!Object.values(r.sharedWith).flat().includes(t))))notes.push({p,r})
   if(r.state!=='classify'||!r.lastCheck)continue
   if(r.reading?.length){rows.push(r);continue}
   const cause=r.kind==='sportelli_legali'?'Il capitolo non basta per indicare assistenza legale':
    !r.description?'Manca una descrizione del servizio':'Serve una lettura individuale'
   if(!other.has(cause))other.set(cause,[])
   other.get(cause).push({p,r})
  }
  if(rows.length)groups.push({p,rows})
 }
 groups.sort((a,b)=>b.rows.length-a.rows.length)
 const count=groups.reduce((n,g)=>n+g.rows.length,0)
 const left=[...other.values()].reduce((n,g)=>n+g.length,0)
 const open=(p,r)=>'<a class="plain" href="'+sheet(p)+'?group='+r.state+'&amp;card='+r.row+'">Apri nel foglio →</a>'
 const bySource=data.preps.map(p=>[p,p.rows.filter(r=>r.lastCheck&&r.state==='classify').length]).filter(([,n])=>n)
 const hints={merenda:'Da chiarire se si tratta di un pasto o di uno spuntino.',counseling:'La fonte non specifica il tipo di counseling.'}
 root.innerHTML=`<section class="box reading"><h2>Prestazioni da verificare · ${count+left}</h2>
 ${count?`<p>Per ${count} ${count===1?'voce trovi una proposta':'voci trovi proposte'} dal testo originale. Scegli quali confermare.</p>`:''}
 ${groups.map(({p,rows},i)=>`<div class="readLine"><div><strong>${esc(p.source)} · ${rows.length}</strong><br>${esc([...new Set(rows.flatMap(r=>r.reading.map(m=>m.term)))].join(' · '))}</div><button class="${i===0?'primary':''}" data-pick="${i}">Rivedi ${rows.length===1?'la voce':rows.length+' voci'}</button></div>`).join('')}
 ${left?`<details><summary>Senza proposta · ${left}</summary>${[...other].map(([reason,entries])=>`<details><summary>${reason} · ${entries.length}</summary>${entries.map(({p,r})=>`<div class="readLine"><div><small>${source(p,r)}</small><br>${esc(r.name)}</div>${open(p,r)}</div>`).join('')}</details>`).join('')}</details>`:''}
 ${bySource.length?`<details><summary>Apri per fonte</summary>${bySource.map(([p,n])=>`<a class="line" href="${sheet(p)}?group=classify&amp;last=1">${esc(p.source)} · ${n} →</a>`).join('')}</details>`:''}</section>
 ${notes.length?`<section class="box reading"><h2>Fonti condivise · ${notes.length}</h2><p>Queste informazioni restano nella fonte finché non è chiaro a quale scheda appartengono.</p>
 ${notes.map(({p,r},i)=>{
  const left=r.terms.filter(t=>!Object.values(r.sharedWith).flat().includes(t))
  const text=r.sharedExcerpt?.quote||''
  const saved=Object.values(r.sharedExcerpt?.review||{})
  const extra=pendingText(text,saved)
  return `<div class="readLine"><div><small>${source(p,r)} · ${Object.keys(r.sharedWith).length} schede collegate</small><br><b>${esc(r.name)}</b>
  <p>${esc([...left,text&&'«'+text+'»'].filter(Boolean).join(' · '))}</p>
  ${saved.length?`<details><summary>Da collegare · ${saved.length}</summary>${saved.map(m=>'<p>'+quote(m)+'</p>').join('')}</details>`:''}
  ${saved.length&&extra.length?`<p>Ancora da leggere · ${extra.map(t=>'«'+esc(t)+'»').join(' · ')}</p>`:''}
  ${Object.hasOwn(hints,text.toLowerCase())?'<small>'+hints[text.toLowerCase()]+'</small>':''}</div>
  <div>${r.reading?.length?`<button data-note="${i}">Rivedi ${r.reading.length===1?'la proposta':r.reading.length+' proposte'}</button><br>`:''}${open(p,r)}</div></div>`
 }).join('')}</section>`:''}`
 const choose=(p,rows,note)=>readDialog({p,rows,note,esc,modal,api,refresh,inspect,data,sheet})
 root.querySelectorAll('[data-pick]').forEach(x=>x.onclick=()=>{const {p,rows}=groups[+x.dataset.pick];choose(p,rows)})
 root.querySelectorAll('[data-note]').forEach(x=>x.onclick=()=>{const {p,r}=notes[+x.dataset.note];choose(p,[r],true)})
}

export function readDialog({p,rows,note=false,esc,modal,api,refresh,inspect,data,sheet}){
 const dlg=document.querySelector('dialog')
 const open=(p,r)=>'<a class="plain" href="'+sheet(p)+'?group='+r.state+'&amp;card='+r.row+'">Apri nel foglio →</a>'
 const pill=(m)=>esc(m.term)+' <small> · '+esc(categoryHint(data.terms[m.term]))+'</small>'
 const quote=m=>'<span>«'+esc(m.quote)+'» → <b>'+pill(m)+'</b></span>'
 const button=(label,id,primary=false)=>`<button id="${id}" class="${primary?'primary':''}">${label}</button>`
 const el=id=>dlg.querySelector('#'+id)
 const error=e=>{const box=dlg.querySelector('.error');box.textContent=e.message;box.scrollIntoView({block:'nearest'})}
 function choose(p,rows,note=false,previous=[]){
  const options=note?rows[0].reading.map(m=>({r:rows[0],picks:[m]})):rows.map(r=>({r,picks:r.reading}))
  modal(note?'Quali attività riconosci?':'Quali voci vuoi confermare?',`
   <p>${esc(p.source)}${note?' · '+esc(rows[0].name):''}</p>
   ${note?`<p class="note">«${esc(rows[0].sharedExcerpt.quote)}»</p><p>Le attività scelte restano da collegare. Le schede esistenti non cambiano.</p>`:''}
   ${options.map(({r,picks},i)=>`<div class="readItem">
    <label><input type="checkbox" value="${i}" ${previous.includes(i)?'checked':''}><span>
    ${note?'':'<strong>'+r.row+' · '+esc(r.name)+'</strong>'}${picks.map(quote).join('')}</span></label>
    ${note?'':`<details><summary>Testo e accesso</summary><p>${esc(r.description||r.kind)}</p><p>${esc([r.hours,r.access].filter(Boolean).join(' · '))}</p></details>`}
   </div>`).join('')}
   <div class="actions row">${button('Controlla risultato','checkRead',true)}</div>`)
  dlg.classList.add('reading')
  const go=el('checkRead')
  const chosen=()=>[...dlg.querySelectorAll('input:checked')].map(e=>+e.value)
  const update=()=>{go.disabled=!chosen().length}
  dlg.onchange=update;update()
  go.onclick=async()=>{
   const ids=chosen(),selected=note?[{row:rows[0].row,picks:ids.flatMap(i=>options[i].picks)}]:ids.map(i=>({row:rows[i].row,picks:options[i].picks}))
   const payload={id:p.id,rev:p.rev,selected,notes:note}
   go.disabled=true;dlg.inert=true
   try{
    const preview=await api('/reading',payload)
    if(!go.isConnected||!dlg.open)return
    modal(note?'Prima di annotare':'Prima di confermare',`<p>${esc(p.source)}</p>
     ${selected.map(({row,picks},i)=>`<div class="readItem"><strong>${row} · ${esc(p.rows[row-1].name)}</strong><p>${esc(picks.map(m=>m.term).join(' · '))}</p><small>${note?'Da collegare':preview.outcomes[i].state==='ready'?'Pronta':preview.outcomes[i].peers?.length?'Da confrontare con '+esc(preview.outcomes[i].peers.join(' / ')):esc(preview.outcomes[i].why)}</small></div>`).join('')}
     ${preview.losses.length?`<p role="alert" class="note"><strong>Queste schede torneranno al confronto</strong> · ${esc(preview.losses.join(', '))}</p>`:''}
     <p class="note">${note?'Solo un’annotazione sulla fonte.':('Nuove schede pronte · '+preview.gains.length+'.')} La mappa resta invariata.</p>
     <div class="actions row">${button('Indietro','backRead')}${button(note?'Annota nella fonte':'Conferma','saveRead',true)}</div>`)
    dlg.classList.add('reading')
    el('backRead').onclick=()=>choose(p,rows,note,ids)
    const save=el('saveRead')
    if(preview.losses.length){
     save.disabled=true
     const ok=document.createElement('label')
     ok.innerHTML='<input type="checkbox"> Ho controllato le schede che torneranno al confronto'
     save.parentElement.before(ok)
     ok.firstChild.onchange=e=>{save.disabled=!e.target.checked}
    }
    save.onclick=async()=>{
     save.disabled=true;dlg.inert=true
     try{
      await api('/reading',{...payload,token:preview.token})
      await refresh()
      modal(note?'Annotazione salvata':'Prestazioni salvate',`
       <p>${note?'Le schede collegate sono invariate.':'Nuove schede pronte · '+preview.gains.length}</p>
       ${selected.map(({row})=>`<div class="readLine">${esc(p.rows[row-1].name)} ${note?open(p,p.rows[row-1]):`<button data-inspect="${row}">Scheda e fonti</button>`}</div>`).join('')}
       <div class="actions row">${button('Annulla modifica','undoRead')}${button('Continua','continueRead',true)}</div>`)
      el('continueRead').onclick=()=>dlg.close()
      dlg.querySelectorAll('[data-inspect]').forEach(x=>x.onclick=()=>inspect(p.id,+x.dataset.inspect))
      el('undoRead').onclick=async()=>{
       el('undoRead').disabled=true
       try{await api('/edit',{id:p.id,rev:p.rev+1,action:'undo',ids:[]});await refresh();dlg.close()}
       catch(e){error(e)}
      }
     }catch(e){error(e)}
     finally{dlg.inert=false}
    }
   }catch(e){error(e);go.disabled=false}
   finally{dlg.inert=false}
  }
 }
 choose(p,rows,note)
}
