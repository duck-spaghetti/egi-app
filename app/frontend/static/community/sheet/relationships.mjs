/** Explicit service, organization and shared-location decisions without automatic entity merges. */
import {record,resolvePair,sourcePositionStatus,needsGeocoding} from './model.mjs';
const norm=value=>(value||'').toLocaleLowerCase('it').replace(/^v\.\s*/,'via ').replace(/\s+/g,' ').trim();
const snapshot=(s,ids)=>JSON.stringify([s.pendingOperation,s.pairs,ids.map(id=>s.rows.find(r=>r.id===id))]);

/** A confirmed local association needs review when its identity-bearing inputs change. */
export function sharedAssociationCurrent(row,kind){const link=row[kind==='organization'?'sharedOrganization':'sharedLocation'];return !!link&&link.guard===JSON.stringify([row.values[kind==='organization'?'organization':'address'],row.values.external_id]);}

/** Group exact normalized evidence; same-address services remain independent candidates. */
export function comparisonGroups(s,kind='service'){
  const groups=new Map();
  for(const row of s.rows){
    if(row.mergedInto&&kind!=='service')continue;
    const name=norm(row.values.name),address=norm(row.values.address),org=norm(row.values.organization);
    const key=kind==='organization'?org:kind==='location'?address:name&&address?name+'\0'+address:'';
    if(!key)continue;if(!groups.has(key))groups.set(key,{key,label:kind==='organization'?row.values.organization:kind==='location'?row.values.address:row.values.name,ids:[]});groups.get(key).ids.push(row.id);
  }
  return [...groups.values()].filter(g=>g.ids.length>1).map(g=>({...g,kind}));
}

/** Freeze exact members and affected pairs; linking a place never resolves offer duplicates implicitly. */
export function relationshipPlan(s,group,decision,note=''){
  if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
  const current=comparisonGroups(s,group.kind).find(g=>g.key===group.key);
  if(!current||JSON.stringify(current.ids)!==JSON.stringify(group.ids))throw Error('Gruppo superato');
  if(!['distinct','link','coordinates'].includes(decision)||!note.trim()||note.length>2000)throw Error('Scegli una decisione e una nota');
  if(decision==='link'&&group.kind==='service')throw Error('Scegli organizzazione o luogo da collegare');
  const rows=group.ids.map(id=>s.rows.find(r=>r.id===id));
  const pairs=s.pairs.flatMap((p,index)=>group.ids.includes(p.a)&&group.ids.includes(p.b)&&p.decision==='pending'?[index]:[]);
  let donor=null,targets=[];
  if(decision==='coordinates'){
    if(group.kind!=='location')throw Error('Seleziona una sede');
    const candidates=rows.filter(r=>sourcePositionStatus(s,r)==='source'&&!r.positionReviewRequested),points=new Set(candidates.map(r=>JSON.stringify(r.sourcePosition.point)));
    if(points.size!==1)throw Error('Manca una coppia fonte univoca: verifica le coordinate del gruppo');
    donor=candidates[0];targets=rows.filter(r=>r.id!==donor.id&&needsGeocoding(s,r)&&!r.geo&&!r.positionReviewRequested&&sharedAssociationCurrent(r,'location')&&sharedAssociationCurrent(donor,'location')&&r.sharedLocation.id===donor.sharedLocation?.id);
    if(!targets.length)throw Error('Collega prima la sede condivisa; nessuna posizione mancante riutilizzabile senza sovrascrivere proposte o richieste di verifica');
  }
  return {kind:group.kind,ids:[...group.ids],label:group.label,decision,note:note.trim(),pairs,donor:donor?.id,targets:targets.map(r=>r.id),snapshot:snapshot(s,group.ids)};
}

/** Apply a frozen group decision with an undo receipt and unchanged source/service identities. */
export function applyRelationshipPlan(s,plan){
  if(s.pendingOperation||plan.snapshot!==snapshot(s,plan.ids))throw Error('Anteprima superata: riesamina il gruppo');
  const id=crypto.randomUUID(),at=new Date().toISOString(),field=plan.kind==='organization'?'sharedOrganization':'sharedLocation';
  const before=plan.ids.map(id=>{const r=s.rows.find(r=>r.id===id);return {id,link:structuredClone(r[field]||null),position:structuredClone(r.sharedPosition||null)};});
  if(plan.decision==='distinct'){if(!s.scanned)throw Error('Esegui prima il confronto servizi');for(const index of plan.pairs)resolvePair(s,index,'distinct');}
  if(plan.decision==='link')for(const row of s.rows.filter(r=>plan.ids.includes(r.id)))row[field]={id,kind:plan.kind,members:plan.ids,label:plan.label,note:plan.note,at,guard:JSON.stringify([row.values[plan.kind==='organization'?'organization':'address'],row.values.external_id])};
  if(plan.decision==='coordinates'){
    const donor=s.rows.find(r=>r.id===plan.donor);
    for(const row of s.rows.filter(r=>plan.targets.includes(r.id)))row.sharedPosition={point:structuredClone(donor.sourcePosition.point),donor:donor.id,donorProof:JSON.stringify(donor.sourcePosition),locationId:row.sharedLocation.id,address:row.values.address,note:plan.note,at,receipt:id};
  }
  const after=plan.ids.map(rowId=>{const r=s.rows.find(r=>r.id===rowId);return {id:rowId,link:r[field]||null,position:r.sharedPosition||null};});
  s.relationshipHistory??=[];s.relationshipHistory.push({kind:plan.kind,ids:plan.ids,label:plan.label,decision:plan.decision,note:plan.note,pairs:plan.pairs,donor:plan.donor,targets:plan.targets,id,at,before,after:structuredClone(after)});record(s,`${plan.kind}: ${plan.decision}, righe ${plan.ids.join(', ')} · ${plan.note}`);return id;
}

/** Undo only unchanged local links/coordinate reuse; later edits are never overwritten. */
export function undoRelationship(s,id){
  if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
  const receipt=s.relationshipHistory?.find(r=>r.id===id);if(!receipt||receipt.undone||receipt.decision==='distinct')throw Error('Usa il confronto della coppia per riaprire una decisione sui servizi');
  const field=receipt.kind==='organization'?'sharedOrganization':'sharedLocation';
  for(const saved of receipt.after){const row=s.rows.find(r=>r.id===saved.id);if(!row||JSON.stringify({id:row.id,link:row[field]||null,position:row.sharedPosition||null})!==JSON.stringify(saved))throw Error('Collegamento modificato successivamente: riesamina prima di annullare');}
  for(const saved of receipt.before){const row=s.rows.find(r=>r.id===saved.id);if(saved.link)row[field]=saved.link;else delete row[field];if(saved.position)row.sharedPosition=saved.position;else delete row.sharedPosition;}
  receipt.undone=true;record(s,'Annullata decisione condivisa '+id);
}

/** Render one group at a time, including differing evidence and explicit pair merge entrypoints. */
export function createRelationships({state,save,render,modal,esc,button,toast}){
  let plan;
  const ui=()=>state().relationshipUI??={kind:'service',group:0};
  const current=()=>comparisonGroups(state(),ui().kind)[ui().group||0];
  function view(){
    const s=state(),groups=comparisonGroups(s,ui().kind),group=current(),rows=(group?.ids||[]).map(id=>s.rows.find(r=>r.id===id));
    const pairs=s.pairs.map((p,index)=>({...p,index})).filter(p=>group?.ids.includes(p.a)&&group.ids.includes(p.b));
    return `<section class="relationship-review"><div class="row between"><h2>Servizi, organizzazioni e sedi</h2>${button(s.scanned?'Ripeti confronto servizi':'Cerca possibili doppioni','scan','primary')}</div><div class="row"><label>Confronta<select id="relationship-kind">${[['service','Possibili doppioni di servizio'],['organization','Organizzazioni con lo stesso nome'],['location','Servizi allo stesso indirizzo']].map(([value,label])=>`<option value="${value}" ${ui().kind===value?'selected':''}>${label}</option>`).join('')}</select></label><label>Gruppo<select id="relationship-group">${groups.map((g,index)=>`<option value="${index}" ${index===(ui().group||0)?'selected':''}>${esc(g.label)} · ${g.ids.length} righe</option>`).join('')}</select></label><b>${groups.length} gruppi · ${s.pairs.filter(p=>p.decision==='pending').length} coppie di servizi aperte</b></div><p>Somiglianza testuale = candidato. Collegare una sede o un’organizzazione non unisce i servizi e non risolve i loro doppioni. Gli ID fonte distinti restano visibili.</p>${group?`<h3>${esc(group.label)}</h3><div class="table-scroll"><table class="relationship-records"><thead><tr><th>Riga / ID fonte</th><th>Servizio e organizzazione</th><th>Indirizzo / coordinate</th><th>Prestazioni e accesso</th><th>Contatti e orari</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${r.id} · ${esc(r.values.external_id||r.raw[s.headers.indexOf('id_fonte')])}${r.mergedInto?`<small>Unita nella ${r.mergedInto}</small>`:''}</td><td><b>${esc(r.values.name)}</b><p>${esc(r.values.organization)}</p></td><td>${esc(r.values.address)}<p>${r.sourcePosition?.point?esc(JSON.stringify(r.sourcePosition.point)):'Coordinate fonte non disponibili'}</p>${r.sharedLocation?'<small>Sede collegata esplicitamente</small>':''}${r.sharedPosition?'<small>Coordinate riutilizzate dalla riga '+r.sharedPosition.donor+'</small>':''}</td><td>${esc(r.values.declared_offers)}<p>${esc(r.values.access)}</p><p>${esc(r.values.audience)}</p></td><td><details><summary>Confronta valori</summary><pre>${esc(r.values.phone)}</pre><pre>${esc(r.values.hours)}</pre></details></td></tr>`).join('')}</tbody></table></div><div class="row">${ui().kind!=='service'?button(ui().kind==='location'?'Collega sede condivisa':'Collega organizzazione condivisa','relations-preview:link','primary'):''}${ui().kind==='location'?button('Proponi riuso coordinate fonte','relations-preview:coordinates','quiet'):''}${button('Mantieni servizi distinti nel gruppo','relations-preview:distinct','quiet',!s.scanned||!pairs.some(p=>p.decision==='pending')?'disabled':'')}</div><div>${pairs.map(p=>`<p>Servizi ${p.a} / ${p.b}: ${esc(p.decision)} · ${button('Confronta per unire',`merge:${p.index}`,'text-button')}${p.decision==='pending'?button('Mantieni questi servizi distinti',`distinct:${p.index}`,'text-button'):''}${p.decision!=='pending'?button('Riapri confronto',`defer:${p.index}`,'text-button'):''}</p>`).join('')}</div>`:'<p class="empty">Nessun gruppo con queste caratteristiche. Nessuna associazione automatica.</p>'}<details><summary>Decisioni condivise e annullamento</summary>${(s.relationshipHistory||[]).slice().reverse().map(r=>`<p>${esc(r.kind+' · '+r.decision+' · '+r.note)} · righe ${r.ids.join(', ')} ${!r.undone&&r.decision!=='distinct'?button('Annulla decisione','relations-undo:'+r.id,'text-button'):r.undone?'Annullata':''}</p>`).join('')||'Nessuna decisione'}</details></section>`;
  }
  function handle(action){
    const [verb,value]=action.split(':');if(!verb.startsWith('relations-'))return false;
    if(verb==='relations-preview'){
      const group=current();if(!group)throw Error('Seleziona un gruppo');
      modal('Decisione sul gruppo',`<p>${esc(group.label)} · righe ${group.ids.join(', ')}. Azione: ${esc(value)}. Le offerte conservano identità e originali.</p><label>Motivazione<textarea id="relationship-note" rows="3" maxlength="2000"></textarea></label>`,button('Annulla','close')+button('Mostra anteprima','relations-stage:'+value,'primary'),{floating:true});return true;
    }
    if(verb==='relations-stage'){
      plan=relationshipPlan(state(),current(),value,document.querySelector('#relationship-note').value);
      modal('Anteprima decisione sul gruppo',`<p>${esc(plan.label)} · ${esc(plan.note)}</p><p>Righe coinvolte: ${plan.ids.join(', ')}. ${plan.decision==='distinct'?plan.pairs.length+' coppie aperte saranno mantenute distinte':plan.decision==='coordinates'?'Coordinate dalla riga '+plan.donor+' alle righe '+plan.targets.join(', '):'Collegamento locale condiviso, servizi distinti'}. Nessuna conferma geografica automatica.</p>`,button('Annulla','close')+button('Applica decisione','relations-apply','primary'),{floating:true});return true;
    }
    if(verb==='relations-apply'){applyRelationshipPlan(state(),plan);document.querySelector('#dialog').close();toast('Decisione registrata.');}
    if(verb==='relations-undo')undoRelationship(state(),value);
    save();render();return true;
  }
  function change(el){if(!['relationship-kind','relationship-group'].includes(el.id))return false;if(el.id==='relationship-kind'){ui().kind=el.value;ui().group=0;}else ui().group=Number(el.value);save();render();return true;}
  return {view,handle,change};
}
