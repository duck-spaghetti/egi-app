/** Shared row predicates evaluated against their owning source or contract view. */
import {fields,contributionFields,sourceHeaders,sourceValue,emptyCell,civicStatus,datasetProblems} from './model.mjs';
import {fieldDiagnosis,diagnosisMatches} from './field-diagnostics.mjs';

/** Use the same column identities for rendering and cross-view colour filters. */
export function worksheetBaseColumns(s){
 if(!s.mapped||s.step===10)return sourceHeaders(s).map(key=>({spec:'raw:'+key,label:key,key:s.headers.includes(key)?key:'Derivata · '+key}));
 const labels=s.contractDraft?contributionFields:fields;
 const pending=s.pendingOperation,added=new Set([...(s.extraFields||[]),...(pending?.requestedFields||[]),...(pending?.changes||[]).map(c=>c.field)]);
 const cols=Object.keys(labels).filter(k=>s.mapping[k]||s.rows.some(r=>r.values[k])||added.has(k)).map(key=>({spec:'field:'+key,label:labels[key],key:s.mapping[key]||s.rows.find(r=>r.evidence[key]?.key)?.evidence[key].key||'estratto dalla fonte'}));
 const originals=sourceHeaders(s).filter(key=>!Object.values(s.mapping).includes(key)||s.sheetUI?.source==='raw:'+key),order=sourceHeaders(s);
 return [...cols,...originals.map(key=>({spec:'raw:'+key,label:key,key:(s.headers.includes(key)?'Originale':'Derivata')+' · '+key}))].sort((a,b)=>{const index=col=>{const key=col.spec.startsWith('raw:')?col.spec.slice(4):s.mapping[col.spec.slice(6)],at=order.indexOf(key);return at<0?Infinity:at;};return index(a)-index(b);});
}
export function hiddenWorksheetSpecs(ui={}){return new Set([...(ui.deletedColumns||[]),...(ui.hiddenColumns||[]),...(ui.columnGroups||[]).filter(g=>g.collapsed).flatMap(g=>g.specs)]);}
export function visibleWorksheetSpecs(s){const hidden=hiddenWorksheetSpecs(s.sheetUI);return worksheetBaseColumns(s).map(c=>c.spec).filter(spec=>!hidden.has(spec));}
export function hasWorksheetFilters(ui={}){return !!(ui.qualityFilters?.length||ui.contractFacet||ui.problemFilter||Object.values(ui.columnFilters||{}).some(f=>f&&(f.mode!=='all'||f.query||f.values)));}
export function clearWorksheetFilters(ui){delete ui.contractFacet;ui.qualityFilters=[];ui.columnFilters={};ui.problemFilter='';}
/** Partition contract counts and click filters identically; problems take precedence over emptiness. */
export function contractCellBucket(value,color){return ['yellow','red'].includes(color)?'problems':emptyCell(value)?'empty':'conforming';}
/** A foreign-view predicate reads its own values, never similarly named cells in this view. */
export function matchesWorksheetFilters({state:s,ui=s.sheetUI||{},specs,quality},row,{except,candidate}={}){
 if(ui.qualityFilters?.length&&!ui.qualityFilters.some(color=>specs.some(spec=>quality.column(row,spec).color===color)))return false;
 if(ui.contractFacet&&!diagnosisMatches(fieldDiagnosis(s,row,ui.contractFacet.key,ui.contractFacet.part),ui.contractFacet.metric))return false;
 if(ui.problemFilter&&!datasetProblems(s).some(p=>p.id===row.id&&p.code===ui.problemFilter))return false;
 return Object.entries({...ui.columnFilters,...candidate}).every(([spec,f])=>{
  if(spec===except)return true;const at=spec.indexOf(':'),value=sourceValue(s,row,{kind:spec.slice(0,at),key:spec.slice(at+1)});
  if(f.values&&!f.values.includes(value))return false;
  if(f.query&&!value.toLocaleLowerCase('it').includes(f.query.toLocaleLowerCase('it')))return false;
  if(['contract-empty','contract-conforming'].includes(f.mode))return contractCellBucket(value,quality.column(row,spec).color)===f.mode.slice(9);
  if(f.mode==='problems')return ['yellow','red'].includes(quality.column(row,spec).color);
  if(f.mode?.startsWith('quality:'))return quality.column(row,spec).color===f.mode.slice(8);
  if(f.mode==='exact')return value===f.query;
  if(f.mode==='empty')return emptyCell(value);
  if(f.mode==='filled')return !emptyCell(value);
  if(f.mode==='contains')return value.toLocaleLowerCase('it').includes((f.query||'').toLocaleLowerCase('it'));
  if(f.mode==='no-civic')return !emptyCell(value)&&civicStatus(value)==='missing';
  if(f.mode==='uncertain-civic')return civicStatus(value)==='uncertain';
  if(f.mode?.startsWith('eq:'))return value===decodeURIComponent(f.mode.slice(3));
  return true;
 });
}
