/** Persist source-bound extraction work and compile it into guarded contract destinations. */
import {sourceValue,emptyCell,record} from './model.mjs';
import {ENGINE_VERSION} from './extraction-engine.mjs';
import {proposalEditProblems,proposalWarnings,resolutionCurrent} from './proposal-review.mjs';
import {compileContractPlan,applyContractPlan,combineContractValue,contractWorksheet} from './contract-worksheet.mjs';

const signature=result=>JSON.stringify(result.parts.map(part=>[part.key,part.input]));
const recipeKey=(s,plan)=>JSON.stringify([s.filename,plan.common.keys,plan.common.targets,plan.common.profile]);
export const extractionValue=(preview,field,id)=>preview.overrides?.[field]?.[id]??preview.plan.columns.find(c=>c.path===field).values[id];

/** Store all row decisions, including excluded and currently filtered-out rows. */
export function rememberExtractionWork(s,preview=s.commonPreview){
 if(!preview?.plan?.common||preview.cellProposal)return;
 const {plan}=preview,key=recipeKey(s,plan);s.extractionRecipes??={};
 const saved=s.extractionRecipes[key]??={version:ENGINE_VERSION,keys:plan.common.keys,targets:plan.common.targets,profile:plan.common.profile,rows:{}};
 if(saved.version!==ENGINE_VERSION){saved.previousVersion=saved.version;saved.rows={};saved.version=ENGINE_VERSION;}
 for(const field of plan.common.targets){saved.rows[field]??={};for(const id of plan.ids){const result=plan.fieldResults[field][id],previous=saved.rows[field][id],current=signature(result);if(previous&&previous.signature!==current&&(previous.manual||previous.resolution)){saved.history??={};saved.history[field]??={};saved.history[field][id]??=[];saved.history[field][id].push(previous);}saved.rows[field][id]={signature:current,legacyRecoveryChecked:!!preview.legacyRecoveryChecked,value:extractionValue(preview,field,id),manual:Object.hasOwn(preview.overrides?.[field]||{},id),excluded:preview.excluded?.includes(id)||false,resolution:preview.resolutions?.[field]?.[id]};}}
 s.extractionTargets??={};s.extractionTargets[JSON.stringify(plan.common.keys)]=plan.common.targets[0];saved.applyMode=preview.applyMode;saved.legacyRecoveryChecked=preview.legacyRecoveryChecked||saved.legacyRecoveryChecked||false;
 saved.application=Object.fromEntries(plan.ids.map(id=>[id,currentApplication(s,preview,id)]).filter(([,value])=>value));
 saved.lastField=plan.common.targets[0];saved.updatedAt=new Date().toISOString();
}

/** Recover only exact-input decisions; changed source cells reopen their own cases. */
export function restoreExtractionWork(s,plan,columnContext){
 const preview={plan,overrides:{},excluded:[],resolutions:{},columnContext,restored:0,reopened:0},saved=s.extractionRecipes?.[recipeKey(s,plan)],excluded=new Set();
 for(const field of plan.common.targets)for(const id of plan.ids){
  const result=plan.fieldResults[field][id];let prior=saved?.version===ENGINE_VERSION?saved.rows[field]?.[id]:null;
  const changed=prior&&prior.signature!==signature(result);if(changed){preview.reopened++;prior=null;}
  // Recover retained manual work from older derived columns without changing those columns.
  if(!changed&&!prior?.legacyRecoveryChecked&&(!prior||!prior.manual&&!prior.resolution))for(const column of [...(s.expandedColumns||[])].reverse()){
   const old=column.engineResults?.[id];if(column.path!==field||!old?.parts||column.engineVersion!==ENGINE_VERSION||signature(old)!==signature(result))continue;
   const manual=Object.hasOwn(column.manualValues||{},id),value=column.manualValues?.[id]??column.values[id],resolution=column.resolutions?.[id];
   if(manual||resolutionCurrent(old,value,resolution)){prior={value,manual,resolution,excluded:prior?.excluded||false};break;}
  }
  if(!prior)continue;preview.restored++;
  if(prior.manual){preview.overrides[field]??={};preview.overrides[field][id]=prior.value;}
  if(resolutionCurrent(result,extractionValue(preview,field,id),prior.resolution)){preview.resolutions[field]??={};preview.resolutions[field][id]=prior.resolution;}
  if(prior.excluded)excluded.add(id);
 }
 preview.excluded=[...excluded];preview.applyMode=saved?.applyMode||'fill';preview.legacyRecoveryChecked=true;preview.application=structuredClone(saved?.application||{});return preview;
}

/** Build the exact final values with the existing fill/merge/replace semantics. */
export function extractionContractPlans(s,preview,mode){
 const {plan}=preview;
 if(plan.common.version!==ENGINE_VERSION)throw Error('Regole di estrazione cambiate: riapri la ricetta.');
 const ids=plan.ids.filter(id=>!preview.excluded?.includes(id));if(!ids.length)throw Error('Nessuna riga inclusa: seleziona almeno una riga. La ricetta rimane salvata.');
 for(const id of ids){const row=s.rows.find(row=>row.id===id);if(!row||row.mergedInto)throw Error('Le righe sono cambiate: riapri la ricetta.');for(const field of plan.common.targets)for(const part of plan.fieldResults[field][id].parts)if(sourceValue(s,row,{kind:'raw',key:part.key})!==part.input)throw Error('La fonte è cambiata alla riga '+id+': riapri la ricetta.');}
 return plan.common.targets.map(field=>{
  const target=field==='contacts'?'phone':field,compiled=compileContractPlan(s,{field:target,ids,spec:{kind:'raw',key:plan.common.keys[0]},mode,process:'copy'});
  for(const item of compiled.items){const incoming=extractionValue(preview,field,item.id),combined=combineContractValue(item.before,incoming,mode),result=plan.fieldResults[field][item.id],resolution=preview.resolutions?.[field]?.[item.id];
   Object.assign(item,{incoming,after:combined.value,conflict:combined.conflict,issues:result.issues,diagnostics:resolutionCurrent(result,incoming,resolution)?[]:result.diagnostics,extraction:{keys:plan.common.keys,profile:plan.common.profile,version:ENGINE_VERSION,inputs:result.parts.map(part=>({key:part.key,input:part.input})),incoming,preserved:!emptyCell(item.before)&&(mode==='fill'||mode==='merge'&&emptyCell(incoming)),manual:Object.hasOwn(preview.overrides?.[field]||{},item.id),resolution,originalDiagnostics:result.diagnostics}});
  }
  return compiled;
 });
}

/** Apply all destinations atomically, retaining extraction evidence and source values. */
export function applyExtractionContractPlans(s,plans){
 for(const plan of plans)for(const item of plan.items){const row=s.rows.find(row=>row.id===item.id);if(!row||row.mergedInto||item.extraction.version!==ENGINE_VERSION||item.extraction.inputs.some(part=>sourceValue(s,row,{kind:'raw',key:part.key})!==part.input))throw Error('Fonte cambiata: riapri la ricetta prima di applicare.');}
 const draft=structuredClone(s);let count=0;
 for(const plan of plans){count+=applyContractPlan(draft,plan);for(const item of plan.items){if(!item.included||item.extraction.preserved)continue;const row=contractWorksheet(draft).rows.find(row=>row.id===item.id),receipt={spec:plan.spec,input:item.input,value:item.after,mode:plan.mode,process:'extract',issues:item.issues,diagnostics:item.diagnostics,extraction:item.extraction,at:new Date().toISOString()};
   // Unchanged values still receive their source receipt; they do not grant readiness.
   row.evidence[plan.field]??={};const receipts=row.evidence[plan.field].compilations??=[];
   if(item.after!==item.before)receipts.pop();receipts.push(receipt);
  }}
 s.contractWorksheet=draft.contractWorksheet;record(s,'Compilato il contratto da estrazione · '+count+' valori modificati');return count;
}

/** Bind UI application status to current inputs, proposals, decisions, mode and destination. */
function applicationGuard(s,preview,id){
 const row=s.rows.find(row=>row.id===+id);if(!row||row.mergedInto)return null;
 const targets=preview.plan.common.targets;
 return JSON.stringify([preview.applyMode||'fill',targets.map(field=>[field,extractionValue(preview,field,id),preview.resolutions?.[field]?.[id]||null,preview.plan.fieldResults[field][id].parts.map(part=>[part.key,part.input,sourceValue(s,row,{kind:'raw',key:part.key})])]),targets.map(field=>s.contractWorksheet?.rows.find(row=>row.id===+id)?.values[field==='contacts'?'phone':field]||'')]);
}
export function currentApplication(s,preview,id){const entry=preview.application?.[id];return entry&&entry.guard===applicationGuard(s,preview,id)?entry:null;}

/** Commit complete valid rows, preserving every deferred proposal and original source cell. */
export function applyValidExtractionRows(s,preview,{selectedOnly=false}={}){
 const {plan}=preview,mode=preview.applyMode||'fill',ids=plan.ids.filter(id=>!selectedOnly||!preview.excluded?.includes(id));
 if(!ids.length)throw Error('Nessuna riga inclusa: seleziona almeno una riga. La ricetta rimane salvata.');
 const pending=new Map(),alreadyAppliedIds=[],candidates=[];
 const defer=(id,field,reasons)=>{if(!pending.has(id))pending.set(id,{id,reasons:[],fields:{}});const entry=pending.get(id);entry.fields[field]=[...new Set(reasons)];entry.reasons=[...new Set([...entry.reasons,...reasons])];};
 for(const id of ids){
  const row=s.rows.find(row=>row.id===id);
  if(!row||row.mergedInto){defer(id,'source',['Riga non più disponibile: riapri la ricetta.']);continue;}
  if(plan.common.targets.some(field=>plan.fieldResults[field][id].parts.some(part=>sourceValue(s,row,{kind:'raw',key:part.key})!==part.input))){defer(id,'source',['La fonte è cambiata: riapri la ricetta.']);continue;}
  if(currentApplication(s,preview,id)?.status==='applied'){alreadyAppliedIds.push(id);continue;}
  candidates.push(id);
 }
 let compiled=[];
 if(candidates.length)compiled=extractionContractPlans(s,{...preview,excluded:plan.ids.filter(id=>!candidates.includes(id))},mode);
 for(const fieldPlan of compiled)for(const item of fieldPlan.items){
  const field=fieldPlan.field==='phone'?'contacts':fieldPlan.field,result=plan.fieldResults[field][item.id],incoming=extractionValue(preview,field,item.id),resolved=resolutionCurrent(result,incoming,preview.resolutions?.[field]?.[item.id]);
  const reasons=[...proposalEditProblems(field,incoming,plan.common.profile),...proposalEditProblems(field,item.after,plan.common.profile)];
  if(item.conflict)reasons.push('Valori diversi nel contratto: scegli una proposta o cambia modalità.');
  if(!resolved)reasons.push(...result.issues,...(result.diagnostics||[]).map(d=>d.message),...proposalWarnings(field,incoming));
  if(reasons.length)defer(item.id,field,reasons);
 }
 const appliedIds=candidates.filter(id=>!pending.has(id));let changed=0;
 if(appliedIds.length){const allowed=new Set(appliedIds);changed=applyExtractionContractPlans(s,compiled.map(fieldPlan=>({...fieldPlan,items:fieldPlan.items.filter(item=>allowed.has(item.id))})));}
 preview.application??={};
 for(const id of appliedIds)preview.application[id]={status:'applied',guard:applicationGuard(s,preview,id)};
 for(const entry of pending.values())preview.application[entry.id]={status:'pending',reasons:entry.reasons,fields:entry.fields,guard:applicationGuard(s,preview,entry.id)};
 rememberExtractionWork(s,preview);
 return {changed,appliedIds,alreadyAppliedIds,pendingRows:[...pending.values()],excludedIds:plan.ids.filter(id=>!ids.includes(id))};
}
