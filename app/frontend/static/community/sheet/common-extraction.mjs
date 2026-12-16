import {prestationNames,referenceControls,updateReference,referenceLabel} from './item-reference.mjs';
import {virtualRows} from './virtual-rows.mjs';
import {rememberExtractionWork,restoreExtractionWork,extractionContractPlans,applyExtractionContractPlans,applyValidExtractionRows,currentApplication} from './extraction-work.mjs';
import {contractWorksheet,combineContractValue} from './contract-worksheet.mjs';
import {copyContact,readContact,hasCopiedContact} from './contact-transfer.mjs';
import {proposalWarnings,suggestExtractionTarget,previewStateLabels,resolutionSignature,resolutionCurrent,proposalEditProblems} from './proposal-review.mjs';
import {renderCellValue} from './cell-values.mjs';
import {dayNames} from './common-hours.mjs';
/** Worksheet adapter for the common engine: scoped plans, atomic application and report drill-down. */
import {fields,contributionFields,sourceHeaders,sourceValue,columnExpansionPlan,applyColumnExpansion,record,emptyCell,editField} from './model.mjs';
import {extractField,processingState,extractionCurrent,ENGINE_VERSION,engineStateLabels,newCaseReport,validateProfile} from './extraction-engine.mjs';
import {fieldSourceState} from './preparation.mjs';
export const commonFields=Object.fromEntries(Object.entries(contributionFields).map(([key,label])=>[key==='phone'?'contacts':key,label]));
const targetField=key=>key==='phone'?'contacts':key;
const snapshot=s=>JSON.stringify([s.filename,s.headers,s.rows.map(r=>[r.id,r.raw,r.values,r.manual,r.mergedInto,r.sourceEdits]),s.expandedColumns,s.mapping]);

/** Read only row-local candidates; full dataset guards belong to the explicit apply preview. */
export function createCommonProposalReader(){
 const rows=new WeakMap();
 return (s,row,column)=>{
  const field=column.path;if(!['contacts','hours'].includes(field)||!column.common)return '';
  const {keys,profile={}}=column.common,inputs=keys.map(key=>sourceValue(s,row,{kind:'raw',key}));
  const signature=JSON.stringify([ENGINE_VERSION,field,keys,profile,inputs]);
  let cache=rows.get(row);if(!cache){cache=new Map();rows.set(row,cache);}
  const prior=cache.get(column.key);if(prior?.signature===signature)return prior.value;
  const candidates=inputs.flatMap(input=>extractField(input,field,profile).values),value=JSON.stringify([...new Map(candidates.map(item=>[JSON.stringify(item),item])).values()]);
  cache.set(column.key,{signature,value});return value;
 };
}

/** Prepare explicit selected inputs and fields; no mappings or working values change. */
export function commonExtractionPlan(s,{ids,keys,targets,profile={}}){
 if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
 if(!Array.isArray(keys)||!keys.length||keys.length>16||new Set(keys).size!==keys.length||keys.some(k=>!sourceHeaders(s).includes(k)))throw Error('Scegli da 1 a 16 colonne distinte');
 if(!Array.isArray(targets)||!targets.length||targets.length>16||new Set(targets).size!==targets.length||targets.some(t=>!Object.hasOwn(commonFields,t)&&!(Object.hasOwn(fields,t)&&!Object.hasOwn(contributionFields,t))))throw Error('Scegli campi distinti del contratto');
 profile=validateProfile(profile);
 const base=columnExpansionPlan(s,keys[0],ids,{mode:'text'}),columns=[],fieldResults={},issues={};
 const rows=new Map(s.rows.map(r=>[r.id,r]));
 for(const field of targets){
  const values={},results={};
  for(const id of ids){
   const row=rows.get(id),parts=keys.map(key=>{const input=sourceValue(s,row,{kind:'raw',key});const result=extractField(input,['contacts','hours'].includes(field)?field:'literal',profile);return {...result,key,input};});
   const candidates=parts.flatMap(p=>p.values),diagnostics=parts.flatMap(p=>p.diagnostics),fieldIssues=[...new Set(parts.flatMap(p=>p.issues))];
   const state=processingState({diagnostics,issues:fieldIssues,values:candidates});
   results[id]={version:ENGINE_VERSION,field,state,parts,issues:fieldIssues,diagnostics,profile};
   // Explicit dictionary mappings never infer cost or delivery from unrelated contact text.
   let output=candidates;
   if(field==='cost_state'||field==='delivery_mode'){
    const dict=field==='cost_state'?{gratuito:'free',free:'free','a pagamento':'paid',paid:'paid',unknown:'unknown'}:{'in presenza':'in_person',in_person:'in_person',online:'online',itinerante:'itinerant',itinerant:'itinerant'};
    output=candidates.map(v=>{const key=v.toLowerCase().trim();return Object.hasOwn(dict,key)?dict[key]:undefined;}).filter(Boolean);
    if(output.length!==candidates.length){results[id].issues.push('Valore dichiarato non presente nel dizionario: conserva la nota originale');diagnostics.push({code:'unknown_enum',severity:'warning',message:'Valore dichiarato non presente nel dizionario'});}
   }
   if(['name','organization','address','original_language','delivery_mode','cost_state','scope','external_id'].includes(field)&&new Set(output).size>1){results[id].issues.push('Valori scalari discordanti: scegli una delle alternative nella fonte');diagnostics.push({code:'conflicting_scalar',severity:'ambiguous',message:'Valori scalari discordanti'});results[id].alternatives=output;output=[];}
   results[id].state=processingState({diagnostics,issues:results[id].issues,values:output});
   values[id]=['contacts','hours'].includes(field)?JSON.stringify([...new Map(output.map(v=>[JSON.stringify(v),v])).values()]):[...new Set(output)].join('\n');
   for(const message of proposalWarnings(field,values[id])){results[id].issues.push(message);diagnostics.push({code:'address_civic',severity:'warning',message});}
   results[id].state=processingState({diagnostics,issues:results[id].issues,values:output});
   issues[id]??=[];issues[id].push(...results[id].issues);
  }
  fieldResults[field]=results;columns.push({path:field,values});
 }
 return {...base,mode:'common',columns,fieldResults,issues,common:{version:ENGINE_VERSION,keys,targets,profile},commonSnapshot:snapshot(s)};
}

/** Commit an entire selected preview using existing source/manual protection and mapping semantics. */
export function applyCommonExtraction(s,plan,{overrides={},excluded=[],resolutions={},refresh=null}={}){
 if(s.pendingOperation||plan.commonSnapshot!==snapshot(s)||plan.common.version!==ENGINE_VERSION)throw Error('Anteprima superata: rigenera l’estrazione comune');
 if(!plan.ids.some(id=>!excluded.includes(id)))throw Error('Includi almeno una riga');
 const labels=Object.fromEntries(plan.columns.map(c=>[c.path,(commonFields[c.path]||fields[c.path])+' · motore comune']));
 const draft=structuredClone(s);
 const targets=refresh?{[refresh.field]:{key:refresh.key,snapshot:refresh.snapshot}}:{};
 if(refresh&&(plan.columns.length!==1||plan.columns[0].path!==refresh.field))throw Error('Riapri la riestrazione del campo.');
 const added=applyColumnExpansion(draft,plan,plan.columns.map(c=>c.path),labels,overrides,excluded,targets);
 for(const col of added){col.common=plan.common;col.engineVersion=ENGINE_VERSION;col.engineResults={...(refresh?col.engineResults:{}),...structuredClone(Object.fromEntries(Object.entries(plan.fieldResults[col.path]).filter(([id])=>!excluded.includes(+id))))};const priorResolutions=refresh?{...col.resolutions}:{};for(const id of plan.ids)if(!excluded.includes(id))delete priorResolutions[id];col.resolutions={...priorResolutions,...structuredClone(resolutions[col.path]||{})};for(const [id,resolution] of Object.entries(col.resolutions))if(resolutionCurrent(col.engineResults[id],col.values[id],resolution)){col.manualValues??={};col.manualValues[id]=col.values[id];}col.issues=Object.fromEntries(Object.entries(col.engineResults).map(([id,r])=>[id,r.issues]));}
 s.expandedColumns=draft.expandedColumns;s.rows=draft.rows;s.pairs=draft.pairs;s.scanned=draft.scanned;s.log=draft.log;
 record(s,`Motore comune ${ENGINE_VERSION}: ${plan.ids.length-excluded.length} righe, ${added.length} campi proposti; mapping separato`);
 return added;
}

/** Read the latest applied engine result, without confusing manual or stale values with machine success. */
export function engineFieldStatus(s,row,field){
 const unknown=fieldSourceState(s,row,field==='contacts'?'phone':field).state==='unknown';
 const key=targetField(field),mapped=s.mapping[field==='contacts'?'phone':field],columns=(s.expandedColumns||[]).filter(c=>c.path===key&&c.rowIds.includes(row.id)&&c.engineResults?.[row.id]);
 const col=(mapped?columns.find(c=>c.key===mapped):null)||columns.at(-1),result=col?.engineResults?.[row.id];
 if(!result)return {state:unknown?'unknown':'pending',manual:row.manual.includes(field==='contacts'?'phone':field)};
 if(resolutionCurrent(result,sourceValue(s,row,{kind:'raw',key:col.key}),col.resolutions?.[row.id])&&extractionCurrent(result,key=>sourceValue(s,row,{kind:'raw',key})))return {state:unknown?'unknown':'pending',manual:true,resolved:true,result,column:col};
 if(Object.hasOwn(col.manualValues||{},row.id)||row.manual.includes(field==='contacts'?'phone':field))return {state:unknown?'unknown':'pending',manual:true,result,column:col};
 if(!extractionCurrent(result,key=>sourceValue(s,row,{kind:'raw',key})))return {state:'pending',stale:true,result,column:col};
 return {state:unknown?'unknown':result.state,result,column:col};
}

/** Exclusive per-field row partitions, with independent candidate/channel counts. */
export function engineCoverage(s,rows=s.rows.filter(r=>!r.mergedInto)){
 return Object.entries(commonFields).map(([field,label])=>{
  const counts=Object.fromEntries(Object.keys(engineStateLabels).map(k=>[k,[]])),channels={phone:0,email:0,website:0,whatsapp:0,other:0};let manual=0;
  for(const row of rows){const status=engineFieldStatus(s,row,field);counts[status.state].push(row.id);if(status.manual)manual++;for(const p of status.result?.parts||[status.result].filter(Boolean))for(const v of p.values)if(Object.hasOwn(channels,v.tipo))channels[v.tipo]++;}
  return {field,label,counts,channels,manual,total:rows.length};
 });
}

/** Show original values, structured evidence and every residual in an inspectable local report. */
export function resultDetails(result,esc){
 return `<p><b>${esc(engineStateLabels[result.state]||result.state)}</b> · ${esc(result.version)}</p>${result.parts?(result.issues||[]).map(issue=>`<p class="warning-text">${esc(issue)}</p>`).join(''):''}${(result.parts||[result]).map(p=>`<details><summary>${esc(p.key||'Evidenze e residui')}</summary><pre>${esc(p.input||'')}</pre><p>Proposte: ${esc(JSON.stringify(p.values))}</p>${p.evidence.map(e=>`<p>«${esc(e.raw)}» · ${esc(e.path||'testo')} [${e.start}, ${e.end}) · ${esc(e.caseId)}</p>`).join('')}${p.notes.map(n=>`<p>Nota / etichetta fonte: ${esc(n.text)}</p>`).join('')}${p.unresolved.map(n=>`<p class="warning-text">Residuo: ${esc(n.text)}</p>`).join('')}${(p.availability||[]).map(a=>`<p>Disponibilità separata · ${esc(a.scope)}: ${esc(a.raw)}</p>${a.issues.map(issue=>`<p class="warning-text">${esc(issue)}</p>`).join('')}`).join('')}${p.claims.map(c=>`<p>Dichiarazione: ${esc(c.raw)}</p>`).join('')}${p.issues.map(i=>`<p class="warning-text">${esc(i)}</p>`).join('')}</details>`).join('')}`;
}

/** Bind the explicit common operation and local case reports to the existing shell. */
export function createCommonExtraction({state,visibleRows,selection,save,render,modal,toast,esc,button,download,cancelHints=()=>{}}){
 let plan,scopeRows,drill,columnContext,previewFilter='all',editingContact=null,editingHours=null,copiedHours=null;
 const daysIT=['Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato','Domenica'];
 const s=()=>state();
 function form(){
  cancelHints();
  if(s().pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
  const visible=visibleRows().filter(r=>!r.mergedInto),picked=selection(),ids=new Set(picked.map(c=>c.id));scopeRows=visible.filter(r=>!ids.size||ids.has(r.id));
  const chosen=new Set(picked.filter(c=>c.spec?.startsWith('raw:')).map(c=>c.spec.slice(4)));
  modal('Estrai campi · motore comune',`<p>${scopeRows.length} righe ${ids.size?'selezionate':'visibili'}. Scegli le colonne da leggere e i campi da ottenere. Operazione locale, senza IA.</p><fieldset><legend>Colonne sorgente</legend>${sourceHeaders(s()).map(k=>`<label class="radio"><input type="checkbox" data-common-source value="${esc(k)}" ${chosen.has(k)?'checked':''}>${esc(k)}</label>`).join('')}</fieldset><fieldset><legend>Campi richiesti</legend>${Object.entries(commonFields).map(([k,v])=>`<label class="radio"><input type="checkbox" data-common-target value="${k}" ${k==='contacts'?'checked':''}>${esc(v)}</label>`).join('')}</fieldset><label>Trattino tra giorni<select id="common-days"><option value="ambiguous">Da chiarire: elenco o intervallo</option><option value="list">Elenco dei soli giorni scritti</option><option value="range">Intervallo continuo</option></select></label><details><summary>Profilo riutilizzabile · alias e percorso JSON</summary><textarea id="common-profile" rows="8" spellcheck="false">{}</textarea></details>`,button('Annulla','close')+button('Mostra anteprima','common-preview','primary'));
 }
 /** Render source and editable proposals together in a bounded central workspace. */
 let virtualPreview;
 function preview({replace=false}={}){
  virtualPreview?.disconnect();
  const override=s().commonPreview?.overrides||{},excluded=s().commonPreview?.excluded||[];
  const options=Object.entries(commonFields).map(([key,label])=>`<option value="${key}" ${plan.columns[0].path===key?'selected':''}>${esc(label)}</option>`).join('');
  const selector=columnContext?`<div class="extraction-target"><label>Campo del contratto<select id="column-contract-target">${options}</select></label><span>${plan.ids.length} righe${columnContext.suggestion?`<small class="default-suggestion">Proposto: ${esc(columnContext.suggestion)}</small>`:''}</span>${button('Altre trasformazioni…','common-column-transform','quiet')}</div>`:`<p>${plan.ids.length} righe · proposte modificabili</p>`;
  const renderRow=id=>`<tr data-extraction-row="${id}"><td class="extraction-row-selector"><label><input type="checkbox" data-common-row="${id}" aria-label="Includi riga ${id}" ${s().commonPreview.excluded?.includes(id)?'':'checked'}><span>${id}</span></label></td><td class="extraction-source">${plan.common.keys.map(key=>`<small>${esc(key)}</small><pre>${esc(sourceValue(s(),s().rows.find(r=>r.id===id),{kind:'raw',key}))}</pre>`).join('')}</td>${plan.columns.map(c=>`<td data-proposal-quality="${proposalQuality(c.path,id)}"><div data-common-editor="${id}:${c.path}">${proposalEditor(c.path,id,override[c.path]?.[id]??c.values[id])}</div><div data-contract-outcome="${id}:${c.path}">${destinationOutcome(c.path,id)}</div></td>`).join('')}<td class="extraction-status-cell"><div class="extraction-status-card">${plan.columns.map(c=>`<section><div data-proposal-status="${id}:${c.path}">${proposalStatus(c.path,id)}</div><details data-lazy-evidence="${id}:${c.path}"><summary>Evidenze ${esc(commonFields[c.path])}</summary><div></div></details></section>`).join('')}</div></td></tr>`;
  virtualPreview=virtualRows(plan.ids,renderRow,{columns:plan.columns.length+3,estimate:240});
  modal(columnContext?'Estrai in · '+esc(commonFields[plan.columns[0].path]):'Anteprima estrazione',`${selector}${applicationControls()}<div data-preview-recap>${previewRecap()}</div><div class="extraction-comparison"><table><thead><tr><th class="extraction-row-selector" scope="col">Riga</th><th scope="col" class="extraction-source-heading">Fonte</th>${plan.columns.map(c=>`<th>${esc(commonFields[c.path])}</th>`).join('')}<th scope="col" class="extraction-status-heading">Stato e problemi</th></tr></thead><tbody>${virtualPreview.html}</tbody></table></div>`,button(s().commonPreview?.cellProposal?'Applica alla cella':s().commonPreview?.refresh?'Aggiorna righe incluse':'Applica','common-apply','primary',`title="Applica le righe valide tra tutte le ${plan.ids.length} righe, anche fuori filtro. Conserva le altre da rivedere"`)+(s().commonPreview?.cellProposal?'':button('Applica selezionate','common-apply-selected','quiet','data-apply-selected title="Applica le righe valide tra quelle spuntate, anche fuori filtro. Conserva le altre da rivedere"')),{wide:true,floating:false,replace,dismissOnOutside:true});previewFilter=applicationProgress()?.remaining.length?'application-pending':'all';virtualPreview.bind(document.querySelector('.extraction-comparison tbody'));refreshPreviewFilter();
 }
 /** Keep fill/merge/replace explicit while leaving all original worksheet values intact. */
 /** Application progress is separate from extraction quality and human sign-off. */
 function applicationProgress(){
  const preview=s().commonPreview;if(!preview?.application||!Object.keys(preview.application).length)return null;
  const applied=[],remaining=[];for(const id of plan.ids){const status=currentApplication(s(),preview,id);if(status?.status==='applied')applied.push(id);else if(status?.status==='pending'||!preview.excluded?.includes(id))remaining.push(id);}
  return {applied,remaining};
 }
 function applicationProgressHTML(){const progress=applicationProgress(),rows=n=>n+' '+(n===1?'riga':'righe');return progress?`<b>Applicate al contratto: ${rows(progress.applied.length)}.</b> ${rows(progress.remaining.length)} in sospeso. Proposte, modifiche e segnalazioni restano salvate nella ricetta.`:'';}
 function applicationControls(){if(s().commonPreview?.cellProposal)return '';const p=s().commonPreview;p.applyMode||='fill';return `<div class="extraction-application"><label>Come compilare il contratto<select id="extraction-apply-mode">${[['fill','Riempi i buchi'],['merge','Unisci'],['replace','Sostituisci, anche con valori vuoti']].map(([value,label])=>`<option value="${value}" ${p.applyMode===value?'selected':''}>${label}</option>`).join('')}</select></label><small>La ricetta salva proposte, modifiche e risoluzioni. Applica scrive nel contratto, senza creare colonne.${p.restored?' Ripristinate '+p.restored+' lavorazioni.':''}${p.reopened?' Fonte cambiata: '+p.reopened+' casi riaperti.':''}</small><div class="extraction-application-progress" data-application-progress role="status">${applicationProgressHTML()}</div></div>`;}
 function destinationOutcome(field,id){if(s().commonPreview?.cellProposal)return '';const key=field==='contacts'?'phone':field,before=contractWorksheet(s()).rows.find(row=>row.id===+id).values[key],mode=s().commonPreview.applyMode;const after=mode?combineContractValue(before,currentValue(field,id),mode):null;return `<details class="contract-extraction-outcome"><summary>Contratto attuale: ${emptyCell(before)?'vuoto':'valorizzato'}${after?.conflict?' · conflitto da risolvere':''}</summary>${renderCellValue(key,before,esc)||'<i>Vuoto</i>'}${after?'<p>Risultato con la modalità scelta</p>'+(renderCellValue(key,after.value,esc)||'<i>Vuoto</i>'):''}</details>`;}
 function refreshDestinations(){for(const field of plan.common.targets)for(const id of plan.ids){const node=document.querySelector(`[data-contract-outcome="${id}:${field}"]`);if(node)node.innerHTML=destinationOutcome(field,id);}}
 /** Keep machine findings, current corrections and explicit resolutions separate. */
 function currentValue(field,id){const c=plan.columns.find(c=>c.path===field);return s().commonPreview?.overrides?.[field]?.[id]??c.values[id];}
 // Cache by immutable result and current editable inputs, never by row identity alone.
 const reviewCache=new WeakMap();
 function reviewState(field,id){
  const result=plan.fieldResults[field][id],value=currentValue(field,id),resolution=s().commonPreview?.resolutions?.[field]?.[id],manual=Object.hasOwn(s().commonPreview?.overrides?.[field]||{},id),application=currentApplication(s(),s().commonPreview,id),key=JSON.stringify([value,resolution,manual,application?.fields?.[field]||application?.fields?.source]);
  const previous=reviewCache.get(result);if(previous?.key===key)return previous.state;
  const state=computeReviewState(field,id);reviewCache.set(result,{key,state});return state;
 }
 function computeReviewState(field,id){
  const result=plan.fieldResults[field][id],value=currentValue(field,id),resolution=s().commonPreview?.resolutions?.[field]?.[id];
  if(resolutionCurrent(result,value,resolution))return 'resolved';
  const manual=Object.hasOwn(s().commonPreview?.overrides?.[field]||{},id),problems=manual?proposalEditProblems(field,value,plan.common.profile):[];
  if(problems.length)return 'error';
  const deferred=currentApplication(s(),s().commonPreview,id);if(deferred?.status==='pending'&&(deferred.fields[field]||deferred.fields.source))return 'partial';
  if(proposalWarnings(field,value).length)return 'partial';
  if(!result.parts.some(part=>!emptyCell(part.input))&&emptyCell(value))return 'empty';
  return result.state;
 }
 /** Green means a nonempty proposal without active findings, not human sign-off. */
 function proposalQuality(field,id){const state=reviewState(field,id);return ['parsed','resolved'].includes(state)&&!emptyCell(currentValue(field,id))?'green':hasProblem(state)?'yellow':'plain';}
 function previewRowState(id){const states=plan.columns.map(c=>reviewState(c.path,id));return ['error','ambiguous','unparsed','partial','pending','unknown','parsed','resolved','not_found','empty'].find(state=>states.includes(state))||states[0];}
 const hasProblem=state=>!['parsed','resolved','empty','not_found'].includes(state);
 function rowManual(id){return plan.columns.some(c=>Object.hasOwn(s().commonPreview?.overrides?.[c.path]||{},id));}
 function proposalStatus(field,id){
  const result=plan.fieldResults[field][id],value=currentValue(field,id),state=reviewState(field,id),manual=Object.hasOwn(s().commonPreview?.overrides?.[field]||{},id),resolved=state==='resolved';
  const issues=resolved?[]:[...new Set([...result.issues,...proposalWarnings(field,value),...(manual?proposalEditProblems(field,value,plan.common.profile):[]),...(currentApplication(s(),s().commonPreview,id)?.fields?.[field]||currentApplication(s(),s().commonPreview,id)?.fields?.source||[])])];
  return `<span class="extraction-status ${resolved?'proposal-resolved':''}">${proposalQuality(field,id)==='green'?'<span class="extraction-ok" role="img" aria-label="Valore senza segnalazioni attive">✓</span>':''}${esc(previewStateLabels[state]||state)}${manual?' · modificato da te':''}</span>${button(resolved?'Riapri segnalazione':'Segna risolto',`common-resolve:${field}:${id}`,resolved?'text-button':'quiet',`title="Conferma di aver verificato questa proposta, anche se vuota"`)}${issues.map(issue=>`<small class="warning-text">${esc(issue)}${field==='hours'&&issue.startsWith('Parte orario non interpretata: ')&&hoursWithoutLabel(value)?button('Aggiungi come etichetta',`common-hours-label:${id}:${result.issues.indexOf(issue)}`,'quiet'): ''}</small>`).join('')}${resolved?'<small class="resolution-note">Verificato da te · segnalazioni originali conservate nelle evidenze.</small>':''}`;
 }
 function previewRecap(){
  const progress=applicationProgress(),counts={};for(const id of plan.ids){const state=previewRowState(id);counts[state]=(counts[state]||0)+1;}
  return `<div class="extraction-recap" aria-label="Riepilogo anteprima">${button('Tutte · '+plan.ids.length,'common-filter:all','preview-facet active')}${button('Da rivedere · '+plan.ids.filter(id=>hasProblem(previewRowState(id))).length,'common-filter:problems','preview-facet')}${Object.entries(counts).map(([state,count])=>button(esc(previewStateLabels[state]||state)+' · '+count,'common-filter:'+state,'preview-facet')).join('')}${button('Modificate da te · '+plan.ids.filter(rowManual).length,'common-filter:manual','preview-facet')}${button('Non applicare · '+(s().commonPreview?.excluded?.length||0),'common-filter:excluded','preview-facet')}${progress?button('In sospeso · '+progress.remaining.length,'common-filter:application-pending','preview-facet')+button('Applicate · '+progress.applied.length,'common-filter:application-applied','preview-facet'):''}</div><div class="extraction-preview-search"><input type="search" id="extraction-preview-search" placeholder="Cerca nella fonte o nelle proposte…" aria-label="Cerca nell’anteprima"><span id="extraction-preview-count" role="status"></span></div><div class="preview-selection-actions">${button('Seleziona visibili','common-visible-select','quiet')}${button('Deseleziona visibili','common-visible-clear','quiet')}</div><small class="extraction-filter-note">Applica usa tutte le righe; Applica selezionate usa quelle spuntate, anche fuori filtro. Le righe con problemi restano da rivedere.</small>`;
 }
 function refreshPreviewFilter(){
  const query=(document.querySelector('#extraction-preview-search')?.value||'').toLocaleLowerCase('it'),progress=applicationProgress(),remaining=new Set(progress?.remaining),applied=new Set(progress?.applied);let visible=0;
  for(const node of document.querySelectorAll('.extraction-comparison tbody > tr')){
   const id=plan.ids[+node.dataset.virtualIndex],state=previewRowState(id),manual=rowManual(id),excluded=s().commonPreview?.excluded?.includes(id);
   const match=previewFilter==='application-pending'&&remaining.has(id)||previewFilter==='application-applied'&&applied.has(id)||previewFilter==='all'||previewFilter==='problems'&&hasProblem(state)||previewFilter==='manual'&&manual||previewFilter==='excluded'&&excluded||previewFilter===state;
   const text=plan.common.keys.map(key=>sourceValue(s(),s().rows.find(r=>r.id===id),{kind:'raw',key})).concat(plan.columns.map(c=>currentValue(c.path,id))).join(' ').toLocaleLowerCase('it');node.hidden=!(match&&(!query||text.includes(query)));if(!node.hidden)visible++;
  }
  virtualPreview?.refresh();
  const count=document.querySelector('#extraction-preview-count');if(count)count.textContent=visible+' / '+plan.ids.length+' righe';
  const note=document.querySelector('.extraction-filter-note'),included=plan.ids.filter(id=>!s().commonPreview.excluded?.includes(id)).length;if(note)note.textContent='Applica verifica tutte le '+plan.ids.length+' righe; Applica selezionate le '+included+' spuntate, anche fuori filtro. I problemi restano in sospeso · '+visible+' righe visibili.';const selectedButton=document.querySelector('[data-apply-selected]');if(selectedButton)selectedButton.disabled=included===0;
  document.querySelectorAll('.preview-facet').forEach(button=>{const selected=button.dataset.action==='common-filter:'+previewFilter;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));});
 }
 function refreshProposalReview(field,id,{filter=false}={}){
  const node=document.querySelector(`[data-proposal-status="${id}:${field}"]`);if(node){node.innerHTML=proposalStatus(field,id);const editor=document.querySelector(`[data-common-editor="${id}:${field}"]`);if(editor)editor.closest('td').dataset.proposalQuality=proposalQuality(field,id);const destination=document.querySelector(`[data-contract-outcome="${id}:${field}"]`);if(destination)destination.innerHTML=destinationOutcome(field,id);}
  const progressNode=document.querySelector('[data-application-progress]');if(progressNode)progressNode.innerHTML=applicationProgressHTML();
  const host=document.querySelector('[data-preview-recap] .extraction-recap');if(host){const template=document.createElement('template');template.innerHTML=previewRecap();host.replaceWith(template.content.firstElementChild);}

  if(filter)refreshPreviewFilter();else document.querySelectorAll('.preview-facet').forEach(button=>{const active=button.dataset.action==='common-filter:'+previewFilter;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));});
 }
 /** Render compact contacts; expand only the single contact being edited. */
 function rowPrestations(id){const row=s().contractWorksheet?.rows.find(row=>row.id===+id)||s().rows.find(row=>row.id===+id);return prestationNames(row?.values.declared_offers||'');}
 function proposalEditor(field,id,value){
  if(field==='hours')return hoursEditor(id,value);
  if(field!=='contacts')return `<textarea rows="3" aria-label="Proposta ${esc(commonFields[field])} riga ${id}" data-common-edit="${field}" data-common-id="${id}">${esc(value)}</textarea>`;
  let items;try{items=JSON.parse(value);}catch{items=[];}if(!Array.isArray(items))items=[];
  const icons={phone:'☎',email:'✉',website:'↗',whatsapp:'WA',other:'•'},types=[['phone','Telefono'],['email','Email'],['website','Sito web'],['whatsapp','WhatsApp'],['other','Altro']];
  return `<div class="contact-token-list">${items.map((item,index)=>{const expanded=editingContact===id+':'+index;return `<div class="contact-token" data-contact-token="${id}:${index}"><div class="contact-token-line"><span class="contact-token-icon" aria-label="${esc(types.find(([key])=>key===item.tipo)?.[1]||'Altro')}">${icons[item.tipo]||'•'}</span><span class="contact-token-body"><strong class="contact-token-value">${esc(item.value||'Da completare')}</strong><span class="contact-token-label">${esc(item.label||'')}</span><small class="item-reference">${esc(referenceLabel(item))}</small></span>${button('✎',`common-contact-edit:${id}:${index}`,'contact-token-action',`aria-label="Modifica recapito ${index+1} riga ${id}" aria-expanded="${expanded}"`)}${button('⧉',`common-contact-copy:${id}:${index}`,'contact-token-action',`aria-label="Copia recapito ${index+1} riga ${id}"`)}</div>${expanded?`<div class="contact-token-editor"><label>Tipo<select aria-label="Tipo recapito ${index+1} riga ${id}" data-contact-id="${id}" data-contact-index="${index}" data-contact-key="tipo">${types.map(([key,label])=>`<option value="${key}" ${item.tipo===key?'selected':''}>${label}</option>`).join('')}</select></label><label>Valore<input aria-label="Valore recapito ${index+1} riga ${id}" data-contact-id="${id}" data-contact-index="${index}" data-contact-key="value" value="${esc(item.value||'')}"></label><label>Etichetta<input aria-label="Etichetta recapito ${index+1} riga ${id}" data-contact-id="${id}" data-contact-index="${index}" data-contact-key="label" value="${esc(item.label||'')}"></label>${referenceControls(item,rowPrestations(id),esc,`data-common-reference="contacts:${id}:${index}"`)}<div class="row">${button('Fine',`common-contact-edit:${id}:${index}`,'quiet')}${button('Rimuovi',`common-contact-remove:${id}:${index}`,'text-button')}</div></div>`:''}</div>`;}).join('')}</div><div class="contact-token-tools">${button('+ Recapito','common-contact-add:'+id,'quiet')}${button('Incolla recapito','common-contact-paste:'+id,'quiet',`data-contact-paste ${hasCopiedContact()?'':'hidden'}`)}</div><textarea hidden data-common-edit="contacts" data-common-id="${id}">${esc(value)}</textarea>`;
 }
 /** Human-readable interval inputs retain the canonical array behind the form. */
 function hoursWithoutLabel(value){try{return JSON.parse(value).some(item=>!item.label&&!item.association?.source_label);}catch{return false;}}
 function hoursEditor(id,value){
  let items;try{items=JSON.parse(value);}catch{items=[];}
  return `<div hidden class="hours-readable" data-hours-readable="${id}">${renderCellValue('hours',value,esc)||'<span class="empty-proposal">Vuoto</span>'}</div><div class="hours-proposal-list">${items.map((item,index)=>`<div class="hours-token" data-hours-token="${id}:${index}"><div class="contact-token-line"><span class="contact-token-body">${renderCellValue('hours',JSON.stringify([item]),esc)}</span>${button('✎',`common-hours-edit:${id}:${index}`,'contact-token-action',`aria-label="Modifica fascia ${index+1} riga ${id}"`)}${button('⧉',`common-hours-copy:${id}:${index}`,'contact-token-action',`aria-label="Copia fascia ${index+1} riga ${id}"`)}</div>${editingHours===id+':'+index?`<fieldset class="hours-proposal"><legend>Fascia ${index+1}</legend><div class="hours-time-row"><label>Giorno<select data-hours-id="${id}" data-hours-index="${index}" data-hours-key="day">${dayNames.map((day,i)=>`<option value="${day}" ${item.day===day?'selected':''}>${daysIT[i]}</option>`).join('')}</select></label><label>Dalle<input type="time" data-hours-id="${id}" data-hours-index="${index}" data-hours-key="from" value="${esc(item.from||'')}"></label><label>Alle<input type="time" data-hours-id="${id}" data-hours-index="${index}" data-hours-key="to" value="${esc(item.to||'')}"></label></div>${referenceControls(item,rowPrestations(id),esc,`data-common-reference="hours:${id}:${index}"`)}<label>Etichetta<input data-hours-id="${id}" data-hours-index="${index}" data-hours-key="label" value="${esc(item.label||item.association?.source_label||'')}" placeholder="Es. livello A1, corso serale"></label>${item.end_next_day?'<small>Termina il giorno successivo</small>':''}${button('Rimuovi fascia',`common-hours-remove:${id}:${index}`,'text-button')}${button('Fine',`common-hours-edit:${id}:${index}`,'quiet')}</fieldset>`:''}</div>`).join('')}</div>${copiedHours?button('Incolla fascia','common-hours-paste:'+id,'quiet'):''}${button('+ Fascia oraria','common-hours-add:'+id,'quiet')}<textarea hidden data-common-edit="hours" data-common-id="${id}">${esc(value)}</textarea>`;
 }
 function openColumn(key,ids){
  if(s().pendingOperation)throw Error('Conferma prima l’anteprima nel foglio.');
  rememberExtractionWork(s());cancelHints();const suggestion=suggestExtractionTarget(s(),key,ids),savedTarget=s().extractionTargets?.[JSON.stringify([key])],target=Object.hasOwn(commonFields,savedTarget)?savedTarget:(Object.hasOwn(commonFields,suggestion.field)?suggestion.field:'description');columnContext={key,ids,suggestion:suggestion.reason};
  plan=commonExtractionPlan(s(),{ids,keys:[key],targets:[target]});s().commonPreview=restoreExtractionWork(s(),plan,columnContext);save();preview();
 }
 function report(){
  drill=engineCoverage(s(),visibleRows().filter(r=>!r.mergedInto));
  modal('Copertura motore comune',`<p>Righe visibili · risultati applicati, distinti dal mapping e dalla conferma umana.</p><div class="common-coverage-cards">${drill.map(f=>`<section><h3>${esc(f.label)}</h3><p>${f.total} righe · ${f.manual} manuali</p>${f.field==='contacts'?`<p class="common-channel-counts">${Object.entries(f.channels).map(([k,n])=>esc(k)+': '+n).join(' · ')}</p>`:''}<div>${Object.entries(engineStateLabels).filter(([k])=>f.counts[k].length).map(([k,label])=>button(esc(label)+': '+f.counts[k].length,'common-drill:'+f.field+':'+k,'quiet')).join('')}</div></section>`).join('')}</div><p>I campi canonici non rappresentati restano elencati nella Checklist contratto. Nessun contatore dimostra correttezza semantica.</p>`,button('Segnala nuovo caso','common-case')+button('Esporta casi segnalati','common-export')+button('Chiudi','close'));
 }
 async function handle(action){
  const [verb,field,metric]=action.split(':');if(!verb.startsWith('common-'))return false;
  if(verb==='common-resolve'){
   const id=+metric,p=s().commonPreview,value=currentValue(field,id),result=plan.fieldResults[field][id];p.resolutions??={};p.resolutions[field]??={};
   if(resolutionCurrent(result,value,p.resolutions[field][id]))delete p.resolutions[field][id];else{const errors=proposalEditProblems(field,value,plan.common.profile);if(errors.length)throw Error(errors[0]);p.resolutions[field][id]={signature:resolutionSignature(result,value),at:new Date().toISOString()};}
   save();refreshProposalReview(field,id,{filter:true});return true;
  }
  if(verb==='common-hours-edit'){const token=field+':'+metric;editingHours=editingHours===token?null:token;document.querySelector(`[data-common-editor="${field}:hours"]`).innerHTML=hoursEditor(+field,currentValue('hours',+field));return true;}
  if(verb==='common-hours-copy'){copiedHours=structuredClone(JSON.parse(currentValue('hours',+field))[+metric]);try{await navigator.clipboard.writeText(JSON.stringify([copiedHours]));}catch{}for(const id of plan.ids){const editor=document.querySelector(`[data-common-editor="${id}:hours"]`);if(editor)editor.innerHTML=hoursEditor(id,currentValue('hours',id));}toast('Fascia copiata con etichetta e ambito.');return true;}
  if(verb==='common-hours-paste'||verb==='common-hours-label'){
   const id=+field,items=JSON.parse(currentValue('hours',id));
   if(verb==='common-hours-paste'){if(!copiedHours)throw Error('Copia prima una fascia.');items.push(structuredClone(copiedHours));}
   else{const issue=plan.fieldResults.hours[id].issues[+metric],label=issue?.replace(/^Parte orario non interpretata: /,'');if(!label||!items.length)throw Error('Aggiungi prima una fascia.');for(const item of items)if(!item.label&&!item.association?.source_label)item.label=label;}
   const p=s().commonPreview;p.overrides.hours??={};p.overrides.hours[id]=JSON.stringify(items);if(p.resolutions?.hours)delete p.resolutions.hours[id];document.querySelector(`[data-common-editor="${id}:hours"]`).innerHTML=hoursEditor(id,p.overrides.hours[id]);save();refreshProposalReview('hours',id);return true;
  }
  if(verb==='common-hours-add'||verb==='common-hours-remove'){
   const id=+field,p=s().commonPreview,items=JSON.parse(currentValue('hours',id));if(verb==='common-hours-add'){editingHours=id+':'+items.length;items.push({day:'monday',from:'',to:''});}else items.splice(+metric,1);p.overrides.hours??={};p.overrides.hours[id]=JSON.stringify(items);if(p.resolutions?.hours)delete p.resolutions.hours[id];document.querySelector(`[data-common-editor="${id}:hours"]`).innerHTML=hoursEditor(id,p.overrides.hours[id]);save();refreshProposalReview('hours',id);return true;
  }
  if(verb==='common-visible-select'||verb==='common-visible-clear'){
   const excluded=new Set(s().commonPreview.excluded||[]),include=verb==='common-visible-select';
   for(const node of document.querySelectorAll('.extraction-comparison tbody > tr'))if(!node.hidden){const id=plan.ids[+node.dataset.virtualIndex];if(include)excluded.delete(id);else excluded.add(id);const check=node.querySelector('[data-common-row]');if(check)check.checked=include;}
   s().commonPreview.excluded=[...excluded];save();const first=plan.columns[0];refreshProposalReview(first.path,plan.ids[0],{filter:true});return true;
  }
  if(verb==='common-apply-mode'){return true;}
  if(verb==='common-filter'){previewFilter=field;refreshPreviewFilter();return true;}
  if(verb==='common-open'){rememberExtractionWork(s());columnContext=null;form();return true;}
  if(verb==='common-column-transform'){rememberExtractionWork(s());const key=columnContext.key;delete s().commonPreview;plan=null;columnContext=null;document.querySelector('#dialog').close();save();document.dispatchEvent(new CustomEvent('worksheet-transform',{detail:{key}}));return true;}
  if(verb==='common-column-preview'){
   rememberExtractionWork(s());const target=document.querySelector('#column-contract-target').value;
   plan=commonExtractionPlan(s(),{ids:columnContext.ids,keys:[columnContext.key],targets:[target]});s().commonPreview=restoreExtractionWork(s(),plan,columnContext);editingContact=null;save();preview({replace:true});return true;
  }
  if(verb==='common-contact-edit'){const token=field+':'+metric;editingContact=editingContact===token?null:token;document.querySelector(`[data-common-editor="${field}:contacts"]`).innerHTML=proposalEditor('contacts',+field,currentValue('contacts',+field));return true;}
  if(verb==='common-contact-copy'){const item=JSON.parse(currentValue('contacts',+field))[+metric],system=await copyContact(item);toast(system?'Recapito copiato con tipo ed etichetta.':'Recapito copiato negli appunti del prototipo; usa Incolla recapito.');return true;}
  if(verb==='common-contact-paste'){const id=+field,preview=s().commonPreview,before=currentValue('contacts',id),copied=await readContact();if(s().commonPreview!==preview||currentValue('contacts',id)!==before)throw Error('La destinazione è cambiata: incolla nuovamente.');const items=JSON.parse(before);items.push(copied.contact);preview.overrides.contacts??={};preview.overrides.contacts[id]=JSON.stringify(items);if(preview.resolutions?.contacts)delete preview.resolutions.contacts[id];document.querySelector(`[data-common-editor="${id}:contacts"]`).innerHTML=proposalEditor('contacts',id,preview.overrides.contacts[id]);save();refreshProposalReview('contacts',id);toast(copied.internal?'Incollato il recapito dagli appunti del prototipo.':'Recapito incollato con tipo ed etichetta.');return true;}
  if(verb==='common-contact-add'||verb==='common-contact-remove'){
   const id=+field,p=s().commonPreview,c=plan.columns.find(c=>c.path==='contacts'),value=p.overrides.contacts?.[id]??c.values[id],items=JSON.parse(value);
   if(verb==='common-contact-add'){editingContact=id+':'+items.length;items.push({tipo:'phone',value:''});}else{items.splice(+metric,1);editingContact=null;}
   p.overrides.contacts??={};p.overrides.contacts[id]=JSON.stringify(items);if(p.resolutions?.contacts)delete p.resolutions.contacts[id];document.querySelector(`[data-common-editor="${id}:contacts"]`).innerHTML=proposalEditor('contacts',id,p.overrides.contacts[id]);save();refreshProposalReview('contacts',id);return true;
  }
  if(verb==='common-cell-proposal'){
   if(s().pendingOperation)throw Error('Concludi prima l’anteprima.');const id=Number(metric),key=decodeURIComponent(action.split(':')[3]||''),column=s().expandedColumns?.find(col=>col.key===key),row=s().rows.find(row=>row.id===id);
   if(!row||!column?.common||column.path!==field)throw Error('Riapri la proposta dalla cella.');
   cancelHints();columnContext={key:column.common.keys[0],ids:[id],suggestion:'Proposta aggiornata per la cella selezionata'};
   plan=commonExtractionPlan(s(),{ids:[id],keys:column.common.keys,targets:[field],profile:column.common.profile});
   s().commonPreview={plan,overrides:{},excluded:[],columnContext,cellProposal:{id,key,field}};save();preview();return true;
  }
  if(verb==='common-refresh'){
   const mapped=field==='contacts'?'phone':field,column=s().expandedColumns?.find(col=>col.key===s().mapping[mapped]);
   if(!column?.common||column.path!==field)throw Error('Riestrai dalla colonna originale con Estrai.');
   const rows=visibleRows().filter(row=>!row.mergedInto&&!row.manual.includes(mapped)&&!Object.hasOwn(column.manualValues||{},row.id));
   if(!rows.length)throw Error('Le righe visibili hanno tutte correzioni manuali: nessun valore da sostituire.');
   cancelHints();const ids=rows.map(row=>row.id),keys=column.common.keys;
   columnContext={key:keys[0],ids,suggestion:'Riestrazione delle righe visibili senza correzioni manuali'};
   plan=commonExtractionPlan(s(),{ids,keys,targets:[field],profile:column.common.profile});
   s().commonPreview={plan,overrides:{},excluded:[],columnContext,refresh:{field,key:column.key,snapshot:JSON.stringify(column)}};save();preview();return true;
  }
  if(verb==='common-report'){report();return true;}
  if(verb==='common-preview'){
   const profile=JSON.parse(document.querySelector('#common-profile').value);profile.dayHyphen=document.querySelector('#common-days').value;
   plan=commonExtractionPlan(s(),{ids:scopeRows.map(r=>r.id),keys:[...document.querySelectorAll('[data-common-source]:checked')].map(e=>e.value),targets:[...document.querySelectorAll('[data-common-target]:checked')].map(e=>e.value),profile});
   s().commonPreview=restoreExtractionWork(s(),plan,columnContext);save();preview();return true;
  }
  if(verb==='common-cancel'){rememberExtractionWork(s());delete s().commonPreview;plan=null;document.querySelector('#dialog').close();save();return true;}
  if(verb==='common-resume'){
   const prior=s().commonPreview;columnContext=prior?.columnContext;plan=prior?.plan;if(!plan)throw Error('Nessuna anteprima salvata');
   if(!prior.cellProposal&&!prior.refresh){rememberExtractionWork(s());plan=commonExtractionPlan(s(),{ids:plan.ids,keys:plan.common.keys,targets:plan.common.targets,profile:plan.common.profile});s().commonPreview=restoreExtractionWork(s(),plan,columnContext);save();}
   preview();return true;
  }
  if(verb==='common-apply'||verb==='common-apply-selected'){
   plan??=s().commonPreview?.plan;if(!plan)throw Error('Riapri l’anteprima');
   const overrides=s().commonPreview.overrides||{},excluded=s().commonPreview.excluded||[];
   const cell=s().commonPreview?.cellProposal;
   if(cell){
    if(excluded.includes(cell.id))throw Error('Includi la riga per applicare la proposta.');if(plan.commonSnapshot!==snapshot(s())||plan.common.version!==ENGINE_VERSION)throw Error('La cella è cambiata: riapri la proposta.');
    const value=overrides[cell.field]?.[cell.id]??plan.columns[0].values[cell.id],errors=proposalEditProblems(cell.field,value,plan.common.profile);if(errors.length)throw Error(errors[0]);
    const draft=structuredClone(s()),row=draft.rows.find(row=>row.id===cell.id),column=draft.expandedColumns.find(col=>col.key===cell.key);
    column.values[cell.id]=value;column.manualValues??={};column.manualValues[cell.id]=value;column.engineResults??={};column.engineResults[cell.id]=structuredClone(plan.fieldResults[cell.field][cell.id]);column.issues??={};column.issues[cell.id]=plan.fieldResults[cell.field][cell.id].issues;column.engineVersion=ENGINE_VERSION;
    if(Object.hasOwn(row.sourceEdits||{},cell.key))row.sourceEdits[cell.key]=value;
    for(const [field,key] of Object.entries(draft.mapping))if(key===cell.key)editField(draft,row.id,field,value);
    Object.assign(s(),draft);record(s(),'Applicata proposta modificabile alla riga '+cell.id);delete s().commonPreview;plan=null;document.querySelector('#dialog').close();save();render();toast('Proposta applicata alla cella. Conferma la revisione per risolvere i dubbi.');return true;
   }
   const work=s().commonPreview;rememberExtractionWork(s());
   const result=applyValidExtractionRows(s(),work,{selectedOnly:verb==='common-apply-selected'}),remaining=applicationProgress()?.remaining.length||0;
   if(remaining){save();preview({replace:true});toast(result.changed+' valori modificati · '+remaining+' righe in sospeso. Preparazione conservata.');return true;}
   delete s().commonPreview;plan=null;document.querySelector('#dialog').close();save();render();toast('Contratto compilato · '+result.changed+' valori modificati. Ricetta e correzioni salvate.');return true;
  }
  if(verb==='common-drill'){
   const ids=drill?.find(f=>f.field===field)?.counts[metric];if(!ids)throw Error('Riapri il rapporto');
   modal(commonFields[field]+' · '+engineStateLabels[metric],`${ids.length} righe${ids.map(id=>{const row=s().rows.find(r=>r.id===id),status=engineFieldStatus(s(),row,field);return `<section><h3>Riga ${id} · ${esc(row.values.name||'')}</h3>${status.result?resultDetails(status.result,esc):'<p>Nessun risultato applicato per questo campo.</p>'}${status.manual?'<p>Correzione manuale conservata.</p>':''}</section>`;}).join('')}`,button('← Torna ai contatori','common-report')+button('Segnala nuovo caso','common-case'));return true;
  }
  if(verb==='common-case'){modal('Segnala nuovo caso',`<p>Salvato localmente; non attiva regole e non invia dati.</p><label>Campo<select id="common-case-field"><option value="contacts">Contatti</option><option value="hours">Orari</option><option value="literal">Altro campo</option></select></label><label>Frammento originale<textarea id="common-case-source" maxlength="16000"></textarea></label><label>Risultato atteso o ambiguità<textarea id="common-case-expected" maxlength="4000"></textarea></label><label>Nota<textarea id="common-case-note" maxlength="4000"></textarea></label>`,button('Annulla','close')+button('Salva esempio','common-case-save','primary'));return true;}
  if(verb==='common-case-save'){const report=newCaseReport({field:document.querySelector('#common-case-field').value,source:document.querySelector('#common-case-source').value,expected:document.querySelector('#common-case-expected').value,note:document.querySelector('#common-case-note').value});s().caseReports??=[];if(s().caseReports.length>=100)throw Error('Esporta i 100 casi prima di aggiungerne altri');s().caseReports.push(report);save();document.querySelector('#dialog').close();toast('Caso segnalato; nessuna regola attivata.');return true;}
  if(verb==='common-export'){download('casi-estrazione.json',JSON.stringify({version:1,reports:s().caseReports||[]},null,2),'application/json');return true;}
  return false;
 }
 function editContact(e,normalize=false){if(e.dataset.contactId===undefined||!s().commonPreview)return;const id=e.dataset.contactId,p=s().commonPreview,c=plan.columns.find(c=>c.path==='contacts'),items=JSON.parse(p.overrides.contacts?.[id]??c.values[id]);items[+e.dataset.contactIndex][e.dataset.contactKey]=e.value;if(normalize){const result=extractField(JSON.stringify([items[+e.dataset.contactIndex]]),'contacts');if(!result.issues.length&&result.values.length===1){items[+e.dataset.contactIndex]=result.values[0];e.value=items[+e.dataset.contactIndex][e.dataset.contactKey]||'';}}p.overrides.contacts??={};p.overrides.contacts[id]=JSON.stringify(items);if(p.resolutions?.contacts)delete p.resolutions.contacts[id];document.querySelector(`[data-common-edit="contacts"][data-common-id="${id}"]`).value=p.overrides.contacts[id];const token=document.querySelector(`[data-contact-token="${id}:${e.dataset.contactIndex}"]`);if(token){token.querySelector('.contact-token-value').textContent=items[+e.dataset.contactIndex].value||'Da completare';token.querySelector('.contact-token-label').textContent=items[+e.dataset.contactIndex].label||'';}save();refreshProposalReview('contacts',id);}
 function editHours(e){if(e.dataset.hoursId===undefined||!s().commonPreview)return;const id=e.dataset.hoursId,p=s().commonPreview,items=JSON.parse(currentValue('hours',id)),item=items[+e.dataset.hoursIndex],key=e.dataset.hoursKey;if(key==='scope'){item.association??={};if(e.value)item.association.scope=e.value;else delete item.association.scope;}else if(key==='label'){item.label=e.value;if(item.association)delete item.association.source_label;}else{item[key]=e.value;if(key==='from'||key==='to')delete item.end_next_day;}p.overrides.hours??={};p.overrides.hours[id]=JSON.stringify(items);if(p.resolutions?.hours)delete p.resolutions.hours[id];document.querySelector(`[data-common-edit="hours"][data-common-id="${id}"]`).value=p.overrides.hours[id];document.querySelector(`[data-hours-readable="${id}"]`).innerHTML=renderCellValue('hours',p.overrides.hours[id],esc)||'Vuoto';save();refreshProposalReview('hours',id);}
 /** Change only the selected item's reference; labels and copied values remain independent. */
 document.addEventListener('change',event=>{
  const control=event.target,coordinate=control.dataset.commonReference;if(!coordinate||!s().commonPreview)return;
  const [field,id,index]=coordinate.split(':'),p=s().commonPreview,items=JSON.parse(currentValue(field,id));
  updateReference(items[+index],control.dataset.referencePart,control);p.overrides[field]??={};p.overrides[field][id]=JSON.stringify(items);if(p.resolutions?.[field])delete p.resolutions[field][id];
  const editor=document.querySelector(`[data-common-editor="${id}:${field}"]`);
  if(control.dataset.referencePart==='kind')editor.innerHTML=proposalEditor(field,+id,p.overrides[field][id]);
  else{editor.querySelector(`[data-common-edit="${field}"]`).value=p.overrides[field][id];const token=editor.querySelector(`[data-${field==='contacts'?'contact':'hours'}-token="${id}:${index}"] .item-reference`);if(token)token.textContent=referenceLabel(items[+index]);}
  save();refreshProposalReview(field,+id);
 });
 // Evidence stays in the saved plan; build its potentially large DOM only on demand.
 document.addEventListener('toggle',event=>{const node=event.target,key=node.dataset?.lazyEvidence;if(!node.open||!key||node.dataset.evidenceLoaded||!plan)return;const [id,field]=key.split(':');node.querySelector('div').innerHTML=resultDetails(plan.fieldResults[field][id],esc);node.dataset.evidenceLoaded='true';},{capture:true});
 window.addEventListener('contact-copied',()=>{document.querySelectorAll('[data-contact-paste]').forEach(node=>{node.hidden=!hasCopiedContact();});});
 document.addEventListener('input',event=>{const e=event.target;if(e.id==='extraction-preview-search'){refreshPreviewFilter();return;}editContact(e);editHours(e);if(e.matches('[data-common-edit]')&&s().commonPreview){const p=s().commonPreview;p.overrides[e.dataset.commonEdit]??={};p.overrides[e.dataset.commonEdit][e.dataset.commonId]=e.value;if(p.resolutions?.[e.dataset.commonEdit])delete p.resolutions[e.dataset.commonEdit][e.dataset.commonId];save();refreshProposalReview(e.dataset.commonEdit,+e.dataset.commonId);}});
 document.addEventListener('change',event=>{const e=event.target;if(e.id==='column-contract-target'){handle('common-column-preview').catch(error=>toast(error.message));return;}if(e.id==='extraction-apply-mode'){s().commonPreview.applyMode=e.value;save();refreshDestinations();refreshProposalReview(plan.columns[0].path,plan.ids[0],{filter:true});return;}if(e.dataset.contactId!==undefined)editContact(e,true);if(e.tagName==='SELECT')editHours(e);editHours(e);if(e.matches('[data-common-row]')&&s().commonPreview){const excluded=new Set(s().commonPreview.excluded||[]);if(e.checked)excluded.delete(+e.dataset.commonRow);else excluded.add(+e.dataset.commonRow);s().commonPreview.excluded=[...excluded];save();refreshProposalReview(plan.columns[0].path,plan.ids[0],{filter:true});}});
 return {handle,openColumn};
}
