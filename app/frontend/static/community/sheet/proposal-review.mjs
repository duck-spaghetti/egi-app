/** Field-aware proposal warnings, suggested targets and explicit resolution guards. */
import {contributionFields,civicStatus,emptyCell,suggestMapping,recognizeColumn} from './model.mjs';
import {extractField} from './extraction-engine.mjs';

export const previewStateLabels={parsed:'Senza segnalazioni',partial:'Da completare',ambiguous:'Ambigui',unparsed:'Non interpretati',error:'Errori',not_found:'Non trovato',empty:'Vuoto',resolved:'Risolti da te',pending:'Da elaborare',unknown:'Fonte da chiarire'};

/** Copying literal text does not establish that the address contains a civic. */
export function proposalWarnings(field,value){
  if(field!=='address'||emptyCell(value))return [];
  const civic=civicStatus(value);
  if(civic==='missing')return [/\b(?:s\.?\s*n\.?\s*c\.?|senza (?:numero|civico))\b/i.test(value)?'Civico dichiarato assente (SNC): conferma che il dato sia completo.':'Numero civico assente: verifica la fonte.'];
  return civic==='uncertain'?['Numero civico non riconosciuto con certezza: verifica l’indirizzo.']:[];
}

/** Suggest an existing association, then header semantics and supported content recognition. */
export function suggestExtractionTarget(s,key,ids){
  const mapped=s.mapped&&Object.entries(s.mapping).find(([,column])=>column===key)?.[0];
  if(mapped&&Object.hasOwn(contributionFields,mapped))return {field:mapped==='phone'?'contacts':mapped,reason:'Associazione esistente'};
  const name=key.toLocaleLowerCase('it');
  if(/orari|opening|schedule|fasce/.test(name))return {field:'hours',reason:'Nome della colonna'};
  if(/contatt|recapit|telefon|e.?mail|website|sito/.test(name))return {field:'contacts',reason:'Nome della colonna'};
  if(/indirizz|address/.test(name))return {field:'address',reason:'Nome della colonna'};
  if(/corsi|course|attivit/.test(name))return {field:'declared_offers',reason:'Nome della colonna · verifica le prestazioni'};
  const suggested=Object.entries(suggestMapping([key])).find(([,column])=>column===key)?.[0];
  if(suggested&&Object.hasOwn(contributionFields,suggested))return {field:suggested==='phone'?'contacts':suggested,reason:'Nome della colonna'};
  const sample=s.rows.filter(row=>ids.includes(row.id)).slice(0,40).map(row=>{const index=s.headers.indexOf(key);return index>=0?row.sourceEdits?.[key]??row.raw[index]:s.expandedColumns?.find(c=>c.key===key)?.values[row.id]||'';});
  const recognized=recognizeColumn(sample);
  if(['contacts','hours'].includes(recognized.kind))return {field:recognized.kind,reason:'Contenuto riconosciuto'};
  return {field:'description',reason:'Testo libero · scegli il campo corretto'};
}

/** A resolution acknowledges one exact proposal and its exact original evidence. */
export function resolutionSignature(result,value){return JSON.stringify([value,(result.parts||[]).map(part=>[part.key,part.input])]);}
export function resolutionCurrent(result,value,resolution){return resolution?.signature===resolutionSignature(result,value);}

/** Reject malformed structured edits before accepting a manual resolution. */
export function proposalEditProblems(field,value,profile){
  if(!['contacts','hours'].includes(field))return [];
  let items;try{items=JSON.parse(value);}catch{return ['Il risultato non è leggibile: correggi i valori.'];}
  if(!Array.isArray(items))return ['Il risultato deve contenere un elenco di valori.'];
  return extractField(value,field,profile).issues;
}
