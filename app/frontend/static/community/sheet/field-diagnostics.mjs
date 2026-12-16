/** One worksheet diagnosis for cell details, field counters and exact row filters. */
import {emptyCell,sourceValue,currentCivicWarnings} from './model.mjs';
import {fieldProblems,checkSnapshot} from './preparation.mjs';
import {extractionCurrent} from './extraction-engine.mjs';
import {proposalEditProblems,proposalWarnings,resolutionCurrent} from './proposal-review.mjs';

export const diagnosticLabels={valid:'Valorizzati',absent:'Assenti',ambiguous:'Dubbi',warning:'Avvisi',error:'Errori di parsing',unmapped:'Da associare'};
export function diagnosticValue(row,key,part=''){
  if(!part)return row.values[key]||'';
  let items;try{items=JSON.parse(row.values[key]);}catch{return '';}
  if(!Array.isArray(items))return '';
  return items.filter(item=>key!=='phone'||item.tipo===part).map(item=>key==='phone'?item.value:item[part]).filter(Boolean).join('\n');
}
export function fieldAssociated(s,key){return !!s.contractDraft||!!(s.mapped&&s.mapping[key])||s.rows.some(row=>!row.mergedInto&&(row.manual.includes(key)||!emptyCell(row.values[key])));}

/** Warnings can be acknowledged; malformed current output cannot be acknowledged away. */
export function fieldDiagnosis(s,row,key,part=''){
  const value=diagnosticValue(row,key,part),absent=emptyCell(value),column=s.expandedColumns?.find(c=>c.key===s.mapping[key]),result=column?.engineResults?.[row.id];
  if(!fieldAssociated(s,key))return {key,part,value,absent:false,kind:'unmapped',errors:[],warnings:[],ambiguities:[],accepted:false};
  let errors=[],warnings=[],ambiguities=[];
  const compilation=row.evidence?.[key]?.compilations?.at(-1);
  const extraction=compilation?.extraction,compilationResolved=compilation?.value===value&&extraction?.incoming===value&&extraction.resolution?.signature===JSON.stringify([value,extraction.inputs.map(part=>[part.key,part.input])]);
  if(!part&&compilation?.value===value)for(const diagnostic of compilation.diagnostics||[]){if(diagnostic.severity==='ambiguous')ambiguities.push(diagnostic.message);else warnings.push(diagnostic.message);}
  if(!part){
    if(['phone','hours'].includes(key)&&!emptyCell(value))errors.push(...proposalEditProblems(key==='phone'?'contacts':'hours',value,result?.profile));
    const resolved=compilationResolved||result&&resolutionCurrent(result,sourceValue(s,row,{kind:'raw',key:column.key}),column.resolutions?.[row.id])&&extractionCurrent(result,key=>sourceValue(s,row,{kind:'raw',key}));
    if(!resolved){
      for(const problem of fieldProblems(s,row,key)){
        if(errors.includes(problem))continue;
        if(/ambigu|abbreviat|alternativ|discordant/i.test(problem))ambiguities.push(problem);else warnings.push(problem);
      }
      for(const diagnostic of result?.diagnostics||[]){
        if(diagnostic.severity==='error')errors.push(diagnostic.message);
        else if(diagnostic.severity==='ambiguous')ambiguities.push(diagnostic.message);
        else warnings.push(diagnostic.message);
      }
      if(!row.manual.includes(key)&&!Object.hasOwn(column?.manualValues||{},row.id))for(const issue of result?.issues||[])if(/ambigu|abbreviat|alternativ|discordant/i.test(issue))ambiguities.push(issue);else warnings.push(issue);
      warnings.push(...proposalWarnings(key,value));
    }
  }else if(key==='phone'&&!absent){
    let items=[];try{items=JSON.parse(row.values[key]).filter(item=>item.tipo===part);}catch{}
    errors.push(...proposalEditProblems('contacts',JSON.stringify(items)));
  }
  errors=[...new Set(errors)];ambiguities=[...new Set(ambiguities)].filter(message=>!errors.includes(message));warnings=[...new Set(warnings)].filter(message=>!errors.includes(message)&&!ambiguities.includes(message));
  // Keep the historical guard for existing acknowledgements; retire only obsolete local civic warnings.
  const guardWarnings=warnings;
  if(key==='address')warnings=currentCivicWarnings(value,warnings);
  const guard=JSON.stringify([checkSnapshot(s,row,key),part,value,errors,guardWarnings,ambiguities]),acceptanceKey=key+(part?'.'+part:'')+(column?':'+column.key:''),acceptance=row.worksheetWarningChecks?.[acceptanceKey]||row.worksheetWarningChecks?.[key+(part?'.'+part:'')],accepted=!errors.length&&(acceptance?.guard===guard||compilationResolved);
  const kind=errors.length?'error':!accepted&&ambiguities.length?'ambiguous':!accepted&&warnings.length?'warning':absent?'absent':'valid';
  return {key,part,value,absent,kind,errors,warnings,ambiguities,accepted,guard,acceptanceKey,column,result};
}
export function diagnosisMatches(review,metric){return metric==='absent'?review.absent:review.kind===metric;}

/** Diagnose an applied field or a derived column through the same field rules. */
export function columnDiagnosis(s,row,spec){
  if(spec.startsWith('field:'))return fieldDiagnosis(s,row,spec.slice(6));
  const source=spec.slice(4),column=s.expandedColumns?.find(c=>c.key===source),mapped=Object.keys(s.mapping).find(key=>s.mapping[key]===source);
  // Suggested mappings are not confirmed output: original free text has no output schema yet.
  if(!column&&!(s.mapped&&mapped))return null;
  const key=mapped||(column?.path==='contacts'?'phone':column?.path);
  if(!key)return null;
  const value=sourceValue(s,row,{kind:'raw',key:source}),snapshot={...s,mapped:true,mapping:{...s.mapping,[key]:source}},working={...row,values:{...row.values,[key]:value}};
  return fieldDiagnosis(snapshot,working,key);
}
