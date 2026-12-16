/** Field review and deterministic descriptions, separate from publication readiness. */
import {fields,emptyCell,civicStatus,currentCivicWarnings,normalizeCell,normalizationRecipe,suggestMapping,record,sourceValue} from './model.mjs';
import {fieldRequirement,applicabilityGuard} from './contract-profile.mjs';
import {extractionInputs,extractionCurrent} from './extraction-engine.mjs';

export const preparationFields={provenance:'Identità e provenienza',...fields,duplicates:'Confronto con altre righe'};
export const checkLabels={verified:'Verificato',absent:'Assente nella fonte',discordant:'Discordanza nella fonte',not_applicable:'Non applicabile',unacquired:'Fonte non acquisita / da chiarire'};

/** Freeze exactly the inputs of a review item, including its source evidence. */
export function checkSnapshot(s,row,key){
  if(key==='provenance')return JSON.stringify([s.filename,s.headers,row.raw,s.source]);
  if(key==='duplicates')return JSON.stringify([s.scanned,row.values.name,row.values.address,s.pairs.filter(p=>p.a===row.id||p.b===row.id).map(p=>[p.a,p.b,p.decision])]);
  const inputs=[row.values[key]||'',s.mapping[key]||'',row.evidence[key]||null,row.manual.includes(key)];
  const extraction=s.expandedColumns?.find(c=>c.key===s.mapping[key])?.engineResults?.[row.id];
  if(extraction)inputs.push(extractionInputs(extraction).map(p=>[p.key,sourceValue(s,row,{kind:'raw',key:p.key})]));
  if(s.headers.includes('stato_pagina'))inputs.push(s.headers,row.raw);
  return JSON.stringify(inputs);
}

/** Keep failed normalization distinguishable from a genuine missing source value. */
export function fieldProblems(s,row,key){
  if(key==='provenance')return s.filename&&s.headers.length&&row.raw.length===s.headers.length?[]:['Originali o provenienza mancanti'];
  if(key==='duplicates')return !s.scanned?['Confronto doppioni da eseguire']:s.pairs.some(p=>(p.a===row.id||p.b===row.id)&&p.decision==='pending')?['Confronto doppioni ancora aperto']:[];
  const value=row.values[key]||'',column=s.expandedColumns?.find(c=>c.key===s.mapping[key]);
  const problems=[];
  if(column?.engineResults?.[row.id]&&!row.manual.includes(key)&&!Object.hasOwn(column.manualValues||{},row.id)&&!extractionCurrent(column.engineResults[row.id],source=>sourceValue(s,row,{kind:'raw',key:source})))problems.push('Estrazione superata: uno degli input selezionati è cambiato');
  if(emptyCell(value)&&fieldSourceState(s,row,key).state==='present'&&['hours','course'].includes(key)&&s.headers.includes('stato_pagina'))problems.push(fieldSourceState(s,row,key).reason);
  const sourceKey=suggestMapping(s.headers)[key],sourceIndex=s.headers.indexOf(sourceKey);
  if(emptyCell(value)&&sourceIndex>=0&&!emptyCell(row.raw[sourceIndex]))problems.push('Informazione presente nella fonte: associa o prepara il campo');
  if(emptyCell(value)&&['access','audience','cost_state','delivery_mode'].includes(key)){
    const index=s.headers.indexOf('criteri_accesso_fonte');
    if(index>=0){try{const flags=JSON.parse(row.raw[index]),destination={cost_state:'cost',delivery_mode:'delivery'}[key]||key;
      if(Object.entries(flags).some(([flag,active])=>active===true&&normalizationRecipe('criteria').assignments[flag]===destination))problems.push('Criterio attivo nella fonte: prepara e associa il campo');
    }catch{problems.push('Criteri fonte non leggibili: esamina l’originale');}}
  }
  if(key==='delivery_mode'&&s.headers.includes('itinerante_fonte')&&row.raw[s.headers.indexOf('itinerante_fonte')]==='true'&&!/itinerant/i.test(value))problems.push('Modalità itinerante presente nella fonte: prepara e associa il campo');
  if(column?.recipe?.kind==='criteria'&&!row.manual.includes(key)&&!Object.hasOwn(column.manualValues||{},row.id)){
    const normalized=normalizeCell(sourceValue(s,row,{kind:'raw',key:column.source}),column.recipe,column.companion?sourceValue(s,row,{kind:'raw',key:column.companion}):'');
    problems.push(...normalized.issues);
  }
  if(column?.issues?.[row.id]?.length&&!Object.hasOwn(column.manualValues||{},row.id)&&!row.manual.includes(key))problems.push(...column.issues[row.id]);
  if(key==='declared_offers'&&emptyCell(value)){
    const index=s.headers.indexOf('prestazioni_fonte');
    if(index>=0&&!emptyCell(row.raw[index]))problems.push('Prestazioni presenti nella fonte: estrai e associa i nomi');
  }
  if(!emptyCell(value)&&['phone','hours'].includes(key)){
    const kind=key==='phone'?'contacts':'hours';let parsed;
    try{parsed=JSON.parse(value);}catch{}
    if(!Array.isArray(parsed))problems.push('Normalizza il valore nel formato strutturato');
    else problems.push(...normalizeCell(value,normalizationRecipe(kind)).issues);
  }
  const description=row.evidence.description;
  if(key==='description'&&emptyCell(value)&&['declared_offers','access','audience'].some(k=>!emptyCell(row.values[k])))problems.push('Componi la descrizione dalle informazioni disponibili');
  if(key==='description'&&description?.kind==='deterministic-description'&&!row.manual.includes(key)&&description.dependencies.some(d=>row.values[d.field]!==d.value))problems.push('Descrizione superata: prestazioni o condizioni modificate');
  const unique=[...new Set(problems)];return key==='address'?currentCivicWarnings(value,unique):unique;
}

/** Determine whether the source offers information for a destination, including declared criteria. */
export function preparationSourcePresent(s,row,key){
  const original=s.headers.indexOf(suggestMapping(s.headers)[key]);
  if(original>=0&&!emptyCell(row.raw[original]))return true;
  if(['access','audience','cost_state','delivery_mode'].includes(key)){
    const index=s.headers.indexOf('criteri_accesso_fonte');
    if(index>=0)try{const flags=JSON.parse(row.raw[index]),kind={cost_state:'cost',delivery_mode:'delivery'}[key]||key;
      if(Object.entries(flags).some(([flag,on])=>on===true&&normalizationRecipe('criteria').assignments[flag]===kind))return true;
    }catch{return true;}
    if(key==='delivery_mode'&&row.raw[s.headers.indexOf('itinerante_fonte')]==='true')return true;
  }
  if(key==='declared_offers')return !emptyCell(row.raw[s.headers.indexOf('prestazioni_fonte')]);
  if(key==='description')return ['declared_offers','access','audience'].some(field=>preparationSourcePresent(s,row,field));
  return false;
}

/** Preserve failed acquisition and unprocessed evidence instead of declaring source absence. */
export function fieldSourceState(s,row,key){
  const read=header=>row.raw[s.headers.indexOf(header)]||'';
  const pageDependent=['organization','phone','description','hours','course','scope','audience','access'];
  const page=read('stato_pagina');
  if(pageDependent.includes(key)&&page&&page!=='ok')return {state:'unknown',reason:'Pagina di dettaglio non acquisita · '+(page==='no_link'?'link assente':page)};
  if(key==='hours'&&!emptyCell(read('orari_livelli_pagina')))return {state:'present',reason:'Livelli e orari pagina da estrarre mantenendo le associazioni'};
  if(key==='course'&&!emptyCell(read('corsi_mappa')))return {state:'present',reason:'Corsi presenti nella mappa'};
  return preparationSourcePresent(s,row,key)?{state:'present',reason:'Informazioni presenti nella fonte'}:{state:'undetermined',reason:'Nessun valore rilevato: verifica tutte le evidenze prima di accettare l’assenza'};
}

/** Keep processing progress separate from explicit, current field acceptance. */
export function preparationFieldProgress(s,row,key){
  const errors=fieldProblems(s,row,key),value=row.values[key],source=preparationSourcePresent(s,row,key),present=!emptyCell(value),check=fieldCheck(s,row,key);
  const mappingConfirmed=s.mapped&&Object.keys(fields).every(k=>(s.mappingDraft?.[k]??s.mapping[k]??'')===(s.mapping[k]||''));
  const ready=mappingConfirmed&&!s.pendingOperation&&check.current&&check.saved.outcome!=='unacquired'&&!errors.length;
  return {source,parsed:present&&!errors.length,partial:(source||present)&&(!present||!!errors.length),errors:!!errors.length,ready,gaps:ready&&check.saved.outcome==='absent',needs:!ready};
}

/** Aggregate the exact row lists behind every clickable column count. */
export function preparationRecap(s,rows=s.rows.filter(r=>!r.mergedInto)){
  return Object.entries(fields).map(([key,label])=>{
    const counts=Object.fromEntries(['source','parsed','partial','errors','ready','gaps','needs'].map(metric=>[metric,[]]));
    for(const row of rows){const progress=preparationFieldProgress(s,row,key);for(const metric of Object.keys(counts))if(progress[metric])counts[metric].push(row.id);}
    return {key,label,total:rows.length,counts};
  });
}

/** Read a current check, retaining stale notes as historical evidence. */
export function fieldCheck(s,row,key){
  const saved=row.preparationChecks?.[key];
  return {saved,current:!!saved&&!saved.stale&&saved.snapshot===checkSnapshot(s,row,key)&&(saved.outcome!=='not_applicable'||saved.applicabilityGuard===applicabilityGuard(row,key))};
}

/** Validate a human outcome without treating false flags or parser errors as source gaps. */
function assertOutcome(s,row,key,outcome,note){
  if(!Object.hasOwn(preparationFields,key)||!Object.hasOwn(checkLabels,outcome))throw Error('Controllo non valido');
  if(row.mergedInto)throw Error('La riga è stata unita: rivedi la selezione');
  const problems=fieldProblems(s,row,key);if(problems.length)throw Error(problems.join(' · '));
  const source=fieldSourceState(s,row,key);
  if(outcome==='absent'&&source.state==='unknown')throw Error(source.reason+'; non è un’assenza dichiarata');
  if(outcome==='absent'&&source.state==='present'&&emptyCell(row.values[key]))throw Error('Informazione presente: prepara il campo prima di dichiararlo assente');
  if(outcome==='not_applicable'&&(fieldRequirement(key,row)==='required'||!emptyCell(row.values[key])||source.state==='present'||source.state==='unknown'))throw Error('Non applicabile solo per campi non richiesti, vuoti e senza informazioni fonte da risolvere');
  const special=['provenance','duplicates'].includes(key),missing=emptyCell(row.values[key]);
  if(outcome==='verified'&&!special&&(missing||key==='address'&&civicStatus(row.values.address)!=='present'))throw Error('Registra la lacuna o verifica il civico');
  if(outcome==='absent'&&(special||!missing&&!(key==='address'&&civicStatus(row.values.address)==='missing')))throw Error('Il campo contiene informazioni: verifica o registra una discordanza');
  if(outcome!=='verified'&&(!note.trim()||note.length>2000))throw Error('Inserisci una nota sulla lacuna (massimo 2000 caratteri)');
  if(special&&outcome!=='verified')throw Error('Completa prima questo controllo');
}

/** Stage an explicit list of field/row checks, reporting skipped or blocked pairs. */
export function reviewPlan(s,ids,key,outcome,note=''){
  const pairs=[],skipped=[];
  for(const id of [...new Set(ids)]){
    const row=s.rows.find(r=>r.id===id);if(!row||row.mergedInto)throw Error('Selezione non valida');
    const keys=key==='present'?Object.keys(preparationFields).filter(k=>['provenance','duplicates'].includes(k)||!emptyCell(row.values[k])):key==='missing'?Object.keys(fields).filter(k=>emptyCell(row.values[k])):[key];
    for(const field of keys){
      try{assertOutcome(s,row,field,outcome,note);pairs.push({id,key:field,outcome,note:note.trim(),snapshot:checkSnapshot(s,row,field),...(outcome==='not_applicable'?{applicabilityGuard:applicabilityGuard(row,field)}:{})});}
      catch(error){skipped.push({id,key:field,reason:error.message});}
    }
  }
  return {ids:[...new Set(ids)],pairs,skipped};
}

/** Validate the entire frozen plan before recording any field decision. */
export function applyReviewPlan(s,plan){
  if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
  if(!plan.pairs.length)throw Error('Nessun controllo applicabile');
  for(const item of plan.pairs){const row=s.rows.find(r=>r.id===item.id);if(!row||item.snapshot!==checkSnapshot(s,row,item.key))throw Error('Controlli superati: rigenera l’anteprima');assertOutcome(s,row,item.key,item.outcome,item.note);}
  const at=new Date().toISOString();
  for(const item of plan.pairs){const row=s.rows.find(r=>r.id===item.id);row.preparationChecks??={};const old=row.preparationChecks[item.key];const history=old?[...(old.history||[]),{outcome:old.outcome,note:old.note,at:old.at}].slice(-20):[];row.preparationChecks[item.key]={...item,at,history};if(row.preparationCompleted)row.preparationCompleted.stale=true;}
  record(s,`Preparazione: ${plan.pairs.length} controlli registrati su ${new Set(plan.pairs.map(p=>p.id)).size} righe`);
}

/** Derive current preparation blockers independently of geographic/taxonomy decisions. */
export function preparationProblems(s,row){
  if(row.mergedInto)return ['Riga unita'];
  const problems=[];
  if(!s.mapped||s.mappingDraft&&Object.keys(fields).some(k=>(s.mappingDraft[k]||'')!==(s.mapping[k]||'')))problems.push('Associazioni da confermare');
  if(s.pendingOperation)problems.push('Anteprima da confermare o annullare');
  if(row.incomplete)problems.push('Flag incompleta da riesaminare');
  for(const [key,label] of Object.entries(preparationFields)){
    const errors=fieldProblems(s,row,key);if(errors.length)problems.push(label+': '+errors.join(' · '));
    const check=fieldCheck(s,row,key);
    if(!check.current||check.saved.outcome==='unacquired')problems.push(label+': da verificare');
  }
  return problems;
}

/** Completion fingerprints exclude providers and bind the current accepted checklist. */
export function preparationSnapshot(s,row){return JSON.stringify(Object.keys(preparationFields).map(key=>{const check=fieldCheck(s,row,key),v=check.saved;return [key,check.current,v?.at,v?.outcome,v?.note];}));}

/** Show completion only while every prerequisite and recorded check remains current. */
export function preparationComplete(s,row){return !!row.preparationCompleted&&!row.preparationCompleted.stale&&row.preparationCompleted.snapshot===preparationSnapshot(s,row)&&!preparationProblems(s,row).length;}

/** Complete an explicitly selected set atomically, without changing publication readiness. */
export function completePreparations(s,items){
  if(!items.length)throw Error('Seleziona almeno una preparazione');
  const rows=items.map(item=>s.rows.find(r=>r.id===item.id));
  if(rows.some((r,i)=>!r||items[i].snapshot!==preparationSnapshot(s,r)||preparationProblems(s,r).length))throw Error('Selezione superata o controlli ancora aperti');
  for(const row of rows)row.preparationCompleted={snapshot:preparationSnapshot(s,row),at:new Date().toISOString()};
  record(s,`${rows.length} preparazioni completate; geocoding e tassonomia esclusi`);
}

/** Propose readable extended text from exact declared offers and explicit conditions. */
export function descriptionChanges(s,ids){
  const changes=[];
  for(const row of s.rows.filter(r=>ids.includes(r.id)&&!r.mergedInto&&!r.manual.includes('description'))){
    const base=row.evidence.description?.kind==='deterministic-description'?row.evidence.description.baseDescription:row.values.description||'';
    const dependencies=['declared_offers','access','audience'].map(field=>({field,value:row.values[field]||''}));
    const paragraphs=[base.trim()];
    const offers=(row.values.declared_offers||'').split('\n').map(v=>v.trim()).filter(Boolean);
    if(offers.length)paragraphs.push('La fonte indica le seguenti prestazioni: '+offers.join('; ')+'.');
    if(!emptyCell(row.values.audience))paragraphs.push('Requisiti e destinatari dichiarati dalla fonte:\n'+row.values.audience.trim());
    if(!emptyCell(row.values.access))paragraphs.push('Indicazioni di accesso dichiarate dalla fonte:\n'+row.values.access.trim());
    const after=paragraphs.filter(Boolean).join('\n\n');
    if(after&&after!==row.values.description)changes.push({id:row.id,field:'description',before:row.values.description||'',after,dependencies,evidence:{kind:'deterministic-description',baseDescription:base,dependencies,sourceEvidence:Object.fromEntries(dependencies.map(d=>[d.field,row.evidence[d.field]||null]))}});
  }
  return changes;
}
