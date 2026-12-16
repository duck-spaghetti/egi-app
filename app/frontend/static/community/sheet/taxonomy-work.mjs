/** Explicit local taxonomy decisions over the contract, with guarded and portable source mappings. */
import {taxonomyCatalog as catalog} from './taxonomy-catalog.mjs';
import {contractWorksheet} from './contract-worksheet.mjs';
import {contributionFields,sourceValue} from './model.mjs';
const termIndex=new Map(catalog.terms.map(term=>[term.key,term]));
export const taxonomyAxes={need:'Bisogno principale',offer:'Prestazioni',level:'Livelli',audience:'Destinatari',access:'Accesso'};
export const taxonomyTerms=catalog.terms;
const unique=items=>[...new Set(items)];
const exact=value=>String(value??'').normalize('NFC').trim();
/** Keep source identity separate from preparation titles and filenames. */
export const taxonomySource=s=>JSON.stringify([exact(s.source?.name),exact(s.source?.url)]);
export function taxonomyWork(s){return s.taxonomyWork??={version:1,vocabulary:catalog.version,rules:[],manual:{},assignments:{},ui:{}};}
export function taxonomyColumns(s){return [...s.headers.map(key=>({key:'raw:'+key,label:'Fonte · '+key})),...Object.entries(contributionFields).map(([key,label])=>({key:'field:'+key,label:'Contratto · '+label}))];}
/** Expand native labels without treating descriptions, translations or IDs as offers. */
export function taxonomyTokens(value){
 let parsed;try{parsed=JSON.parse(value);}catch{parsed=value;}
 const values=Array.isArray(parsed)?parsed:[parsed],tokens=[];
 for(const item of values){const label=typeof item==='string'?item:typeof item==='object'&&item?(item.nome||item.name?.it||item.name||item.label):'';
  if(typeof label!=='string'||!label.trim())continue;
  const id=typeof item==='object'&&item?.id!==undefined?String(item.id):null;
  for(const name of (typeof parsed==='string'?label.split(/[\n;]+/):[label]))if(name.trim())tokens.push({key:JSON.stringify([id,exact(name)]),label:exact(name)});
 }
 return [...new Map(tokens.map(token=>[token.key,token])).values()];
}
function valuesAt(s,row,column,draft){const split=column.indexOf(':'),kind=column.slice(0,split),key=column.slice(split+1);return kind==='field'?draft.get(row.id)?.values[key]||'':sourceValue(s,row,{kind:'raw',key});}
export function taxonomyGroups(s,column){const draft=new Map(contractWorksheet(s).rows.map(row=>[row.id,row])),groups=new Map();for(const row of s.rows.filter(row=>!row.mergedInto))for(const token of taxonomyTokens(valuesAt(s,row,column,draft))){if(!groups.has(token.key))groups.set(token.key,{...token,ids:[]});groups.get(token.key).ids.push(row.id);}return [...groups.values()].sort((a,b)=>b.ids.length-a.ids.length||a.label.localeCompare(b.label,'it'));}
/** Old mappings seed an editable candidate; they are never activated on visit or by a matching name alone. */
export function suggestedTaxonomyMapping(column,label){const mapping=catalog.suggestedMappings,terms=[];
 if(column==='raw:tipologia_fonte'){if(mapping.type_need[label])terms.push('need:'+mapping.type_need[label]);if(mapping.type_offer[label])terms.push('offer:'+mapping.type_offer[label]);}
 if(column==='raw:prestazioni_fonte'&&mapping.prestazioni[label])terms.push('offer:'+mapping.prestazioni[label]);
 return completeTerms(terms);
}
function completeTerms(terms){return unique(terms.flatMap(key=>termIndex.get(key)?.parent?[key,termIndex.get(key).parent]:[key])).sort();}
function checkTerms(terms){if(!Array.isArray(terms)||terms.some(key=>!termIndex.has(key)))throw Error('Termini non presenti nel vocabolario corrente.');return unique(terms).sort();}
/** Guard decisions against changed contract content, source evidence and citation. */
function guard(s,row,draft){return JSON.stringify([catalog.version,taxonomySource(s),row.raw,row.sourceEdits||{},draft.get(row.id)?.values||{}]);}
function matches(s,row,rule,draft){return taxonomyTokens(valuesAt(s,row,rule.column,draft)).some(token=>token.key===rule.valueKey)&&(!rule.extra||taxonomyTokens(valuesAt(s,row,rule.extra.column,draft)).some(token=>token.key===rule.extra.valueKey));}
function problems(terms){const needs=terms.filter(key=>termIndex.get(key).axis==='need');return needs.length>1?['Più bisogni principali: scegli il contesto corretto o una regola più specifica.']:terms.length&&!needs.length?['Scegli un bisogno principale per completare la classificazione.']:[];}
/** Compile all confirmed rules together, preserving a human override instead of replacing it. */
export function taxonomyPlan(s,{ids=s.rows.filter(row=>!row.mergedInto).map(row=>row.id),manualTerms,mode='add'}={}){
 const work=taxonomyWork(s),draft=new Map(contractWorksheet(s).rows.map(row=>[row.id,row])),rows=new Map(s.rows.map(row=>[row.id,row])),items=[];
 if(manualTerms!==undefined)manualTerms=completeTerms(checkTerms(manualTerms));
 for(const id of unique(ids)){const row=rows.get(id);if(!row||row.mergedInto)continue;const currentGuard=guard(s,row,draft),manual=work.manual[id],hits=work.rules.filter(rule=>rule.enabled!==false&&rule.source===taxonomySource(s)&&rule.vocabulary===catalog.version&&matches(s,row,rule,draft));let terms,basis=[],issues=[];
  if(manualTerms!==undefined){const before=mode==='replace'?[]:(manual?.terms||work.assignments[id]?.terms||[]);terms=completeTerms(unique([...before,...manualTerms]));basis=[{kind:'manual',label:'Assegnazione manuale'}];}
  else if(manual){terms=manual.terms;basis=[{kind:'manual',label:'Assegnazione manuale'}];if(manual.guard!==currentGuard)issues.push('Dati cambiati dopo la scelta manuale: verifica e riconferma.');}
  else{terms=completeTerms(hits.filter(rule=>!rule.ignore).flatMap(rule=>rule.terms));basis=hits.map(rule=>({kind:'mapping',id:rule.id,label:rule.label,column:rule.column}));}
  issues.push(...problems(terms));if(!terms.length)issues.push(hits.length&&hits.every(rule=>rule.ignore)?'Valori esclusi dal mapping: nessuna classificazione assegnata.':'Nessuna assegnazione: definisci un mapping o scegli manualmente.');
  const previous=work.assignments[id],same=previous&&previous.guard===currentGuard&&JSON.stringify(previous.terms)===JSON.stringify(terms)&&JSON.stringify(previous.basis)===JSON.stringify(basis);
  items.push({id,name:draft.get(id)?.values.name||row.raw[0]||'Riga '+id,terms,basis,issues,guard:currentGuard,state:issues.length?'review':same?'confirmed':'proposal',manual:manualTerms!==undefined});
 }
 return {version:catalog.version,items,manual:manualTerms!==undefined,mode};
}
/** Apply only valid current proposals; unresolved cases and existing decisions remain retained. */
export function applyTaxonomyPlan(s,plan){
 const current=taxonomyPlan(s,{ids:plan.items.map(item=>item.id)}),guards=new Map(current.items.map(item=>[item.id,item.guard]));
 if(plan.version!==catalog.version||plan.items.some(item=>guards.get(item.id)!==item.guard))throw Error('Dati cambiati: rigenera l’anteprima.');
 if(!plan.manual&&JSON.stringify(plan.items)!==JSON.stringify(current.items))throw Error('Regole cambiate: rigenera l’anteprima.');
 const work=taxonomyWork(s),applied=[],pending=[];
 for(const item of plan.items){if(item.issues.length){pending.push(item.id);continue;}if(plan.manual)work.manual[item.id]={terms:item.terms,guard:item.guard};work.assignments[item.id]={terms:item.terms,basis:item.basis,guard:item.guard,at:new Date().toISOString()};applied.push(item.id);}
 return {applied,pending};
}
/** Confirm an exact scoped mapping, optionally narrowed by a second exact value. */
export function saveTaxonomyRule(s,input){
 const columns=taxonomyColumns(s).map(c=>c.key);if(!columns.includes(input.column)||!input.valueKey)throw Error('Scegli una colonna e un valore della fonte.');
 const terms=completeTerms(checkTerms(input.terms||[]));if(!terms.length&&!input.ignore)throw Error('Scegli almeno un termine o escludi esplicitamente il valore.');
 if(problems(terms).length)throw Error(problems(terms)[0]);
 if(input.extra&&(!columns.includes(input.extra.column)||!input.extra.valueKey))throw Error('Completa la condizione aggiuntiva.');
 const work=taxonomyWork(s),id=input.id||'rule-'+crypto.randomUUID(),rule={id,source:taxonomySource(s),vocabulary:catalog.version,column:input.column,valueKey:input.valueKey,label:input.label,terms,ignore:!!input.ignore,enabled:input.enabled!==false,...(input.extra?{extra:input.extra}:{})};
 const at=work.rules.findIndex(rule=>rule.id===id);if(at>=0)work.rules[at]=rule;else work.rules.push(rule);return rule;
}
export function exportTaxonomyMappings(s){return {format:'egi-community-taxonomy-mapping/1',source:taxonomySource(s),vocabulary:catalog.version,rules:structuredClone(taxonomyWork(s).rules)};}
/** Import portable rules transactionally, checking vocabulary and source identity. */
export function importTaxonomyMappings(s,text){const profile=JSON.parse(text);if(profile.format!=='egi-community-taxonomy-mapping/1'||profile.source!==taxonomySource(s)||profile.vocabulary!==catalog.version||!Array.isArray(profile.rules)||profile.rules.length>500)throw Error('Mapping di un’altra fonte o versione: adattalo prima di importarlo.');const draft=structuredClone(s);for(const rule of profile.rules)saveTaxonomyRule(draft,rule);s.taxonomyWork=draft.taxonomyWork;return profile.rules.length;}
