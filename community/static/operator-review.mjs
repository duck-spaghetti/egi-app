import {escapeHtml as esc} from '/static/js/format.js'

export function reviewScope(proposals,visible,selected){
 const chosen=new Set(selected)
 const allowed=new Set(visible.filter(r=>!chosen.size||chosen.has(r.row)).map(r=>r.row))
 return proposals.map(g=>({...g,ids:g.ids.filter(id=>allowed.has(id))})).filter(g=>g.ids.length)
}

export function reviewDialog({prep,raw,data,modal,actions,options,b,dialog,api,done,visible,selection}){
 const groups=reviewScope(prep.proposals,visible,selection)
 const scope=selection.length?'Solo righe selezionate':'Solo righe visibili'
 if(!groups.length){
  modal('Rivedi prestazioni',`<p>Nessuna dicitura da rivedere nelle righe ${selection.length?'selezionate':'visibili'}. Puoi correggere le prestazioni aprendo una scheda.</p>${b('Chiudi','close')}`)
  return
 }
 const phrase=x=>prep.recipe==='guide'?x.replaceAll('_',' '):x
 const row=n=>prep.rows[n-1]
 const selected=new Map()
 const passage=i=>raw[i-1]?.i18n?.descrizione?.it?.trim()||raw[i-1]?.nome?.trim()||''
 const section=g=>prep.recipe==='guide'&&g.field==='kind'
 const countRows=n=>n===1?'1 scheda':n+' schede'
 const choice=g=>g.term||(g.contextual?'@context':'')
 let index=0,search='',only=false
 const picks=n=>selected.get(n)||{...groups[n],term:choice(groups[n]),ids:[...groups[n].ids]}
 function list(){
  modal('Rivedi prestazioni',`<p><b>${scope}.</b> Per ogni dicitura scegli una prestazione, oppure conservala solo nella fonte. Controlla l’effetto prima di salvare.</p>
   <div class="row wrap"><input type="search" class="grow" id="word" placeholder="Cerca nelle diciture" aria-label="Cerca nelle diciture">
   <label><input type="checkbox" id="missing"> Solo senza prestazioni</label></div>
   <div class="wordList"></div>
   <div class="row actions"><small class="grow" id="sum"></small>${b('Annulla','close','plain')}<button class="primary" id="effect">Controlla effetto</button></div>`)
  dialog.classList.add('reviewDialog')
  const q=dialog.querySelector('#word'),missing=dialog.querySelector('#missing'),box=dialog.querySelector('.wordList')
  q.value=search;missing.checked=only
  function count(){
   const ids=new Set([...selected.values()].flatMap(x=>x.ids))
   dialog.querySelector('#sum').textContent=ids.size?countRows(ids.size)+(ids.size===1?' selezionata':' selezionate'):'Seleziona le proposte da applicare'
   dialog.querySelector('#effect').disabled=!ids.size
  }
  function draw(){
   search=q.value;only=missing.checked
   box.innerHTML=groups.map((g,n)=>{
    const pick=picks(n),without=g.ids.filter(i=>!row(i).terms.length).length
    if(only&&!without||![g.label,g.kind,phrase(g.label),phrase(g.kind),pick.term].join(' ').toLowerCase().includes(search.trim().toLowerCase()))return ''
    return `<div class="wordRow">
    <input type="checkbox" data-choose="${n}" aria-label="Seleziona ${esc(phrase(g.label))} · ${esc(phrase(g.kind))}" ${selected.has(n)?'checked':''} ${!pick.term?'disabled':''}>
    <button class="word" data-word="${n}"><span><strong>${esc(phrase(g.label))}</strong> ${g.field==='kind'?(prep.recipe==='guide'?'· sezione':'· tipo di servizio'):''}</span>
    <small>${esc(g.kind!==g.label?g.kind+' · ':'')}${pick.ids.length===g.ids.length?'':pick.ids.length+' di '}${g.ids.length===1?'1 riga':g.ids.length+' righe'}${g.reused?' · già scelta':''}${without?' · '+without+' senza prestazioni':''}</small></button>
    <button data-word="${n}" class="meaning">${pick.term==='@context'?'Solo nella fonte':esc(pick.term||'Scegli…')} ›</button></div>`
   }).join('')||'<p>Nessuna dicitura da rivedere con questi filtri.</p>'
   count()
  }
  box.onchange=e=>{const n=+e.target.dataset.choose;if(e.target.checked)selected.set(n,picks(n));else selected.delete(n);count()}
  box.onclick=e=>{const el=e.target.closest('[data-word]');if(el){index=+el.dataset.word;customize()}}
  dialog.querySelector('#effect').onclick=async e=>{
   e.target.disabled=true
   const choices=[...selected.values()].map(g=>({...g,term:g.term==='@context'?'':g.term,
    ...(section(g)?{passages:Object.fromEntries(g.ids.map(i=>[i,passage(i)]))}:{})}))
   const payload={id:prep.id,rev:prep.rev,choices}
   try{
    const impact=await api('/interpret',payload)
    if(!box.isConnected||!dialog.open)return
    const details=(title,names)=>names.length?`<details><summary>${title} · ${names.length}</summary>${names.map(x=>`<p>${esc(x)}</p>`).join('')}</details>`:''
    modal('Prima di salvare',`<p>${countRows(impact.count)} ${impact.count===1?'interessata':'interessate'} · <strong>${impact.ready} pronte in ${esc(prep.source)}</strong></p>
    <p class="note">${!impact.gains.length?'Nessuna nuova scheda pronta':impact.gains.length===1?'1 diventa pronta':impact.gains.length+' diventano pronte'}.${impact.losses.length?' '+impact.losses.length+' tornano da verificare.':''} Il catalogo resta invariato.</p>
    ${impact.losses.length?'<p class="notice">Alcune schede potrebbero descrivere lo stesso servizio. Confrontale nel foglio.</p>':''}
    <details ${impact.count<=5?'open':''}><summary>Righe che modificherai · ${impact.count}</summary>${impact.outcomes.map(({row:i,state,why})=>`<p><b>${i}</b> · ${esc(row(i).name)}<br><small>${state==='ready'?'Pronta':esc(data.actions[state])+' · '+esc(why)}</small></p>`).join('')}</details>
    ${details('Da verificare',impact.losses)}${details('Nuove pronte',impact.gains)}
    <div class="compare">${choices.map(g=>`<div>${esc(phrase(g.label))} <small>${g.kind===g.label?'':esc(phrase(g.kind))+' · '}${g.ids.length===1?'1 riga':g.ids.length+' righe'}</small><br><b>→ ${esc(g.term||'Solo nella fonte')}</b></div>`).join('')}</div>
    <div class="row actions"><button id="backWords">Indietro</button><button class="primary" id="applyWords">Applica a ${countRows(impact.count)}</button></div>`)
    dialog.querySelector('#backWords').onclick=list
    dialog.querySelector('#applyWords').onclick=async evt=>{
     evt.target.disabled=true
     try{await api('/interpret',{...payload,token:impact.token}); await done()}
     catch(err){
      if(!evt.target.isConnected)return
      dialog.querySelector('.error').textContent=err.message
      const retry=document.createElement('button')
      retry.textContent='Ricarica il foglio'
      retry.onclick=()=>location.reload()
      evt.target.replaceWith(retry)
     }
    }
   }catch(err){dialog.querySelector('.error').textContent=err.message;e.target.disabled=false}
  }
  q.oninput=draw;missing.onchange=draw;draw()
 }
 function customize(){
  const g=groups[index],v=picks(index)
  const heading=section(g)
  const allowContext=g.field==='labels'&&g.ids.every(i=>row(i).terms.length)
  modal('«'+phrase(g.label)+'»',`<p>${esc(phrase(g.kind))} · ${g.ids.length} ${g.ids.length===1?'riga':'righe'} con questa dicitura</p>
   ${heading?'<p class="notice">È il titolo della sezione. Spunta solo le righe in cui il testo conferma la prestazione. Quel testo resterà collegato alla scelta.</p>':''}
   <label>Come interpretarla<select id="meaning">${options([['','Scegli…'],...(allowContext?[['@context','Conserva solo nella fonte']]:[]),...Object.keys(data.terms).sort().map(t=>[t,t])],v.term)}</select></label>
   <p class="note" id="termPath"></p>
   <div class="compare">${g.ids.map(i=>`<div><label><input name="include" type="checkbox" value="${i}" ${(!heading||selected.has(index))&&v.ids.includes(i)?'checked':''}> ${i} · ${esc(row(i).name)}</label><small>${esc(heading?passage(i):row(i).labels.join(' · ')||row(i).kind)}</small> ${b('Scheda e fonti','reviewCard:'+i,'plain')}</div>`).join('')}</div>
   <div class="row actions"><button id="backWords">Indietro</button><button id="saveWord" class="primary">Seleziona proposta</button></div>`)
  dialog.querySelector('#backWords').onclick=list
  const meaning=dialog.querySelector('#meaning')
  meaning.onchange=()=>{
   const paths=data.terms[meaning.value]||[]
   dialog.querySelector('#termPath').textContent=[...new Set(paths.map(pair=>pair.filter(Boolean).join(' › ')))].join(' · ')||(meaning.value?'La dicitura rimane negli originali.':'Scegli una prestazione per vederne la categoria.')
  }
  meaning.onchange()
  dialog.querySelector('#saveWord').onclick=()=>{
   const ids=[...dialog.querySelectorAll('input[name=include]:checked')].map(e=>+e.value)
   const term=dialog.querySelector('#meaning').value
   if(!ids.length||!term){dialog.querySelector('.error').textContent='Scegli una voce e almeno una riga.';return}
   selected.set(index,{...g,ids,term});list()
  }
 }
 list()
}

export function bindDialog({row,proof,labels,modal,options,dialog,save}){
 const cols=['name','organization','description','hours','access','audience','cost'].filter(k=>row[k]).map(k=>[k,labels[k]+' · '+row[k]])
 if(['mobile','remote','onsite'].includes(row.mode))cols.push(['mode','Modalità · '+({remote:'A distanza',onsite:'In presenza',mobile:'Itinerante'})[row.mode]])
 for(const key of ['terms','phone','email','site'])row[key].forEach((value,i)=>cols.push([(key==='terms'?'term':key)+':'+i,(labels[key]||'Prestazione')+' · '+value]))
 const fragments=[]
 for(const ref of Object.values(proof.fields).flat()){
  if(typeof ref.quote!=='string'||ref.editorial||!ref.quote.trim())continue
  if(!fragments.some(x=>x.source===ref.source&&x.path===ref.path&&x.quote===ref.quote))fragments.push(ref)
 }
 modal('Collega un passaggio',`<p>Seleziona il dato salvato e il testo che lo sostiene. Il collegamento sarà indicato come scelta editoriale.</p>
 <label>Dato della scheda<select id="targetField">${options(cols)}</select></label><div id="bound"></div>
 <label>Passaggio originale<select id="fromField">${options(fragments.map(({source,path,quote},i)=>[''+i,'['+source+'] '+proof.sources[source-1].name+' · '+path+' · '+quote.slice(0,66)]))}</select></label>
 <textarea id="literal" aria-label="Testo originale" rows="4" readonly></textarea>
 <small id="range">Puoi selezionare solo le parole utili nel testo qui sopra.</small>
 <label>Motivo del collegamento<input id="reason" maxlength="500" placeholder="Perché questo passaggio sostiene il dato?"></label>
 <div class="row actions"> <button id="unlink">Scollega</button><button data-action="close" class="plain">Annulla</button><button id="bind" class="primary">Salva collegamento</button></div>`)
 const el=k=>dialog.querySelector('#'+k)
 const text=el('literal')
 const ref=()=>fragments[+el('fromField').value]
 const quote=()=>text.selectionEnd>text.selectionStart?text.value.slice(text.selectionStart,text.selectionEnd):text.value
 text.onselect=()=>{el('range').textContent=text.selectionEnd>text.selectionStart?'Solo selezione · '+quote().length+' caratteri':'Passaggio intero'}
 el('fromField').onchange=()=>{text.value=ref()?.quote||'';text.setSelectionRange(0,0);text.onselect()}
 el('targetField').onchange=()=>{
  const existing=row.anchors?.[el('targetField').value]
  el('unlink').hidden=!existing
  el('bound').textContent=existing?'Collegamento attuale · '+existing.quote:''
  el('reason').value=existing?.reason||''
 }
 el('targetField').onchange();el('fromField').onchange()
 const submit=async(clear)=>{
  const target=el('targetField').value
  try{
   el('bind').disabled=el('unlink').disabled=true
   await save({target,clear,source:ref()?.source,path:ref()?.path,quote:quote(),reason:el('reason').value})
  }catch(err){dialog.querySelector('.error').textContent=err.message;el('bind').disabled=el('unlink').disabled=false}
 }
 el('bind').onclick=()=>submit(false)
 el('unlink').onclick=()=>submit(true)
}
