/** Common contact segmentation; callers provide format conventions, never source names. */
import {extractHours,dayPattern,plain} from './common-hours.mjs';
import {validateContact,urlToken} from './extraction-cases.mjs';
const unique=items=>[...new Set(items)];
/** Extract channels while retaining source spans, names, labels, free notes and ambiguous number suffixes. */
export function extractContacts(text,profile={}){
 const contacts=[],evidence=[],notes=[],unresolved=[],availability=[],issues=[];
 if(typeof text!=='string'||!text.trim())return {contacts,evidence,notes,unresolved,availability,issues};
 const add=(tipo,raw,label,start,end,source=raw)=>{
  const checked=validateContact(tipo,raw);
  if(checked.issues.length){issues.push(...checked.issues);unresolved.push({text:raw,start,end});return;}
  const value=checked.value;if(!value)return;
  const item={tipo,value,...(label?{label}: {})};if(!contacts.some(c=>JSON.stringify(c)===JSON.stringify(item)))contacts.push(item);
  evidence.push({...item,raw:source,start,end});
 };
 let context='',offset=0;
 for(const line of text.split('\n')){
  const found=[],masked=line.split(''),mark=(start,end)=>{for(let i=start;i<end;i++)masked[i]=' ';},parentheses=[];
  for(const token of line.matchAll(/\S{513,}/g)){issues.push('Limite elaborazione token contatto: 512 caratteri');unresolved.push({text:token[0],start:offset+token.index,end:offset+token.index+token[0].length});mark(token.index,token.index+token[0].length);}
  const labelText=value=>value.replace(/\b(?:tel(?:efono)?|cell(?:ulare)?|e-?mail|mail|whatsapp)\b\s*[.:]?/gi,'').replace(/^[\s:;,-]+|[\s:;,-]+$/g,'').trim();
  for(const match of masked.join('').matchAll(/(?:https?:\/\/|www\.)[^\s<>]+|\b[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?\.(?:org|it|com|net|eu|cat|info|edu)(?:\/[^\s<>]*)?/gi)){if(match.index>0&&/[\w@.-]/.test(line[match.index-1]))continue;if(!/^(?:https?:|www\.)/i.test(match[0])&&/[\w@.-]/.test(line[match.index+match[0].length]||''))continue;const raw=urlToken(match[0]);if(/[.,;]$/.test(raw))issues.push('Punteggiatura finale sito ambigua: '+raw);found.push({tipo:'website',raw,start:match.index,end:match.index+raw.length});mark(match.index,match.index+raw.length);}
  for(const match of masked.join('').matchAll(/[\p{L}\p{N}.!#$%&'*+/=?^_`{|}~-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu)){const end=match.index+match[0].length;if(/[\w@-]/.test(line[end]||'')){issues.push('Email da verificare: '+line.slice(match.index).split(/\s/)[0]);unresolved.push({text:line.slice(match.index).split(/\s/)[0],start:offset+match.index,end:offset+end});mark(match.index,end);continue;}found.push({tipo:'email',raw:match[0],start:match.index,end});mark(match.index,end);}
  for(const match of masked.join('').matchAll(/\S*@\S*|\S+\s*\[at\][^\n]*/gi)){issues.push('Email da verificare senza correzioni: '+match[0]);unresolved.push({text:match[0],start:offset+match.index,end:offset+match.index+match[0].length});mark(match.index,match.index+match[0].length);}
  for(const match of masked.join('').matchAll(/\([^)]*\)/g))if(!/^\(\d{1,4}\)$/.test(match[0])){parentheses.push({raw:match[0],start:match.index,end:match.index+match[0].length});mark(match.index,match.index+match[0].length);}
  // Availability is read from the first explicit weekday, separately from the channel value.
  const day=dayPattern.exec(plain(line));dayPattern.lastIndex=0;
  if(day){
   const prefix=line.slice(0,day.index),rangeStart=/\b(?:dal|dalla|da)\s*$/i.exec(prefix),start=rangeStart?rangeStart.index:day.index;
   const raw=line.slice(start).replace(/\)\s*$/,'').trim(),parsed=extractHours(raw,profile);
   availability.push({raw,scope:/segreteria/i.test(context+' '+prefix)?'office':/iscrizion/i.test(context+' '+prefix)?'registration':/(?:\d[\d .]{5}|tel|cell|recapit|referent)/i.test(prefix)?'contact_availability':'unspecified',label:labelText(prefix)||context,interval_candidates:parsed.intervals,issues:parsed.issues,start:offset+start,end:offset+start+raw.length});mark(start,line.length);
  }
  for(const match of masked.join('').matchAll(/\+?\d(?:[\d\s.()/–—-]*\d)?/g)){
   const raw=match[0].trim(),digits=raw.replace(/\D/g,'');if(digits.length<6)continue;if(/^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})$/.test(raw)){mark(match.index,match.index+match[0].length);continue;}
   const prefix=line.slice(0,match.index),explicit=/\b(?:tel(?:efono)?|cell(?:ulare)?|fax|whatsapp)\b/i.test(prefix),numericContext=/\b(?:id|codice|pratica|protocollo|cap|civico|anno|partita\s+iva)\s*[:.#-]?\s*$/i.test(prefix);
   if(numericContext||!explicit&&!/^\+|^00/.test(raw)&&!/[038]/.test(digits[0])){issues.push('Contesto numerico da verificare: '+raw);unresolved.push({text:raw,start:offset+match.index,end:offset+match.index+raw.length});mark(match.index,match.index+raw.length);continue;}
   const pieces=raw.split(/([/–—-])/),chunks=pieces.filter((_,i)=>i%2===0),parts=[];
   if(chunks.length===2&&pieces[1]==='/'&&chunks[0].replace(/\D/g,'').length<5&&chunks[1].replace(/\D/g,'').length>=6)parts.push({raw:raw.replace('/',''),source:raw,at:0});
   else if(chunks.length>1&&chunks.every(c=>c.replace(/\D/g,'').length>=6)){let at=0;for(const chunk of chunks){parts.push({raw:chunk.trim(),source:chunk.trim(),at:raw.indexOf(chunk.trim(),at)});at=raw.indexOf(chunk,at)+chunk.length;}}
   else if(chunks.length===2&&pieces[1]==='/'&&chunks[0].replace(/\D/g,'').length>=6&&chunks[1].replace(/\D/g,'').length<6){parts.push({raw:chunks[0].trim(),source:chunks[0].trim(),at:0});const suffix='/'+chunks[1].trim();issues.push('Numero abbreviato da verificare: '+raw);unresolved.push({text:suffix,start:offset+match.index+raw.lastIndexOf('/'),end:offset+match.index+raw.length});}
   else parts.push({raw:raw.replace(/\//g,''),source:raw,at:0});
   for(const part of parts){const start=match.index+part.at;found.push({tipo:'phone',raw:part.raw,source:part.source,start,end:start+part.source.length});}
   mark(match.index,match.index+match[0].length);
  }
  found.sort((a,b)=>a.start-b.start);
  let boundary=0,lineContext=context;
  for(const token of found){
   const index=found.indexOf(token),next=found[index+1]?.start??line.length,attached=parentheses.filter(p=>p.start>=token.end&&p.start<next||index===0&&p.end<=token.start);
   const local=labelText(line.slice(boundary,token.start).replace(/\([^)]*\)/g,'')),connector=/^(?:oppure|o|e|[-–—/])$/i.test(local),label=[local&&!connector?local:lineContext,...attached.map(p=>p.raw)].filter(Boolean).join(' · ');
   const rawSource=token.source||token.raw;
   const channelText=line.slice(boundary,token.end).replace(/\([^)]*\)/g,'')+' '+attached.map(p=>p.raw).join(' ');
   const explicitWhatsApp=token.tipo==='phone'&&/whatsapp/i.test(channelText),voice=/\b(?:tel|telefono|cell|cellulare)\b/i.test(channelText);
   add(explicitWhatsApp&&!voice?'whatsapp':token.tipo,token.raw,label,offset+token.start,offset+token.end,rawSource);
   if(explicitWhatsApp&&voice)add('whatsapp',token.raw,label,offset+token.start,offset+token.end,rawSource);
   if(local&&!connector)lineContext=local;boundary=token.end;
  }
  const remainder=masked.join('').trim();
  if(remainder){
   const withoutLabels=remainder.replace(/\b(?:tel(?:efono)?|cell(?:ulare)?|e-?mail|mail|whatsapp|fax|oppure|o|e)\b\s*[.:]?/gi,'').replace(/[\s:;.,/–—-]/g,'');
   if(withoutLabels){notes.push({text:line,unassigned:remainder,start:offset,end:offset+line.length});if(!found.length)context=labelText(remainder)||context;if(/@|\d{6}|https?:|www\./i.test(withoutLabels)){issues.push('Frammento contatto da verificare: '+remainder);unresolved.push({text:remainder,start:offset,end:offset+line.length});}}
  }
  for(const note of parentheses){notes.push({text:note.raw,start:offset+note.start,end:offset+note.end});if(/\d\s*(?:alle|[-–—])\s*\d/.test(note.raw)&&!availability.length){issues.push('Disponibilità da verificare senza giorni: '+note.raw);unresolved.push({text:note.raw,start:offset+note.start,end:offset+note.end});}}
  offset+=line.length+1;
 }
 for(const item of availability){const lineStart=text.lastIndexOf('\n',item.start-1)+1;item.contact_values=unique(evidence.filter(e=>['phone','whatsapp'].includes(e.tipo)&&e.start>=lineStart&&e.end<=item.start).map(e=>e.value));}
 return {contacts,evidence,notes,unresolved,availability,issues:unique(issues)};
}
