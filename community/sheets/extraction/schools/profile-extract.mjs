// Pure adapter over the archived source and shared extractors. Never executes source scripts or fetches URLs.
import fs from 'node:fs';
import {extractRecord,levels} from './extract.mjs';
import {extractHours} from '../sheet/common-hours.mjs';
import {extractContacts} from '../sheet/common-contact-text.mjs';
const clean=x=>String(x??'').trim();
const canonical=x=>clean(x).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const titleLevel=x=>x==='BASE'?'Base':x==='ALFABETIZZAZIONE'?'Alfabetizzazione':x;
function sedeUrl(x){
 try{const u=new URL(x);if(['http:','https:'].includes(u.protocol)&&['www.scuolemigranti.org','scuolemigranti.org'].includes(u.hostname)&&/^\/sedi\/[^/]+\/?$/.test(u.pathname))return 'https://www.scuolemigranti.org'+u.pathname.replace(/\/$/,'')+'/';}catch{}
 return '';
}
function derive(r,i){
 const diagnostic=[], page=r.site_page||{}, acq=r.acquisition||{}, ext=Object.fromEntries((r.extended_data||[]).map(([k,v])=>[k.trim(),v]));
 const url=sedeUrl(acq.page?.accepted===true?acq.page.final_url:'')||sedeUrl(acq.detail_link_raw)||sedeUrl(ext.Link);
 const accepted=acq.page?.accepted===true&&!!sedeUrl(acq.page.final_url);
 const text=accepted?clean(page.text):'';
 const p=accepted?page:{};
 const parsed=extractRecord({...r,site_page:p},i);
 const section=clean(text.match(/Informazioni sul corso\s*\n([\s\S]*?)(?=\n(?:La sede sul territorio|Dove si trova|©|\{"prefetch")|$)/i)?.[1]).slice(0,6000);
 const map=parsed.mapRaw;
 const pageCourse=parsed.page.map(c=>[c.level,...c.times,c.note].filter(Boolean).join('\n')).join('\n\n')||section;
 const ml=levels(map),pl=levels(pageCourse);
 const explicit=s=>/\b(?:cors[oi]|lezioni|scuola)\s+(?:gratuit[oi]\s+)?(?:di\s+|d[’'])?italiano\b/i.test(s);
 const hasCourse=ml.length>0||pl.length>0||explicit(map)||explicit(pageCourse)||parsed.page.some(c=>c.levels.length>0);
 const levelConflict=ml.length&&pl.length&&(ml.some(x=>!pl.includes(x))||pl.some(x=>!ml.includes(x)));
 const disagreement=!!(parsed.disagreement||levelConflict||(map&&pageCourse&&canonical(map)!==canonical(pageCourse)));
 if(disagreement)diagnostic.push('Mappa e pagina: confrontare le dichiarazioni dei corsi');
 if(!hasCourse)diagnostic.push('Nessuna offerta concreta di italiano riconosciuta');
 if(!accepted)diagnostic.push('Pagina sede non acquisita/riconosciuta');
 const marker=text.match(/(?:window\.)?SCMSingleSedeMap\s*=\s*(\{[^\n]*?\});/);
 let point={};try{if(marker)point=JSON.parse(marker[1]);}catch{}
 const wp=clean(point.id).match(/^scm-single-sede-map-(\d+)$/)?.[1]||'';
 const id=wp?'scm:'+wp+':italiano':url?'scm:url:'+new URL(url).pathname.split('/')[2]+':italiano':'';
 if(!wp)diagnostic.push(id?'Identità provvisoria da URL':'Identità sede mancante');
 const address=clean(r.address);
 const comparable=canonical;
 const sameAddress=!!address&&comparable(address)===comparable(point.address||p.address);
 const geo=wp&&sameAddress&&typeof point.lat==='number'&&typeof point.lng==='number'&&Number.isFinite(point.lat)&&Number.isFinite(point.lng)&&Math.abs(point.lat)<=90&&Math.abs(point.lng)<=180;
 if(!geo)diagnostic.push('Coordinate sede assenti o indirizzo non concordante');
 const remote=parsed.remoteOnly||(/\bonline\b|\ba distanza\b/i.test([map,pageCourse].join(' '))&&!/\bin presenza\b/i.test([map,pageCourse].join(' ')));
 if(remote)diagnostic.push('Modalità a distanza: luogo di erogazione da chiarire');
 const ls=disagreement?[]:[...new Set([...ml,...pl])].map(titleLevel);
 // The capture may contain several courses at one site; this is a single reviewable offer proposal, not a split into classes.
 const offer=hasCourse?'Corsi di italiano'+(ls.length?' ('+ls.join(', ')+')':''):'';
 const name=id?offer:'';
 const rawHours=(!disagreement&&(pageCourse||map))||'';
 const hours=hasCourse&&rawHours&&/\d{1,2}[:.]\d{2}/.test(rawHours)?rawHours:'';
 const contactText=clean(ext.Contatti);
 const pageContact=clean(text.match(/(?:^|\n)Contatti\s*\n([\s\S]*?)(?=\n(?:Informazioni sul corso|La sede sul territorio|Dove si trova)|$)/i)?.[1]).slice(0,3000);
 const contacts={map:extractContacts(contactText).contacts,page:extractContacts(pageContact).contacts};
 diagnostic.push('Attualità, accesso e riuso da verificare');
 return {
  id_offerta_fonte:id,offerta_documentata:name,latitudine_sede:geo&&!remote?String(point.lat):'',longitudine_sede:geo&&!remote?String(point.lng):'',orari_offerta_fonte:hours,url_sede_fonte:url,
  'SM · ente candidato':clean(p.organisation?.name)||clean(r.name),'SM · luogo candidato':address?'Sede · '+address:'',
  'SM · corsi mappa':map,'SM · corsi pagina':pageCourse,'SM · recapiti candidati':contacts,'SM · diagnosi':diagnostic.join(' · '),
  'SM · esito':name?'Proposta di offerta':offer?'Offerta documentata — identità mancante':'Da approfondire — nessuna scheda',
  'SM · evidenza corsi':{map:parsed.map,page:parsed.page,page_text_intervals:extractHours(section,{dayHyphen:'ambiguous'}),access_claims:parsed.accessClaims,offer,disagreement},
 };
}
const rows=JSON.parse(fs.readFileSync(0,'utf8'));
process.stdout.write(JSON.stringify(rows.map(derive)));
