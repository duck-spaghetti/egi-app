/** Versioned general cases and safe formatting policies shared by every source. */
export const ENGINE_VERSION='1.1.2';
export const MAX_FRAGMENT=16000;
export const caseCatalogue=[
 {id:'phone.format',revision:1,field:'contacts',positive:'Tel 06.1234 567',negative:'2026-12-01',expected:'061234567'},
 {id:'phone.alternative',revision:1,field:'contacts',positive:'06 45460313/4',negative:'06/1234567',expected:'ambiguous'},
 {id:'contact.literal',revision:1,field:'contacts',positive:'www.Example.org/Path?q=A',negative:'nome [at] sito [dot] it',expected:'exact'},
 {id:'hours.heading',revision:1,field:'hours',positive:'Base-A1-A2-B1\nLun e Gio 10-12',negative:'Informazioni da verificare',expected:'standalone level heading retained on following intervals'},
 {id:'hours.hyphen-proposal',revision:1,field:'hours',positive:'Lun-Gio dalle 9:00 alle 11:30',negative:'lun 9-11-12',expected:'endpoint-day proposals with ambiguity retained'},
 {id:'hours.weekday-abbreviation',revision:1,field:'hours',positive:'Mart-Giov dalle 18.00 alle 19:30',negative:'marzo 2026',expected:'tuesday and thursday'},
 {id:'hours.clause',revision:1,field:'hours',positive:'lun 9–12 e 15–18',negative:'lun 9-11-12',expected:'two intervals'},
 {id:'hours.day-range',revision:1,field:'hours',positive:'dal lunedì al venerdì 9–12',negative:'lun–ven 9–12',expected:'five days; bare hyphen ambiguous'},
 {id:'hours.claim',revision:1,field:'hours',positive:'24 ore su 24',negative:'24:00–25:00',expected:'all_day claim'},
 {id:'field.literal',revision:1,field:'literal',positive:'Nome: Sportello',negative:'Organizzazione ignota nel testo',expected:'explicit selected value'}
];
export const engineStateLabels={pending:'Da elaborare',parsed:'Estratto senza anomalie rilevate',partial:'Parziale',ambiguous:'Ambiguo',unparsed:'Non parsato',error:'Errore',not_found:'Non trovato negli input selezionati',unknown:'Fonte da acquisire o chiarire',unsupported:'Non rappresentato'};

/** Limit boundary punctuation without serializing or repairing a URL. */
export function urlToken(value){
 let result=value;
 for(const [open,close] of [['(',')'],['[',']']])while(result.endsWith(close)&&result.split(close).length>result.split(open).length)result=result.slice(0,-1);
 return result;
}

/** Validate a declared contact while retaining exact email/website spelling. */
export function validateContact(tipo,raw){
 if(typeof raw!=='string')return {issues:['Recapito non testuale'],value:null};
 const printed=raw.trim();let value=printed,issues=[];
 if(['phone','whatsapp'].includes(tipo)){
  value=printed.replace(/^tel(?:efono)?\.?\s*:?\s*/i,'').replace(/[\s().–—-]/g,'').replace(/^00(?=\d)/,'+');
  if(!/^\+?\d{6,15}$/.test(value)&&!/^\d{3,5}$/.test(value))issues.push('Telefono da verificare: '+printed);
 }else if(tipo==='email'){
  value=printed.replace(/^(?:mailto:|(?:e-?mail|mail)[.:]?\s*)/i,'');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))issues.push('Email da verificare: '+printed);
 }else if(tipo==='website'){
  try{const parsed=new URL(/^https?:\/\//i.test(printed)?printed:'https://'+printed);if(!['http:','https:'].includes(parsed.protocol)||!parsed.hostname.includes('.')||/\s/.test(printed))throw Error();}catch{issues.push('Sito da verificare: '+printed);}
 }else if(tipo!=='other')issues.push('Canale sconosciuto: '+tipo);
 return {value:issues.length?null:value,issues};
}

/** Accept a bounded dictionary of supported profile knobs, never executable rules. */
export function validateProfile(profile={}){
 if(!profile||typeof profile!=='object'||Array.isArray(profile)||JSON.stringify(profile).length>16000)throw Error('Profilo non valido');
 const keys=['version','revision','name','kind','phoneKeys','emailKeys','websiteKeys','startKeys','endKeys','dayKeys','days','dayHyphen','pageList','locale','scope','path','requiredScope'];
 if(Object.keys(profile).some(k=>!keys.includes(k)))throw Error('Parametro profilo non supportato');
 if(profile.version!==undefined&&profile.version!==1)throw Error('Versione profilo non supportata');
 if(profile.revision!==undefined&&(!Number.isSafeInteger(profile.revision)||profile.revision<1))throw Error('Revisione profilo non valida');
 for(const key of ['pageList','requiredScope'])if(profile[key]!==undefined&&typeof profile[key]!=='boolean')throw Error('Convenzione booleana non valida');
 for(const key of ['name','scope'])if(profile[key]!==undefined&&(typeof profile[key]!=='string'||profile[key].length>100))throw Error('Contesto profilo non valido');
 if(profile.kind!==undefined&&!['contacts','hours','literal'].includes(profile.kind))throw Error('Tipo profilo non supportato');
 if(profile.dayHyphen!==undefined&&!['list','range','ambiguous'].includes(profile.dayHyphen))throw Error('Convenzione giorni non valida');
 for(const key of ['phoneKeys','emailKeys','websiteKeys','startKeys','endKeys','dayKeys'])if(profile[key]!==undefined&&(!Array.isArray(profile[key])||profile[key].length>30||profile[key].some(x=>typeof x!=='string'||!x||x.length>100)))throw Error('Alias non validi');
 if(profile.locale!==undefined&&!['it','en'].includes(profile.locale))throw Error('Lingua del profilo non supportata');
 if(profile.days!==undefined&&(!profile.days||typeof profile.days!=='object'||Array.isArray(profile.days)||Object.entries(profile.days).some(([k,v])=>k.length>100||!['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].includes(v))))throw Error('Giorni profilo non validi');
 if(profile.path!==undefined&&(typeof profile.path!=='string'||profile.path&&!profile.path.startsWith('/')||/~(?![01])/.test(profile.path)||profile.path.split('/').length>10))throw Error('Percorso profilo non valido');
 return {version:1,revision:1,...structuredClone(profile)};
}
