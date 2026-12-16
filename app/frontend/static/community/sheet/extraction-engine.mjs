import {checkedReference,prestationNames} from './item-reference.mjs';
/** Pure bounded extraction: exact evidence, versioned cases and explicit abstentions. */
import {extractContacts} from './common-contact-text.mjs';
import {extractHours,validateIntervals,aliases,plain,dayPattern} from './common-hours.mjs';
import {ENGINE_VERSION,MAX_FRAGMENT,validateProfile,validateContact,caseCatalogue,engineStateLabels} from './extraction-cases.mjs';
export {ENGINE_VERSION,caseCatalogue,engineStateLabels,validateProfile};
export const availabilityScopeLabels={office:'Segreteria',registration:'Iscrizioni',contact_availability:'Disponibilità del recapito',unspecified:'Da chiarire'};
const pointer=k=>String(k).replaceAll('~','~0').replaceAll('/','~1');
const cp=(s,n)=>[...s.slice(0,n)].length;
const defaults={phoneKeys:['numeri_telefono','telefono','phone','tel'],emailKeys:['email','email_2','mail'],websiteKeys:['sito','website','url'],startKeys:['inizio','from','opens','start'],endKeys:['fine','to','closes','end'],dayKeys:['day','weekday','giorno']};
const read=(obj,keys)=>{const k=keys.find(k=>Object.hasOwn(obj,k));return k===undefined?undefined:obj[k];};

/** Derive one exclusive technical state; confirmed human acceptance is a separate concern. */
export function processingState(result){
 if(result.diagnostics.some(d=>d.severity==='error'))return 'error';
 if(result.diagnostics.some(d=>d.severity==='ambiguous'))return 'ambiguous';
 if(result.issues.length)return result.values.length?'partial':'unparsed';
 return result.values.length?'parsed':'not_found';
}

/** Read the source dependencies captured by either the worksheet or normalization adapter. */
export function extractionInputs(result){return result?.parts|| (result?.key?[result]:[]);}

/** A saved extraction is current only while its actual selected inputs remain identical. */
export function extractionCurrent(result,readSource){return extractionInputs(result).every(p=>readSource(p.key)===p.input);}

/** Extract one requested field from text/JSON without modifying inputs or resolving unknown context. */
export function extractField(text,kind='contacts',options={}){
 const profile=validateProfile(options),values=[],evidence=[],issues=[],notes=[],unresolved=[],availability=[],claims=[],candidates=[];
 let work=0;
 const addIssue=message=>issues.push(message);
 const evidenceFor=(raw,input,start,end,path,value,extra={})=>({...extra,caseRevision:caseCatalogue.find(c=>c.id===extra.caseId)?.revision||1,raw,start:cp(input,start),end:cp(input,end),coordinate:'unicode-code-points',path,value});
 function contact(tipo,raw,path,label,reference){
  const checkedRef=checkedReference(reference);issues.push(...checkedRef.issues);if(checkedRef.issues.length)return;
  if(raw===null||raw===undefined||raw==='')return;
  if(['phone','whatsapp'].includes(tipo)&&typeof raw==='string'&&raw.includes('/')){
   const first=values.length,firstEvidence=evidence.length;visit(raw,path);
   for(let i=first;i<values.length;i++)values[i]={...values[i],...(tipo==='whatsapp'?{tipo}:{}),...(label?{label}:{}),...(checkedRef.value?{reference:checkedRef.value}:{})};
   for(let i=firstEvidence;i<evidence.length;i++)evidence[i].value={...evidence[i].value,...(tipo==='whatsapp'?{tipo}:{}),...(label?{label}:{}),...(checkedRef.value?{reference:checkedRef.value}:{})};
   return;
  }
  const checked=validateContact(tipo,raw);issues.push(...checked.issues);
  if(checked.value){const value={tipo,value:checked.value,...(label?{label}:{}),...(checkedRef.value?{reference:checkedRef.value}:{})};values.push(value);evidence.push(evidenceFor(raw,raw,0,raw.length,path,value,{caseId:'contact.literal'}));}
  else candidates.push({tipo,raw,path,status:'invalid'});
 }
 function visit(value,path='',depth=0){
  if(++work>5000||depth>12){addIssue('Limite elaborazione struttura');return;}
  if(value===null||value===undefined||value==='')return;
  if(typeof value==='string'){
   if(value.length>MAX_FRAGMENT){addIssue('Limite elaborazione frammento: '+MAX_FRAGMENT+' caratteri');unresolved.push({text:value,path});return;}
   if(kind==='contacts'){
    if(profile.kind==='contacts'&&/^\d{3,5}$/.test(value.trim())){contact('phone',value.trim(),path);return;}
    const r=extractContacts(value,profile),locate=n=>({...n,...(Number.isInteger(n.start)?{start:cp(value,n.start),end:cp(value,n.end)}:{}),path});values.push(...r.contacts);issues.push(...r.issues);notes.push(...r.notes.map(locate));unresolved.push(...r.unresolved.map(locate));availability.push(...r.availability.map(locate));
    if(!r.contacts.length&&!r.issues.length&&/\d/.test(value)&&![...plain(value).matchAll(dayPattern)].length&&!/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(value.trim())){issues.push('Contatto da verificare: '+value);unresolved.push({text:value,path});}
    evidence.push(...r.evidence.map(e=>evidenceFor(e.raw,value,e.start,e.end,path,{tipo:e.tipo,value:e.value,...(e.label?{label:e.label}:{})},{caseId:e.tipo==='phone'?'phone.format':'contact.literal',...(e.label?{label:e.label}:{})})));
    candidates.push(...r.unresolved.map(u=>({raw:u.text,path,status:'unresolved'})));
   }else if(kind==='hours'){
    const r=extractHours(value,profile);values.push(...r.intervals);issues.push(...r.issues);notes.push(...(r.notes||[]).map(n=>({...n,path})));claims.push(...r.claims.map(c=>({...c,path})));evidence.push(...r.evidence.map(e=>evidenceFor(e.raw,value,e.start,e.end,path,{day:e.day,from:e.from,to:e.to,...(e.end_next_day?{end_next_day:true}:{}),...(e.association?{association:e.association}:{})},{caseId:'hours.clause',context:e.context})));
   }else {values.push(value);evidence.push(evidenceFor(value,value,0,value.length,path,value,{caseId:'field.literal'}));}
   return;
  }
  if(Array.isArray(value)){for(let i=0;i<value.length;i++)visit(value[i],path+'/'+i,depth+1);return;}
  if(typeof value!=='object'){addIssue('Valore non testuale: '+JSON.stringify(value));return;}
  if(kind==='contacts'){
   const contactKeys=[...(profile.phoneKeys||defaults.phoneKeys),...(profile.emailKeys||defaults.emailKeys),...(profile.websiteKeys||defaults.websiteKeys)],scheduleKeys=[...(profile.dayKeys||defaults.dayKeys),...(profile.startKeys||defaults.startKeys),...(profile.endKeys||defaults.endKeys)];
   if(!Object.keys(value).some(k=>contactKeys.includes(k))&&(Object.keys(value).some(k=>Object.hasOwn(aliases,plain(k)))||read(value,profile.dayKeys||defaults.dayKeys)!==undefined)){notes.push({text:JSON.stringify(value),path,classification:'unrelated_schedule'});return;}
   if(typeof value.tipo==='string'&&Object.hasOwn(value,'value')){contact(value.tipo,value.value,path+'/value',value.label,value.reference);return;}
   for(const [key,raw] of Object.entries(value)){
    const tipo=(profile.phoneKeys||defaults.phoneKeys).includes(key)?'phone':(profile.emailKeys||defaults.emailKeys).includes(key)?'email':(profile.websiteKeys||defaults.websiteKeys).includes(key)?'website':null;
    if(!tipo){if(scheduleKeys.includes(key)||Object.hasOwn(aliases,plain(key))){notes.push({text:JSON.stringify(raw),path:path+'/'+pointer(key),classification:'unrelated_schedule'});continue;}if(raw!==null&&raw!=='')addIssue('Campo contatto non riconosciuto: '+key);continue;}
    const items=Array.isArray(raw)?raw:[raw];items.forEach((v,i)=>{
     const p=path+'/'+pointer(key)+(Array.isArray(raw)?'/'+i:'');
     if(typeof v==='string'&&tipo==='phone'&&/\//.test(v))visit(v,p,depth+1);else contact(tipo,v,p);
    });
   }
  }else if(kind==='hours'){
   if(Object.hasOwn(value,'times_raw')){
    const times=Array.isArray(value.times_raw)?value.times_raw:[value.times_raw];
    const label=typeof value.level_raw==='string'?value.level_raw.trim():'';
    for(let i=0;i<times.length;i++){
     const raw=times[i],p=path+'/times_raw/'+i;
     if(typeof raw!=='string'){addIssue('Orario non testuale: '+JSON.stringify(raw));continue;}
     const result=extractHours(raw,{...profile,pageList:true});
     for(const interval of result.intervals)values.push({...interval,...(label?{label,reference:{kind:'prestations',prestations:prestationNames(label)}}:{}),...(value.note_raw?{association:{...interval.association,note:String(value.note_raw)}}:{})});
     issues.push(...result.issues);claims.push(...result.claims.map(c=>({...c,path:p})));
     evidence.push(...result.evidence.map(e=>evidenceFor(e.raw,raw,e.start,e.end,p,{day:e.day,from:e.from,to:e.to,...(label?{label,reference:{kind:'prestations',prestations:prestationNames(label)}}:{})},{caseId:'hours.clause',context:e.context})));
    }
    if(value.note_raw)notes.push({text:String(value.note_raw),path:path+'/note_raw',classification:'source_note'});
    for(const key of Object.keys(value))if(!['times_raw','level_raw','note_raw'].includes(key)&&value[key]!=null)addIssue('Campo orario non riconosciuto: '+key);
    return;
   }
   if(typeof value.tipo==='string'&&Object.hasOwn(value,'value')&&read(value,profile.dayKeys||defaults.dayKeys)===undefined){notes.push({text:JSON.stringify(value),path,classification:'unrelated_contact'});return;}
   const days={...aliases,...Object.fromEntries(Object.entries(profile.days||{}).map(([k,v])=>[plain(k),v]))};
   const emit=(day,item,p)=>{
    if(!item||typeof item!=='object'){addIssue('Intervallo non riconosciuto: '+JSON.stringify(item));return;}
    const startKey=(profile.startKeys||defaults.startKeys).find(k=>Object.hasOwn(item,k)),endKey=(profile.endKeys||defaults.endKeys).find(k=>Object.hasOwn(item,k));
    if(typeof item[startKey]!=='string'||typeof item[endKey]!=='string'){addIssue('Orario non testuale: conserva il valore originale senza inventare span testuali');return;}
    const reserved=new Set([...(profile.dayKeys||defaults.dayKeys),...(profile.startKeys||defaults.startKeys),...(profile.endKeys||defaults.endKeys),'end_next_day','label','association','reference']);
    const association={...(item.association||{}),...Object.fromEntries(Object.entries(item).filter(([k])=>!reserved.has(k)))};
    const checkedRef=checkedReference(item.reference);issues.push(...checkedRef.issues);if(checkedRef.issues.length)return;
    const checked=validateIntervals([{...(checkedRef.value?{reference:checkedRef.value}:{}),day,from:item[startKey],to:item[endKey],...(Object.hasOwn(item,'end_next_day')?{end_next_day:item.end_next_day}:{}),...(item.label?{label:item.label}:{})}]);issues.push(...checked.issues);
    checked.intervals=checked.intervals.map(value=>({...value,...(Object.keys(association).length?{association}: {})}));values.push(...checked.intervals);
    for(const v of checked.intervals)for(const key of [startKey,endKey])evidence.push(evidenceFor(String(item[key]),String(item[key]),0,String(item[key]).length,p+'/'+pointer(key),v,{caseId:'hours.clause'}));
   };
   const declared=read(value,profile.dayKeys||defaults.dayKeys);
   if(declared!==undefined)emit(days[plain(String(declared))],value,path);
   else for(const [key,raw] of Object.entries(value)){
    if([...(profile.phoneKeys||defaults.phoneKeys),...(profile.emailKeys||defaults.emailKeys),...(profile.websiteKeys||defaults.websiteKeys)].includes(key)){notes.push({text:JSON.stringify(raw),path:path+'/'+pointer(key),classification:'unrelated_contact'});continue;}
    if(raw===null||Array.isArray(raw)&&!raw.length)continue;
    const items=Array.isArray(raw)?raw:[raw];items.forEach((v,i)=>emit(days[plain(key)],v,path+'/'+pointer(key)+(Array.isArray(raw)?'/'+i:'')));
   }
  }else {addIssue('Per il testo scegli un percorso verso un valore o elenco testuale');}
 }
 if(typeof text!=='string')throw Error('La cella deve essere testuale');
 let input=text;
 if(text.length>1000000)issues.push('Limite elaborazione cella');
 else {
  if(/^[\s]*[\[{]/.test(text)){try{input=JSON.parse(text);}catch{issues.push('JSON non valido: correggi la cella prima di elaborarla.');input=null;}}
  if(profile.path){for(const key of profile.path.slice(1).split('/').map(k=>k.replaceAll('~1','/').replaceAll('~0','~')))input=input&&typeof input==='object'&&Object.hasOwn(input,key)?input[key]:undefined;}
  visit(input,profile.path||'');
 }
 if(kind==='hours')issues.push(...validateIntervals(values).issues);
 const unique=[...new Map(values.map(v=>[JSON.stringify(v),v])).values()],uniqueIssues=[...new Set(issues)];
 // Claims are evidence, not canonical weekly intervals; retain a visible contract blocker.
 if(claims.length)uniqueIssues.push('Dichiarazioni orarie conservate: verifica ambito, calendario e condizioni');
 const diagnostics=uniqueIssues.map(message=>({code:/abbreviat/.test(message)?'abbreviated_phone_alternative':/ambigu/.test(message)?'ambiguous_notation':/Limite/.test(message)?'work_limit':/JSON non valido/.test(message)?'invalid_json':'unresolved_fragment',severity:/Limite|JSON non valido/.test(message)?'error':/abbreviat|ambigu/.test(message)?'ambiguous':'warning',message}));
 const result={version:ENGINE_VERSION,profile,values:unique,evidence,issues:uniqueIssues,diagnostics,notes,unresolved,availability,claims,candidates,kind};
 result.state=processingState(result);
 if(kind==='hours'&&profile.requiredScope&&!profile.scope&&unique.length){result.issues.push('Ambito degli orari da confermare');result.diagnostics.push({code:'scope_unknown',severity:'warning',message:'Ambito degli orari da confermare'});result.state=processingState(result);}
 return result;
}

/** Store a new example without enabling any rule or executing operator-provided code. */
export function newCaseReport({field,source,expected,note='',locator=null}){
 if(!['contacts','hours','literal'].includes(field)||typeof source!=='string'||!source||source.length>MAX_FRAGMENT||typeof expected!=='string'||!expected.trim()||expected.length>4000||typeof note!=='string'||note.length>4000)throw Error('Indica campo, esempio (massimo 16000 caratteri) e risultato atteso');
 return {version:1,engineVersion:ENGINE_VERSION,field,source,expected,note,locator,status:'reported'};
}
