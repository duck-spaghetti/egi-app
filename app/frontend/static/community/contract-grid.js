import {display,STRUCTURED} from './structured-fields.js';

const common='name|Nome,alternate_name|Altro nome,description|Descrizione';
const end='attributes|Attributi,metadata|Metadati,id|ID HSDS';
const definitions={
 address:'name|Nome,address|Indirizzo visualizzato,street|Indirizzo,civic|Civico,postal_code|CAP,city|Comune,state_province|Provincia,region|Regione,country|Paese,address_2|Interno o seconda riga,attention|Presso,address_type|Tipo indirizzo,location_type|Tipo luogo,latitude|Latitudine,longitude|Longitudine,alternate_name|Altro nome,description|Descrizione,transportation|Trasporti,accessibility|Accessibilità,url|Sito,contacts|Contatti,phones|Telefoni,schedules|Orari,languages|Lingue,organization|Enti collegati,services|Servizi collegati,external_identifier|Codice esterno,external_identifier_type|Tipo codice,organization_id|ID ente,address_1|Riga originale,address_id|ID indirizzo,location_id|ID luogo collegato',
 organization:common+',website|Sito,email|E-mail,phones|Telefoni,contacts|Contatti,legal_status|Forma giuridica,type|Tipo ente,tax_id|Codice fiscale,tax_status|Regime fiscale,parent_organization_id|ID ente superiore,locations|Luoghi,services|Servizi collegati,year_incorporated|Anno di costituzione,additional_websites|Altri siti,logo|Logo,uri|URI,funding|Finanziamenti,programs|Programmi,organization_identifiers|Identificativi',
 service:'name|Nome,organization|Ente,address|Indirizzo visualizzato,prestations|Prestazioni,description|Descrizione,status|Stato,contacts|Contatti,schedules|Orari,conditions|Accesso e destinatari,costs|Costi,alternate_name|Altro nome,phones|Telefoni,url|Sito,email|E-mail,additional_urls|Altri URL,application_process|Procedura di accesso,eligibility_description|Requisiti,required_documents|Documenti,fees_description|Descrizione costi,fees|Tariffe,cost_options|Opzioni di costo,minimum_age|Età minima,maximum_age|Età massima,wait_time|Attesa,capacities|Capienza,interpretation_services|Interpretariato,languages|Lingue,operating_hours|Apertura,events|Eventi,service_areas|Territorio,service_at_locations|Erogazioni in sede,modes|Modalità,activities|Attività,education|Formazione,program|Programma,alert|Avviso,accreditations|Accreditamenti,licenses|Licenze,funding|Finanziamenti,assured_date|Data verifica,assurer_email|E-mail referente verifica,last_modified|Ultima modifica,organization_id|ID ente,program_id|ID programma'
};
export const columns=Object.fromEntries(Object.entries(definitions).map(([k,v])=>[k,(v+','+end).split(',').map(s=>s.split('|'))]));
// Editorial columns for the EGI catalogue. The full projection remains available in each record.
export const egiColumns = {
 address:['name','address','street','civic','postal_code','city'],
 organization:['name','alternate_name','legal_status','tax_id','parent_organization_id','services'],
 service:['name','organization','address','prestations','status','conditions','schedules']
};
export const essential = {
 address:['address','street','civic','postal_code','city'],
 organization:['name'],
 service:['name','organization','address','prestations','status','conditions','schedules']
};
export const locked=k=>['id','location_id','address_id','address_1','attributes','metadata','last_modified','services','locations','service_at_locations'].includes(k);
export function stringValue(key,x){
 if(Array.isArray(x))return [...new Set(x.map(v=>stringValue(key,v)).filter(Boolean))].join('\n');
 if(x&&typeof x==='object')return STRUCTURED.includes(key)?display(key,x):x.label||x.name||x.text||JSON.stringify(x);
 return String(x??'');
}
export function values(g,kind,meta,edits){
 const r=g.rows[0],missing=String(g.key).startsWith('missing:');
 if(kind==='service'){
  const m=meta(r),d=edits?.(r.id)||{};
  return {prestations:r.offers,...r.contract?.service,...d,name:m.name,address:m.address,organization:r.organization,status:m.status??r.status};
 }
 const data={};
 for(const row of g.rows){
  const c=row.contract?.[kind]||{};
  const p=row.places.find(x=>(x.key||row.id+' '+x.address)===g.key);
  const fields=kind==='address'?{...(row.places.length===1?c:{}),address:missing?'':p?.address,name:p?.name||c.name,latitude:c.latitude??p?.latitude,longitude:c.longitude??p?.longitude,organization:row.organization}:
    {...(c.name===row.organization?c:{}),name:missing?'':row.organization,locations:row.places.map(x=>x.address)};
  for(const [k,v] of Object.entries({...fields,services:row.name})){
   const str=stringValue(k,v);
   if(str)(data[k]??=new Set()).add(str);
  }
 }
 return Object.fromEntries(Object.entries(data).map(([k,v])=>[k,[...v].join('\n')]));
}
const map={nome:'name',ente:'name',luogo:'name',indirizzo:'address',descrizione:'description',prestazioni:'prestations',orari:'schedules',accesso:'conditions',destinatari:'conditions',costi:'costs',contatti:'contacts',stato:'status',operational_status:'status',organization:'name'};
export function changes(group,read,pending,publicCopy){
 const cells={};
 function add(k,p,v,old,action){
  const d=p.sample?read(p.key):p.decision;
  const state=pending(p)?'Da valutare':({accepted:'Accolta',amended:'Modificata',rejected:'Rifiutata'}[d?.action]||'Valutata');
  const affected=k==='address'&&p.service_id&&!p.sample?group.rows.find(row=>row.id===p.service_id)?.name:null;
  (cells[k]??=[]).push({state,ref:p.ref||'',action,old:stringValue(k,old),next:stringValue(k,v),reason:p.reason||p.title,
   ...(affected?{scope:'Nuovo indirizzo da geocodificare · solo '+affected}:{})});
 }
 for(const p of group.proposals){
  if(p.result||p.mode==='dedup'){
   add('identity',p,p.after||p.result?.notes||p.reason,p.before,p.action);continue;
  }
  if(p.sample){
   const decision=read(p.key);
   const value=decision?.action==='amended'?decision.value:p.after;
   add(map[p.field]||p.field,p,p.removal?'Rimuovere la voce':value||p.reason,p.before,p.removal?'Rimozione':p.action);
   if(p.field==='indirizzo'&&value&&p.before){
    const number=s=>String(s).match(/,\s*(\d+(?:\s*[-/]?\s*[a-z]|-\d+)?)(?=,|$)/i)?.[1];
    const a=number(p.before),b=number(value);
    if(a&&b&&a!==b)add('civic',p,b,a,'Civico nella proposta');
    const cap=s=>String(s).match(/\b\d{5}\b/)?.[0];
    if(cap(value)&&cap(value)!==cap(p.before))add('postal_code',p,cap(value),cap(p.before),'CAP nella proposta');
   }
  }else if(!p.options?.length)add(map[p.target]||p.target,p,p.title,null,'Verifica');
  else for(const option of p.options)for(const [field,next] of Object.entries(publicCopy?publicCopy(option.changes||{[p.target]:option.value}).copy:option.changes||{[p.target]:option.value})){
   if(field==='organization'&&p.kind!=='organization')continue;
   add(map[field]||field,p,next,p.dependencies?.[field],'Proposta');
  }
 }
 return cells;
}
