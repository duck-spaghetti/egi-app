// The operator chooses services, never entire fields to copy from a directory entry.
import {escapeHtml as esc} from '/shared/js/format.js'
import {schedule} from './operator-values.mjs'

const label=(r,lookup)=>lookup.get(r.key).prep.source+' · '+r.row
const hours=r=>schedule(r.hours||'')?.map(x=>x.join(' ')).join(' · ')||r.hours||'Orari non indicati'
const available=r=>!r.protected&&!r.restrictedSite&&!r.linked&&!r.merged&&!r.later&&!r.collision&&!r.copy&&!r.awaiting

export function sharedOptions(pair,pairs,lookup){
 const options=[]
 for(const origin of pair){
  if(!available(origin)||origin.sharedRefs||origin.terms.length<2)continue
  const rows=pairs.filter(group=>group.includes(origin)).map(group=>group.find(r=>r!==origin))
  const candidates=rows.filter(r=>lookup.get(r.key).prep!==lookup.get(origin.key).prep&&available(r)&&!r.sharedWith&&r.terms.some(term=>origin.terms.includes(term)))
  if(candidates.length&&(candidates.length>1||origin.sharedWith||Object.keys(origin.peers||{}).length>1))
   options.push({origin,candidates})
 }
 return options.sort((a,b)=>b.candidates.length-a.candidates.length)
}

export function linkSummary(row,lookup){
 const refs=Object.entries(row.sharedRefs||{}).map(([key,v])=>[key,Object.keys(v.passages)])
 const connected=[...Object.entries(row.sharedWith||{}),...refs]
 const excerpt=row.sharedExcerpt
 const reviewed=Object.values(excerpt?.review||{}).map(m=>`<p>Da collegare · ${esc(m.term)} ← «${esc(m.quote)}»</p>`).join('')
 if(!connected.length)return ''
 return `<div class="shareSummary">${excerpt?`<p>Passaggio originale · «${esc(excerpt.quote)}»<br><small>${esc(excerpt.path==='i18n › descrizione › it'?'Descrizione in italiano':excerpt.path)}</small></p>`:''}${reviewed}<strong>${refs.length?'Fonti collegate':'Schede collegate'}</strong>${connected.map(([key,terms])=>{
  const peer=lookup.get(key).row
  return `<div><b>${esc(label(peer,lookup))}</b> · ${esc(peer.name)}<br>${esc(terms.join(' · '))}
   <a class="plain peerLink" href="/community/preparazioni/${lookup.get(key).prep.id}/foglio?focus=${peer.row}&amp;panel=source">Apri riga ${peer.row} →</a>
   <button type="button" class="plain" data-action="unlinkShared:${row.row},${lookup.get(key).index},${peer.row}">Scollega…</button></div>`
 }).join('')}</div>`
}

export function shareDialog({options,lookup,p,modal,api,done,loadProof,back,remove=false}){
 const dlg=document.querySelector('dialog')
 const title=remove?'Scollega la fonte':'Una fonte per più schede'
 const info=(r)=>esc(label(r,lookup))+' · '+esc(r.name)
 const common=(origin,r)=>r.terms.filter(term=>origin.terms.includes(term))
 function show(index,selected=[],excerpt=''){
  const {origin,candidates}=options[index]
  const source=lookup.get(origin.key).prep
  const selector=options.length>1?`<label>Voce originale<select id="chooseOrigin">${options.map(({origin:r},i)=>`<option value="${i}" ${index===i?'selected':''}>${info(r)}</option>`).join('')}</select></label>`:`<strong>${info(origin)}</strong>`
  modal(title,`<div class="shareIntro">${selector}<p>${esc(hours(origin))} · ${esc([origin.street,origin.number,origin.city].join(' '))}</p>
   <details open><summary>Testo della fonte</summary><p id="sourcePassage"></p></details></div>
   <p>Scegli le schede che questa voce descrive. Ogni scheda conserva i propri orari, accesso e recapiti.</p>
   <div id="sharedChoices">${candidates.map((r,i)=>`<label class="shareChoice"><input type="checkbox" value="${i}" ${selected.includes(r)?'checked':''}>
   <span><b>${esc(r.name)}</b> <small>${esc(label(r,lookup))}</small>${r.organization?`<small class="serviceOwner">${esc(r.organization)}</small>`:'<br>'}${esc(common(origin,r).join(' · '))}</span>
   <span>${esc(hours(r))}</span><small class="quotes"></small></label>`).join('')}</div>
   <p class="note" id="leftTerms"></p>
   ${origin.sharedExcerpt?`<p>Passaggio originale · «${esc(origin.sharedExcerpt.quote)}»</p>`:`<label class="extraQuote">Altre parole da verificare (facoltativo)<input maxlength="160" id="excerpt" placeholder="Copia le parole esatte della fonte"></label>`}
   <div class="actions row"><button id="backShare">Indietro</button><button class="primary" id="checkShare" disabled>Controlla risultato</button></div>`)
  dlg.classList.add('pairDialog','sharing')
  dlg.scrollTop=0
  const el=id=>dlg.querySelector('#'+id)
  if(el('excerpt'))el('excerpt').value=excerpt
  const checks=Array.from(el('sharedChoices').querySelectorAll('input'))
  const chosen=()=>checks.filter(c=>c.checked).map(c=>candidates[+c.value])
  const ready=el('checkShare')
  let loaded=false
  const update=()=>{
   const rows=chosen()
   const covered=[...Object.values(origin.sharedWith||{}).flat(),...rows.flatMap(r=>common(origin,r))]
   const left=origin.terms.filter(t=>!covered.includes(t))
   el('leftTerms').textContent=!rows.length?'Nessuna scheda selezionata.':left.length?'Da verificare nella voce originale · '+left.join(', '):'Hai collegato tutte le prestazioni riconosciute.'
   ready.disabled=!rows.length||!loaded
  }
  if(el('chooseOrigin'))el('chooseOrigin').onchange=e=>show(+e.target.value)
  el('backShare').onclick=back
  checks.forEach(c=>c.onchange=update)
  update()
  loadProof(origin,source).then(proof=>{
   if(!ready.isConnected)return
   const passages=k=>(proof.fields[k]||[]).filter(x=>!x.compare&&x.source===1).map(x=>x.quote).filter(x=>typeof x==='string')
   el('sourcePassage').textContent=['description','access','name'].map(k=>passages(k).join(' · ')).find(Boolean)||'Apri le fonti della scheda per i dettagli.'
   checks.forEach((c,i)=>{
    const quotes=common(origin,candidates[i]).map(term=>passages('term:'+origin.terms.indexOf(term)))
    const missing=quotes.some(values=>!values.length)
    c.disabled=missing
    if(missing)c.checked=false
    c.closest('label').querySelector('.quotes').textContent=missing?'Manca un passaggio diretto. Verifica la fonte.':[...new Set(quotes.flat())].map(q=>'«'+q+'»').join(' · ')
   })
   loaded=true;update()
  }).catch(err=>{if(ready.isConnected)dlg.querySelector('.error').textContent=err.message})
  ready.onclick=()=>preview(index,chosen(),ready,el('excerpt')?.value.trim()||'')
 }
 async function preview(index,rows,trigger,excerpt=''){
  const {origin}=options[index]
  const payload={id:p.id,excerpt,origin:origin.key,originRev:lookup.get(origin.key).prep.rev,remove,
   targets:rows.map(r=>({key:r.key,rev:lookup.get(r.key).prep.rev,terms:common(origin,r)}))}
  if(trigger)trigger.disabled=true
  try{
   const {effects,token}=await api('/share',payload)
   if(trigger&&(!trigger.isConnected||!dlg.open))return
   const [source,...cards]=effects
   const button=remove?'Scollega':cards.length===1?'Collega 1 scheda':'Collega '+cards.length+' schede'
   modal(remove?title:'Prima di collegare',`<div class="shareIntro"><strong>${info(origin)}</strong><p>${esc(source.why)}</p>${excerpt&&!source.why.includes(excerpt)?`<p>Passaggio originale · «${esc(excerpt)}»</p>`:''}</div>
    ${cards.map((r,i)=>`<div class="shareResult"><b>${esc(r.name)}</b> · ${esc(r.source)} ${r.row}<small class="serviceOwner">${esc(rows[i].organization||'')}</small>${esc(common(origin,rows[i]).join(' · '))}<br>
     <small>${r.state==='ready'?'Pronta':esc(r.why)}</small></div>`).join('')}
    ${remove&&origin.sharedExcerpt&&Object.keys(origin.sharedWith).length===1?'<p class="note">È l’ultimo collegamento. Anche l’estratto e le sue annotazioni saranno rimossi. Il testo originale resta disponibile.</p>':''}
    <p class="note">${remove?'Le schede torneranno al confronto.':'Le schede restano autonome.'} La mappa resta invariata.</p>
    <div class="actions row"><button id="backShare">${remove?'Annulla':'Indietro'}</button><button class="primary" id="saveShare">${button}</button></div>`)
   dlg.classList.add('pairDialog','sharing')
   dlg.scrollTop=0
   dlg.querySelector('#backShare').onclick=()=>remove?dlg.close():show(index,rows,excerpt)
   const save=dlg.querySelector('#saveShare')
   save.onclick=async()=>{
    save.disabled=true
    try{
     await api('/share',{...payload,token})
     await done(effects,remove)
    }catch(err){
     if(!save.isConnected)return
     dlg.querySelector('.error').textContent=err.message
     save.textContent='Ricarica il foglio';save.disabled=false;save.onclick=()=>location.reload()
    }
   }
  }catch(err){
   if(!trigger)throw err
   if(trigger.isConnected){const error=dlg.querySelector('.error');error.textContent=err.message;error.scrollIntoView({block:'nearest'});trigger.disabled=false}
  }
 }
 if(remove)return preview(0,options[0].candidates)
 show(0)
}
