import {scheduleTargets} from './item-reference.mjs';
/** Common timetable grammar retaining clauses, explicit conventions and unresolved restrictions. */
export const dayNames=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
export const aliases={lun:'monday',lunedi:'monday',mar:'tuesday',martedi:'tuesday',mart:'tuesday',mer:'wednesday',mercoledi:'wednesday',merc:'wednesday',gio:'thursday',giovedi:'thursday',giov:'thursday',ven:'friday',venerdi:'friday',sab:'saturday',sabato:'saturday',dom:'sunday',domenica:'sunday',...Object.fromEntries(dayNames.map(d=>[d,d]))};
export const dayPattern=/\b(?:lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica|lun|mart|mar|merc|mer|giov|gio|ven|sab|dom|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g;
// Accent folding keeps the UTF-16 length of supported Italian text; exact evidence is cut from the original.
export const plain=text=>text.replace(/[àá]/gi,'a').replace(/[èé]/gi,'e').replace(/[ìí]/gi,'i').replace(/[òó]/gi,'o').replace(/[ùú]/gi,'u').toLowerCase();
const unique=items=>[...new Set(items)];
export function clock(value){const m=/^(\d{1,2})(?:[:.,](\d{2}))?$/.exec(String(value));return m&&+m[1]<24&&+(m[2]||0)<60?m[1].padStart(2,'0')+':'+(m[2]||'00'):null;}

/** Validate and deduplicate only intervals in one compatible schedule context. */
export function validateIntervals(items){
 const intervals=[],issues=[];
 for(const item of items){
  const from=clock(item?.from),to=clock(item?.to);
  if(!dayNames.includes(item?.day)||!from||!to||from===to||item.end_next_day!==undefined&&typeof item.end_next_day!=='boolean'||item.end_next_day===false&&to<from||item.end_next_day===true&&to>=from){issues.push('Intervallo da verificare: '+JSON.stringify(item));continue;}
  const value={day:item.day,from,to,...(to<from?{end_next_day:true}:{}),...(item.label?{label:item.label}: {}),...(item.association?{association:item.association}:{}),...(item.reference?{reference:item.reference}:{})};
  if(!intervals.some(x=>JSON.stringify(x)===JSON.stringify(value)))intervals.push(value);
 }
 intervals.sort((a,b)=>dayNames.indexOf(a.day)-dayNames.indexOf(b.day)||a.from.localeCompare(b.from));
 const mins=x=>+x.slice(0,2)*60+ +x.slice(3),week=10080;
 const groups=new Map();
 for(const item of intervals)for(const target of scheduleTargets(item)){if(!groups.has(target.key))groups.set(target.key,{label:target.label,items:[]});groups.get(target.key).items.push(item);}
 for(const {label,items:group} of groups.values()){
  const spans=group.flatMap(i=>{const a=dayNames.indexOf(i.day)*1440+mins(i.from),b=dayNames.indexOf(i.day)*1440+mins(i.to)+(i.end_next_day?1440:0);return b>week?[[a,week],[0,b-week]]:[[a,b]];}).sort((a,b)=>a[0]-b[0]);
  let end=-1;for(const [a,b] of spans){if(a<end)issues.push('Intervalli sovrapposti · '+label);end=Math.max(end,b);}
 }
 return {intervals,issues:unique(issues)};
}

/** Parse a clause without supplying absent days, scope, validity or calendar dates. */
export function extractHours(text,profile={}){
 if(typeof text!=='string'||!text.trim())return {intervals:[],claims:[],evidence:[],issues:['Orario fonte assente o non testuale']};
 if(text.length>16000)return {intervals:[],claims:[],evidence:[],issues:['Limite elaborazione frammento orario: 16000 caratteri']};
 const intervals=[],claims=[],evidence=[],issues=[],notes=[];
 let offset=0,headingAssociation={};
 for(const clause of text.split(/[;\n]+/)){
  const input=plain(clause),marks=Array(clause.length).fill(false),mark=(a,b)=>{for(let n=a;n<b;n++)marks[n]=true;};
  // A standalone level heading belongs to following timetable lines, not to an unresolved fragment.
  if(/^(?:(?:pre[- ]?alfa|analfabeti|base|avanzato|[abc][0-9])(?:[\s,;/–—-]+|$))+$/i.test(input.trim())){headingAssociation={source_label:clause.trim()};notes.push({text:clause,classification:'schedule_heading'});offset+=clause.length+(text.slice(offset+clause.length).match(/^[;\n]+/)?.[0].length||0);continue;}
  if(![...input.matchAll(dayPattern)].length&&/@|https?:|www\.|\b(?:tel(?:efono)?|cell(?:ulare)?|fax)\b/.test(input)){notes.push({text:clause,classification:'unrelated_contact'});offset+=clause.length+(text.slice(offset+clause.length).match(/^[;\n]+/)?.[0].length||0);continue;}
  const claim=/\b(?:24\s*ore\s*su\s*24|24\s*h|h24|su appuntamento|(?:lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)\s+chiuso)\b/g;
  for(const m of input.matchAll(claim)){const type=/appuntamento/.test(m[0])?'appointment':/chiuso/.test(m[0])?'closed':'all_day';claims.push({type,raw:clause.slice(m.index,m.index+m[0].length)});mark(m.index,m.index+m[0].length);}
  const clockPart='\\d{1,2}(?:[:.,]\\d{2})?',pattern=new RegExp('(?<![\\d:.,])('+clockPart+')\\s*(?:[-–—]|fino\\s+alle|alle|a)\\s*('+clockPart+')(?![\\d:.,])','g');
  let cursor=0,lastDays=[],lastAssociation={...headingAssociation};
  for(const m of input.matchAll(pattern)){
   const prefix=input.slice(cursor,m.index),days=[...prefix.matchAll(dayPattern)],left=days.length?prefix.slice(days[0].index):prefix;
   const heading=days.length?clause.slice(cursor,cursor+days[0].index).replace(/^[\s.,:;()]+|[\s.,:;()]+$/g,''):'';
   let association=heading&&!/^(?:dal|da|dalla|dalle|e|ore)$/i.test(heading)?{source_label:heading}:lastAssociation;
   if(heading){const scope=/segreteria|ufficio/i.test(heading)?'office':/iscrizion/i.test(heading)?'registration':/telefon|recapito/i.test(heading)?'contact_availability':/lezion/i.test(heading)?'lesson':null;if(scope)association={...association,scope};}
   let selected=days.map(d=>aliases[d[0]]),ambiguous=false;
   if(days.length===2){
    const join=prefix.slice(days[0].index+days[0][0].length,days[1].index),range=/\b(?:al|fino\s+a)\b/.test(join),hyphen=/[-–—]/.test(join),policy=profile.pageList?'list':profile.dayHyphen||'ambiguous';
    if(range||hyphen&&policy==='range'){selected=[];for(let n=dayNames.indexOf(aliases[days[0][0]]);selected.length<7;n=(n+1)%7){selected.push(dayNames[n]);if(dayNames[n]===aliases[days[1][0]])break;}}
    else if(hyphen&&policy==='ambiguous'){issues.push('Giorni ambigui: proposta con i soli giorni scritti ('+unique(selected).map(day=>['Lun','Mar','Mer','Gio','Ven','Sab','Dom'][dayNames.indexOf(day)]).join(', ')+'). Verifica se il trattino indica invece un intervallo continuo: '+prefix.trim());}
   }
   if(!days.length&&lastDays.length&&/^\s*(?:e|,)?\s*$/.test(prefix))selected=lastDays;
   if(!selected.length){issues.push('Giorni non associati all’intervallo: '+m[0]);ambiguous=true;}
   const tail=input.slice(m.index+m[0].length);if(/^\s*[-–—:.,]\s*\d/.test(tail)){issues.push('Separatore orario ambiguo: '+clause);ambiguous=true;}
   const leftovers=left.replace(dayPattern,' ').replace(/\b(?:dal|dalla|dalle|da|al|alla|alle|a|e|ore|fino)\b|[\s.,:;()–—-]/g,'');
   if(leftovers)issues.push('Testo orario da chiarire: '+prefix.trim());
   if(!ambiguous){for(const day of unique(selected)){
    const item={day,from:m[1],to:m[2],...(Object.keys(association).length?{association}:{})},checked=validateIntervals([item]);issues.push(...checked.issues);
    for(const value of checked.intervals){intervals.push(value);evidence.push({...value,raw:clause.slice(m.index,m.index+m[0].length),start:offset+m.index,end:offset+m.index+m[0].length,context:clause});}
   }}
   mark(cursor,m.index+m[0].length);lastDays=selected;lastAssociation=association;cursor=m.index+m[0].length;
  }
  const residual=clause.split('').filter((_,i)=>!marks[i]).join('').replace(/^[\s.,()]+|[\s.,()]+$/g,'');
  if(residual)issues.push('Parte orario non interpretata: '+residual);
  offset+=clause.length+(text.slice(offset+clause.length).match(/^[;\n]+/)?.[0].length||0);
 }
 const normalized=validateIntervals(intervals);issues.push(...normalized.issues);
 if(!normalized.intervals.length&&!claims.length&&!issues.length&&!notes.length)issues.push('Nessun intervallo riconosciuto: '+text);
 return {intervals:normalized.intervals,claims,evidence,notes,issues:unique(issues)};
}
