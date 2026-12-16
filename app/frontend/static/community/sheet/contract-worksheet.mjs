/** Independent contract draft and guarded, one-source-at-a-time compilation. */
import {fields,contributionFields,emptyCell,sourceValue,record,editField} from './model.mjs';
import {extractField} from './extraction-engine.mjs';
import {columnDiagnosis} from './field-diagnostics.mjs';
import {proposalEditProblems} from './proposal-review.mjs';

/** Initialize empty destinations without migrating any source worksheet decisions. */
export function contractWorksheet(source){
 const draft=source.contractWorksheet??={version:1,contractDraft:true,step:12,created:true,mapped:true,headers:[],mapping:{},expandedColumns:[],extraFields:Object.keys(fields),rows:[],operations:[],log:[],pairs:[],organizations:[],sheetUI:{selection:[],source:'field:name',columnFilters:{}}};
 const existing=new Map(draft.rows.map(row=>[row.id,row]));
 const sourceRows=new Map(source.rows.map(row=>[row.id,row]));for(const row of draft.rows)row.mergedInto=sourceRows.has(row.id)?sourceRows.get(row.id).mergedInto:'source-removed';
 for(const row of source.rows)if(!existing.has(row.id))draft.rows.push({id:row.id,raw:[],values:Object.fromEntries(Object.keys(fields).map(key=>[key,''])),evidence:{},manual:[],ready:false,mergedInto:null});
 // Keep obsolete values and evidence intact; initialize only genuinely new destinations.
 for(const row of draft.rows){
  row.values??={};row.evidence??={};
  if(!Object.hasOwn(row.values,'cost')){
   const state=row.values.cost_state||'',note=row.values.cost_note||'';
   const label={free:'Gratuito',paid:'A pagamento',unknown:'Non indicato'}[state]||state;
   row.values.cost=[label,note].filter(Boolean).join(' · ');
   if(state||note)row.evidence.cost={kind:'retained-cost-fields',state,note};
  }
  for(const key of Object.keys(contributionFields))row.values[key]??='';
 }
 draft.extraFields=Object.keys(contributionFields);
 draft.mappingDraft??={};draft.filename=source.filename;return draft;
}
export function contractRows(source){const current=new Set(source.rows.filter(row=>!row.mergedInto).map(row=>row.id));return contractWorksheet(source).rows.filter(row=>current.has(row.id));}
const text=value=>typeof value==='string'?value:JSON.stringify(value);
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
/** Merge structured items including labels/scope; scalar conflicts require a human choice. */
export function combineContractValue(before,incoming,mode){
 if(!['fill','merge','replace'].includes(mode))throw Error('Scegli come compilare il campo.');
 if(mode==='fill')return {value:emptyCell(before)?incoming:before,conflict:false};
 if(mode==='replace')return {value:incoming,conflict:false};
 if(emptyCell(incoming))return {value:before,conflict:false};
 if(emptyCell(before)||before===incoming)return {value:incoming,conflict:false};
 let a,b;try{a=JSON.parse(before);b=JSON.parse(incoming);}catch{}
 if(Array.isArray(a)&&Array.isArray(b))return {value:JSON.stringify([...new Map([...a,...b].map(item=>[JSON.stringify(stable(item)),item])).values()]),conflict:false};
 return {value:before,conflict:true};
}
const inputGuard=(source,field,ids,spec)=>JSON.stringify([source.filename,source.headers,ids.map(id=>{const row=source.rows.find(row=>row.id===id);return [id,row?.mergedInto,row?sourceValue(source,row,spec):null];})]);
const destinationGuard=(source,field,ids)=>JSON.stringify(ids.map(id=>[id,contractWorksheet(source).rows.find(row=>row.id===id)?.values[field]]));
/** Snapshot selected row identities, current working inputs and destination values. */
export function compileContractPlan(source,{field,ids,spec,mode,process}){
 if(!Object.hasOwn(fields,field)||!ids.length||new Set(ids).size!==ids.length)throw Error('Scegli un campo e righe distinte.');
 if(!['copy','extract'].includes(process)||!['field','raw'].includes(spec.kind))throw Error('Scegli come lavorare la fonte.');
 const rows=new Map(source.rows.map(row=>[row.id,row])),draft=contractWorksheet(source),items=[];
 for(const id of ids){const row=rows.get(id);if(!row||row.mergedInto)throw Error('Le righe sono cambiate: scegli nuovamente le fonti.');
  const input=text(sourceValue(source,row,spec)??''),before=draft.rows.find(row=>row.id===id).values[field];
  const result=process==='extract'?extractField(input,field==='phone'?'contacts':field==='hours'?'hours':'literal'):null;
  const review=!result?columnDiagnosis(source,row,spec.kind+':'+spec.key):null;
  const incoming=result?(['phone','hours'].includes(field)?JSON.stringify(result.values):result.values.join('\n')):input;
  const combined=combineContractValue(before,incoming,mode);items.push({id,input,before,incoming,after:combined.value,conflict:combined.conflict,issues:result?.issues||[...(review?.ambiguities||[]),...(review?.warnings||[])],diagnostics:result?.diagnostics||[...(review?.ambiguities||[]).map(message=>({severity:'ambiguous',message})),...(review?.warnings||[]).map(message=>({severity:'warning',message}))],included:true});
 }
 return {field,ids:[...ids],spec:{...spec},mode,process,items,inputGuard:inputGuard(source,field,ids,spec),destinationGuard:destinationGuard(source,field,ids)};
}
/** Commit only reviewed preview values; retain provenance and leave source rows untouched. */
export function applyContractPlan(source,plan){
 if(plan.inputGuard!==inputGuard(source,plan.field,plan.ids,plan.spec)||plan.destinationGuard!==destinationGuard(source,plan.field,plan.ids))throw Error('Fonte o destinazione cambiate: rigenera l’anteprima.');
 const included=plan.items.filter(item=>item.included);if(!included.length)throw Error('Includi almeno una riga.');
 for(const item of included){if(item.conflict)throw Error('Risolvi i valori diversi oppure escludi la riga.');const problems=emptyCell(item.after)?[]:proposalEditProblems(plan.field==='phone'?'contacts':plan.field,item.after);if(problems.length)throw Error('Riga '+item.id+': '+problems.join(' · '));}
 const draft=contractWorksheet(source);
 for(const item of included){if(item.after===item.before)continue;editField(draft,item.id,plan.field,item.after);const row=draft.rows.find(row=>row.id===item.id);row.evidence[plan.field]??={};row.evidence[plan.field].compilations??=[];row.evidence[plan.field].compilations.push({spec:plan.spec,input:item.input,value:item.after,mode:plan.mode,process:plan.process,issues:item.issues,diagnostics:item.diagnostics,at:new Date().toISOString()});}
 record(draft,'Compilato '+fields[plan.field]+' da '+plan.spec.key+' · '+included.length+' righe');
 return included.filter(item=>item.after!==item.before).length;
}
