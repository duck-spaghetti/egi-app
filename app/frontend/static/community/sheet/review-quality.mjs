import {fieldDiagnosis,columnDiagnosis} from './field-diagnostics.mjs';
import {resolutionCurrent} from './proposal-review.mjs';
import {extractionCurrent} from './extraction-engine.mjs';
/** Shared technical colours and presentation labels; human acceptance remains independent. */
import {fields,sourceHeaders,sourceValue,emptyCell,currentCivicWarnings,recognizeColumn,normalizeCell,normalizationRecipe} from './model.mjs';
import {fieldProblems,fieldCheck,fieldSourceState} from './preparation.mjs';

export const qualityLabels={green:'Conforme',blue:'Assenza accettata',yellow:'Da completare',red:'Errore',neutral:'Non applicabile',plain:'Non verificato'};
export const columnLabel=(s,spec,fallback)=>s.sheetUI?.columnLabels?.[spec]||fallback;
const result=(color,reason,reviewed=false,gap=false)=>({color,reason,reviewed,gap});

/** Cache source recognition and exact cell results only for the current state/render. */
export function createQualityReader(s){
  const cache=new Map(),profiles=new Map();
  function field(row,key){
    const id=JSON.stringify([row.id,'field',key]);if(cache.has(id))return cache.get(id);
    const value=row.values[key],problems=fieldProblems(s,row,key),check=fieldCheck(s,row,key);
    let quality;
    if(check.current&&check.saved.outcome==='unacquired')quality=result('yellow','Fonte da acquisire o chiarire: '+check.saved.note,false);
    else if(problems.length)quality=result(emptyCell(value)?'yellow':'red',problems.join(' · '),check.current);
    else if(check.current&&check.saved.outcome==='not_applicable')quality=result('neutral','Non applicabile: '+check.saved.note,true);
    else if(emptyCell(value)&&fieldSourceState(s,row,key).state==='unknown')quality=result('plain',fieldSourceState(s,row,key).reason);
    else if(emptyCell(value))quality=check.current&&check.saved.outcome==='absent'?result('blue','Assenza nella fonte accettata; nessun valore elaborato',true,true):result('plain','Valore non trovato nei dati disponibili');
    else quality=result('green','Valore conforme ai controlli disponibili',check.current);
    const diagnosis=fieldDiagnosis(s,row,key);if(diagnosis.kind==='error')quality=result('red',diagnosis.errors.join(' · '),check.current);else if(['ambiguous','warning'].includes(diagnosis.kind))quality=result('yellow',[...diagnosis.ambiguities,...diagnosis.warnings].join(' · '),check.current);else if(diagnosis.accepted&&!emptyCell(value))quality=result('green','Revisionato da te · segnalazioni conservate',true);
    cache.set(id,quality);return quality;
  }
  function column(row,spec){
    if(spec.startsWith('field:'))return field(row,spec.slice(6));
    const key=spec.slice(4),id=JSON.stringify([row.id,'raw',key]);if(cache.has(id))return cache.get(id);
    const value=sourceValue(s,row,{kind:'raw',key}),derived=s.expandedColumns?.find(c=>c.key===key);
    const mapped=Object.keys(fields).find(field=>s.mapping[field]===key);
    let quality;
    if(mapped&&s.mapped&&value===(row.values[mapped]||''))quality=field(row,mapped);
    else if(!derived)quality=result('plain','Originale conservato · nessun problema rilevato; campo non associato');
    else if(emptyCell(value))quality=result('plain','Valore assente; nessun problema rilevato');
    else if(derived?.resolutions?.[row.id]&&derived.engineResults?.[row.id]&&resolutionCurrent(derived.engineResults[row.id],value,derived.resolutions[row.id])&&extractionCurrent(derived.engineResults[row.id],key=>sourceValue(s,row,{kind:'raw',key})))quality=result('green','Segnalazioni risolte da te; evidenze originali conservate',true);
    else if(derived?.issues?.[row.id]?.length&&!Object.hasOwn(derived.manualValues||{},row.id))quality=result(derived.engineResults?.[row.id]?.diagnostics?.some(d=>d.severity==='error')?'red':'yellow',derived.issues[row.id].join(' · '));
    else{
      if(!profiles.has(key))profiles.set(key,recognizeColumn(s.rows.filter(r=>!r.mergedInto).map(r=>sourceValue(s,r,{kind:'raw',key}))));
      const profile=profiles.get(key),kind=derived?.recipe?.kind||profile.kind;
      if(['contacts','hours'].includes(kind)){
        const normalized=normalizeCell(value,derived?.recipe||normalizationRecipe(kind));
        let parsed;try{parsed=JSON.parse(value);}catch{}
        const output=normalized.outputs[kind];
        quality=normalized.issues.length?result('red',normalized.issues.join(' · ')):Array.isArray(parsed)&&parsed.length&&JSON.stringify(parsed)===output?result('green','Formato strutturato conforme'):result('plain','Informazione riconosciuta: da associare o preparare');
      }else quality=result('plain','Originale conservato · associa un campo per verificarne il formato');
    }
    const review=columnDiagnosis(s,row,spec);if(review?.kind==='error')quality=result('red',review.errors.join(' · '));else if(['ambiguous','warning'].includes(review?.kind))quality=result('yellow',[...review.ambiguities,...review.warnings].join(' · '));else if(review?.accepted)quality=result(emptyCell(value)?'blue':'green','Revisionato da te · segnalazioni conservate',true);else if(review?.kind==='valid'&&derived?.path==='address'&&quality.color==='yellow'&&!currentCivicWarnings(value,[quality.reason]).length)quality=result('green','Valore conforme ai controlli disponibili',quality.reviewed);
    cache.set(id,quality);return quality;
  }
  function summary(row,scope='all'){
    if(scope!=='all')return column(row,scope);
    const items=Object.keys(fields).map(key=>field(row,key));
    const color=items.some(q=>q.color==='red')?'red':items.some(q=>q.color==='yellow')?'yellow':items.some(q=>q.color==='blue')?'blue':items.some(q=>q.color==='plain')?'plain':items.every(q=>q.color==='neutral')?'neutral':'green';
    return {...result(color,`${items.filter(q=>['green','blue','neutral'].includes(q.color)).length}/${items.length} campi risolti · ${items.filter(q=>q.gap).length} assenze accettate`,items.every(q=>q.reviewed)),gaps:items.filter(q=>q.gap).length};
  }
  return {field,column,summary};
}

/** Offer contract fields plus all original/derived columns using stable identities. */
export function reviewColumns(s){
  return [...Object.entries(fields).map(([key,label])=>({spec:'field:'+key,label:columnLabel(s,'field:'+key,label)})),...sourceHeaders(s).map(key=>({spec:'raw:'+key,label:columnLabel(s,'raw:'+key,key)+' · colonna'}))];
}

/** Sort a display copy only; row identities, raw source order and null values stay stable. */
export function sortSheetRows(s,rows,sort){
  if(!sort)return rows;
  const split=sort.spec.indexOf(':'),kind=sort.spec.slice(0,split),key=sort.spec.slice(split+1);
  return [...rows].sort((a,b)=>{
    const av=sourceValue(s,a,{kind,key})??'',bv=sourceValue(s,b,{kind,key})??'';
    const compared=String(av).localeCompare(String(bv),'it',{numeric:true,sensitivity:'base'});
    return compared?(sort.direction==='desc'?-compared:compared):a.id-b.id;
  });
}
