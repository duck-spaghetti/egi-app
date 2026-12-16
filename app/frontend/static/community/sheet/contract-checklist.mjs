import {sharedAssociationCurrent} from './relationships.mjs';
/** Grouped, conservative preparation statistics with exact row identities behind each count. */
import {fields,emptyCell,positionStatus} from './model.mjs';
import {fieldProblems,fieldCheck,fieldSourceState} from './preparation.mjs';
import {contractGroups,fieldRequirement,requirementLabels,checklistStateLabels,checklistStateColors} from './contract-profile.mjs';
export const checklistLabels={...fields,position:'Coordinate e posizione',provenance:'Identità e provenienza',classification:'Tassonomia'};

/** Return one exclusive processing state and an independent current human-check overlay. */
export function checklistProgress(s,row,key){
  if(key==='position'){
    const state=positionStatus(row,s),valid=['source','reliable'].includes(state);
    return {state:valid?'valid':state==='missing'?'pending':'error',reviewed:state==='reliable'&&!!row.geoAccepted,reason:state==='source'?'Coordinate fonte disponibili; precisione geografica non confermata':state};
  }
  if(key==='classification')return {state:row.category?(row.categoryAccepted?'valid':'partial'):'pending',reviewed:!!row.categoryAccepted,reason:'Conferma tassonomica separata'};
  const problems=fieldProblems(s,row,key),check=fieldCheck(s,row,key),source=fieldSourceState(s,row,key),present=!emptyCell(row.values[key]);
  let state;
  if(key==='provenance')state=problems.length?'error':'valid';
  else if(problems.length)state=present?'error':source.state==='unknown'?'unknown':'partial';
  else if(check.current&&check.saved.outcome==='not_applicable')state='not_applicable';
  else if(check.current&&check.saved.outcome==='unacquired')state='unknown';
  else if(present)state='valid';
  else if(source.state==='unknown')state='unknown';
  else if(check.current&&check.saved.outcome==='absent')state='absent';
  else state='pending';
  return {state,reviewed:check.current&&check.saved.outcome!=='unacquired'&&state!=='error',reason:problems.join(' · ')||source.reason};
}

/** Count rows, not inferred entities; non-applicable rows are outside the applicable denominator. */
export function contractChecklist(s,rows=s.rows.filter(r=>!r.mergedInto)){
  return contractGroups.map(group=>({...group,items:group.fields.map(key=>{
    const counts=Object.fromEntries([...Object.keys(checklistStateLabels),'reviewed','unreviewed'].map(k=>[k,[]]));
    for(const row of rows){const progress=checklistProgress(s,row,key);counts[progress.state].push(row.id);counts[progress.reviewed?'reviewed':'unreviewed'].push(row.id);}
    return {key,label:checklistLabels[key],requirement:fieldRequirement(key),total:rows.length,requiredRows:rows.filter(r=>fieldRequirement(key,r)==='required').length,applicable:rows.length-counts.not_applicable.length,counts};
  })}));
}

/** Own checklist scope and navigation; no extraction or human decision occurs on entry. */
export function createContractChecklist({state,rows,save,render,esc,button,recover,enterScope=()=>null,leaveScope=()=>{}}){
  const ui=()=>state().checklistUI??={query:''};
  const chosen=()=>{const query=(ui().query||'').toLocaleLowerCase('it');return (ui().scope==='visible'?rows():state().rows).filter(r=>!r.mergedInto&&(!query||[...r.raw,...Object.values(r.values)].join(' ').toLocaleLowerCase('it').includes(query)));};
  function view(){
    const s=state(),list=chosen(),groups=contractChecklist(s,list),all=s.rows.filter(r=>!r.mergedInto);
    const orgs=new Set(list.map(r=>r.organizationId||(sharedAssociationCurrent(r,'organization')?r.sharedOrganization.id:null)).filter(Boolean)),locations=new Set(list.map(r=>sharedAssociationCurrent(r,'location')?r.sharedLocation.id:null).filter(Boolean));
    return `<section class="contract-checklist"><div class="row between"><div><h2>Checklist contratto</h2>${button('Copertura motore comune','common-report','quiet')}${button('Estrai campi · motore comune','common-open','quiet')}<p>${list.length}/${all.length} righe di servizio · ambito: ${ui().scope==='visible'?'filtro generale':'intero dataset'}${ui().query?' + ricerca':''}</p></div>${s.headers.includes('orari_livelli_pagina')?button('Prepara campi Scuole Migranti','school-preview','primary'):''}${button('Recupera dettagli criteri Helpinet','checklist-recover','quiet',!s.headers.includes('criteri_accesso_fonte')?'disabled':'')}</div><div class="row"><label>Ambito<select id="checklist-scope"><option value="all">Intero dataset</option><option value="visible" ${ui().scope==='visible'?'selected':''}>Filtro generale corrente</option></select></label><label>Cerca righe<input id="checklist-query" value="${esc(ui().query||'')}" placeholder="Nome, indirizzo o testo fonte"></label>${button('Applica ricerca','checklist-search','quiet')}${button('Azzera ricerca','checklist-clear','text-button')}</div><p class="hint">I contatori aprono le righe esatte nel reviewer. Gli stati di elaborazione sono esclusivi; la verifica umana è separata. Non applicabili esclusi dal denominatore, sempre visibili. Un’assenza accettata di un campo richiesto resta una lacuna del contratto.</p><p>${orgs.size} organizzazioni associate · ${locations.size} sedi condivise confermate nel filtro. Questi numeri non sono il conteggio dei nomi/indirizzi simili.</p>${groups.map(group=>`<details class="checklist-group" open><summary>${esc(group.label)} · ${group.items.length} controlli</summary><div class="table-scroll"><table><thead><tr><th>Campo</th>${Object.entries(checklistStateLabels).map(([key,label])=>`<th class="quality-${checklistStateColors[key]}">${label}</th>`).join('')}<th>Verifica umana</th></tr></thead><tbody>${group.items.map(item=>`<tr data-checklist-field="${item.key}"><th>${esc(item.label)}<small>${requirementLabels[item.requirement]}${item.requirement==='conditional'?' · richiesto in '+item.requiredRows+' righe':''} · ${item.applicable} applicabili / ${item.total} righe</small></th>${Object.keys(checklistStateLabels).map(metric=>`<td>${button(item.counts[metric].length+'/'+(metric==='not_applicable'?item.total:item.applicable),`checklist-open:${item.key}:${metric}`,`text-button quality-${checklistStateColors[metric]}`,`aria-label="${esc(item.label)} · ${checklistStateLabels[metric]}: ${item.counts[metric].length}" ${!item.counts[metric].length?'disabled':''}`)}</td>`).join('')}<td>${button(item.counts.reviewed.length+'/'+item.total,`checklist-open:${item.key}:reviewed`,'text-button',`aria-label="${esc(item.label)} · Verificati: ${item.counts.reviewed.length}" ${!item.counts.reviewed.length?'disabled':''}`)}${button('Da verificare '+item.counts.unreviewed.length,`checklist-open:${item.key}:unreviewed`,'text-button',!item.counts.unreviewed.length?'disabled':'')}</td></tr>`).join('')}</tbody></table></div>${group.unrepresented?`<p class="hint">Componenti canonici non rappresentati da questi contatori: ${esc(group.unrepresented)}.</p>`:''}</details>`).join('')}<p class="note">Copertura dei campi di preparazione del prototipo: conformità tecnica ai controlli disponibili, non validazione completa dell’aggregato canonico. Geografia e tassonomia richiedono le proprie conferme; nessun dato viene pubblicato.</p></section>`;
  }
  function handle(action){
    const [verb,key,metric]=action.split(':');if(!verb.startsWith('checklist-'))return false;
    const s=state();if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
    if(verb==='checklist-recover'){recover();return true;}
    if(verb==='checklist-search')ui().query=document.querySelector('#checklist-query').value;
    if(verb==='checklist-clear')ui().query='';
    if(verb==='checklist-open'){
      const item=contractChecklist(s,chosen()).flatMap(g=>g.items).find(f=>f.key===key);if(!item?.counts[metric]?.length)throw Error('Nessuna riga in questo conteggio');
      s.checklistDrill={ids:item.counts[metric],key,metric,label:checklistLabels[key]+' · '+(checklistStateLabels[metric]||'Verifica umana'),previousUI:structuredClone(s.preparationUI||null),previousGlobal:enterScope()};
      if(key==='position'){s.step=5;s.geoFilter='all';s.geoProblemFilter='';}
      else if(key==='classification')s.step=6;
      else{s.step=8;s.reviewMode='preparation';s.preparationUI={...s.preparationUI,scope:key==='provenance'?'all':'field:'+key,filter:'all',qualityFilter:'all',selection:[],view:'list'};delete s.preparationUI.facet;}
    }
    if(verb==='checklist-back'){leaveScope(s.checklistDrill?.previousGlobal);s.preparationUI=s.checklistDrill?.previousUI||s.preparationUI;delete s.checklistDrill;s.step=11;}
    save();render();return true;
  }
  function change(el){if(el.id!=='checklist-scope')return false;ui().scope=el.value;save();render();return true;}
  return {view,handle,change};
}
