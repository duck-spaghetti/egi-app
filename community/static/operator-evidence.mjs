// Bind references to occurrences, never to a text search across the page.
import {escapeHtml as esc} from '/static/js/format.js'
import {unresolved} from './operator-card.mjs?v=22.6'
const unique=a=>[...new Set(a)]
const contacts=c=>['phone','email','site'].flatMap(k=>c[k].map((x,i)=>k+':'+i))
const termKeys=c=>c.terms.map((_,i)=>'term:'+i)
const labelKeys=(c,labels)=>labels.map(x=>'label:'+c.labels.indexOf(x))
const srcLabel=s=>[s.name,s.edition,s.row?'Riga '+s.row:''].filter(Boolean).join(' · ')
const description={
 category:'La categoria deriva dai percorsi delle prestazioni nella tassonomia EGI.',
 term:'La prestazione è una classificazione EGI. Sotto trovi le parole usate dalla fonte.',
 hours:'Giorni e fasce sono raggruppati solo se gli intervalli coincidono.',
 today:'Calcolo sugli orari settimanali, ora di Roma. Non verifica festività o aperture straordinarie.',
 address:'L’indirizzo è stato suddiviso in via, civico e comune. La verifica del civico è separata.',
 geo:'Controllo locale della posizione. Il riscontro di un civico non conferma l’ingresso.',
 stop:'La distanza in linea d’aria è calcolata dalla posizione della scheda alla fermata.',
 mode:'La modalità può dipendere da una scelta di chi ha preparato la scheda.',
 restricted:'La posizione è esclusa per tutelare il luogo. Nessun indirizzo viene mostrato.'
}
export function entries(proof,keys){
 const refs=keys.flatMap(k=>proof.fields[k]||[])
 return unique(refs.map(r=>JSON.stringify(r))).map(x=>JSON.parse(x))
}
const days=['lun','mar','mer','gio','ven','sab','dom']
export function scheduleRefs(proof,caption){
 const weekly=proof.fields.hours||[]
 const names=caption.toLowerCase().match(/lun|mar|mer|gio|ven|sab|dom/g)||[]
 if(caption.includes('–')&&names.length>1){
  for(const [,start,end] of caption.toLowerCase().matchAll(/(\w{3})–(\w{3})/g))
   names.push(...days.slice(days.indexOf(start),days.indexOf(end)+1))
 }
 const selected=weekly.filter(r=>names.includes(r.path.split(' › ').at(-1).slice(0,3).toLowerCase()))
 // Preserve alternative schedules from the other source, even in free text.
 return selected.some(x=>!x.compare)?{...proof,fields:{hours:weekly.filter(r=>selected.includes(r)||r.compare||r.editorial)}}:proof
}
function fragment(ref){
 const mark=x=>`<mark>${esc(String(x))}</mark>`
 const literal=x=>x===true?'Sì <small>Valore originale · true</small>':x===false?'No <small>Valore originale · false</small>':Array.isArray(x)?x.map(literal).join('<br>'):
  x&&typeof x==='object'?Object.entries(x).map(([k,v])=>esc(k)+' '+literal(v)).join(' · '):mark(x)
 const editorial=ref.editorial?`<p class="proofFlag">Scelta editoriale · ${esc(ref.editorial.reason)}<br><small>${esc(new Date(ref.editorial.at).toLocaleString('it'))} · sessione ${esc(ref.editorial.actor.slice(0,6))}</small></p>`:''
 return `<div class="passage">${editorial}<small>${esc(ref.path)}</small><blockquote>${literal(ref.quote)}</blockquote></div>`
}
function popup(origin,proof,label,refs,note,value){
 const dlg=document.createElement('dialog')
 dlg.className='proofDialog'
 dlg.setAttribute('aria-label','Fonti · '+label)
 const direct=refs.filter(r=>!r.compare),other=refs.filter(r=>r.compare)
 const quoteList=list=>unique(list.map(x=>x.source)).map(n=>`<section><b>[${n}] ${esc(srcLabel(proof.sources[n-1]))}</b>${list.filter(r=>r.source===n).map(fragment).join('')}</section>`).join('')
 const unavailable=!direct.length&&!refs.some(x=>x.path==='intestazione'||x.path.startsWith('contatti › telefoni'))&&note!==description.restricted&&note!==description.geo?
  '<p class="noQuote">'+(other.length?'Valore scelto in preparazione. I passaggi qui sotto servono per il confronto.':'Nessun passaggio originale associato a questo valore.')+'</p>':''
 const extra=other.length?`<details ${direct.length?'':'open'}><summary>${direct.length?'Altri valori originali':'Dati originali per il confronto'}</summary>${quoteList(other)}</details>`:''
 dlg.innerHTML=`<div class="proofHead"><div><small>Provenienza</small><h2>${esc(label)}</h2></div><button type="button" aria-label="Chiudi fonti">×</button></div>
 ${value?`<p class="proofValue">${esc(value)}</p>`:''}${note?`<p>${esc(note)}</p>`:''}${unavailable}${quoteList(direct)}${extra}`
 document.body.append(dlg)
 dlg.querySelector('button').onclick=()=>dlg.close()
 dlg.addEventListener('close',()=>{dlg.remove();if(origin.isConnected)origin.focus({preventScroll:true})},{once:true})
 dlg.showModal()
}
function badge(proof,keys,label,note='',value=''){
 const refs=entries(proof,keys)
 const direct=refs.filter(r=>!r.compare)
 const numbers=unique((direct.length?direct:refs).map(r=>r.source)).sort((a,b)=>a-b)
 const btn=document.createElement('button')
 btn.type='button'
 btn.className='fieldRef'+(!direct.length?' indirect':'')
 btn.textContent=numbers.length?'['+numbers.join(', ')+']':'ⓘ'
 btn.title='Provenienza · '+label
 btn.setAttribute('aria-label','Fonti · '+label+(numbers.length?' '+btn.textContent:''))
 btn.onclick=e=>{e.preventDefault();e.stopPropagation();popup(btn,proof,label,refs,note,value)}
 return btn
}
function listSources(proof,host){
 host.replaceChildren()
 proof.sources.forEach((s,i)=>{
  const item=document.createElement('div')
  item.className='proofSource'
  item.textContent='['+(i+1)+'] '+srcLabel(s)
  host.append(item)
 })
}
function decorate(card,c,proof){
 const one=s=>card.querySelector(s)
 const all=s=>[...card.querySelectorAll(s)]
 const add=(node,keys,label,note='',value='')=>{
  if(node)node.append(badge(proof,keys,label,note,value))
 }
 const safe=c.mode==='onsite'&&!c.protected&&!c.restrictedSite
 const restricted=c.protected||c.restrictedSite
 for(const [key,label] of [['instructions','Istruzioni comuni'],['phoneConflict','Telefoni discordanti']]){
  if(proof.fields[key]&&!restricted){
   const el=document.createElement('p');el.className='proofFlag';el.textContent=label+' '
   add(el,[key],label,'Verifica il testo prima di scegliere il dato da mostrare.')
   one('.cardBody').prepend(el)
  }
 }
 const termList=termKeys(c)
 const school=proof.recipe==='course_directory'
 add(one('.service-identity'),termList,'Categoria',description.category)
 add(one('.service-title'),[!c.sharedRefs&&c.place&&c.name.startsWith(c.place+' · ')?'place':c.name?'name':'organization'],'Nome',school?'Il nome del corso è ricavato dalle indicazioni di livello o dal testo della fonte.':'')
 const address=node=>add(node,safe?['address']:['mode'],safe?'Indirizzo':'Modalità',safe?description.address:restricted?description.restricted:description.mode)
 address(one('.service-where'))
 add(one('.service-organizers>span:last-child'),['organization'],'Ente')
 const status=one('.service-status:not(.unknown) strong')
 if(status)status.append(badge(scheduleRefs(proof,one('.r2-hours-today strong')?.textContent||''),['hours'],'Apertura adesso',description.today))
 const geo=node=>add(node,proof.fields.geo?['geo','address']:['address'],'Verifica della posizione',description.geo)
 geo(one('.geography-warning'))
 geo(one('.geoNote'))
 const conditions=['access','audience'].filter(k=>c[k])
 const contactList=contacts(c)
 const scope=c.scope&&c.scope!=='Servizio'?' Ambito della scheda · '+c.scope+'.':''
 add(one('[data-map-field-group="description"]'),['description'],'Descrizione')
 if(!c.hours&&proof.fields.courseTimes?.length){
  const node=one('#sec-orari [data-map-field-group="schedules"] p')
  if(node){
   node.textContent='Orari dei corsi da verificare. '
   const open=badge(proof,['courseTimes'],'Orari dei corsi','Le fonti indicano fasce per i corsi. Non è stato confermato un orario unico per questa sede.')
   open.textContent='Vedi orari '+open.textContent
   node.append(open)
  }
 }
 const addHours=(node,label,note)=>{
  if(!node)return
  const days=node.querySelector('strong')?.textContent||''
  node.append(badge(scheduleRefs(proof,days),['hours'],label,note))
 }
 addHours(one('.r2-hours-today'),'Orari di oggi',description.today)
 for(const node of all('[data-map-field]')){
  const ids=node.dataset.mapOccurrences.split(',').map(Number)
  switch(node.dataset.mapField){
   case 'prestations':{
    const keys=ids.map(i=>termList[i])
    add(node,keys,'Prestazione · '+c.terms[ids[0]],description.term)
    const words=unique(entries(proof,keys).filter(r=>r.editorial&&!r.compare&&typeof r.quote==='string'&&r.quote.length<95&&!c.terms.includes(r.quote)).map(r=>r.quote))
    if(words.length){
     const specific=document.createElement('small');specific.className='specificWords'
     specific.textContent='Nella fonte · '+words.join(' · ')
     node.append(specific)
    }
    break
   }
   case 'conditions':add(node,ids.map(i=>conditions[i]),conditions[ids[0]]==='access'?'Accesso':'Destinatari');break
   case 'costs':add(node,['cost'],'Costi');break
   case 'contacts':add(node,ids.map(i=>contactList[i]),'Recapito · '+(node.querySelector('.contact-row-text,p')?.firstChild?.textContent?.trim()||ids[0]+1),scope);break
   case 'schedules':{
    const p=node.querySelector('p')||node
    addHours(p,'Orari',(!school&&c.scope==='Servizio'?description.hours:'Orario riportato dalla fonte.')+scope)
    break
   }
  }
 }
 const arrival=one('#sec-arrivare p')
 if(arrival?.querySelector('strong'))add(arrival.querySelector('strong'),['place'],'Luogo')
 address(arrival)
 all('.stopRow').forEach((el,i)=>add(el.querySelector('b'),['stop:'+i],'Fermata · '+c.near.stops[i].name,description.stop))
 const review=one('.labelReview')
 if(school&&one('.originalLabels strong'))one('.originalLabels strong').textContent='Indicazioni ricavate dalla fonte'
 if(review){
  const first=review.querySelector('p:not(.needLine)')
  add(first,labelKeys(c,unresolved(c)),'Parole della fonte',school?description.term:'')
  add(review.querySelector('.needLine'),['need'],'Bisogno indicato')
 }
 add(one('.originalLabels'),['kind','need',...labelKeys(c,c.labels)],'Diciture originali',school?'Il nome del corso e i livelli sono ricavati dai testi acquisiti.':'')
 add(one('.categoryList'),termList,'Categorie',description.category)
 listSources(proof,one('[data-map-source-list]'))
 const index=one('#sec-fonti')
 index.querySelector('h3').textContent='Fonti · '+proof.sources.length
 const intro=one('#sec-fonti>p:not(.originalLabels)')
 if(intro)intro.textContent='I numeri accanto ai dati aprono i passaggi originali. Orari e disponibilità vanno verificati con il servizio.'
 const hint=document.createElement('button')
 hint.type='button'; hint.className='sourcesJump'
 hint.textContent='Fonti'
 hint.onclick=()=>{index.tabIndex=-1;index.focus({preventScroll:true});index.scrollIntoView({block:'start'})}
 const bar=card.parentElement.querySelector('.previewBar')
 if(bar)bar.insertBefore(hint,bar.querySelector('.badge'))
 else card.before(hint)
}
export async function citeCard(scroll,c,load){
 const card=scroll.querySelector('.nativeService')
 const notice=document.createElement('div')
 notice.className='proofLoading'
 notice.textContent='Controllo delle fonti…'
 card.querySelector('#sec-fonti').prepend(notice)
 const apply=async()=>{
  try{
   const proof=await load()
   if(!card.isConnected)return
   if(proof.key!==c.key)throw Error('Scheda non aggiornata.')
   decorate(card,c,proof)
   notice.remove()
  }catch(error){
   if(!card.isConnected)return
   notice.textContent='Fonti non disponibili. '+error.message+' '
   notice.setAttribute('role','alert')
   const retry=document.createElement('button')
   retry.type='button';retry.textContent='Riprova';retry.onclick=apply
   notice.append(retry);card.prepend(notice)
  }
 }
 await apply()
}
export function fieldKeys(c,k){
 if(k==='terms')return termKeys(c)
 if(['street','number','postal','city','province','country'].includes(k))return ['address']
 if(['phone','email','site'].includes(k))return c[k].map((_,i)=>k+':'+i)
 if(k==='scope')return ['hours',...contacts(c)]
 return [k]
}
export async function citeEditor(form,c,load){
 try{
  const proof=await load()
  if(!form.isConnected)return
  const head=form.querySelector('#termEditor>strong')
  head.after(badge(proof,[...termKeys(c),...labelKeys(c,c.labels),'kind','need'],'Prestazioni e fonte',description.term))
  for(const el of [...form.elements]){
   if(!el.name||['remove','term','confirmed','precise','note','operational','distinct','lat','lon'].includes(el.name))continue
   const label=el.closest('label')
   if(!label||!c[el.name]?.length)continue
   const text=label.firstChild.textContent.trim()
   const button=badge(proof,fieldKeys(c,el.name),text,'Confronto con il valore salvato prima delle modifiche in corso.')
   const line=document.createElement('div')
   line.className='editCaption';line.append(label.firstChild,button)
   label.before(line);el.setAttribute('aria-label',text)
  }
  const sources=document.createElement('details')
  sources.innerHTML='<summary>Fonti della scheda</summary><div></div>'
  listSources(proof,sources.lastChild)
  form.querySelector('.actions').before(sources)
 }catch(error){
  if(form.isConnected)form.querySelector('#termEditor').append(' Fonti non disponibili. '+error.message)
 }
}


// The proposal is still a draft. Keep both inputs as context for manual composition.
export function citePair(root,rows,load,labels){
 let combined
 const ready=Promise.all(rows.map(load)).then(proofs=>{
  if(!root.isConnected)return
  const sources=[],sides=proofs.map((proof,i)=>{
   const ids=proof.sources.map(src=>{
    const existing=sources.findIndex(s=>s.name===src.name&&s.row===src.row&&s.edition===src.edition)
    return existing<0?sources.push(src):existing+1
   })
   return k=>entries(proof,fieldKeys(rows[i],k)).map(x=>({...x,source:ids[x.source-1]}))
  })
  combined={sources,sides}
  const index=document.createElement('details')
  index.innerHTML='<summary>Fonti delle due schede</summary><div></div>'
  listSources(combined,index.lastChild)
  root.after(index)
  for(const node of root.querySelectorAll('[data-origin]')){
   const k=node.dataset.origin
   const side=node.dataset.side
   const both=side===undefined?sides.flatMap(f=>f(k)):sides[+side](k)
   const proof={sources,fields:{both}}
   node.append(badge(proof,['both'],labels[k]+(side===undefined?'':' · '+'AB'[side]),side===undefined?'Confronta le dichiarazioni delle due righe prima di scegliere.':''))
  }
 }).catch(error=>{if(root.isConnected)root.append('Fonti non disponibili. '+error.message)})
 return async(article,picks)=>{
  await ready
  if(!combined||!article.isConnected)return
  for(const node of article.querySelectorAll('[data-origin]')){
   if(node.querySelector('.fieldRef'))continue
   const k=node.dataset.origin,choice=picks[k]
   const values=combined.sides.flatMap((f,i)=>choice&&typeof choice==='string'&&choice!=='ab'[i]?[]:f(k))
   const manual=typeof choice==='object'
   const proof={sources:combined.sources,fields:{values:manual?values.map(x=>({...x,compare:true})):values}}
   node.append(badge(proof,['values'],labels[k],manual?'Composizione manuale. Controlla i valori originali prima di confermare.':''))
  }
 }
}

// Scan individual values so one imported phone cannot vouch for a second, edited one.
export function editorialFields(card,proof){
 const keys=['name','organization','description','hours','access','audience','cost','phone','email','site','terms']
 if(card.mode==='onsite')keys.push('place','street')
 return keys.filter(k=>card[k]?.length&&fieldKeys(card,k).some(key=>
  !proof.fields[key]?.some(ref=>!ref.compare&&(key!=='address'||ref.path!=='Città'))))
}
export async function checkProposals(host,diff,lookup,load,labels){
 const status=host.querySelector('[data-check]')
 const rows=[...host.querySelectorAll('.compareActions')]
 const pending=diff.map(({card,previous},index)=>({card,previous,index,prep:lookup.get(card.key).prep}))
  .filter(({card,previous,prep})=>previous||card.merged?.length||prep.history.some(h=>h.rows.includes(card.row)))
 if(!pending.length)return true
 let failed=false
 status.hidden=false
 status.textContent='Controllo le fonti delle schede modificate…'
 const flagged=[]
 async function scan(){
  while(pending.length&&status.isConnected&&host.open){
   const {card,prep,index}=pending.shift()
   let text
   try{
    const fields=editorialFields(card,await load(card,prep))
    if(!fields.length)continue
    text='Senza riscontro diretto · '+fields.map(k=>k==='terms'?'Prestazioni':labels[k]).join(', ')
   }catch{ failed=true; text='Controllo delle fonti non riuscito. Riapri il confronto.' }
   const note=document.createElement('p')
   note.className='proofFlag'
   note.textContent=text
   rows[index].before(note)
   flagged.push(index)
  }
 }
 await Promise.all([scan(),scan()])
 if(!status.isConnected||!host.open)return
 if(!flagged.length){status.hidden=true;return true}
 flagged.sort((a,b)=>a-b)
 const jump=document.createElement('button')
 const count=document.createElement('span')
 let index=0
 jump.type='button'
 jump.textContent=flagged.length===1?'Vedi la scheda':'Vedi la prima'
 jump.onclick=()=>{
  const target=rows[flagged[index]].lastElementChild
  const block=target.parentElement.parentElement
  const list=block.parentElement
  list.scrollTop+=block.getBoundingClientRect().top-list.getBoundingClientRect().top
  target.focus({preventScroll:true})
  if(flagged.length>1){
   count.textContent=' · '+(index+1)+' di '+flagged.length
   index=(index+1)%flagged.length
   jump.textContent=index?'Vedi la prossima':'Torna alla prima'
  }
 }
 status.replaceChildren(flagged.length===1?'1 scheda con fonti da verificare ':flagged.length+' schede con fonti da verificare ',count,jump)
 if(failed){
  status.append(' Controllo incompleto. Annulla e riapri il confronto.')
  return false
 }
 const confirm=document.createElement('label')
 const check=document.createElement('input')
 check.type='checkbox'
 check.onchange=()=>{host.querySelector('[data-action="activate"]').disabled=!check.checked}
 confirm.append(check,' Includi nella mappa privata anche i dati senza riscontro diretto')
 status.append(confirm)
 return false
}
