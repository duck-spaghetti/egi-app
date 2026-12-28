// Adapt the retained acquisition to EGI's actual worksheet timetable/contact extractors.
// Keep map and page evidence separate. Do not equate time claims with current availability.
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {extractHours} from '../sheet/common-hours.mjs';
import {extractContacts} from '../sheet/common-contact-text.mjs';
const plain=s=>String(s??'').normalize('NFC').trim();
const levelPattern=/\b(?:pre[- ]?a1|pre[- ]?alfa|[abc][012]|alfabetizzazione|analfabeti|base|avanzato|tutti i livelli)\b/gi;
export const levels=s=>[...new Set([...plain(s).matchAll(levelPattern)].map(m=>m[0].toUpperCase()))];
const modality=s=>/\bonline\b|\ba distanza\b|\bda remoto\b/i.test(s)?'online':/\bin presenza\b|\(presenza\)/i.test(s)?'presenza':'non indicata';
const compact=result=>({intervals:result.intervals,claims:result.claims,issues:result.issues});
export function extractRecord(r,i){
 const ext=Object.fromEntries((r.extended_data||[]).map(([k,v])=>[k.trim(),v]));
 const page=r.site_page||{}, mapRaw=plain(ext.Corsi), contact=extractContacts(plain(ext.Contatti));
 const map=mapRaw.split(/\n+/).filter(Boolean).map(raw=>({raw,levels:levels(raw),modality:modality(raw),...compact(extractHours(raw,{dayHyphen:'ambiguous'}))}));
 const courses=(page.courses||[]).map(c=>{const level=plain(c.level_raw),times=(c.times_raw||[]).map(plain),note=plain(c.note_raw);
 return {level,levels:levels(level),times,note,modality:modality([level,...times,note].join(' ')),...compact(extractHours(times.join('\n'),{pageList:true}))}});
 const validMap=map.filter(c=>c.levels.length>0),validPage=courses.filter(c=>c.levels.length>0||c.level.length>0);
 const accessClaims=[];
 for(const raw of [...map.map(c=>c.raw),...courses.flatMap(c=>[c.note,c.level])].filter(Boolean)){
  for(const [kind,pattern] of [['registration',/\biscrizion[ei]\b/i],['appointment',/\b(?:su|previo) appuntamento\b/i],['women',/\b(?:per|riservat[oa] alle|solo) donne\b/i],['free',/\bgratuit[oaie]\b/i],['season',/\b(?:estate|estiv[oaie]|settembre|ottobre|giugno|luglio|agosto|anno scolastico|a\.s\.)\b/i]]){
   if(pattern.test(raw))accessClaims.push({kind,raw});
  }
 }
 const sets=cs=>new Set(cs.flatMap(c=>c.intervals.map(t=>[t.day,t.from,t.to].join('|'))));
 const ms=sets(validMap),ps=sets(validPage);
 const disagreement=ms.size>0&&ps.size>0&&([...ms].some(x=>!ps.has(x))||[...ps].some(x=>!ms.has(x)));
 return {identity:'SM-'+String(i+1).padStart(4,'0'),map, page:courses, mapRaw, hasCourse:validMap.length>0||validPage.length>0,
   intervals:validMap.reduce((n,x)=>n+x.intervals.length,0)+validPage.reduce((n,x)=>n+x.intervals.length,0),
   disagreement, accessClaims, contactCount:contact.contacts.length,contactIssues:contact.issues.length,
   remoteOnly:validMap.length+validPage.length>0&&[...validMap,...validPage].every(c=>c.modality==='online')};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const source=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
 process.stdout.write(JSON.stringify(source.map(extractRecord)));
}
