/** Coverage of processing attempts, not proof that every natural-language fact was understood. */
import {emptyCell,sourceValue} from './model.mjs';
export function extractionCoverage(s,plan){
  const counts={empty:[],produced:[],partial:[],unresolved:[],warnings:[]};
  const entries=plan.ids.map(id=>{
    const row=s.rows.find(r=>r.id===id),input=sourceValue(s,row,{kind:'raw',key:plan.key}),outputs=plan.columns.filter(c=>!emptyCell(c.values[id])),issues=plan.issues?.[id]||[];
    const state=emptyCell(input)?'empty':!outputs.length?'unresolved':issues.length?'partial':'produced';
    counts[state].push(id);if(issues.length)counts.warnings.push(id);
    return {id,state,outputFields:outputs.map(c=>c.path),issues};
  });
  return {total:plan.ids.length,counts,entries};
}
export function coverageText(report){return `${report.counts.produced.length}/${report.total} con risultato senza segnalazioni · ${report.counts.partial.length} parziali · ${report.counts.unresolved.length} senza risultato · ${report.counts.empty.length} input vuoti · ${report.counts.warnings.length} righe con segnalazioni. La copertura misura la trasformazione, non la completezza semantica.`;}
