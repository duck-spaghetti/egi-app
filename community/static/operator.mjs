import {mappingDialog,catalogPoints,previewMap} from './operator-plans.mjs'
let readMapping
import {facts,sourceLinks,matrix,showEvidence,recipe} from './operator-inspector.mjs'
import {readingQueue,readDialog} from './operator-reading.mjs'
import {reviewDialog,bindDialog} from './operator-review.mjs'
import {citeCard,citeEditor,checkProposals} from './operator-evidence.mjs?v=22.6'
import {serviceHTML,bindSections,classification,unresolved} from './operator-card.mjs?v=22.6'
import {drawGrid,hideTip} from './operator-grid.mjs?v=22.6'
import {linkSummary,shareDialog} from './operator-share.mjs'
import {pairDialog} from './operator-pair-ui.mjs'
let lookup,confirmPair
import {comparePositions} from './egi-map.mjs'
const $=q=>document.querySelector(q), $$=q=>[...document.querySelectorAll(q)]
const main=$('main'), dialog=$('dialog')
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const display=x=>Array.isArray(x)?x.join(' · '):x&&typeof x==='object'?JSON.stringify(x):String(x??'')
const b=(title,act,cl='',attrs='')=>`<button type="button" class="${cl}" data-action="${esc(act)}" ${attrs}>${esc(title)}</button>`
function scoped(path){
 if(!unified||!path.startsWith(desk+'/'))return path
 const url=new URL(path,location.origin)
 for(const key of ['lang','catalogue_id','territory_id']){
  if(params.has(key)&&!url.searchParams.has(key))url.searchParams.set(key,params.get(key))
 }
 return url.pathname+url.search
}
const link=(text,path,cl='btn')=>`<a class="${cl}" href="${esc(scoped(path))}">${esc(text)}</a>`
const close=b('×','close','close plain','aria-label="Chiudi"')
const icon=`<span class="icon"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9H21M3 15H21M10 9V21"/></svg></span>`
const {page:section,uid,library,desk,csrf,sheet:sheetMode,unified}=document.body.dataset
const params=new URLSearchParams(location.search)
const root=unified?desk+'/api/worksheet':'/api/worksheet'
const route=p=>library+'/'+p.id
const sheet=p=>route(p)+'/foglio'
const names={ready:'Pronta',classify:'Prestazione',geo:'Posizione',delivery:'Accesso',evidence:'Offerta',source:'Solo fonte',duplicate:'Doppione?',later:'Rinviata',pending:'In corso'}
const labels={name:'Nome servizio',organization:'Enti',description:'Descrizione',street:'Via',number:'Civico',city:'Comune',place:'Nome luogo',phone:'Telefoni',email:'Email',site:'Siti',access:'Accesso',hours:'Orari',audience:'Destinatari',cost:'Costi',note:'Prova o motivazione',lat:'Latitudine',lon:'Longitudine'}
const groups=[
 ['Luogo','addressLine',[['Nome luogo','place'],['Via','street'],['Civico','number'],['Comune','city'],['Posizione','geo'],['Mezzi vicini','stops']]],
 ['Prestazioni','terms',[['Categoria','categories'],['Prestazioni EGI','terms'],['Parole della fonte','labels']]],
 ['Orari','hours',[['Orari dichiarati','hours'],['Ambito','scope']]],
 ['Contatti','contacts',[['Telefoni','phone'],['Email','email'],['Siti','site'],['Ambito','scope']]],
 ['Accesso','access',[['Procedura','access'],['Modalità','modeLabel']]],
 ['Servizio','description',[['Descrizione','description'],['Tipo nella fonte','kind']]],
 ['Destinatari','audience',[['Requisiti','audience']]],['Costi','cost',[['Indicazioni','cost']]],
 ['Enti','organization',[['Organizzazioni partecipanti','organization']]],
 ['Fonte','source',[['Fonte','source'],['Edizione','edition'],['Riga','row'],['Motivo','why']]]]
let closeMap,data,p,u,raw,visible=[],poll,timer,busy=false
async function api(url,body){
 const res=await fetch(root+url,body?{method:'POST',headers:{'Content-Type':'application/json',...(unified?{'X-EGI-CSRF':csrf}:{})},body:JSON.stringify(body)}:{}).catch(()=>{throw Error('Preview locale non raggiungibile. Le modifiche salvate restano sul computer. Riprova tra poco.')})
 const result=await res.json().catch(()=>({}))
 if(!res.ok){
  if(unified&&res.status===422)throw Error('Controlla i valori richiesti e il formato della fonte.')
  if(unified&&res.status===503)throw Object.assign(Error('Risorsa non disponibile. Riprova senza modificare la richiesta.'),{status:503})
  if(unified&&res.status===409)throw Error('La preparazione è cambiata. Riaprila prima di confermare.')
  if(unified&&[401,403].includes(res.status))throw Error('Accesso non disponibile. Controlla la sessione e i permessi.')
  throw Error(result.detail||'Operazione non riuscita. Riprova.')
 }
 return result
}
function loadProof(c,prep,cat){
 const query=new URLSearchParams({key:c.key,...(cat?{catalog:cat.id,version:cat.version}:{rev:prep.rev})})
 return api('/evidence?'+query).then(proof=>{
  if(proof.key!==c.key||(cat?proof.version!==cat.version||proof.catalog!==cat.id:proof.rev!==prep.rev))throw Error('Riapri la scheda per aggiornare le fonti.')
  return proof
 })
}
function toast(text){
 const node=$('#toast');node.textContent=text;node.hidden=false;clearTimeout(timer);timer=setTimeout(()=>node.hidden=true,3200)
}
function modal(title,html){
 hideTip();dialog.onscroll=null;dialog.removeAttribute('aria-label');dialog.className='';dialog.onchange=null;dialog.scrollTop=0
 dialog.innerHTML=`<div class="row between"><h2>${esc(title)}</h2>${close}</div>${html}<p class="error" role="alert"></p>`
 if(!dialog.open)dialog.showModal()
}
const actions=(text,action)=>`<div class="row actions">${b('Annulla','close','plain')}${b(text,action,'primary')}</div>`
const counts=p=>{const total=p.rows.length-(p.counts.source||0),ready=p.counts.ready||0;return {total,ready,left:total-ready}}
const included=p=>new Set(data.catalogs.flatMap(c=>c.items.filter(x=>x.prep===p.id).map(x=>x.key)))
const next=p=>['classify','duplicate','delivery','geo','evidence','later','source'].find(k=>p.counts[k])
function stats(p){
 const {total,ready,left}=counts(p)
 return `<div><div class="stats">${[[total,'Schede EGI'],[ready,'Pronte'],[left,'Da lavorare']].map(([n,l],i)=>`<div><b class="${i===1?'good':''}">${n}</b><span>${l}</span></div>`).join('')}</div><div class="bar"><div style="width:${100*ready/(total||1)}%"></div></div></div>`
}
const prepName=p=>p.displayName||p.source
function prepMenu(p){
 const id='menu-'+p.id
 return `<button class="prepMore" type="button" aria-label="Azioni per ${esc(prepName(p))}" popovertarget="${esc(id)}" style="anchor-name:--${esc(id)}">•••</button>
 <div popover id="${esc(id)}" class="prepMenu" style="position-anchor:--${esc(id)}">
 ${b('Rinomina','rename:'+p.id,'plain')}${b('Elimina','trash:'+p.id,'plain danger')}</div>`
}
function card(p){
 const k=next(p),n=included(p).size
 return `<article class="card"><div class="row">${icon}<div class="grow"><h2>${link(prepName(p),route(p),'')}</h2><small>${p.rows.length} righe originali ${p.edition?' · '+esc(p.edition):''}</small></div><span class="badge ${p.pending?'pending':n?'ready':''}">${p.pending?'Analisi':n?n+' nei cataloghi':'In lavorazione'}</span>${prepMenu(p)}</div>${stats(p)}
 <div class="row between"><span>${p.pending?'Controllo degli indirizzi in corso…':k?esc(data.actions[k]):!p.rows.length?'Preparazione vuota':'Tutto pronto'}</span>${!p.pending&&k?link(p.counts[k]+' →',sheet(p)+'?group='+k,'plain'):''}</div>
 <footer class="row between">${link('Consulta',route(p),'plain')}${link('Apri foglio →',sheet(p),'btn primary')}</footer></article>`
}
function home(){
 const active=data.preps.filter(x=>!x.trashed)
 const trash=data.preps.filter(x=>x.trashed)
 const last=active.find(x=>x.id===localStorage.getItem('lastSheet'))
 const shared=active.flatMap(x=>x.rows.filter(r=>r.sharedWith&&!r.protected&&!r.restrictedSite).map(r=>({x,r})))
 const reviewCount=active.reduce((n,x)=>n+x.rows.filter(r=>r.state==='classify'&&r.lastCheck).length,0)
 const count=active.reduce((a,x)=>a+counts(x).ready,0)
 const original=active.reduce((a,x)=>a+x.rows.length,0)
 const stage=active.filter(x=>x.pending).length
 const guides=active.filter(x=>x.recipe==='guide')
 const sources=active.filter(x=>x.recipe!=='guide')
 const progress=stage?'Analisi di '+stage+' fogli ancora in corso':count+' pronte su '+active.reduce((a,x)=>a+counts(x).total,0)+' schede · '+original.toLocaleString('it')+' righe originali'
 const menu=guides.length?`<section class="guideShelf"><div class="row between"><div class="grow"><h2>DOVE 2027</h2><small>${guides.length} capitoli · ${guides.reduce((a,x)=>a+x.rows.length,0).toLocaleString('it')} righe originali</small></div></div>
 ${guides.map(x=>`<div class="chapterRow">${link(x.displayName||x.source.split(' · ').at(-1),route(x),'plain')}<span>${counts(x).total} schede</span><strong>${x.pending?'Analisi…':counts(x).ready+(counts(x).ready===1?' pronta':' pronte')}</strong><span>${counts(x).left} da lavorare</span>${link('Apri foglio →',sheet(x),'plain')}${prepMenu(x)}</div>`).join('')}</section>`:''
 main.innerHTML=`<div class="page"><div class="row between"><div><h1>Preparazioni</h1><p class="intro">${active.length?progress:unified?'Crea un foglio privato per iniziare.':'Carica il primo file per iniziare.'}</p></div>${active.length||unified?b('＋ Nuova preparazione','upload','primary'):''}</div>
 <details class="recent"><summary>Segnalazioni individuali · ${data.inboxes.reduce((n,x)=>n+x.count,0)} assegnazioni in attesa</summary>
 ${data.inboxes.map(x=>link(x.label+' · '+x.count,(unified?desk+'/coda':'/community/moderazione')+'?inbox='+encodeURIComponent(x.id),'btn')).join(' ')}</details>
 ${last?`<div class="recent row between"><span>Ultimo foglio · <b>${esc(prepName(last))}</b></span>${link('Continua →',sheet(last),'plain')}</div>`:''}
 ${active.length?`<div class="cards">${sources.map(card).join('')}</div>`:`<div class="box empty">${icon}${unified?'<h2>La tua libreria è vuota</h2><p class="muted">Solo chi ha i permessi può aprire il foglio. Salvare una versione non la pubblica.</p>':`<h2>Inizia da un file</h2><p class="muted">EGI prepara le schede e ti mostra cosa resta da decidere. L’originale resta intatto.</p>${b('＋ Carica file','upload','primary')}<p class="muted">CSV o JSON</p>`}</div>`}
 ${shared.length||reviewCount?`<section class="shortcuts">
 ${shared.length?`<details><summary>Fonti condivise · ${shared.length}</summary>
 <p>Apri una voce per vedere le schede collegate e le informazioni ancora da attribuire.</p>
 ${shared.map(({x,r})=>`<a class="sourceJump" href="${sheet(x)}?focus=${r.row}&amp;panel=source"><span><strong>${esc(r.name)}</strong><small>${esc(x.source)} · Riga ${r.row}</small></span><span>${Object.keys(r.sharedWith).length} schede →</span></a>`).join('')}</details>`:''}
 ${reviewCount?link('Ultimo controllo · '+reviewCount+' da classificare →',library+'/tassonomia','plain'):''}</section>`:''}
 ${menu}
 ${trash.length?`<details class="recent" id="preparation-trash"><summary>Cestino · ${trash.length}</summary>
 ${trash.map(x=>`<div class="row between wrap"><span>${esc(prepName(x))}</span><div class="row wrap">
 ${b('Ripristina','restore:'+x.id,'plain')}${data.can_purge?b('Elimina definitivamente','purge:'+x.id,'plain danger'):''}
 </div></div>`).join('')}</details>`:''}
 <div class="row between spaced wrap"><small>Salvataggio automatico</small></div></div>`
}
function upload(){
 if(unified){
  modal('Nuova preparazione',`<p>Inizia con un foglio vuoto. Potrai aggiungere fonti e schede in seguito.</p>
   <label>Nome della preparazione<input id="prepName" maxlength="120" required autocomplete="off"></label>
   ${actions('Crea e apri il foglio','blank')}
   <hr><h3>${document.body.dataset.archive?'Carica o riprendi da un file':'Riprendi da un file già acquisito'}</h3>
   <p>Seleziona un originale CSV o JSON fino a 8 MB. Confrontiamo l’impronta con le fonti che puoi consultare.</p>
   <label>File originale<input type="file" id="known-file" accept=".csv,.json"></label><div id="matching" aria-live="polite"></div>
   <p class="muted">${document.body.dataset.archive?'Il file resta sul dispositivo fino alla conferma del caricamento.':'Per un file nuovo serve prima una consegna verificata all’archivio.'}</p>`)
  $('#known-file').onchange=async event=>{
   const target=$('#matching')
   try{
    const {matchOriginal}=await import('./document-table.mjs')
    await matchOriginal(event.target.files[0],{api,data,sheet,esc,link,target,scoped,openTrash:async()=>{
     dialog.close()
     try{await refresh()}catch(error){toast(error.message);return}
     const trash=$('#preparation-trash')
     if(!trash)return
     trash.open=true
     trash.querySelector('summary').focus()
     trash.scrollIntoView({block:'nearest'})
    }})
   }catch(e){target.textContent=e.message}
  }
  $('#prepName').dataset.request=crypto.randomUUID()
  $('#prepName').focus()
  return
 }
 modal('Nuova preparazione',`<p>Carica il file originale. Puoi controllare e correggere le schede prima di aggiungerle al catalogo.</p><label>File CSV, JSON o GeoJSON<input type="file" id="file" accept=".csv,.json,.geojson" multiple></label><small>Puoi selezionare insieme il file dei servizi e la sua mappa, se disponibile.</small>${actions('Prepara schede','import')}`)
}
async function send(){
 const chosen=[...$('#file').files]
 if(!chosen.length)throw Error('Scegli un file per iniziare.')
 const files=await Promise.all(chosen.map(async f=>{
  const data=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result.split(',')[1]);reader.onerror=fail;reader.readAsDataURL(f)})
  return {name:f.name,data}
 }))
 const x=await api('/import',{files})
 location.assign(library+'/'+x.id+'/foglio'+(x.existing?'?resume=1':''))
}
function overview(){
 const orgs=[...new Set(p.rows.map(r=>r.organization).filter(Boolean))].sort()
 main.innerHTML=`<div class="page">${link('‹ Preparazioni',library,'plain')}<div class="row between"><h1>${esc(prepName(p))}</h1>${link('Apri foglio →',sheet(p),'btn primary')}</div>
 <article class="box stack">${stats(p)}<p>${p.rows.length} righe originali · ${p.counts.source||0} senza scheda · ${p.rows.filter(r=>r.point&&r.name).length} schede con posizione</p>
 ${Object.keys(p.counts).map(k=>link(data.actions[k]+' ('+p.counts[k]+')',sheet(p)+'?group='+k,'line')).join('')}
 <details><summary>File e provenienza</summary>${link(p.filename,root+'/file/'+p.id)} ${p.extra?link('Mappa della fonte',root+'/file/'+p.extra):''}<p>${esc(p.edition)} · ${esc(p.recipe)} · ${esc(p.rows.length)} righe</p>${p.extra?['Univoco','Ambiguo','Assente'].map(k=>esc(k)+' · '+p.rows.filter(r=>r.crosswalk===k).length).join(' / '):''}</details>
 <details><summary>Enti citati (${orgs.length})</summary>${orgs.map(x=>link(x,sheet(p)+'?q='+encodeURIComponent(x),'line')).join('')}</details>
 <details><summary>Cronologia</summary>${p.history.slice().reverse().map(h=>`<p>${new Date(h.at).toLocaleString('it')} · ${({rename:'Rinominata',trash:'Spostata nel cestino',restore:'Ripristinata',reading:'Prestazioni dal testo',excerpt:'Attività da collegare',reread:'Aggiornamento delle regole',interpret:'Revisione prestazioni',anchor:'Collegamento alla fonte',edit:'Correzione',import:'Caricamento',classify:'Prestazione',map:'Associazioni colonne',link:'Collegamento',merge:'Unione',share:'Fonte condivisa',unshare:'Fonte scollegata',separate:'Schede distinte',update:'Modifica collettiva',undo:'Annullamento',resume:'Ripresa',defer:'Rinvio'})[h.action]} ${esc(h.term)} · ${h.rows.length?'Righe '+h.rows.join(', '):''} ${esc(h.note)}</p>`).join('')}</details></article></div>`
}
function decorated(r,prep=p){
 const addressLine=r.protected||r.restrictedSite?'Da verificare':r.mode==='remote'?'A distanza':r.mode==='mobile'?'Itinerante':[r.street,r.number,r.city].filter(Boolean).join(' ')||r.address
 return {...r,...(r.protected||r.restrictedSite?{street:'',number:'',place:'',geo:'Posizione esclusa'}:{}),addressLine,contacts:[...r.phone,...r.email,...r.site],categories:[...new Set(r.terms.flatMap(t=>data.terms[t]?.map(x=>x[0])||[]))],
 stops:r.protected||r.restrictedSite?[]:r.near?.stops.map(s=>s.name+' '+s.metres+' m'),source:prep.source,edition:prep.edition,modeLabel:{onsite:'In presenza',check:'Da chiarire',remote:'A distanza',mobile:'Itinerante'}[r.mode]}
}
function save(){
 if(u&&p)localStorage.setItem('operator:'+p.id,JSON.stringify(u))
}
window.addEventListener('pagehide',()=>{if($('.grid'))remember()})
function remember(){
 const g=$('.grid')
 if(g&&u){u.y=g.scrollTop;u.x=g.scrollLeft;save()}
}
function group(k){
 u.group=k;u.panel='source';u.field='';u.y=0;u.x=0;u.detail=0;u.selected=[];u.exact='';u.last=false;u.q='';if(k!=='all')u.tab='egi';u.skip=false;if(innerWidth<900)u.filters=false;renderSheet()
}
const partial=r=>!!(r.terms.length&&unresolved(r).length&&r.state!=='source')
const sharedRow=r=>!!(r.sharedRefs||r.sharedWith)
const filtered=r=>(!u.last||r.lastCheck)&&(u.group==='ask'?!!r.question:u.group==='suggested'?!!r.reading?.length&&r.state==='classify':u.group==='shared'?sharedRow(r):u.group==='partial'?partial(r):u.group==='work'?!['ready','source'].includes(r.state):u.group==='all'?(u.tab!=='egi'||r.state!=='source'):r.state===u.group)
function filters(){
 const countsByGroup={...p.counts,all:u.tab==='egi'?counts(p).total:p.rows.length,work:counts(p).left,
  shared:p.rows.filter(sharedRow).length,partial:p.rows.filter(partial).length,ask:p.rows.filter(r=>r.question).length,
  suggested:p.rows.filter(r=>r.state==='classify'&&r.reading?.length).length}
 const icons={ready:'✓',duplicate:'⇄',classify:'?',delivery:'↳',geo:'◎',evidence:'≡',later:'◷'}
 const title={all:u.tab==='egi'?'Tutte le schede':'Tutte le righe',work:'Da lavorare',duplicate:'Possibili doppioni',classify:'Da classificare',geo:'Posizione',delivery:'Accesso',evidence:'Offerta',source:'Solo originale',later:'Rinviate',shared:'Fonti condivise',partial:'Parole da verificare',ask:'Da chiedere all’ente',suggested:'Con proposta'}
 const list=keys=>keys.filter(k=>countsByGroup[k]||u.group===k).map(k=>
  `<button aria-pressed="${u.group===k}" class="${u.group===k?'on':''}" data-action="group:${k}"><span>${icons[k]?`<i aria-hidden="true">${icons[k]}</i>`:''}${title[k]||data.actions[k]}</span><b>${countsByGroup[k]||0}</b></button>`).join('')
 const extra=list(['suggested','shared','partial','source','ask'])
 return `<aside class="filters"><div class="row between"><h3>Filtri</h3>${b('×','filters','plain close','aria-label="Chiudi filtri"')}</div>
 ${list(['all','ready','work'])}<div class="eyebrow">Da controllare</div>
 ${list(['duplicate','classify','delivery','geo','evidence','pending','later'])}
 ${['duplicate','classify'].includes(u.group)?`<label class="lastCheck"><input type="checkbox" id="lastCheck" ${u.last?'checked':''}> Solo ultimo controllo (${p.rows.filter(r=>r.state===u.group&&r.lastCheck).length})</label>`:''}
 ${extra?'<div class="eyebrow">Approfondisci</div>'+extra:''}</aside>`
}
function proposalGroup(){
 const rows=p.rows.filter(r=>r.state==='classify'&&r.suggestion)
 const size=r=>rows.filter(s=>s.suggestion===r.suggestion&&s.kind===r.kind&&display(s.labels)===display(r.labels)).length
 return rows.sort((a,b)=>size(b)-size(a))[0]
}
function guidance(){
 const k=next(p),n=counts(p).ready,inc=included(p)
 const available=p.rows.filter(r=>r.state==='ready'&&!inc.has(r.key)).length
 const proposal=proposalGroup()
 if(!u.guide||u.tab==='raw')return ''
 if(p.recipe==='flat'&&!p.history.some(h=>h.action==='map')&&(!p.mapping.name||p.columns.some(c=>!Object.values(p.mapping).includes(c))))return `<div class="guide row between">Controlla come usare le colonne del file.${b('Scegli colonne','mapping','primary')}</div>`
 if(p.pending)return `<div class="guide row">Controllo degli indirizzi in corso. Puoi già lavorare sul foglio.</div>`
 let title='',sub='',cta=''
 if(u.detail&&p.rows[u.detail-1]){
  const r=p.rows[u.detail-1]
  if(r.question)return '<div class="guide row">Da chiedere all’ente · Puoi continuare con le altre schede.</div>'
  if(u.panel==='edit')return '<div class="guide row">Correggi i campi e salva. La mappa resta invariata.</div>'
  if(u.panel==='source')return '<div class="guide row">Controlla il testo originale per ogni informazione. Gli orari restano specifici del servizio.</div>'
  if(u.panel==='recipe')return '<div class="guide row">Consulta la cronologia della riga selezionata.</div>'
  if(r.state!=='ready')return `<div class="guide row"><strong>${esc(({classify:'Quale prestazione è descritta?',duplicate:'È lo stesso servizio?',geo:'La posizione è precisa?',delivery:'Come si accede?',evidence:'Quale attività conferma la fonte?'})[r.state]||data.actions[r.state])}</strong>${b('Leggi la fonte','panel:source','plain')}</div>`
  return ''
 }
 if(u.group==='ask'){
  title='Da chiedere all’ente';sub='Usa l’occhio nella colonna del nome per rileggere il dubbio o chiudere la richiesta.';cta=b('Vai alla prima riga','first','primary')
 }else if(u.group==='suggested'){
  title='Quali prestazioni sono indicate nel testo?';sub='Conferma solo le voci che hai verificato.';cta=b('Rivedi le proposte','reading:group','primary')
 }else if(u.group==='shared'&&!u.skip){
  title='Quali informazioni restano da attribuire?';cta=b('Vedi collegamenti','firstSource','primary');sub='Usa «Vedi collegamenti» per vedere o scollegare i riferimenti. Gli orari e i recapiti restano separati.'
 }else if(u.group==='partial'&&!u.skip){
  title='Confronta le prestazioni con la fonte';sub='Alcune parole non hanno una corrispondenza automatica. Puoi lasciare la scheda così com’è.'
  cta=(p.proposals.length?b('Rivedi insieme','words','primary'):'')+b(u.detail?'Rivedi la prossima':'Rivedi la prima','firstTerms')
 }else if(u.group!=='all'&&u.group!=='ready'&&p.counts[u.group]&&!u.skip){
  title=data.actions[u.group];sub='Usa l’occhio nella colonna del nome per vedere la fonte e correggere la scheda.'
  if(u.group==='classify'&&p.rows.some(r=>r.state==='classify'&&r.reading?.length)){
   title='Quali prestazioni riconosci?';sub='Verifica le proposte sulle righe visibili. Le altre restano da leggere.';cta=b('Rivedi le proposte','reading:group','primary')
  }else if(u.group==='classify'&&p.proposals.length){sub='Associa una dicitura a più schede e controlla quante diventano pronte.';cta=b('Rivedi insieme','words','primary')}
  else if(u.group==='classify'&&proposal){sub='Controlla insieme le righe con la stessa proposta.';cta=b('Rivedi «'+proposal.suggestion+'»','proposal')}
  else if(u.group==='duplicate'&&u.tab==='egi'){
   title='Queste schede descrivono lo stesso servizio?';sub='Confronta due schede alla volta. Le altre restano separate.'
   cta=b('Confronta la prima coppia','firstMerge','primary')
  }else cta=b('Vai alla prima riga','first','primary')
 }else if(available&&!u.skip){
  title=available+(available===1?' scheda pronta da aggiungere':' schede pronte da aggiungere');sub='Controlla il riepilogo prima di attivare la mappa privata.';cta=b('Aggiungi pronte','add','primary')
 }else if(k){
  title=data.actions[k]+' · '+p.counts[k];sub='Ti mostriamo solo le righe interessate.';cta=b('Mostra righe','group:'+k,'primary')
 }else{title='Non ci sono altre decisioni';sub=n?'Le schede pronte sono disponibili nei cataloghi.':'Controlla i dati originali.'}
 return `<div class="guide row"><div class="grow"><strong>${esc(title)}</strong><small>${esc(sub)}</small></div>${cta}</div>`
}
function renderSheet(){
 closeMap?.();closeMap=null;save()
 const {total,ready,left}=counts(p),guide=guidance()
 localStorage.setItem('lastSheet',p.id)

 main.innerHTML=`<div class="sheet"><div class="sheetTop row between"><div class="grow"><div class="row">${link('‹',library,'btn close')}<h1>${esc(prepName(p))}</h1></div>
 <small>${total} schede · <strong class="good">${ready} pronte</strong> · ${left} da lavorare · ${p.rows.length} righe originali</small></div>
 <div class="row">${b(u.guide?'Disattiva guida':'Attiva guida','guide',u.guide?'guided':'')}${b('↶ Annulla','undo','',p.canUndo?'':'disabled')}${ready&&!guide.includes('data-action="add"')?b('Aggiungi pronte','add',u.guide?'':'primary'):''}</div></div>
 ${guide}<div class="tools">${b('Filtri'+(u.group!=='all'?' · 1':''),'filters',u.filters?'active':'')}<div class="tabs">${[['egi','Schede EGI'],['work','Copia di lavoro'],['raw','Originale']].map(([k,t])=>b(t,'tab:'+k,u.tab===k?'on':'')).join('')}</div>
 <input type="search" aria-label="Cerca nel foglio" value="${esc(u.q)}" placeholder="Cerca nel foglio"><div class="grow"></div>${p.recipe==='flat'?b('Associa colonne','mapping'):''}${p.proposals.length?b('Prestazioni','words',''):''}${b('IA','ai','plain')}${link('Riepilogo',route(p),'plain')}</div>
 <div id="bulk"></div><div class="workspace">${u.filters?filters():''}<div class="grid"></div>${u.detail?'<section class="detail" aria-label="Strumenti della riga"></section>':''}</div><div class="foot row between"><span id="shown"></span><span>${u.tab==='raw'?'Originale in sola lettura':p.pending?'Localizzazione in corso…':'Salvato'}</span></div></div>`
 grid()
 if(u.detail&&!visible.some(r=>r.row===u.detail)){u.detail=0;renderSheet();return}
 if(u.detail)detail()

 if(u.filters&&innerWidth>=900&&$('.filters .on'))$('.filters .on').scrollIntoView({block:'nearest'})
 if($('#lastCheck'))$('#lastCheck').onchange=e=>{u.last=e.target.checked;u.y=0;u.detail=0;u.selected=[];renderSheet()}
 $('input[type=search]').oninput=e=>{u.exact='';u.q=e.target.value;u.y=0;u.selected=[]
  if(u.detail||u.group==='classify'||u.group==='suggested'){
   const start=e.target.selectionStart;u.detail=0;renderSheet()
   const input=$('input[type=search]');input.focus();input.setSelectionRange(start,start)
  }else{grid();save()}}
}
function grid(){
 const q=u.q.toLocaleLowerCase('it')
 visible=p.rows.filter(r=>filtered(r)&&(u.exact==='term'?r.terms.includes(u.q):u.exact==='kind'?r.kind===u.q:!q||(u.tab==='raw'&&JSON.stringify(raw[r.row-1]).toLowerCase().includes(q))||[r.name,r.organization,r.address,r.street,r.city,r.kind,...r.terms,...r.labels,r.why,r.evidence].join(' ').toLocaleLowerCase('it').includes(q)))
 if(u.group==='classify')visible.sort((a,b)=>Number(!!b.reading?.length)-Number(!!a.reading?.length))
 if(u.tab==='egi'&&u.group==='all')visible.sort((a,b)=>Number(b.state==='ready')-Number(a.state==='ready'))
 const g=$('.grid')
 if($('.sheet .guide'))$('.sheet .guide').hidden=!visible.length&&p.recipe!=='flat'
 const allowed=new Set(visible.map(r=>r.row))
 u.selected=u.selected.filter(n=>allowed.has(n))
 const read=$('.guide [data-action="reading:group"]')
 if(read){
  const n=visible.filter(r=>r.reading?.length&&r.state==='classify').length
  read.textContent=n?'Rivedi le proposte ('+n+')':'Vai alla prima riga'
  if(!n)read.dataset.action='first'
 }
 $('#shown').innerHTML=`${visible.length} ${u.tab==='egi'&&!['source','shared'].includes(u.group)?(visible.length===1?'scheda':'schede'):(visible.length===1?'riga':'righe')} ${u.tab==='egi'&&u.group==='all'&&p.counts.source?b(p.counts.source+' solo nell’originale →','group:source','plain'):''} ${u.group!=='all'||u.q?b('Azzera filtri','group:all','plain'):''}`
 drawGrid({g,visible,raw,p,u,groups,labels,names,decorated,lookup,save,remember})
 bulk()
}
function bulk(){
 const selected=new Set(u.selected)
 $$('tbody input').forEach(el=>{el.checked=selected.has(+el.value);el.closest('tr').classList.toggle('chosen',el.checked)})
 if($('#all'))$('#all').checked=visible.length>0&&visible.every(r=>selected.has(r.row))
 $('#bulk').innerHTML=selected.size?`<div class="bulk row"><strong class="grow">${selected.size} selezionate</strong>${b('Modifica campo','update')}${b('Associa prestazione','classify')}${b(u.group==='later'?'Riprendi':'Rinvia',u.group==='later'?'resume':'defer')}${b('Deseleziona','clear','plain')}</div>`:''
 save()
}

const options=(items,selected)=>items.map(([k,v])=>`<option value="${esc(k)}" ${selected===k?'selected':''}>${esc(v)}</option>`).join('')
const terms=t=>`<label>Prestazione EGI<select name="term"><option value="">Scegli una prestazione</option>${options(Object.keys(data.terms).sort().map(k=>[k,k]),t)}</select></label>`
function field(k,value,multi=false){
 return `<label>${esc(labels[k])}${multi?`<textarea name="${k}">${esc(value)}</textarea>`:`<input name="${k}" value="${esc(Array.isArray(value)?value.join('; '):value)}">`}</label>`
}
function sourceNeed(row,prep){
 if(prep!==p||row.merged?.length)return ''
 const need=raw?.[row.row-1]?.bisogno
 return typeof need==='string'?need.replaceAll('_',' ').trim():''
}
function detail(){
 const r=p.rows[u.detail-1],panel=$('.detail'),v=decorated(r)
 const tabs=[['source','Fonti'],['recipe','Ricetta']]
 if(!r.linked&&!r.copy)tabs.unshift(['edit','Modifica'])
 const decision=r.question?`<div class="residual"><strong>Da chiedere all’ente</strong><p>${esc(r.question.reason)}</p>${b('Chiudi richiesta','resolve')}</div>`:!['source','pending','later'].includes(r.state)?b('Non si capisce dalla fonte','ask','plain uncertain'):''
 const linked=sharedRow(r)
 panel.innerHTML=`<div class="row between editTop"><strong>Riga ${r.row}${visible.includes(r)?' · '+(visible.indexOf(r)+1)+' di '+visible.length:''}</strong><div>${b('‹','prev','plain close','aria-label="Precedente"')}${b('›','next','plain close','aria-label="Successiva"')}${b('×','hide','plain close','aria-label="Chiudi dettaglio"')}</div></div>
 <div class="panelTabs">${tabs.map(([k,t])=>b(t,'panel:'+k,u.panel===k?'on':'')).join('')}</div>
 <div class="sheetPanel"></div>`
 const body=panel.querySelector('.sheetPanel')
 if(u.panel==='edit'){editDetail(body);return}
 body.innerHTML=`<div class="row between"><small>${esc(p.source)}</small><span class="badge ${r.state}">${names[r.state]}</span></div>
 <h2>${esc(r.name||r.organization||'Riga originale')}</h2>`
 if(u.panel==='recipe'){body.innerHTML+=recipe(p,r);return}
 if(u.panel==='source'){
  body.innerHTML+=`${linked?sourceLinks(r,lookup):''}<div class="evidenceSlot">Leggo la fonte…</div>
  <details><summary>Testo della fonte</summary><p class="literal">${esc(r.evidence||r.description||r.address)}</p></details>
  ${r.reading?.length?b('Rivedi la proposta','reading:one','primary'):''}
  ${b('Apri originale','original','plain')}${decision}`
  const slot=body.querySelector('.evidenceSlot')
  loadProof(r,p).then(proof=>{if(slot.isConnected)showEvidence(slot,proof,v,u.field)}).catch(e=>slot.textContent=e.message)
  return
 }
}
function editDetail(body){
 const r=p.rows[u.detail-1]
 body.innerHTML=`<h2>Modifica · ${esc(r.name||r.organization||r.row)}</h2>
 <button data-action="peek:${data.preps.indexOf(p)},${r.row}" class="plain savedCard">Anteprima della scheda salvata</button><p class="${r.state==='ready'?'note':'notice'}">${esc(r.why)}</p>
 <details ${['evidence','classify','source'].includes(r.state)?'open':''}><summary>Leggi la fonte</summary><p class="literal">${esc(r.evidence||r.address)}</p>${r.claims?.[1]&&r.claims[1]!==r.evidence?`<strong>Pagina della sede</strong><p class="literal">${esc(r.claims[1])}</p>`:''}${b('Vedi originale','original','plain')}</details>
 ${!r.protected&&!r.restrictedSite&&!r.linked&&r.name?b('Collega un passaggio','anchor','plain'):''}
 <form id="correction">
 ${r.discrepancy?'<p class="note">La pagina e la mappa della fonte riportano testi diversi. Confrontali in “Leggi la fonte” prima di indicare gli orari.</p>':''}${r.peers?`<div class="row wrap">${b('Confronta schede','merge:'+r.row,'primary')}</div>`:''}
 ${linkSummary(r,lookup)}
 ${r.merged?.map(x=>`<p class="note">Unita a ${esc(x.source)} · Riga ${x.row}</p>`).join('')||''}
 ${r.caution||r.unconfirmed?'<label><input type="checkbox" name="confirmed"> Ho riscontrato l’offerta in una fonte</label>':''}
 <div id="termEditor"><strong>Prestazioni EGI</strong><p>${esc(display(r.terms)||'Nessuna associata')}</p>${r.labels.length?`<small>Dalla fonte · ${esc(display(r.labels))}</small>`:''}${sourceNeed(r,p)?`<small>Bisogno indicato · ${esc(sourceNeed(r,p))}</small>`:''}${partial(r)?`<p class="reviewOnly">Da confrontare · ${esc(display(unresolved(r)))}</p>`:''}${r.terms.length?`<details><summary>Correggi prestazioni</summary><label>Rimuovi<select name="remove"><option value="">Nessuna</option>${options(r.terms.map(t=>[t,t]))}</select></label>${terms('')}</details>`:terms(r.suggestion)}</div>
 ${r.protected||r.restrictedSite?'<p>La posizione è riservata.</p>':`<details ${r.state==='geo'?'open':''}><summary>Posizione e indirizzo</summary>
 <p>${esc(r.address)}</p><p>${esc(r.normalization)}</p><p>${esc(r.geo)}</p>
 ${r.sourcePoint||r.candidates?.length||r.point?'<div id="geo" class="previewMap"></div>':''}
 <small>Arancio · fonte &nbsp; Verde · civico ANNCSU ${r.gap!=null?' · '+r.gap+' m':''}</small>
 <p>${esc(r.candidates?.[0]?.attribution||'')}</p>${field('place',r.place)}${field('street',r.street)}<div class="split">${field('number',r.number)}${field('city',r.city)}</div>
 <details><summary>Conferma una posizione precisa</summary><p>Usa un civico o un luogo identificabile. Un punto generico sulla via non basta.</p>
 <div class="split">${field('lat',r.point?.[0])}${field('lon',r.point?.[1])}</div><label><input type="checkbox" name="precise"> Ho verificato la posizione pubblica</label></details></details>`}
 <details ${['source','delivery'].includes(r.state)?'open':''}><summary>Servizio e accesso</summary>${field('name',r.name)}${field('organization',r.organization)}
 <label>Modalità<select name="mode">${options([['onsite','In presenza'],['remote','A distanza'],['mobile','Itinerante'],['check','Da chiarire']],r.mode)}</select></label>
 ${['description','hours','access','audience','cost'].map(k=>field(k,r[k],true)).join('')}</details>
 <details><summary>Contatti e ambito</summary><small>Separa più valori con un punto e virgola.</small>${['phone','email','site'].map(k=>field(k,r[k])).join('')}<label>Orari e contatti riferiti a<select name="scope">${options(['Servizio','Ente','Sede',...r.terms].map(x=>[x,x]),r.scope)}</select></label></details>
 <details><summary>Stato di attività per HSDS</summary><label><input type="checkbox" name="operational" value="active" ${r.operational?'checked disabled':''}> Attività attestata dalla fonte</label><small>Indica la prova qui sotto. Puoi lasciare lo stato sconosciuto per la mappa locale.</small></details>${field('note',r.note,true)}<p class="error"></p>
 <div class="row actions">${b(r.later?'Riprendi':'Rinvia',r.later?'resumeOne':'laterOne','plain')}${b('Salva','save','primary')}</div></form>`
 if($('#geo')){
  const box=$('#geo')
  closeMap=comparePositions(box,r)
  const parent=box.closest('details')
  parent.addEventListener('toggle',()=>{if(parent.open)box.scrollIntoView({block:'center'})})

 }
 const form=$('#correction')
 const owner=p
 citeEditor(form,r,()=>loadProof(r,owner))
 const draftKey='edit:'+p.id+':'+r.row+':'+p.rev
 const saved=JSON.parse(sessionStorage.getItem(draftKey)||'{}')
 for(const [name,value] of Object.entries(saved)){
  const el=form.elements.namedItem(name)
  if(el){if(el.type==='checkbox')el.checked=!!value;else el.value=value}
 }
 form.oninput=()=>{
  sessionStorage.setItem(draftKey,JSON.stringify(Object.fromEntries(new FormData(form))))
  $('.foot span:last-child').textContent='Bozza · Salva per applicare'
 }
 if(Object.keys(saved).length)$('.foot span:last-child').textContent='Bozza · Salva per applicare'
 $('#correction').onsubmit=e=>{e.preventDefault();run('save')}
}
function inspectSaved(c,title,prep,cat=null){
 const panel=document.createElement('dialog')
 panel.className='cardPreview'
 panel.setAttribute('aria-label',title)
 panel.innerHTML=`<div class="row previewBar"><strong class="grow">${esc(title)}</strong><button class="close plain" aria-label="Torna al confronto">×</button></div>${serviceHTML(c,data.terms,{editor:!cat,need:sourceNeed(c,prep)})}`
 document.body.append(panel)
 panel.addEventListener('close',()=>panel.remove(),{once:true})
 panel.querySelector('.close').onclick=()=>panel.close()
 panel.showModal()
 bindSections(panel)
 citeCard(panel,c,()=>loadProof(c,prep,cat))
}
function review(t){
 const rs=u.selected.map(i=>p.rows[i-1])
 modal('Associa una prestazione',`<p>Controlla le ${rs.length} righe selezionate. Le prestazioni esistenti restano sulle schede.</p>${terms(t)}<div class="compare">${rs.map(r=>`<div><b>${esc(r.name)}</b><br>${esc(display(r.labels)||r.kind||r.evidence)} ${b('Scheda e fonti','reviewCard:'+r.row,'plain')}</div>`).join('')}</div>${actions('Conferma su '+rs.length+' righe','apply')}`)
}
function share(options,back,remove=false){
 return shareDialog({options,lookup,p,modal,api,loadProof,back,remove,done:async(effects,dropped)=>{
  remember();u.selected=[];u.detail=0
  await refresh()
  const [origin,...cards]=effects
  if(!visible.length&&u.group==='duplicate'&&!dropped){
   u.group='shared';u.last=false;u.y=0;renderSheet()
  }
  const destinations=[...new Set(cards.filter(r=>r.state==='ready').map(r=>lookup.get(r.key).prep.id))]
  modal(dropped?'Fonte scollegata':'Fonte collegata',`<p>${esc(origin.name)} · ${esc(origin.why)}</p>
   ${cards.map(r=>{
    const ref=lookup.get(r.key)
    return `<div class="shareResult row"><span class="grow"><b>${esc(r.name)}</b><br><small>${esc(names[r.state])}</small></span>${b('Scheda e fonti','sharedCard:'+ref.index+','+r.row)}</div>`
   }).join('')}
   <div class="actions row wrap">${b('Annulla modifica','undo','plain')}${b('Torna al foglio','close')}${!dropped&&destinations.length?'<button class="primary" id="addLinked">Aggiungi pronte…</button>':''}</div>`)
  if($('#addLinked'))$('#addLinked').onclick=()=>add('',destinations)
  dialog.scrollTop=0
 }})
}
async function edit(action,extra={}){
 await api('/edit',{id:p.id,rev:p.rev,action,ids:u.selected,...extra})
 if(action==='edit')sessionStorage.removeItem('edit:'+p.id+':'+u.detail+':'+p.rev)
 remember();u.selected=[];u.detail=0
 await refresh()
 dialog.close()
 if(action==='undo'&&u.group==='shared'&&!visible.length){u.group='duplicate';u.last=false;renderSheet()}
 if(!visible.length&&u.group!=='all'&&!u.q&&!['merge','separate'].includes(action))group('all')
 if(action==='merge'||(action==='anchor'&&p.rows[extra.ids[0]-1].merged)){
  const r=p.rows[extra.ids[0]-1]
  openCard(r,p,action==='merge')
 }else toast(action==='undo'?'Ultima modifica annullata':action==='separate'?'Le schede restano separate':'Modifiche salvate')
}
function add(id,destinations=null){
 const list=data.preps.filter(x=>!x.trashed&&counts(x).ready)
 modal('Aggiungi le schede pronte',`<p>Le altre schede restano nelle preparazioni. Solo tu puoi attivare la nuova versione locale.</p>
 ${destinations?`<p class="note">Sono selezionate tutte le pronte di ${esc(list.filter(x=>destinations.includes(x.id)).map(x=>x.source).join(', '))}. Controlla le differenze prima di attivare.</p>`:''}
 ${list.map(x=>`<label><input type="checkbox" name="selected" value="${x.id}" ${(destinations?destinations.includes(x.id):!p||x.id===p.id)?'checked':''}> ${esc(prepName(x))} · ${counts(x).ready} pronte</label>`).join('')}
 <label>Catalogo<select id="target">${options([...(data.catalogs.length>1&&!id?[['choose','Scegli un catalogo…']]:[]),...data.catalogs.map(c=>[c.id,c.name+' · '+c.items.length+' schede']),['','Crea un nuovo catalogo']],id||(data.catalogs.length>1?'choose':data.catalogs[0]?.id||''))}</select></label>
 <div id="newName"><label>Nome del catalogo<input value="${data.catalogs.length?'':'Roma'}"></label></div>${actions('Mostra differenze','compare')}`)
 $('#target').onchange=()=>{
  $('#newName').hidden=!!$('#target').value
  dialog.querySelector('[data-action="compare"]').disabled=$('#target').value==='choose'
 }
 $('#target').onchange()
}
function changes(old,next){
 const names={...labels,scope:'Ambito',mode:'Modalità',terms:'Prestazioni',point:'Posizione',postal:'CAP',province:'Provincia',country:'Paese',labels:'Parole della fonte',operational:'Attività',near:'Fermate',geo:'Verifica del civico',merged:'Righe unite',sharedRefs:'Fonti condivise'}
 const show=(k,v)=>{
  if(k==='near')return v?.stops?.map(x=>x.name+' · '+x.metres+' m').join(', ')||'—'
  if(k==='sharedRefs')return Object.values(v||{}).map(x=>x.source+' · '+x.row+' · '+Object.keys(x.passages).join(', ')).join(' / ')||'—'
  if(k==='merged')return v?.map(x=>x.source+' · '+x.row).join(', ')||'—'
  if(k==='mode')return ({onsite:'In presenza',check:'Da chiarire',remote:'A distanza',mobile:'Itinerante'})[v]||'—'
  if(k==='operational')return v==='active'?'Attestata':'Da verificare'
  return display(v)||'—'
 }
 return Object.keys(names).filter(k=>JSON.stringify(old[k])!==JSON.stringify(next[k])).map(k=>`<p>${esc(names[k])} · ${esc(show(k,old[k]))} → ${esc(show(k,next[k]))}</p>`).join('')
}
let draft,comparison
async function compare(){
 draft={selected:$$('[name=selected]:checked').map(el=>el.value),id:$('#target').value,name:$('#newName input').value}
 if(!draft.selected.length)throw Error('Seleziona almeno una preparazione.')
 const x=await api('/compare',draft);draft.token=x.token
 comparison=x.diff
 const updates=x.diff.filter(d=>d.previous).length
 const sites=catalogPoints(x),without=x.items.filter(c=>!c.point).length
 modal('Confronto · '+x.name,`<p><b>${x.diff.length-updates} ${x.diff.length-updates===1?'nuova':'nuove'}</b> · ${updates} ${updates===1?'aggiornata':'aggiornate'} · ${x.suspended.length} da sospendere · ${x.items.length} in totale</p>
 ${sites.length?`<details class="geoPlan"><summary>Anteprima mappa · ${sites.length} punti${without?' · '+without+' senza punto':''}</summary>
 <p><span>● Nuovi o aggiornati</span>　● Invariati</p><div class="catalogMap"></div><small>Caricamento della mappa locale…</small></details>`:''}
 ${x.suspended.length?`<details class="notice"><summary>${x.suspended.length} da sospendere nella nuova versione</summary>Le versioni precedenti restano archiviate.${x.suspended.map(({card:c,reason})=>`<p>${esc(c.organization)} · ${esc(c.name)}<br>${esc(reason)}</p>`).join('')}</details>`:''}
 ${x.held.length?`<details><summary>${x.held.length} schede da confrontare</summary>${x.held.map(row=>esc(row.join(' · '))).join('<br>')}</details>`:''}
 <div class="proofFlag" hidden role="status" data-check></div>
 <div class="compare">${x.diff.map(({card:c,previous:o},i)=>`<div><b>${o?'↻':'＋'} ${esc(c.name)}</b><br>${esc(c.organization)} · ${esc(c.mode==='remote'?'A distanza':c.mode==='mobile'?'Itinerante':[c.street,c.number,c.city].filter(Boolean).join(' '))}<br><small>${esc([c.source,...(c.merged||[]).map(x=>x.source),...Object.values(c.sharedRefs||{}).map(x=>x.source+' · '+x.row)].join(' + '))} · ${esc(display(c.terms))}</small>${o?changes(o,c):''}<div class="row compareActions">${o?b('Scheda attuale','oldCard:'+i):''}${b(o?'Proposta e fonti':'Scheda e fonti','newCard:'+i)}</div></div>`).join('')}</div>
 ${x.diff.length||x.suspended.length?'<p class="note">La mappa cambia solo su questo computer.</p>'+actions('Conferma e attiva','activate'):`<p>Il catalogo è già aggiornato.</p><div class="row actions">${b('Chiudi','close','plain')}${x.id?link('Apri mappa','/map/'+x.id,'btn primary'):''}</div>`}`)
 previewMap(dialog,sites)
 const activate=dialog.querySelector('[data-action="activate"]')
 if(activate){
  activate.disabled=true
  checkProposals(dialog,x.diff,lookup,loadProof,labels).then(ok=>{
   if(activate.isConnected)activate.disabled=!ok
  }).catch(()=>{if(activate.isConnected)dialog.querySelector('.error').textContent='Riapri il confronto per controllare le fonti.'})
 }
}
function taxonomy(){
 main.innerHTML=`<div class="page"><h1>Tassonomia</h1><p class="intro">Esplora le prestazioni o rivedi le parole usate dalle fonti.</p><div class="box"><input type="search" aria-label="Cerca prestazione" placeholder="Cerca una categoria o una prestazione"><div id="tree"></div></div></div>`
 const last=data.preps.map(x=>({x,rows:x.rows.filter(r=>r.state==='classify'&&r.lastCheck)})).filter(item=>item.rows.length)
 const total=last.reduce((n,g)=>n+g.rows.length,0)
 const hints=last.reduce((n,g)=>n+g.rows.filter(r=>r.reading?.length).length,0)
 const draw=()=>{
  const q=$('input').value.trim().toLowerCase(),tree={}
  const gaps=data.preps.flatMap(x=>{
   const counts=new Map()
   for(const r of x.rows){
    if(r.state!=='classify'||!r.kind)continue
    counts.set(r.kind,1+(counts.get(r.kind)||0))
   }
   return [...counts].map(([kind,n])=>({x,kind,n}))
  }).filter(({kind,x})=>[kind.replaceAll('_',' '),x.source,kind].join(' ').toLowerCase().includes(q)).sort((a,b)=>b.n-a.n)
  const missing=gaps.filter(g=>q||g.n>=2)
  const groupLinks=missing.map(({kind,n,x})=>`<a class="line" href="${sheet(x)}?group=classify&amp;kind=${encodeURIComponent(kind)}"><span>${esc(kind.replaceAll('_',' '))}</span><small>${esc(x.source)} · ${n} ${n===1?'scheda':'schede'} →</small></a>`)
  const unexplained=missing.length?`<details class="taxonomyGaps" open><summary>Diciture senza prestazione · ${missing.length} gruppi</summary><p class="muted">${q?'Verifica le singole righe.':'Qui trovi le diciture ripetute. Cerca anche una voce singola.'} Il titolo di una sezione può raccogliere servizi diversi.</p>
  ${groupLinks.slice(0,6).join('')}${groupLinks.length>6?`<details><summary>Altri ${groupLinks.length-6} gruppi</summary>${groupLinks.slice(6).join('')}</details>`:''}</details>`:''

  for(const [term,paths] of Object.entries(data.terms))for(const [cat,sub] of paths){
   if(![term,cat,sub].join(' ').toLowerCase().includes(q))continue
   const branch=tree[cat]??={};const list=branch[sub]??=[];if(!list.includes(term))list.push(term)
  }
  const occurrences=t=>data.preps.map(x=>[x,x.rows.filter(r=>r.terms.includes(t)).length]).filter(([,n])=>n)
  const branch=ts=>ts.map(t=>`<div class="row between note"><span>${esc(t)}</span><div class="termHits">${occurrences(t).map(([x,n])=>link(x.source+' · '+n,sheet(x)+'?term='+encodeURIComponent(t),'plain')).join('')||'0'}</div></div>`).join('')
  const checks=data.preps.map(x=>[x,x.rows.filter(partial).length]).filter(([,n])=>n)
  const partialLinks=checks.length?`<details open><summary>Parole da confrontare con la fonte</summary><p>Una prestazione è già associata. Altre parole della fonte non hanno una corrispondenza automatica.</p>${checks.map(([x,n])=>link(x.source+' · '+n,sheet(x)+'?group=partial','line')).join('')}</details>`:''
  const proposals=data.preps.filter(x=>x.proposals.length).map(x=>link(x.source+' · '+x.proposals.length+' gruppi',sheet(x)+'?review=1','line')).join('')
  const priority=!q&&total?`<details class="taxonomyGaps" open><summary>Ultimo controllo · ${total} righe</summary><p>${hints} con proposta · ${total-hints} da leggere singolarmente. Apri il foglio della fonte per decidere.</p>
   ${last.map(({x,rows})=>{
    const n=rows.filter(r=>r.reading?.length).length
    return `<div class="row between taskLine">${link(x.source+' · '+rows.length+(rows.length===1?' riga':' righe'),sheet(x)+'?group=classify&last=1','plain')}${n?link('Con proposta · '+n+' →',sheet(x)+'?group=suggested','plain'):'<small>Lettura individuale</small>'}</div>`
   }).join('')}</details>`:''
  $('#tree').innerHTML=priority+unexplained+(q?'':(proposals?`<details><summary>Rivedi insieme le diciture</summary>${proposals}</details>`:'')+partialLinks+`<details open><summary>Prestazioni da associare</summary>${data.preps.filter(x=>x.counts.classify).map(x=>link(x.source+' · '+(x.counts.classify||0),sheet(x)+'?group=classify','line')).join('')}</details>`)+Object.entries(tree).map(([cat,subs])=>`<details ${q?'open':''}><summary>${esc(cat)} · ${Object.values(subs).flat().length}</summary>${Object.entries(subs).map(([s,ts])=>s?`<details ${q?'open':''}><summary>${esc(s)} · ${ts.length}</summary>${branch(ts)}</details>`:branch(ts)).join('')}</details>`).join('')
  if(!$('#tree').innerHTML.trim())$('#tree').textContent='Nessuna corrispondenza. Prova con una parola più breve.'
 }
 $('input').oninput=draw;draw()
}
const money=n=>new Intl.NumberFormat('it',{style:'currency',currency:'USD',maximumFractionDigits:6}).format(n/1e9)
const aiInfo=()=>`<p class="notice">IA disattivata. Nessun dato inviato.</p><p>Le regole locali continuano a funzionare. Puoi controllare la fonte e modificare le schede a mano.</p><div class="stats"><div><b>${money(data.budget.spent)}</b>Consumo</div><div><b>${money(data.budget.pending)}</b>In sospeso</div><div><b>${money(data.budget.limit)}</b>Limite mensile</div></div><p class="muted">Per usare l’IA serve configurare l’accesso e autorizzare i dati trasmissibili.</p>`
function openCard(row,prep,merged=false){
 const c=decorated(row,prep),editable=prep===p&&!row.linked&&!row.copy
 const action=editable?b('Modifica','openEdit:'+row.row):prep!==p?link('Apri preparazione',sheet(prep)+'?focus='+row.row):''
 const title=merged?'Scheda unita':'Anteprima scheda'
 const html=serviceHTML(c,data.terms,{editor:true,canEdit:editable,need:sourceNeed(row,prep)})
 hideTip()
 dialog.className='cardPreview'
 dialog.onchange=null
 dialog.setAttribute('aria-label',title)
 dialog.innerHTML=`<div class="row previewBar"><strong class="grow">${merged?title:'Anteprima · '+row.row}</strong><span class="badge ${row.state}" title="${esc(row.why)}">${names[row.state]}</span>${action}${close}</div>
 ${html}<div class="explanation">${prep===p?`<div class="row wrap">${b('Esamina fonte','tools:source,'+row.row)}${b('Ricetta','tools:recipe,'+row.row)}${row.peers?b('Confronta schede','merge:'+row.row):''}</div>`:''}${merged?'Le righe originali sono conservate. Puoi annullare l’unione dal foglio. ':''}${esc(row.why)} ${merged?b('Torna al foglio','close','plain'):''}${editable&&row.merged&&!row.protected&&!row.restrictedSite?b('Collega un passaggio','mergedAnchor:'+row.row):''}</div><p class="error" role="alert"></p>`
 if(!dialog.open)dialog.showModal()
 bindSections(dialog)
 citeCard(dialog,c,()=>loadProof(c,prep))
}
async function run(action){
 if(busy)return
 const [cmd,arg]=action.split(':')
 remember()
 busy=true
 main.inert=true
 try{
  switch(cmd){
   case 'peek':{
    const [i,n]=arg.split(',').map(Number),prep=data.preps[i],r=prep.rows[n-1]
    openCard(r,prep)
    return
   }
   case 'sharedCard':{
    const [i,n]=arg.split(',').map(Number),prep=data.preps[i]
    return inspectSaved(decorated(prep.rows[n-1],prep),'Riga '+n,prep)
   }
   case 'unlinkShared':{
    const [n,i,j]=arg.split(',').map(Number),row=p.rows[n-1],other=data.preps[i].rows[j-1]
    const [origin,target]=row.sharedWith?[row,other]:[other,row]
    return await share([{origin,candidates:[target]}],null,true)
   }
   case 'firstMerge':case 'merge':{
    const first=cmd==='firstMerge'?visible.find(r=>r.peers):p.rows[+arg-1]
    if(!first)return toast('Nessuna coppia visibile.')
    confirmPair=pairDialog({first,p,visible,lookup,data,loadProof,modal,labels,esc,b,options,edit,share})
    return
   }
   case 'pairMerge':case 'pairSeparate':return await confirmPair(cmd==='pairMerge')
   case 'firstTerms':case 'reviewTerms':{
    if(cmd==='firstTerms'&&!visible.length)return toast('Nessuna riga corrisponde alla ricerca.')
    dialog.close();u.panel='edit';u.detail=cmd==='firstTerms'?visible[(visible.findIndex(r=>r.row===u.detail)+1)%visible.length].row:+arg;renderSheet()
    $('tr[data-row="'+u.detail+'"]')?.scrollIntoView({block:'nearest'})
    const editor=$('#termEditor')
    if(editor.querySelector('details'))editor.querySelector('details').open=true
    editor.scrollIntoView({block:'start'})
    return
   }
   case 'tools':{
    const [tool,n]=arg.split(',')
    dialog.close();u.panel=tool;u.detail=+n;break
   }
   case 'openEdit':dialog.close();u.panel='edit';u.detail=+arg;break
   case 'close':dialog.close();return
   case 'mergedAnchor':case 'anchor':case 'words':{
    if(u.detail&&sessionStorage.getItem('edit:'+p.id+':'+u.detail+':'+p.rev))throw Error('Salva le modifiche della scheda prima di continuare.')
    if(cmd==='words')return reviewDialog({prep:p,raw,visible,selection:u.selected,data,modal,options,b,dialog,api,done:async()=>{
     u.selected=[];u.detail=0;await refresh();dialog.close()
     if(!visible.length&&!u.q)group('all')
     toast('Decisioni salvate. Puoi annullarle dal foglio.')
    }})
    const row=p.rows[(cmd==='mergedAnchor'?+arg:u.detail)-1],proof=await loadProof(row,p)
    return bindDialog({row,proof,labels,modal,options,dialog,save:binding=>edit('anchor',{ids:[row.row],binding})})
   }
   case 'rename':case 'trash':{
    const item=data.preps.find(x=>x.id===arg)
    document.getElementById('menu-'+arg)?.hidePopover()
    if(cmd==='rename'){
     modal('Rinomina preparazione',`<label>Nome della preparazione<input id="prepName" maxlength="120" value="${esc(prepName(item))}"></label>${actions('Salva','confirmRename:'+arg)}`)
     $('#prepName').dataset.request=crypto.randomUUID()
     $('#prepName').select()
    }else{
     modal('Elimina preparazione?',`<p>«${esc(prepName(item))}» verrà spostata nel cestino. Potrai ripristinarla. Le fonti collegate e i cataloghi esistenti resteranno invariati.</p>${actions('Elimina','confirmTrash:'+arg)}`)
     dialog.querySelector('.primary').classList.add('danger')
    }
    return
   }
   case 'purge':{
    const item=data.preps.find(x=>x.id===arg)
    if(!item?.trashed||!data.can_purge)return
    modal('Elimina definitivamente?',`<p>Non potrai più ripristinare «${esc(prepName(item))}». Gli originali in archivio restano disponibili.</p>
     ${actions('Elimina definitivamente','confirmPurge:'+arg)}`)
    dialog.querySelector('.primary').classList.add('danger')
    return
   }
   case 'confirmRename':case 'confirmTrash':case 'restore':case 'confirmPurge':{
    const item=data.preps.find(x=>x.id===arg)
    const action={confirmRename:'rename',confirmTrash:'trash',restore:'restore',confirmPurge:'purge'}[cmd]
    if(unified&&action==='rename'){
     const input=$('#prepName')
     await api('/rename',{id:arg,rev:item.rev,title:input.value,request_id:input.dataset.request,reason:'Rinomina dalla libreria'})
    }else await api('/manage',{id:arg,rev:item.rev,action,...(unified?{}:{name:$('#prepName')?.value})})
    dialog.close()
    await refresh()
    if(action==='purge'&&$('#preparation-trash'))$('#preparation-trash').open=true
    toast({rename:'Nome aggiornato',trash:'Preparazione spostata nel cestino',restore:'Preparazione ripristinata',purge:'Preparazione eliminata definitivamente'}[action])
    return
   }
   case 'upload':return upload()
   case 'blank':{
    const title=$('#prepName').value.trim()
    if(!title)throw Error('Inserisci il nome della preparazione.')
    const created=await api('/create',{title,request_id:$('#prepName').dataset.request})
    location.assign(scoped(sheet(created)))
    return
   }
   case 'import':$('.actions .primary').textContent='Analisi…';return await send()
   case 'add':return add(arg)
   case 'reviewCard':return inspectSaved(decorated(p.rows[+arg-1],p),'Riga '+arg,p)
   case 'newCard':case 'oldCard':{
    const old=cmd==='oldCard',item=comparison[+arg],c=old?item.previous:item.card
    const cat=old?data.catalogs.find(x=>x.id===draft.id):null
    return inspectSaved(c,old?'Scheda attuale':'Proposta',lookup.get(c.key).prep,cat)
   }
   case 'compare':return await compare()
   case 'activate':{const c=await api('/activate',draft);location.assign('/community/cataloghi/'+c.id+'/mappa');return}


   case 'guide':u.guide=!u.guide;u.skip=false;break
   case 'panel':u.panel=arg;break
   case 'fact':u.field=action.slice(5);u.panel='source';break
   case 'matrix':{
    const r=p.rows[u.detail-1],proof=await loadProof(r,p)
    modal('Confronta le fonti',matrix(decorated(r),proof))
    dialog.classList.add('matrixDialog');return
   }
   case 'firstSource':u.panel='source';u.field='';u.detail=visible[0]?.row||0;break
   case 'ask':{
    const r=p.rows[u.detail-1],field=$('.evidenceSlot select')?.value||u.field
    const hint=facts(decorated(r)).find(x=>x.key===field)?.label
    modal('Da chiedere all’ente',`<p>${esc(r.name)}</p><label>Che cosa resta da chiarire?<textarea id="question" maxlength="400" rows="3" placeholder="Per esempio, gli orari del sabato">${esc(hint?'Verificare · '+hint:r.state==='ready'?'':r.why)}</textarea></label><p>Il dubbio rimane nel foglio. Nessun messaggio sarà inviato. Lo stato della scheda non cambia.</p>${actions('Segna da chiedere','markAsk')}`)
    return
   }
   case 'markAsk':return await edit('ask',{ids:[u.detail],question:$('#question').value})
   case 'resolve':return await edit('resolve',{ids:[u.detail]})
   case 'reading':{
    const rows=arg==='one'?[p.rows[u.detail-1]]:visible.filter(r=>r.state==='classify'&&r.reading?.length&&(!u.selected.length||u.selected.includes(r.row)))
    if(!rows.length)return toast('Nessuna proposta sulla selezione. Usa l’occhio nella colonna del nome per leggerla.')
    return readDialog({p,rows,note:!!rows[0].sharedWith,esc,modal,api,data,sheet,
     refresh:async()=>{u.selected=[];u.detail=0;await refresh()},inspect:(id,n)=>inspectSaved(decorated(p.rows[n-1]),'Riga '+n,p)})
   }
   case 'filters':u.filters=!u.filters;break
   case 'group':return group(arg)
   case 'expand':u.open=u.open.includes(+arg)?u.open.filter(x=>x!==+arg):[...u.open,+arg];break
   case 'hide':u.detail=0;break
   case 'first':{
    const eye=$('.grid tr[data-row] .peek')
    if(!eye)return toast('Nessuna riga corrisponde alla ricerca.')
    requestAnimationFrame(()=>{
     eye.scrollIntoView({block:'center',inline:'nearest'})
     eye.focus({preventScroll:true})
    })
    return
   }
   case 'prev':case 'next':{
    const index=visible.findIndex(r=>r.row===u.detail)
    const target=visible[(index+(cmd==='prev'?-1:1)+visible.length)%visible.length]?.row
    if(!target)return toast('Nessuna riga corrisponde alla ricerca.')
    u.detail=target;if(innerWidth<900)u.filters=false;renderSheet()
    $('tr[data-row="'+target+'"]')?.scrollIntoView({block:'center'})
    return
   }
   case 'original':{
    raw??=await api('/file/'+p.id+'?rows=true')
    modal('Originale · Riga '+u.detail,`<pre class="literal">${esc(JSON.stringify(raw[u.detail-1],null,2))}</pre>`);return
   }
   case 'tab':
    if(arg==='raw')raw??=await api('/file/'+p.id+'?rows=true')
    u.tab=arg;u.x=0;u.y=0;u.detail=0;u.selected=[];break
   case 'proposal':{
    const proposal=proposalGroup(),term=proposal?.suggestion
    if(!term)return
    u.selected=visible.filter(r=>r.suggestion===term&&r.kind===proposal.kind&&display(r.labels)===display(proposal.labels)).map(r=>r.row);bulk()
    if(u.selected.length)review(term);else toast('Nessuna proposta visibile con questa ricerca.')
    return
   }
   case 'update':modal('Modifica '+u.selected.length+' righe',`<p>Il nuovo valore sostituirà quello attuale per tutte le righe selezionate. Potrai annullare la modifica.</p><label>Campo<select id="field">${options(['city','organization','access','audience','cost','hours'].map(k=>[k,labels[k]]))}</select></label><label>Nuovo valore<input id="value"></label>${actions('Applica alle righe','updateAll')}`);return
   case 'updateAll':return await edit('update',{field:$('#field').value,value:$('#value').value})
   case 'mapping':readMapping=mappingDialog({p,raw,fields:data.fields,labels,modal,actions,options});return
   case 'mapColumns':return await edit('map',{mapping:readMapping()})
   case 'clear':u.selected=[];return bulk()
   case 'classify':return review('')
   case 'apply':return await edit('classify',{term:$('dialog select').value})
   case 'save':return await edit('edit',{ids:[u.detail],values:Object.fromEntries(new FormData($('#correction')))})
   case 'laterOne':return await edit('defer',{ids:[u.detail]})
   case 'resumeOne':return await edit('resume',{ids:[u.detail]})
   case 'undo':case 'defer':case 'resume':return await edit(cmd)
   case 'ai':return modal('IA in questa preparazione',aiInfo())
  }
  renderSheet()
 }catch(err){
  if(dialog.open){$('dialog .error').textContent=err.message;$('dialog .error').scrollIntoView({block:'nearest'});if(cmd==='import')$('.actions .primary').textContent='Prepara schede'}
  else if($('#correction .error'))$('#correction .error').textContent=err.message
  else toast(err.message)
 }finally{busy=false;main.inert=false}
}
dialog.addEventListener('keydown',e=>{
 if(e.target.id==='prepName'&&e.key==='Enter'&&!e.isComposing){
  e.preventDefault()
  dialog.querySelector('.primary').click()
 }
})
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-action]')
 if(button&&button.dataset.action!=='manual'&&!(unified&&button.closest('.grid')))run(button.dataset.action)
})
document.addEventListener('change',e=>{
 if(!unified&&e.target.matches('table input')){
  if(e.target.id==='all')u.selected=e.target.checked?visible.map(r=>r.row):[]
  else u.selected=$$('tbody input:checked').map(el=>+el.value)
  bulk()
 }
})
async function refresh(){
 clearTimeout(poll)
 const selected=uid?'?uid='+encodeURIComponent(uid)+(params.has('version')?'&version='+encodeURIComponent(params.get('version')):''):''
 const fresh=await api(unified?selected:uid==='tassonomia'?'?moderation=true':sheetMode==='1'?(raw?'?moderation=true':'?original='+encodeURIComponent(uid)):'')
 if(u&&p&&u.detail&&$('#correction')&&sessionStorage.getItem('edit:'+p.id+':'+u.detail+':'+p.rev)){
  poll=setTimeout(refresh,1200);return
 }
 if(u&&p&&p.rev===fresh.preps.find(x=>x.id===p.id)?.rev&&u.detail&&$('#correction')&&document.activeElement?.closest('#correction')){
  poll=setTimeout(refresh,1000);return
 }
 raw??=fresh.originalRows
 data=fresh;lookup=new Map(data.preps.flatMap((prep,index)=>prep.rows.map(row=>[row.key,{prep,index,row}])))
 p=data.preps.find(x=>x.id===uid)



 if(p?.trashed){
  main.innerHTML=`<div class="page"><h1>${esc(prepName(p))}</h1><p>Questa preparazione è nel cestino.</p>${b('Ripristina','restore:'+p.id,'primary')}</div>`
  return
 }
 if(uid==='tassonomia')return taxonomy()

 if(data.preps.some(x=>x.pending))poll=setTimeout(function resume(){if(dialog.open||$('.prepMenu:popover-open'))poll=setTimeout(resume,800);else refresh()},1500)
 if(!p){
  home()
  if(!unified&&params.has('aggiungi')){add(params.get('aggiungi'));params.delete('aggiungi');history.replaceState(null,'',location.pathname)}
  return
 }
 if(unified){
  const {renderPrivateSheet}=await import('./unified.mjs')
  return renderPrivateSheet({p,api,sheet,main,dialog,modal,toast,refresh,esc,link,scoped,library,sheetMode,params,stats,groups,labels,names})
 }
 if(sheetMode!=='1')return overview()
 const firstVisit=!u
 if(!u){
  const stored=JSON.parse(localStorage.getItem('operator:'+p.id)||'{}')
  u={panel:'source',field:'',filters:innerWidth>=900,guide:true,group:['duplicate','classify'].includes(next(p))?next(p):'all',y:0,x:0,q:'',tab:'egi',detail:0,open:[],selected:[],...stored}
  if(u.panel==='card'){u.detail=0;u.panel='source'}
  if(innerWidth<900)u.filters=false
  if(params.has('group')||params.has('q')||params.has('term')||params.has('kind')||params.has('review')){
   Object.assign(u,{filters:innerWidth>=900,group:params.get('group')||'all',last:params.get('last')==='1'&&['classify','duplicate'].includes(params.get('group')),exact:params.has('term')?'term':params.has('kind')?'kind':'',q:params.get('term')||params.get('kind')||params.get('q')||'',detail:0,selected:[],x:0,y:0,skip:false,tab:'egi'})
   history.replaceState(null,'',location.pathname)
  }
  const focus=p.rows.find(r=>String(r.row)===params.get('focus'))
  if(focus){
   Object.assign(u,{filters:innerWidth>=900,group:focus.sharedWith||focus.sharedRefs?'shared':focus.state,tab:'egi',last:false,q:'',exact:'',detail:params.get('panel')==='source'?focus.row:0,panel:'source',selected:[],x:0,y:0})
   history.replaceState(null,'',location.pathname)
  }
  if(params.has('resume'))toast('File già presente. Riprendi da dove eri rimasto.')
  if(u.tab==='raw')raw??=await api('/file/'+p.id+'?rows=true')
 }
 renderSheet()
 if(firstVisit&&params.has('focus')){
  const row=p.rows.find(r=>String(r.row)===params.get('focus'))
  if(row){
   $('tr[data-row="'+row.row+'"]')?.scrollIntoView({block:'nearest'})
   if(!u.detail)openCard(row,p)
  }
 }
 if(firstVisit&&params.has('review')&&p.proposals.length)run('words')
 if(firstVisit&&params.has('card')){
  const row=p.rows.find(r=>String(r.row)===params.get('card'))
  if(row)openCard(row,p)
  else toast('Questa riga non è disponibile nella preparazione.')
  history.replaceState(null,'',location.pathname)
 }
}
refresh().catch(e=>{main.innerHTML=`<div class="page"><p>${esc(e.message)}</p>${link('Riprova',location.pathname,'btn primary')} ${link('Torna alle preparazioni',library)}</div>`})
