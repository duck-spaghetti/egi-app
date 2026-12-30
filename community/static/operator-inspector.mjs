import {escapeHtml} from '/static/js/format.js'
import {pendingText} from './operator-reading.mjs'
import {linkSummary} from './operator-share.mjs'
const esc=x=>escapeHtml(String(x??''))
const names={name:'Servizio',organization:'Enti',description:'Descrizione',address:'Indirizzo',hours:'Orari',access:'Accesso',audience:'Destinatari',cost:'Costi',place:'Nome luogo',phone:'Telefono',email:'Email',site:'Sito',term:'Prestazione',kind:'Tipo nella fonte',need:'Bisogno',label:'Dicitura originale',stop:'Fermata',geo:'Posizione',mode:'Modalità',courseTimes:'Orari del corso'}
const title=s=>[s.name,s.edition,s.row?'Riga '+s.row:''].filter(Boolean).join(' · ')
const text=x=>x&&typeof x==='object'?Object.values(x).map(text).join(' · '):String(x??'')
const pathLabel=path=>path==='i18n › descrizione › it'?'Descrizione in italiano':path
const quote=r=>`<blockquote>${esc(text(r.quote))}<small>${esc(pathLabel(r.path))}</small>${r.editorial?`<small>Scelta del ${new Date(r.editorial.at).toLocaleDateString('it')} · ${esc(r.editorial.reason)}</small>`:''}</blockquote>`
export function facts(r){
 const keys=['name','organization','place','address','term','hours','access','audience','cost','phone','email','site','description']
 return keys.flatMap(k=>{
  const value=k==='address'?r.addressLine:k==='term'?r.terms:r[k]
  return (Array.isArray(value)?value:[value]).flatMap((v,i)=>v?[{key:Array.isArray(value)?k+':'+i:k,label:names[k],value:v}]:[])
 })
}
export function remaining(r){
 const covered=new Set(Object.values(r.sharedWith||{}).flat())
 const saved=Object.values(r.sharedExcerpt?.review||{})
 return {terms:r.sharedWith?r.terms.filter(t=>!covered.has(t)):[],saved,words:pendingText(r.sharedExcerpt?.quote||'',saved)}
}
export function sourceLinks(r,lookup){
 const {terms,saved,words}=remaining(r)
 const residual=[...terms,...words.map(t=>'«'+t+'»')]
 return `${residual.length?`<div class="residual"><strong>Ancora da chiarire</strong><p>${esc(residual.join(' · '))}</p>${r.reading?.length?`<button data-action="reading:one">Rivedi le proposte (${r.reading.length})</button>`:''}</div>`:''}
 ${saved.length?`<p>Annotazioni da collegare · ${saved.length}</p>`:''}${linkSummary(r,lookup)}`
}
export function origins(proof,key){
 const refs=proof.fields[key]||[]
 return {direct:refs.filter(r=>!r.compare),other:refs.filter(r=>r.compare)}
}
export function showEvidence(node,proof,r,focus){
 const all=facts(r)
 const first=all.find(f=>f.key===focus)||all.find(f=>f.key.startsWith(focus+':'))||all.find(f=>f.key.startsWith('term:'))||all[0]
 if(!first){node.innerHTML='<p>Consulta la riga originale.</p>';return}
 const draw=key=>{
  const {direct,other}=origins(proof,key)
  const list=refs=>[...new Set(refs.map(x=>x.source))].map(n=>`<div class="quote"><b>[${n}] ${esc(title(proof.sources[n-1]))}</b>${refs.filter(x=>x.source===n).map(quote).join('')}</div>`).join('')
  node.innerHTML=`<label>Informazione da verificare<select>${all.map(f=>`<option value="${f.key}" ${key===f.key?'selected':''}>${esc(f.label+' · '+String(f.value).slice(0,55))}</option>`).join('')}</select></label>
  ${list(direct)||'<p>Nessun passaggio collegato a questo valore.</p>'}
  ${other.length?`<details open><summary>Solo per confronto</summary>${list(other)}</details>`:''}
  <details><summary>Tutte le fonti · ${proof.sources.length}</summary>${proof.sources.map((s,i)=>`<p>[${i+1}] ${esc(title(s))}</p>`).join('')}</details>
  <button data-action="matrix">Confronta per campo</button>`
  node.querySelector('select').onchange=e=>draw(e.target.value)
 }
 draw(first.key)
}
export function matrix(r,proof){
 const columns=proof.sources.map((s,i)=>({n:i+1,s})).filter(({n})=>facts(r).some(f=>proof.fields[f.key]?.some(x=>x.source===n)))
 return `<p>${esc(r.name)} · Ogni colonna mostra i passaggi della fonte. Un trattino indica che manca un passaggio collegato.</p>
 <div class="matrixBox"><table><thead><tr><th>Scheda EGI</th>${columns.map(({s,n})=>`<th>[${n}] ${esc(title(s))}</th>`).join('')}</tr></thead><tbody>${facts(r).map(f=>`<tr><td><small>${f.label}</small>${esc(f.value)}</td>${columns.map(({n})=>`<td>${(proof.fields[f.key]||[]).filter(x=>x.source===n).map(x=>(x.compare?'<b>Solo per confronto</b>':'')+quote(x)).join('')||'—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
}
export function recipe(p,r){
 const kinds={flat:'Colonne del file',course_directory:'Corsi e sedi',service_directory:'Servizi e prestazioni',guide:'Voci della guida'}
 const verbs={import:'Importazione',edit:'Correzione',update:'Modifica collettiva',classify:'Classificazione',anchor:'Passaggio collegato',share:'Fonte condivisa',unshare:'Collegamento rimosso',reading:'Lettura della fonte',interpret:'Associazione delle prestazioni',undo:'Annullamento',defer:'Rinvio',resume:'Ripresa',ask:'Da chiedere all’ente',resolve:'Richiesta chiusa',merge:'Unione',separate:'Schede distinte',map:'Associazione colonne'}
 const history=p.history.filter(h=>h.rows?.includes(r.row)||h.action==='import').reverse()
 return `<h3>${esc(kinds[p.recipe]||p.source)}</h3><p>${esc(p.filename)} · Riga ${r.row}</p>
 ${p.recipe==='flat'?`${Object.entries(p.mapping).map(([k,v])=>`<p>${esc(v)} → ${esc(names[k]||({identity:'Identificativo',labels:'Prestazioni',city:'Comune',street:'Via',number:'Civico'})[k]||k)}</p>`).join('')}<button data-action="mapping">Associa colonne</button>`:'<p>Il formato della fonte è stato riconosciuto automaticamente.</p>'}
 <h3>Cronologia di questa riga</h3><small>Le correzioni manuali restano separate dalla ricetta.</small>
 ${history.map(h=>`<p class="historyLine"><b>${esc(verbs[h.action]||'Revisione della scheda')}</b><small>${new Date(h.at).toLocaleString('it')} · Revisione ${h.rev}</small>${h.action==='ask'?esc(h.note):''}</p>`).join('')}`
}
