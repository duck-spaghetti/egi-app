import {localFetch as fetch} from '../js/features/community/local-request.js';
import {columns,egiColumns,essential,locked,values,stringValue,changes} from './contract-grid.js';
/** Read-only catalogue context. Grouping by label is navigation, never identity resolution. */
export function contextGroups(rows,current){
 const places=new Set(current.places.map(p=>p.key).filter(Boolean));
 const here=[],related=[];
 const names=r=>[...r.facilities,r.name.split(' — ').at(-1).split(' - ')[0].trim().toLowerCase()].filter(v=>v.length>=8);
 const anchors=names(current);
 for(const row of rows){
  if(row.id===current.id)continue;
  if(row.places.some(p=>places.has(p.key)))here.push(row);
  else if((current.observation&&current.observation===row.observation)||
    (current.organization&&current.organization===row.organization)||
    anchors.some(f=>names(row).includes(f)))related.push(row);
 }
 return {here,related};
}
export function entities(rows,kind,proposals){
 const groups=new Map(),byId=new Map();
 for(const p of proposals.filter(p=>p.kind===kind)){
  for(const id of p.service_ids){
   if(!byId.has(id))byId.set(id,[]);
   byId.get(id).push(p);
  }
 }
 for(const row of rows){
  const entries=kind==='service'?[[row.id,row.name]]:kind==='organization'?[[row.organization,row.organization]]:row.places.map(p=>[p.key||row.id+' '+p.address,p.address]);
  if(!entries.some(([,label])=>label))entries.push(['missing:'+row.id,(kind==='organization'?'Ente':'Indirizzo')+' da identificare · '+row.name]);
  for(const [key,label] of entries){
   if(!label)continue;
   if(!groups.has(key))groups.set(key,{key,label,rows:[],proposals:new Set(),aliases:new Set()});
   const group=groups.get(key);
   if(!group.rows.includes(row))group.rows.push(row);
   group.aliases.add(label);
   for(const p of byId.get(row.id)||[])group.proposals.add(p);
  }
 }
 return [...groups.values()].sort((a,b)=>b.proposals.size-a.proposals.size||a.label.localeCompare(b.label,'it'));
}
export function setupQueues({rows,concepts=[],agent,identity,escape,open,meta,edits,publicCopy,busy,renderCards,waitForQueue=async()=>{},reloadQueue=()=>agent.load()}){
 const el=id=>document.getElementById(id);
 const titles={service:'Servizi',organization:'Enti',address:'Luoghi'};
 let kind='service',page=0,active,groups=[],version=0,cleanup=[];
 const link=(row,source=null)=>`<button class="context-link" data-card="${escape(row.id)}"><strong>${escape(row.name)}</strong>${source?.observation&&source.observation===row.observation?' <span class="tag">Stessa scheda di origine</span>':''} · ${escape(row.address||'Sede da verificare')}<small>${escape(row.organization||'')} · ${escape(row.offers.join(', '))}</small></button>`;
 function draftLocation(row){
  const draft=agent.saved?.(row.id);
  if(!draft?.address_id)return row;
  const address=draft.edits.address;
  return {...row,address,places:[{key:draft.address_id,address}],
   contract:{...row.contract,address:{address_id:draft.address_id,address}}};
 }
 function context(row){
  const {here,related}=contextGroups(rows.map(draftLocation),draftLocation(row));
  return [['Altri servizi qui presso questo luogo',here],['Altre sedi o schede collegate da verificare',related]].map(([label,items])=>items.length?`<details class="context-list"><summary>${label} (${items.length})</summary>${items.map(item=>link(item,row)).join('')}</details>`:'').join('');
 }
 let mode='moderation',sample={items:[],services:[]},slice=[],view='table',currentId;
 let annotations={};
 const read=k=>annotations[k]?.value;
 async function record(key,value){
  try{
   const response=await fetch('/api/queue/table',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({key,value,version:annotations[key]?.version||0})});
   if(!response.ok)throw Error();
   annotations[key]=await response.json();
   return true;
  }catch{alert('Bozza non salvata. Aggiorna la tabella e controlla la versione.');return false;}
 }
 const fieldNames={name:'Nome',description:'Descrizione',organization:'Ente',address:'Indirizzo',contacts:'Contatti',phones:'Telefono',costs:'Costi',conditions:'Accesso',schedules:'Orari',prestations:'Prestazioni',operational_status:'Stato'};
 const fmt=x=>Array.isArray(x)?x.map(fmt).join(' · '):x&&typeof x==='object'?x.text||x.label||x.name||[x.display||x.value,x.purpose].filter(Boolean).join(' · ')||JSON.stringify(x):String(x??'');
 const clean=x=>escape(fmt(x)||'—');
 const pending=p=>p.sample?!read(p.key)||read(p.key).action==='deferred':!p.decision||['pending','deferred'].includes(p.decision.action)||p.plan_stale;
 const trialFields={nome:'name',descrizione:'description',prestazioni:'prestations',orari:'schedules',accesso:'conditions',destinatari:'conditions',costi:'costs',contatti:'contacts',stato:'operational_status'};
 const extraItems=id=>(el('dup-state').value==='sample'?sample.items:[]).filter(p=>p.mode==='moderation'&&p.kind==='service'&&p.service_ids.includes(id));
 const extraFields=id=>extraItems(id).map(p=>trialFields[p.field]);
 const localKey=g=>'entity.'+kind+'.'+g.key;
 function names(g){
  const values=kind==='address'?g.rows.flatMap(r=>r.places.filter(p=>(p.key||r.id+' '+p.address)===g.key).map(p=>p.name)).filter(Boolean):String(g.key).startsWith('missing:')?[]:[g.label];
  return [...new Set(values)].join(' / ');
 }
 function title(g){return kind==='service'?meta(g.rows[0]).name:read(localKey(g))?.name||names(g)||'Nome da indicare';}
 function proposalText(p){
  if(p.sample)return p.field+' · '+fmt(read(p.key)?.value||p.after||(p.removal?'Rimuovere questa voce':p.reason));
  if(p.result)return p.result.notes.split('Tutti gli ID')[0]||p.title;
  const o=p.options?.[0];
  if(!o)return p.title;
  return Object.entries(o.changes||{[p.target]:o.value}).map(([k,v])=>{
   const diff=Array.isArray(v)?v.filter(x=>!(p.dependencies[k]||[]).some(y=>JSON.stringify(y)===JSON.stringify(x))):v;
   return (fieldNames[k]||k)+' · '+(fmt(diff)||p.title);
  }).join(' / ');
 }
 const dependency=p=>p.depends_on&&sample.items.find(other=>other.value?.concept_key===p.depends_on&&p.service_ids.every(id=>other.service_ids.includes(id)));
 function samplePanel(items){
  return items.map(p=>{
   const d=read(p.key),value=d?.value??p.after??'',parent=dependency(p);
   const blocked=p.depends_on&&(!parent||read(parent.key)?.action!=='accepted');
   return '<article class="trial" data-trial="'+escape(p.key)+'"><strong>Astra 6.3 · '+escape(p.ref)+' · '+escape(p.field)+'</strong> · '+escape(p.action)+' · '+({accepted:'Accolta in bozza',rejected:'Rifiutata',deferred:'Rinviata',amended:'Modificata'}[d?.action]||'Da valutare')+
   '<p>Schede coinvolte · '+clean(p.cards.map(n=>sample.services[n-1].name))+'</p><p>Attuale · '+clean(p.before)+'</p><p><b>Proposta · '+clean(p.removal?'Rimuovere la voce indicata':p.after||'Verifica richiesta')+'</b></p>'+(d?.action==='amended'?'<p><b>Bozza modificata · '+clean(d.value)+'</b></p>':'')+'<p>'+clean(p.reason)+'</p><details><summary>Fonti, limiti e valore strutturato</summary><p>'+clean(p.limits)+'</p><p>'+escape(JSON.stringify(p.reliability))+'</p><pre>'+escape(JSON.stringify(p.value??null,null,2))+'</pre>'+p.evidence.map(e=>'<blockquote>'+clean(e.quote)+'<br><small>'+clean(e.file)+' · '+clean(e.locator)+'</small></blockquote>').join('')+'</details>'+
   (p.depends_on?'<p class="editorial-note">'+(blocked?'Prima accogli la prestazione ':'Collegamento alla prestazione ')+clean(parent?.ref)+' · '+clean(p.depends_on)+'</p>':'')+
   (p.errors?.length?'<p class="plan-blocked">'+clean(p.errors)+'</p>':'')+
   '<details><summary>Modifica manuale e bozza locale</summary><label>Testo della bozza<textarea rows="2">'+cleanText(value)+'</textarea></label><button data-decision="amended">Salva modifica manuale</button></details><small>La decisione riguarda l’intera proposta della prova 50 e resta in questo browser.</small><div>'+
   ((p.after||p.removal)&&p.valid!==false?'<button data-decision="accepted" '+(blocked?'disabled':'')+'>'+(p.removal?'Approva rimozione in bozza':'Accogli proposta')+'</button>':'')+' <button data-decision="rejected">Rifiuta</button> <button data-decision="deferred">Rinvia</button></div></article>';
  }).join('');
 }
 const cleanText=v=>escape(fmt(v));
 function serviceExtras(id){
  currentId=id;
  const root=el('detail-content');
  root.querySelectorAll('[data-trial],.contract-detail').forEach(node=>node.remove());
  const slots={nome:'.service-title',descrizione:'#suggestion-items',orari:'#sec-orari',contatti:'#sec-contatti'};
  for(const p of extraItems(id)){
   const key=p.field==='destinatari'?'audience':p.field==='accesso'?'access':trialFields[p.field];
   const dest=root.querySelector(slots[p.field]||'[data-proposal-slot="'+key+'"]')||root.querySelector('#sec-info');
   dest.insertAdjacentHTML(dest.matches('.service-title')?'afterend':'beforeend',samplePanel([p]));
  }
  const row=rows.find(item=>item.id===id);
  if(row){
   const group=(kind==='service'&&groups.find(item=>item.key===id))||{key:id,rows:[row],proposals:[]};
   root.insertAdjacentHTML('beforeend',contractDetail(group,'service'));
  }
 }
 function show(next){
  view=next;
  el('duplicates').hidden=view==='service';el('moderation').hidden=view!=='service';
  el('browse').hidden=view!=='table';el('object-view').hidden=view!=='object';
  el('to-table').hidden=view==='table';
  el('open-new-services').hidden=view!=='table'||mode!=='moderation'||kind!=='service';
  document.querySelectorAll('[data-queue],[data-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.queue===mode||b.dataset.kind===kind)));
 }
 function unsaved(){
  return [...document.querySelectorAll('#entity-edit input,.trial textarea')].some(n=>n.getClientRects().length&&n.value!==n.defaultValue);
 }
 function safe(){
  if(unsaved()&&!confirm('Scartare il testo non salvato e cambiare vista?'))return false;
  if(!busy())return true;
  alert('Salva o scarta le modifiche in corso prima di cambiare vista.');return false;
 }
 function showService(id){
  if(!safe())return;
  show('service');open(id);
 }
 async function detail(g){
  if(!g)return;
  active=g.key;
  if(mode==='moderation'&&kind==='service'){showService(g.rows[0].id);return;}
  show('object');
  const stamp=++version;
  cleanup.forEach(fn=>fn());cleanup=[];
  const pane=el('duplicate-detail');
  pane.textContent='Caricamento del dettaglio…';
  try{await waitForQueue();}catch{
   if(stamp===version) pane.textContent='Coda non disponibile. Torna alla tabella e usa Aggiorna.';
   return;
  }
  if(stamp!==version||view!=='object')return;
  g=groups.find(group=>group.key===g.key)||g;
  const ps=[...g.proposals],originals=ps.filter(p=>!p.sample);
  const local=read(localKey(g));
  pane.innerHTML='<h2>'+clean(title(g))+'</h2><p>'+clean([...g.aliases])+' · '+g.rows.length+' schede collegate</p>'+
   (kind==='service'?'':'<form id="entity-edit"><label>Nome '+(kind==='address'?'del luogo':'dell’ente')+'<input required maxlength="250" name="name" value="'+cleanText(local?.name??names(g))+'"></label><label>Nota interna<input name="note" maxlength="1000" value="'+cleanText(local?.note)+'"></label><button>Salva bozza locale</button><small>Bozza della tabella in Community · nessuna modifica alle schede collegate</small></form>')+
   '<div id="native-service"></div>'+samplePanel(ps.filter(p=>p.sample))+
   (mode==='dedup'?identity.render(null,false,originals,rows):originals.map(p=>'<article class="trial"><b>'+clean(p.title)+'</b><p>'+clean(proposalText(p))+'</p><button data-card="'+escape(p.service_id)+'">Confronta e decidi nella scheda</button></article>').join(''))+
   '<h3>Servizi collegati</h3>'+g.rows.map(r=>link(r)).join('')+contractDetail(g,kind);
  if(el('entity-edit'))el('entity-edit').onsubmit=async e=>{
   e.preventDefault();const fields=Object.fromEntries(new FormData(e.target));fields.name=fields.name.trim();
   if(fields.name&&await record(localKey(g),fields)){detail(g);el('dup-message').textContent='Bozza locale salvata.';}
  };
  if(kind==='service'){
   const row=g.rows[0];el('native-service').innerHTML=context(row)+'<div id="native-view"></div>';
   try{const cards=await renderCards(row.id);if(stamp!==version||view!=='object')return;
    el('native-view').innerHTML=cards.html;cleanup=cards.bind(el('native-view'));
   }catch{if(stamp===version&&el('native-view'))el('native-view').textContent='Scheda non disponibile.';}
  }
 }
 function list(reset=false){
  if(reset){active=null;page=0;}
  const q=el('dup-search').value.trim().toLocaleLowerCase('it'),status=el('dup-state').value;
  const missing=el('field-filter').value;
  const results=groups.filter(g=>(!missing||missing==='*'||missing==='@'||!cellText(fieldsFor(g),missing))&&(!q||[title(g),...g.aliases,...g.rows.flatMap(r=>[r.name,r.address,r.organization,...r.offers])].join(' ').toLocaleLowerCase('it').includes(q))&&
   (!status||(status==='sample'?g.rows.some(r=>sample.services.some(s=>s.id===r.id)):status==='none'?!g.proposals.size:status==='any'?g.proposals.size:[...g.proposals].some(pending))));
  page=Math.max(0,Math.min(page,Math.ceil(results.length/20)-1));slice=results.slice(page*20,page*20+20);
  const count=new Set(results.flatMap(g=>[...g.proposals])).size;
  el('dup-count').textContent=results.length+(results.length===1?' risultato · ':' risultati · ')+count+(count===1?' proposta':' proposte distinte');
  el('dup-prev').disabled=!page;el('dup-next').disabled=(page+1)*20>=results.length;
  el('table-page').textContent=(page+1)+' / '+Math.max(1,Math.ceil(results.length/20));
  renderGrid();
 }
 const gridKey=(g,recordKind=kind)=>'fields.'+recordKind+'.'+g.key;
 const fieldsFor=(g,recordKind=kind)=>{
  const original=values(g,recordKind,meta,edits),draft=read(gridKey(g,recordKind))?.fields||{},local=read('entity.'+recordKind+'.'+g.key);
  if(recordKind!=='service'&&local?.name!=null)draft.name=local.name;
  return {original,draft,get proposals(){return changes(g,read,pending,publicCopy);}};
 };
 const cols=()=>mode==='dedup'?[columns[kind][0],['identity','Decisione di identità'],...columns[kind].slice(1)]:columns[kind];
 const isLocked=k=>locked(k)||k==='identity';
 const cellText=(f,k)=>stringValue(k,f.draft[k]??f.original[k]);
 function compare(c){
  return '<small>'+cleanText([c.ref,c.state,c.action].filter(Boolean).join(' · '))+'</small>'+
   (c.scope?'<small>'+cleanText(c.scope)+'</small>':'')+
   (c.old?'<div class="change-line prior">Prima · '+cleanText(c.old)+'</div>':'')+
   '<div class="change-line result">'+'Risultato · '+cleanText(c.next||'Rimozione')+'</div>';
 }
 function contractDetail(group,recordKind){
  const field=fieldsFor(group,recordKind);
  return '<details class="contract-detail"><summary>Dettaglio del contratto EGI–HSDS</summary><dl>'+
   columns[recordKind].map(([key,label])=>{
    const draft=key in field.draft;
    const value=cellText(field,key);
    return '<div><dt>'+label+' <code>'+key+'</code></dt><dd>'+
     (draft?'<small>Attuale · '+cleanText(stringValue(key,field.original[key])||'—')+'</small>':'')+
     (draft?'Bozza · ':'')+cleanText(value||'—')+'</dd></div>';
   }).join('')+'</dl></details>';
 }
 let visible=[];
 function renderGrid(){
  const filter=el('field-filter'),all=cols();
  if(filter.dataset?.kind!==kind+mode){
   filter.innerHTML='<option value="">Campi essenziali EGI</option><option value="*">Mostra i campi con proposte</option><option value="@">Tutti i campi EGI–HSDS</option>'+all.filter(([k])=>!isLocked(k)).map(([k,label])=>'<option value="'+k+'">'+label+' vuoto</option>').join('');
   if(filter.dataset)filter.dataset.kind=kind+mode;
  }
  visible=slice.map(g=>({...fieldsFor(g)}));
  const selected=filter.value;
  const showContract=selected==='@';
  const base=egiColumns[kind].map(key=>all.find(([k])=>k===key));
  if(mode==='dedup')base.unshift(all.find(([k])=>k==='identity'));
  const fields=showContract?all:selected==='*'?all.filter(([k])=>visible.some(f=>f.proposals[k])):
   selected?[...all.filter(([k])=>k===selected),...base.filter(([k])=>k!==selected)]:base;
  el('dup-results').innerHTML='<table class="contract"><thead><tr><th>'+titles[kind]+'</th>'+fields.map(([k,label])=>'<th>'+label+(showContract?'<small>'+({street:'address_1 · via',civic:'address_1 · civico',address:'formatted',identity:'Deduplicazione'}[k]||k)+'</small>':'')+'</th>').join('')+'</tr></thead><tbody>'+slice.map((g,i)=>{
   const f=visible[i],n=essential[kind].filter(k=>!cellText(f,k)||(k==='status'&&cellText(f,k)==='unknown')).length;
   return '<tr><td><button class="row-title" data-group="'+i+'">'+clean(kind==='address'?g.label:f.draft.name||title(g))+'</button><small>'+n+' essenziali vuoti · '+[...g.proposals].filter(pending).length+' da valutare</small><button class="open-record" data-group="'+i+'">'+(kind==='service'?'Apri scheda':'Dettaglio')+'</button></td>'+fields.map(([k,label])=>{
    const v=kind==='organization'&&k==='services'?String(g.rows.length):cellText(f,k),ps=f.proposals[k]||[],manual=k in f.draft;
    const value=(manual?'<small>Attuale · '+clean(f.original[k])+'</small>':'')+'<span class="grid-value">'+(manual?'Bozza · ':'')+(v?cleanText(v):isLocked(k)?'—':'+ Completa')+'</span>';
    return '<td class="'+(ps.length?'suggested':!v&&!isLocked(k)?'empty':'')+'"><button class="grid-cell" data-row="'+i+'" data-field="'+k+'" aria-label="'+label+' · '+cleanText(g.label)+'">'+(k==='identity'&&ps.length?'':value)+ps.slice(0,1).map(compare).join('')+(ps.length>1?'<small>Altre '+(ps.length-1)+' proposte</small>':'')+'</button></td>';
   }).join('')+'</tr>';
  }).join('')+'</tbody></table>'+(slice.length?'':'<p>Nessun risultato. Cambia la ricerca o il filtro.</p>');
 }
 function editor(i,k){
  const g=slice[i],f=visible[i],dialog=el('field-dialog'),label=cols().find(([key])=>key===k)[1];
  dialog.innerHTML='<form><h2>'+label+'</h2><p>'+clean(g.label)+'</p><small>Valore attuale</small><p>'+clean(f.original[k])+'</p>'+
   (f.proposals[k]||[]).map(c=>'<div class="comparison">'+compare(c)+'<p>'+clean(c.reason)+'</p></div>').join('')+
   (isLocked(k)?'':'<label>Risultato in bozza<textarea rows="4" maxlength="16000">'+cleanText(cellText(f,k))+'</textarea></label><small>Bozza testuale della tabella, salvata in Community. Le decisioni sulle proposte si prendono nel dettaglio.</small>')+
   '<footer><button type="button" id="close-field">Chiudi</button><button type="button" id="open-field">Dettaglio</button>'+(isLocked(k)?'':(k in f.draft?'<button type="button" id="reset-field">Ripristina</button>':'')+'<button class="primary">Salva bozza</button>')+'</footer></form>';
  const input=dialog.querySelector('textarea');
  const safeClose=()=>!input||input.value===input.defaultValue||confirm('Scartare il testo non salvato?');
  dialog.oncancel=e=>{if(!safeClose())e.preventDefault();};
  el('close-field').onclick=()=>{if(safeClose())dialog.close();};
  el('open-field').onclick=()=>{if(safeClose()){dialog.close();detail(g);}};
  async function save(reset){
   if(isLocked(k))return;
   const val=reset?undefined:input.value.trim();
   const ok=k==='name'&&kind!=='service'?await record(localKey(g),{...read(localKey(g)),name:val}):await record(gridKey(g),{fields:{...read(gridKey(g))?.fields,[k]:val}});
   if(ok){dialog.close();list();}
  }
  dialog.querySelector('form').onsubmit=async e=>{e.preventDefault();save(false);};
  if(dialog.querySelector('#reset-field'))el('reset-field').onclick=()=>save(true);
  dialog.showModal();
 }

 function refresh(updateDetail=true){
  const source=el('dup-state').value==='sample'?[]:mode==='dedup'?agent.state().identity_proposals||[]:agent.all().flatMap(p=>{
   const keys=new Set([p.target,...(p.options||[]).flatMap(o=>Object.keys(o.changes||{}))]);
   const kinds=new Set([...keys].map(k=>k==='organization'?'organization':k==='address'?'address':'service'));
   return [...kinds].map(kind=>({...p,kind,service_ids:[p.service_id]}));
  });
  groups=entities(kind==='address'?rows.map(draftLocation):rows,kind,[...source,...(el('dup-state').value==='sample'?sample.items.filter(p=>p.mode===mode):[])]);
  list();
  if(updateDetail&&view==='object')detail(groups.find(g=>g.key===active));
 }
 function browse(){
  version++;cleanup.forEach(fn=>fn());cleanup=[];
  el('dup-title').textContent=titles[kind];el('dup-message').textContent='';show('table');refresh();
 }
 let sampleRequest;
 function loadSample(){
  if(!sampleRequest)sampleRequest=(async()=>{
   const response=await fetch('/api/experiment50');
   if(!response.ok)throw Error('Esperimento non disponibile');
   sample=await response.json();
  })().catch(error=>{sampleRequest=null;throw error;});
  return sampleRequest;
 }
 async function start(){
  const response=await fetch('/api/queue/table');
  if(!response.ok)throw Error('Annotazioni non disponibili');
  annotations=await response.json();
  if(el('dup-state').value==='sample')await loadSample();
  document.querySelectorAll('[data-queue],[data-kind]').forEach(b=>{b.disabled=false;b.onclick=()=>{
   if(!safe())return;
   el('field-filter').value='';el('dup-results').scrollLeft=0;mode=b.dataset.queue||mode;kind=b.dataset.kind||kind;page=0;active=null;el('dup-search').value='';browse();
  };});
  browse();
 }
 el('table-refresh').onclick=async()=>{if(!safe())return;el('dup-count').textContent='Aggiornamento…';try{if(el('dup-state').value==='sample'){sampleRequest=null;await loadSample();}else await reloadQueue();await start();const status=el('queue-loading');if(status)status.textContent='';}catch{el('dup-count').textContent='Aggiornamento non riuscito. Riprova.';}};
 el('to-table').onclick=()=>{if(safe())browse();};
 el('field-filter').onchange=()=>{el('dup-results').scrollLeft=0;list(true);};
 el('dup-results').onclick=e=>{const cell=e.target.closest('[data-field]');if(cell){editor(cell.dataset.row,cell.dataset.field);return;}const b=e.target.closest('[data-group]');if(b)detail(slice[b.dataset.group]);};
 el('dup-search').oninput=()=>list(true);el('dup-state').onchange=async()=>{
  page=0;
  if(el('dup-state').value==='sample'){
   refresh();el('dup-count').textContent='Caricamento della prova Astra…';
   try{await loadSample();}catch{if(el('dup-state').value==='sample')el('dup-count').textContent='Prova Astra non disponibile. Usa Aggiorna per riprovare.';return;}
  }
  refresh();
 };
 el('dup-prev').onclick=()=>{page--;list();};el('dup-next').onclick=()=>{page++;list();};
 document.addEventListener('click',e=>{
  const b=e.target.closest('[data-card]');if(b){showService(b.dataset.card);return;}
  const button=e.target.closest('[data-decision]');if(!button)return;
  const box=button.closest('[data-trial]'),key=box.dataset.trial,p=sample.items.find(x=>x.key===key);
  const action=button.dataset.decision;
  const edit=box.querySelector('textarea');
  if(action!=='amended'&&edit.value!==edit.defaultValue&&!confirm('Scartare la modifica manuale e registrare la decisione?'))return;
  if(action==='accepted'&&p.depends_on&&read(dependency(p)?.key)?.action!=='accepted')return;
  const dependents=sample.items.filter(other=>other.depends_on&&dependency(other)?.key===key);
  if(action!=='accepted'&&dependents.some(child=>read(child.key)?.action==='accepted')){
   alert('Riesamina prima le proposte collegate già accolte.');return;
  }
  const value=action==='amended'?box.querySelector('textarea').value.trim():p.after;
  if(action==='amended'&&!value){alert('Inserisci la modifica.');return;}
  if(record(key,{action,value,service_ids:p.service_ids})){
   const replacement=document.createElement('template');
   replacement.innerHTML=samplePanel([p]);box.replaceWith(replacement.content);
   for(const child of dependents){
    const node=document.querySelector('[data-trial="'+child.key+'"]');
    if(node){const edit=node.querySelector('textarea');if(edit.value===edit.defaultValue)node.outerHTML=samplePanel([child]);}
   }
  }
 });
 window.addEventListener('beforeunload',event=>{const edit=el('field-dialog').querySelector('textarea');if(unsaved()||(el('field-dialog').open&&edit&&edit.value!==edit.defaultValue)){event.preventDefault();event.returnValue='';}});
 return {context,refresh,start,showService,show,serviceExtras,extraFields,concepts:()=>concepts.length?concepts:sample.concepts||[],sampleIds:()=>el("dup-state").value==="sample"?new Set(sample.services.map(s=>s.id)):null};
}
