import {sharedOptions} from './operator-share.mjs'
import {citePair} from './operator-evidence.mjs'
import {schedule} from './operator-values.mjs'
import {formatted} from './operator-grid.mjs'
const modes={onsite:'In presenza',check:'Da chiarire',remote:'A distanza',mobile:'Itinerante'}
const label=(r,prep)=>prep.source+' · Riga '+r.row
const text=x=>Array.isArray(x)?x.join('; '):x||''
export function pairDialog({first,p,visible,lookup,data,loadProof,modal,labels,esc,b,options,edit,share}){
 const allowed=new Set(visible.map(r=>r.key))
 const rows=[first],seen=new Set([first.key]),pairs=[]
 for(const r of rows){
  for(const key of Object.keys(r.peers||{})){
   const other=lookup.get(key)
   if(!seen.has(key)){seen.add(key);rows.push(other.row)}
   if(rows.indexOf(r)<rows.indexOf(other.row)&&(allowed.has(r.key)||allowed.has(key))){
    pairs.push(allowed.has(r.key)?[r,other.row]:[other.row,r])
   }
  }
 }
 if(!pairs.length)throw Error('Non ci sono più confronti per questa riga.')
 const fields={...labels,scope:'Orari e contatti riferiti a',terms:'Prestazioni',mode:'Modalità',postal:'CAP',province:'Provincia',country:'Paese'}
 const ref=r=>label(r,lookup.get(r.key).prep)
 const show=(k,r)=>k==='hours'&&r.hours&&!schedule(r.hours)?esc(r.hours):['hours','phone','site','email'].includes(k)?formatted(r,k):esc(k==='mode'?modes[r[k]]:text(r[k]))
 const choice=(k,r,id)=>`<button data-pick="${id}" aria-pressed="false"><strong>${id.toUpperCase()}</strong><div>${show(k,r)}</div></button>`
 function draw(i,stage="compare"){
  const [a,c]=pairs[i],other=lookup.get(c.key).prep
  const conflicts=a.peers[c.key].conflicts
  const auto=data.mergeFields.filter(k=>!conflicts.includes(k)&&(a[k]?.length||c[k]?.length))
  const overview=stage==='compare',split=stage==='separate'
  const shared=a.terms.filter(t=>c.terms.includes(t))
  const reason=p===other&&a.identity&&a.identity===c.identity?'Stesso identificativo nella fonte':('Stesso indirizzo'+(shared.length?' · In comune: '+shared.join(', '):' e stesso nome'))
  const others=[a,c].flatMap((r,j)=>Object.keys(r.peers||{}).filter(k=>k!==[c,a][j].key).map(k=>{
   const peer=lookup.get(k).row
   return '<li>'+esc(ref(r))+' ↔ '+esc(ref(peer))+' · '+esc(peer.name)+'</li>'
  }))
  const choicesForSource=sharedOptions([a,c],pairs,lookup)
  const warning=overview&&choicesForSource.length?`<div class="overlap row wrap"><div class="grow"><strong>Una voce descrive più attività?</strong><br>Collega le prestazioni e mantieni le schede separate.</div><button id="shareSource" class="primary">Collega a più schede…</button></div>`:others.length?`<div class="overlap"><strong>Decidi solo per questa coppia.</strong> La stessa sede può ospitare corsi o servizi diversi.
   <details><summary>Altri confronti per queste schede · ${others.length}</summary><ul>${others.join('')}</ul></details></div>`:''
  const selector=overview&&pairs.length>1?`<label class="pairSelect">Coppia ${i+1} di ${pairs.length}<select id="choosePair">${options(pairs.map(([r,s],j)=>[j,r.name+' ↔ '+s.name+' ('+r.row+' / '+s.row+')']),i)}</select></label>`:''
  const intro=`${selector}<div class="sources">${[a,c].map((r,j)=>`<div><small>${'AB'[j]} · ${esc(ref(r))}</small><strong>${esc(r.name)}</strong>${esc(r.organization)}<br>${esc([r.street,r.number,r.city].join(' '))}</div>`).join('')}</div>`
  const same=[],different=[]
  const compared=['terms','hours','access','audience','cost','phone','email','site','description'].filter(k=>a[k]?.length||c[k]?.length)
  const summary=compared.map(k=>
   `<div class="pairFact"><b>${esc(fields[k])}</b>${[a,c].map((r,j)=>`<div class="${conflicts.includes(k)?'differs':''}"><small>${'AB'[j]} </small>${r[k]?.length?show(k,r)+' <span data-side="'+j+'" data-origin="'+k+'"></span>':'—'}</div>`).join('')}</div>`
  )
  summary.forEach((v,j)=>{
   const k=compared[j]
   const bucket=JSON.stringify(a[k])===JSON.stringify(c[k])?same:different
   bucket.push(v)
  })
  const prompt=`<p class="pairReason">${esc(reason)}</p>${warning}`
  if(overview){
   modal('È lo stesso servizio?',intro+prompt+`<div class="pairFacts"><h3>Informazioni diverse o mancanti</h3>${different.join('')||'<p>I dati riepilogati coincidono.</p>'}
    ${same.length?`<details><summary>Dati in comune · ${same.length}</summary>${same.join('')}</details>`:''}</div>
    <div class="actions row"><span class="grow">${b('Decidi più tardi','close','plain')}</span><button id="splitPair">Tieni separate…</button><button id="joinPair">Unisci…</button></div>`)
   const dlg=document.querySelector('dialog')
   dlg.classList.add('pairDialog')
   dlg.onchange=e=>{if(e.target.id==='choosePair')send=draw(+e.target.value)}
   if(choicesForSource.length)dlg.querySelector('#shareSource').onclick=()=>share(choicesForSource,()=>{send=draw(i)})
   dlg.querySelector('#splitPair').onclick=()=>{send=draw(i,'separate')}
   dlg.querySelector('#joinPair').onclick=()=>{send=draw(i,'merge')}
   citePair(dlg.querySelector('.pairFacts'),[a,c],r=>loadProof(r,lookup.get(r.key).prep),fields)
   return
  }
  const side=`<details class="same"><summary>${auto.length} campi già compilati</summary>${auto.map(k=>`<div><b data-origin="${k}">${esc(fields[k])} · ${a[k]?.length&&c[k]?.length?'A e B':a[k]?.length?'A':'B'}</b>${show(k,a[k]?.length?a:c)}</div>`).join('')}</details>`
  const form=conflicts.map(k=>`<section class="decision" data-field="${k}"><div class="row between"><b data-origin="${k}">${esc(fields[k])}</b>${k!=='mode'&&k!=='scope'?b('Combina o scrivi','manual','plain','data-pick="manual" aria-pressed="false"'):''}</div><div class="choices">${choice(k,a,'a')}${choice(k,c,'b')}</div><div class="manual"></div></section>`).join('')
  modal(split?'Tenere separate le schede?':'Unisci schede',intro+prompt+(split?'<p>Le due schede restano distinte. Solo questo confronto verrà chiuso. Potrai annullare dal foglio.</p>':`<div class="mergeInputs"><p>Conserva i dati dello stesso servizio. Le righe originali resteranno consultabili.</p>${side}<h3>${conflicts.length?'Scegli per ogni differenza':'Nessuna differenza da risolvere'}</h3>${form}</div><details id="combined" class="same"><summary>Anteprima dell’unione</summary><article></article></details>`)+
   `<div class="actions row"><span id="remaining" class="grow"></span><button id="backPair">Indietro</button>${split?b('Tieni separate','pairSeparate','primary'):b('Conferma unione','pairMerge','primary')}</div>`)
  const dlg=document.querySelector('dialog')
  dlg.classList.add('pairDialog')
  dlg.querySelector('#backPair').onclick=()=>{send=draw(i)}
  dlg.scrollTop=0
  dlg.querySelector('.close')?.focus({preventScroll:true})
  const cite=split?null:citePair(dlg.querySelector('.mergeInputs'),[a,c],r=>loadProof(r,lookup.get(r.key).prep),fields)
  function choices(){
   const result={}
   for(const box of dlg.querySelectorAll('.decision')){
    const k=box.dataset.field,pick=box.querySelector('[aria-pressed=true]')?.dataset.pick
    if(pick==='manual'){
     const v=box.querySelector('textarea')?.value.trim()??[...box.querySelectorAll('input:checked')].map(x=>x.value).join('; ')
     if(v)result[k]={manual:v}
    }else if(pick)result[k]=pick
   }
   return result
  }
  function update(){
   if(split)return
   const picks=choices(),n=conflicts.length-Object.keys(picks).length
   const preview=dlg.querySelector('#combined')
   preview.hidden=!!n
   if(!n){
    const row={...a}
    for(const k of auto)row[k]=a[k]?.length?a[k]:c[k]
    for(const [k,v] of Object.entries(picks)){
     row[k]=v==='a'?a[k]:v==='b'?c[k]:Array.isArray(a[k])?v.manual.split(';').map(s=>s.trim()).filter(Boolean):v.manual
    }
    preview.querySelector('article').innerHTML=[...conflicts,...auto].map(k=>`<div><b data-origin="${k}">${esc(fields[k])}</b>${show(k,row)}</div>`).join('')
   }
   if(!n)cite(preview.querySelector('article'),picks)
   dlg.querySelector('#remaining').innerHTML=n?n+' da scegliere':'<button type="button" class="plain" id="viewMerge">Vedi anteprima</button>'
   if(!n)dlg.querySelector('#viewMerge').onclick=()=>{preview.open=true;preview.scrollIntoView({block:'start'})}
   dlg.querySelector('[data-action=pairMerge]').disabled=!!n
  }
  for(const box of dlg.querySelectorAll('.decision')){
   const k=box.dataset.field,manual=box.querySelector('.manual')
   box.oninput=update
   box.onclick=e=>{
    const button=e.target.closest('button[data-pick]')
    if(!button)return
    for(const opt of box.querySelectorAll('button[data-pick]'))opt.setAttribute('aria-pressed',String(opt===button))
    manual.hidden=button.dataset.pick!=='manual'
    if(!manual.hidden&&!manual.children.length){
     const isList=Array.isArray(a[k])
     const both=isList?[...new Set([...a[k],...c[k]])].join('; '):[a[k],c[k]].join(k==='hours'||k==='description'?'\n':' · ')
     manual.innerHTML=k==='terms'?[...new Set([...a[k],...c[k]])].map(t=>`<label><input type="checkbox" checked value="${esc(t)}"> ${esc(t)}</label>`).join(''):`<label>${isList?'Separa i valori con un punto e virgola':'Modifica il risultato'}<textarea>${esc(both)}</textarea></label>`
     manual.querySelector('textarea')?.focus()
    manual.scrollIntoView({block:'center'})
    }
    update()
   }
  }
  update()
  return async merge=>edit(merge?'merge':'separate',{ids:[a.row],peer:c.key,peerRev:other.rev,choices:merge?choices():{}})
 }
 let send=draw(0)

 return merge=>send(merge)
}
