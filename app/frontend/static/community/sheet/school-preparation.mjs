/** Retained school-source trial: contacts, course claims and linked level/time evidence without inferred schedules. */
import {normalizationPlan,normalizationRecipe,columnExpansionPlan,applyColumnExpansion,normalizeCell,record,emptyCell} from './model.mjs';
import {extractSchoolContacts,extractSchoolHours,availabilityScopeLabels} from './school-extraction.mjs';
import {renderCellValue} from './cell-values.mjs';
import {extractionCoverage} from './extraction-coverage.mjs';
const guard=s=>JSON.stringify([s.filename,s.headers,s.rows,s.mapping,s.mappingDraft,s.expandedColumns,s.pendingOperation]);

/** Keep each native level/time/note tuple together; interval candidates require a later scope decision. */
export function schoolPreparationPlan(s){
 if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
 if(!['contatti','corsi_mappa','orari_livelli_pagina','stato_pagina'].every(k=>s.headers.includes(k)))throw Error('Colonne Scuole Migranti non disponibili');
 const trial=structuredClone(s),ids=s.rows.filter(r=>!r.mergedInto).map(r=>r.id),reports=[],suggestions={};
 const details={},availabilityRows=[],semanticReview={sessions:[],availability:[]},preservedManual={};
 const manual=(column,row)=>Object.hasOwn(column.manualValues||{},row.id)||Object.entries(trial.mapping).some(([field,key])=>key===column.key&&row.manual.includes(field));
 const add=(plan,path,label,field,includeReport=true)=>{
  const old=trial.expandedColumns?.find(c=>c.schoolEvidence&&c.source===plan.key&&c.path===path),targets=old?{[path]:{key:old.key,snapshot:JSON.stringify(old)}}:{};
  preservedManual[path]=old?trial.rows.filter(r=>ids.includes(r.id)&&manual(old,r)).map(r=>r.id):[];
  if(includeReport)reports.push({key:plan.key,report:extractionCoverage(trial,plan)});
  const col=applyColumnExpansion(trial,plan,[path],{[path]:label},{},[],targets)[0];col.schoolEvidence=true;col.schoolExtractionVersion=2;
  if(plan.details){col.schoolDetails??={};for(const id of ids)if(!preservedManual[path].includes(id))col.schoolDetails[id]=plan.details[id];}
  if(field)suggestions[field]=col.key;return col;
 };
 const contacts=normalizationPlan(trial,'contatti',ids,normalizationRecipe('contacts'));contacts.recipe.schoolTextExtraction=2;contacts.issues={};contacts.details=details;
 const contactValues={};
 for(const row of trial.rows.filter(r=>ids.includes(r.id))){const result=extractSchoolContacts(row.raw[trial.headers.indexOf('contatti')]);details[row.id]=result;contactValues[row.id]=JSON.stringify(result.contacts);contacts.issues[row.id]=result.issues;if(result.availability.length)availabilityRows.push(row.id);}
 contacts.columns=[{path:'contacts',values:contactValues}];add(contacts,'contacts','Contatti · estrazione testo fonte','phone');
 const courses=columnExpansionPlan(trial,'corsi_mappa',ids,{mode:'text'});add(courses,'testo','Corsi · dichiarazioni mappa','course');
 const sessions=columnExpansionPlan(trial,'orari_livelli_pagina',ids,{mode:'text'});sessions.issues={};sessions.columns=[{path:'sessions',values:{}}];
 for(const row of trial.rows.filter(r=>ids.includes(r.id))){
  const input=row.raw[trial.headers.indexOf('orari_livelli_pagina')];if(emptyCell(input)){sessions.columns[0].values[row.id]='';continue;}
  const issues=[];let items;
  try{items=JSON.parse(input);if(!Array.isArray(items))throw Error();}catch{issues.push('Elenco livelli/orari non leggibile');items=[];}
  const linked=items.map(item=>{
   if(!item||typeof item!=='object'||Array.isArray(item)){issues.push('Sessione non riconosciuta');return {original:item,interval_candidates:[]};}
   const fragments=typeof item.times_raw==='string'?[item.times_raw]:Array.isArray(item.times_raw)?item.times_raw:[],intervals=[];
   if(!fragments.length)issues.push('Orario fonte assente o non testuale');
   for(const fragment of fragments){const result=extractSchoolHours(fragment,{pageList:true});issues.push(...result.issues);for(const interval of result.intervals)if(!intervals.some(i=>JSON.stringify(i)===JSON.stringify(interval)))intervals.push(interval);}
   if(!intervals.length)issues.push('Orari non interpretati per il livello '+(item.level_raw||'non specificato'));
   return {...item,interval_candidates:intervals};
  });
  semanticReview.sessions.push(row.id);sessions.issues[row.id]=[...new Set(issues)];sessions.columns[0].values[row.id]=JSON.stringify(linked);
 }
 const sessionColumn=add(sessions,'sessions','Sessioni · livelli, orari e note collegati');
 sessionColumn.schoolReview={...sessionColumn.schoolReview,...Object.fromEntries(semanticReview.sessions.filter(id=>!preservedManual.sessions.includes(id)).map(id=>[id,'Conferma natura, ambito, validità e fuso prima di associare gli orari al servizio']))};
 const availability=columnExpansionPlan(trial,'contatti',ids,{mode:'text'});availability.columns=[{path:'availability',values:{}}];availability.issues={};
 for(const id of ids){const items=details[id].availability;availability.columns[0].values[id]=items.length?JSON.stringify(items):'';availability.issues[id]=[...new Set(items.flatMap(i=>i.issues))];if(items.length)semanticReview.availability.push(id);}
 add(availability,'availability','Orari · segreteria e disponibilità recapiti',null,false);
 const availabilityReport={sourceRows:availabilityRows,parsedRows:availabilityRows.filter(id=>!availability.issues[id]?.length),partialRows:availabilityRows.filter(id=>availability.issues[id]?.length),unspecifiedScope:availabilityRows.filter(id=>details[id].availability.some(a=>a.scope==='unspecified'))};
 const pageFailures=trial.rows.filter(r=>ids.includes(r.id)&&r.raw[trial.headers.indexOf('stato_pagina')]!=='ok').map(r=>r.id);
 const differences=trial.rows.filter(r=>ids.includes(r.id)&&!emptyCell(r.raw[trial.headers.indexOf('indirizzo_pagina')])&&r.raw[trial.headers.indexOf('indirizzo_pagina')].trim()!==r.raw[trial.headers.indexOf('indirizzo')].trim()).map(r=>r.id);
 return {snapshot:guard(s),trial,ids,reports,suggestions,pageFailures,addressDifferences:differences,details,availabilityReport,semanticReview,preservedManual};
}

/** Add or safely refresh only derived evidence; confirmed mappings and original claims stay unchanged. */
export function applySchoolPreparation(s,plan){
 if(s.pendingOperation||plan.snapshot!==guard(s))throw Error('Anteprima superata: rigenera l’estrazione');
 s.expandedColumns=plan.trial.expandedColumns;s.rows=plan.trial.rows;s.pairs=plan.trial.pairs;s.scanned=plan.trial.scanned;
 if(!s.mapped)s.mappingDraft={...s.mappingDraft,...plan.suggestions};
 record(s,`Scuole Migranti: ${plan.ids.length} righe, contatti/corsi/sessioni/disponibilità in colonne distinte; ${plan.pageFailures.length} pagine da recuperare, ${plan.addressDifferences.length} indirizzi da confrontare`);
}

/** Preview source-specific evidence and unresolved decisions before applying any columns. */
export function createSchoolPreparation({state,save,render,modal,esc,button,toast}){
 let plan;
 function handle(action){
  if(action==='school-preview'){
   plan=schoolPreparationPlan(state());
   modal('Anteprima campi Scuole Migranti',`<p>${plan.ids.length} righe · quattro colonne derivate: contatti, corsi, sessioni con livelli/orari/note collegati e disponibilità di segreteria/recapiti.</p><ul>${plan.reports.map(r=>`<li>${esc(r.key)}: ${r.report.counts.produced.length} risultati senza segnalazioni, ${r.report.counts.partial.length} parziali, ${r.report.counts.unresolved.length} senza risultato, ${r.report.counts.empty.length} vuoti.</li>`).join('')}</ul><p>Disponibilità in ${plan.availabilityReport.sourceRows.length} righe: ${plan.availabilityReport.parsedRows.length} lette, ${plan.availabilityReport.partialRows.length} parziali. ${plan.availabilityReport.unspecifiedScope.length} ambiti da chiarire.</p><p>${Object.values(plan.preservedManual).reduce((n,ids)=>n+ids.length,0)} celle manuali conservate. ${plan.semanticReview.sessions.length} righe di orari lezione richiedono comunque conferma di ambito e validità.</p><details><summary>Anteprima livelli e orari delle lezioni</summary>${plan.trial.expandedColumns.find(c=>c.schoolEvidence&&c.path==='sessions')?.rowIds.filter(id=>plan.semanticReview.sessions.includes(id)).slice(0,5).map(id=>{const col=plan.trial.expandedColumns.find(c=>c.schoolEvidence&&c.path==='sessions');let items=[];try{items=JSON.parse(col.values[id]||'[]');}catch{}return `<section><b>Riga ${id}</b>${items.map(item=>`<p>${esc(item.level_raw||'Livello non dichiarato')} · ${esc(item.note_raw||'')}</p><p>Fonte: ${esc(Array.isArray(item.times_raw)?item.times_raw.join('; '):item.times_raw||'')}</p>${renderCellValue('hours',JSON.stringify(item.interval_candidates||[]),esc)||'<p>Intervalli da verificare</p>'}`).join('')}</section>`;}).join('')||'Nessun orario lezione disponibile'}</details><details><summary>Note e disponibilità da controllare · primi 20 casi, problemi in testa</summary>${Object.entries(plan.details).filter(([,d])=>d.issues.length||d.notes.length||d.availability.length).sort((a,b)=>Number(!!b[1].issues.length)-Number(!!a[1].issues.length)).slice(0,20).map(([id,d])=>`<section><b>Riga ${id}</b><p>${esc(d.contacts.map(c=>[c.tipo,c.value,c.label].filter(Boolean).join(' · ')).join(' / '))}</p>${d.issues.map(issue=>`<p class="warning-text">${esc(issue)}</p>`).join('')}${d.notes.map(note=>`<p>Nota fonte: ${esc(note.text)}</p>`).join('')}${d.availability.map(a=>`<p>Disponibilità (${esc(availabilityScopeLabels[a.scope])}): ${esc(a.raw)}</p>`).join('')}</section>`).join('')}</details><p>${plan.pageFailures.length} pagine non acquisite · ${plan.addressDifferences.length} indirizzi mappa/pagina differenti da confrontare.</p><p>Gli orari di lezione e di segreteria non vengono fusi. Ambito e validità restano da verificare; le associazioni al contratto si confermano nel Mapping.</p>`,button('Annulla','close')+button('Applica colonne di preparazione','school-apply','primary'),{floating:true});return true;
  }
  if(action!=='school-apply')return false;
  applySchoolPreparation(state(),plan);document.querySelector('#dialog').close();save();render();toast('Colonne preparate; controlla le segnalazioni prima del mapping.');return true;
 }
 return {handle};
}

/** Select heterogeneous retained evidence before the full-source trial. */
export function selectSchoolTrialIds(s){
 const read=(r,k)=>r.raw[s.headers.indexOf(k)]||'',chosen=new Set();
 for(const status of ['broken_link','no_link','ok']){const r=s.rows.find(r=>read(r,'stato_pagina')===status);if(r)chosen.add(r.id);}
 for(const predicate of [r=>!read(r,'ente'),r=>read(r,'contatti').includes('@'),r=>/fax/i.test(read(r,'contatti')),r=>read(r,'corsi_mappa'),r=>read(r,'indirizzo_pagina')&&read(r,'indirizzo_pagina')!==read(r,'indirizzo'),r=>{try{return JSON.parse(read(r,'orari_livelli_pagina')).length>1;}catch{return false;}},r=>/segreter|estate|luglio|giugno/i.test(r.raw.join(' '))]){const r=s.rows.find(predicate);if(r)chosen.add(r.id);}
 for(const [key,count] of [['orari_livelli_pagina',6],['corsi_mappa',8]]){let added=0;for(const r of s.rows){if(chosen.size>=20||added>=count)break;if(!emptyCell(read(r,key))){chosen.add(r.id);added++;}}}
 for(const r of s.rows){if(chosen.size>=20)break;chosen.add(r.id);}return [...chosen];
}
