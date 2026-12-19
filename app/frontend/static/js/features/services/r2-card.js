import {escapeHtml} from '../../format.js';

/** Shared clean card presentation over normalized r2 values; evidence stays separate. */
const days=['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];
const unique=values=>[...new Map(values.map(value=>[value.id,value])).values()];
const evidence=(key,values=[])=>values.length?`<sup class="r2-reference"><button type="button" class="r2-evidence" data-r2-evidence="${escapeHtml(key)}" aria-label="Mostra ${unique(values).length} ${unique(values).length===1?'osservazione originale':'osservazioni originali'}">[${unique(values).length}]</button></sup>`:'';
const section=(id,title,content)=>`<section class="detail-section service-section" id="sec-${escapeHtml(id)}"><h3 data-map-field-group="${id==='contatti'?'contacts':''}">${title}</h3>${content}</section>`;
const clock=v=>`${v.start}–${v.end}${v.overnight?' (+1 giorno)':''}`;

/** Replace known trial-only scope prefixes with a native keyboard-operable warning. */
function trialScopeText(text, unresolved=false, explanation='') {
 const literal=String(text||'');
 const clean=literal.replace(/^(?:(?:Ambito da chiarire(?: \(scheda condivisa\))?|Applicabilità da chiarire)\s*[:·]\s*)+/i,'');
 const warning=unresolved||clean!==literal||Boolean(explanation);
 const reason=explanation||'La fonte non chiarisce se questa informazione si applica al servizio o alla sede selezionata.';
 return escapeHtml(clean)+(warning?' <details class="trial-scope-warning" name="trial-scope-warning"><summary aria-label="Ambito da chiarire" title="Ambito da chiarire"><span aria-hidden="true">!</span></summary><span class="trial-scope-popup" role="note">'+escapeHtml(reason)+'</span></details>':'');
}

/** Show offerings and source prose once; category/provider/attribution have dedicated places. */
export function r2Info(raw, {sectionId='info'}={}){
 const d=raw.r2_detail||{},items=d.prestations||[],trial=raw.data_status==='egi_live_trial',copyTag=trial?'div':'p',prestationTag=trial?'div':'span';
 const activities=(d.activities||[]).map((a,i)=>({...a,index:i}));
 const extra=activities.filter(a=>a.role!=='course'&&!items.some(p=>p.label.toLocaleLowerCase('it')===a.label.toLocaleLowerCase('it')));
 const grouped=new Map();
 items.forEach((p,i)=>{
  const breakfast=raw.moderationPresentation&&p.category==='cibo'&&p.label==='Pasti pronti'&&
   p.search_terms?.length===1&&p.search_terms[0]==='Colazione';
  const caption=breakfast?'Colazione':p.label;
  const key=p.category+'|'+caption,old=grouped.get(key);
  if(old){old.indexes.push(i);old.evidence.push(...(p.evidence||[]));}
  else grouped.set(key,{...p,caption,indexes:[i],evidence:[...(p.evidence||[])]});
 });
 const caption=p=>{
   if(raw.moderationPresentation)return p.caption;
   const details=[...new Set(p.indexes.flatMap(i=>items[i].search_terms||[]))];
   return ['Pasti pronti','Generi alimentari','Consulenza e assistenza legale'].includes(p.label)&&details.length
     ? p.label+' · '+details.join(', ') : p.label;
 };
 const prestationBody=[...grouped.values()].map(p=>`<${prestationTag} class="r2-prestation" data-map-field="prestations" data-map-occurrences="${p.indexes.join(',')}">${trial?trialScopeText(caption(p),p.scope==='unknown'):escapeHtml(caption(p))} ${evidence('prestation:'+p.indexes.join(','),p.evidence)}</${prestationTag}>`).join('')+extra.map(a=>`<${prestationTag} class="r2-prestation">${trial?trialScopeText(a.label,a.scope==='unknown'):escapeHtml(a.label)} ${evidence('activity:'+a.index,a.evidence)}</${prestationTag}>`).join('');
 const prestations=prestationBody?`<h4 data-map-field-group="prestations">Prestazioni</h4><div class="r2-prestations">${prestationBody}</div>`:'';
 const descriptions=[...(d.description?[{text:d.description,key:'description',evidence:d.description_evidence}]:[]),...activities.filter(a=>a.role==='course'&&a.label!==d.description).map(a=>({text:a.label,key:'activity:'+a.index,evidence:a.evidence}))];
 const prose=descriptions.length?`<h4>Descrizione</h4>${descriptions.map(item=>`<${copyTag} class="source-hours-text" data-map-field-group="description">${trial?trialScopeText(item.text):escapeHtml(item.text)} ${evidence(item.key,item.evidence)}</${copyTag}>`).join('')}`:'';
 const conditions=(d.conditions||[]).map((c,i)=>({...c,index:i}));
 const conditionList=values=>values.length?`<ul class="r2-facts">${values.map(c=>`<li data-map-field="conditions" data-map-occurrences="${c.index}">${trial?trialScopeText(c.text,c.scope==='unknown'):(c.scope==='unknown'&&['booking','referral'].includes(c.type)?'Ambito da chiarire · ':'')+escapeHtml(c.text||'')} ${evidence('condition:'+c.index,c.evidence)}</li>`).join('')}</ul>`:'';
 const access=conditionList(conditions.filter(c=>c.type!=='audience'));
 const audience=conditionList(conditions.filter(c=>c.type==='audience'));
 const costValues={free:'Gratuito',paid:'A pagamento',contribution:'Con contributo',variable:'Variabile',unknown:'Da verificare'};
 const costText=c=>{const label=costValues[c.state],text=String(c.text||'').trim();return c.state==='unknown'&&text?text:label&&text&&label.toLocaleLowerCase()!==text.toLocaleLowerCase()?`${label} · ${text}`:label||text||'Da verificare';};
 const genericCostNote=c=>/^(?:(?:Ambito da chiarire(?: \(scheda condivisa\))?|Applicabilità da chiarire)\s*[:·]\s*)*Publisher gratuito:true; applicability\/conditions unresolved\.?$/i.test(String(c.text||'').trim());
 const costs=(d.costs||[]).map((c,i)=>trial
  ? `<div class="trial-card-copy" data-map-field="costs" data-map-occurrences="${i}">${trialScopeText(genericCostNote(c)?costValues[c.state]||'Da verificare':costText(c),c.scope==='unknown'||/^(?:Ambito|Applicabilità) da chiarire/i.test(c.text||''),genericCostNote(c)?c.text:'')} ${evidence('cost:'+i,c.evidence)}</div>`
  : `<p><strong>Costi:</strong> ${c.scope==='unknown'&&c.text?.startsWith('Ambito da chiarire')?'Applicabilità da chiarire · ':''}${escapeHtml(costValues[c.state]||c.text||'Da verificare')} ${evidence('cost:'+i,c.evidence)}</p>`).join('');
 const admission=trial?(access?`<h4 data-map-field-group="conditions">Indicazioni di accesso</h4>${access}`:'')+(costs?`<h4 data-map-field-group="costs">Costi</h4>${costs}`:''):access||costs?`<h4 data-map-field-group="conditions">Indicazioni di accesso</h4>${access}${costs}`:'';
 const variants=(d.variants||[]).filter(v=>v.field==='/service/description').map((v,i)=>`<details class="r2-variants"><summary>Altre descrizioni conservate dalle fonti</summary>${v.values.filter(text=>text!==d.description).map(text=>`<p>${escapeHtml(text)}</p>`).join('')}${evidence('variant:'+d.variants.indexOf(v),v.evidence)}</details>`).join('');
 const sites=(d.directory_sites||[]).length?`<h4>Sedi indicate dalla fonte</h4><ul class="r2-facts">${d.directory_sites.map((site,i)=>`<li>${escapeHtml(site.address||'Indirizzo non indicato')} ${evidence('site:'+i,site.evidence)}${site.contacts.length?`<ul>${site.contacts.map(c=>`<li>${escapeHtml(c.display||c.literal||c.value)}</li>`).join('')}</ul>`:''}</li>`).join('')}</ul><p>Le sedi conservano i recapiti locali; non attestano da sole servizi attivi.</p>`:'';
 return section(sectionId,'Informazioni',prestations+prose+variants+sites+admission+(audience?`<h4>Destinatari</h4>${audience}`:'')||'<p>La fonte non fornisce altre informazioni.</p>');
}

/** Describe only the purpose explicitly bound by the canonical timetable. */
function scheduleTitle(d,s){
 if(s.calendar_state&&!['weekly','recurring','regular'].includes(s.calendar_state))return 'Ricorrenze e condizioni';
 if(s.scope==='access'&&s.mode_label)return s.mode_label;
 if(s.scope==='access')return 'Colloquio di accesso'+(s.access_location?' · '+s.access_location:'');
 if(s.scope==='contact')return s.contact_refs?.length?'Contatto · '+s.contact_refs.map(ref=>d.contacts?.[Number(ref.split('/').pop())]?.display||d.contacts?.[Number(ref.split('/').pop())]?.value||'').join(', '):'Segreteria e contatti';
 const targets=s.prestation_refs||[s.scope_ref];
 const names=s.scope==='prestation'?targets.map(id=>d.prestations?.find(p=>p.prestation_id===id)?.label).filter(Boolean):[];
 return [s.audience,names.join(' e '),s.all_day?'Disponibilità H24 · ambito indicato dalla fonte':s.mode_label,s.shift,s.appointment_scope?'Appuntamento · ambito da chiarire':s.appointment_required===true?'Su appuntamento':s.appointment_required===false?'Senza appuntamento':null,s.scope==='enrolment'?'Iscrizioni':s.scope==='activity'?'Corso o percorso':null].filter(Boolean).join(' · ')||null;
}

/** Compact only runs of four or more adjacent declared weekdays. */
function weekdayLabel(values){
 const sorted=[...new Set(values)].sort((a,b)=>a-b),parts=[];
 for(let i=0;i<sorted.length;){let j=i;while(sorted[j+1]===sorted[j]+1)j++;
  if(j-i>=3)parts.push(days[sorted[i]-1]+'–'+days[sorted[j]-1]);
  else parts.push(...sorted.slice(i,j+1).map(n=>days[n-1]));i=j+1;
 }return parts.join(' · ');
}
const purpose=s=>JSON.stringify([s.scope,s.scope_ref,s.prestation_refs,s.valid_from,s.valid_to,s.review_state,s.audience,s.mode_label,s.shift,s.appointment_scope,s.appointment_required,s.access_location,s.all_day,s.calendar_state,s.contact_refs]);
/** Remove a literal weekly restatement only when every stated day and time matches known slots.
 * This is display deduplication, never extraction of opening facts from prose. */
function scheduleNote(text,intervals){
 const literal=String(text||'').trim();if(!literal)return '';
 const dayNames=['lunedì','martedì','mercoledì','giovedì','venerdì','sabato','domenica'];
 const dayNumber=value=>dayNames.findIndex(day=>day.startsWith(value.toLowerCase().slice(0,3)))+1;
 const range=/(?:da\s+)?(lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica|lun\b|mar\b|mer\b|gio\b|ven\b|sab\b|dom\b)\s*(?:a|al|[-–])\s*(lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica|lun\b|mar\b|mer\b|gio\b|ven\b|sab\b|dom\b)/gi;
 const stated=[];let rest=literal.replace(range,(whole,a,b)=>{const first=dayNumber(a),last=dayNumber(b);if(last<first)return whole;for(let i=first;i<=last;i++)stated.push(i);return '';});
 rest=rest.replace(/lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica|lun\b|mar\b|mer\b|gio\b|ven\b|sab\b|dom\b/gi,day=>{stated.push(dayNumber(day));return '';});
 const times=[];rest=rest.replace(/(\d{1,2})[:.](\d{2})\s*[-–]\s*(\d{1,2})[:.](\d{2})/g,(whole,a,b,c,d)=>{times.push(a.padStart(2,'0')+':'+b+'–'+c.padStart(2,'0')+':'+d);return '';});
 const declared=[...new Set(intervals.map(v=>v.weekday))].sort((a,b)=>a-b),given=[...new Set(stated)].sort((a,b)=>a-b);
 if(!times.length||JSON.stringify(given)!==JSON.stringify(declared)||JSON.stringify([...new Set(times)].sort())!==JSON.stringify([...new Set(intervals.map(clock))].sort()))return literal;
 return rest.replace(/^[\s:;,.·-]+|[\s:;,.·-]+$/g,'').trim();
}

/** Group equal slots within identical purposes; keep notes and every source occurrence. */
export function r2Hours(raw, {sectionId='orari',now=new Date(),timezone='Europe/Rome'}={}){
 const d=raw.r2_detail||{},schedules=d.schedules||[],groups=new Map();
 const normalized=s=>['delivery','service','prestation'].includes(s.scope)&&s.intervals?.length&&(!s.calendar_state||['weekly','recurring','regular'].includes(s.calendar_state))&&(!s.review_state||d.identity_resolved)&&!s.valid_from&&!s.valid_to;
 const notes=new Map();
 for(const [i,s] of schedules.entries()){
  const peers=schedules.filter(other=>normalized(other)&&purpose(other)===purpose(s));
  if(normalized(s)||!s.intervals?.length&&peers.length){
   const intervals=normalized(s)?s.intervals:peers.flatMap(other=>other.intervals),note=scheduleNote(s.text,intervals);
   if(!normalized(s)&&note===String(s.text||'').trim())continue;
   const key=purpose(s);if(!notes.has(key))notes.set(key,{text:new Set(),keys:[],evidence:[]});const entry=notes.get(key);if(note)entry.text.add(note);entry.keys.push(i);entry.evidence.push(...(s.evidence||[]));
  }
 }
 for(const [i,s] of schedules.entries()){
  const title=scheduleTitle(d,s),note=notes.get(purpose(s));
  if(normalized(s)){
   for(const v of s.intervals){
    const key=JSON.stringify([purpose(s),title,clock(v)]);
    if(!groups.has(key))groups.set(key,{text:clock(v),purpose:purpose(s),carryEnd:v.overnight||v.start>v.end?v.end:null,title,days:[],evidence:[],keys:[],note:null});
    const group=groups.get(key);group.days.push(v.weekday);group.evidence.push(...(s.evidence||[]));group.keys.push(i);
    if(note){group.note=note;group.keys.push(...note.keys);group.evidence.push(...note.evidence);}
   }
  }else if(!note?.keys.includes(i))groups.set('text:'+i,{text:s.text||s.intervals?.map(v=>`${days[v.weekday-1]} ${clock(v)}`).join('; ')||'Orario non indicato',title,days:[],evidence:s.evidence,keys:[i]});
 }
 const weekday=new Intl.DateTimeFormat('en-US',{timeZone:timezone,weekday:'short'}).format(now),today=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(weekday)+1;
 const previous=today===1?7:today-1;
 const todaySlots=[...groups.values()].flatMap(g=>[...(g.days.includes(today)?[g]:[]),...(g.days.includes(previous)&&g.carryEnd&&g.carryEnd!=='00:00'?[{title:g.title,text:'00:00–'+g.carryEnd}]:[])]),todayKnown=[...groups.values()].some(g=>g.days.length);
 const weeklyComplete=schedules.length>0&&schedules.every(s=>normalized(s)&&['service','delivery'].includes(s.scope)&&!s.appointment_required);
 const todayName=new Intl.DateTimeFormat('it',{timeZone:timezone,weekday:'long'}).format(now);
 const todayHtml=todayKnown?`<p class="r2-hours-today"><strong>Oggi, ${escapeHtml(todayName.charAt(0).toUpperCase()+todayName.slice(1))}:</strong> ${todaySlots.length?todaySlots.map(g=>escapeHtml((g.title?g.title+': ':'')+g.text)).join(', '):weeklyComplete?'Chiuso':'Orari non indicati'}</p>`:'';
 const unassigned=['mixed_parent_timetable_unassigned','source_timetable_attribution_pending'].some(code=>raw.normalization?.pending?.includes(code));
 const warning=schedules.some(s=>s.review_state)?'<h4>Orari discordanti</h4><p>Sono presenti indicazioni diverse. Verifica gli orari con il servizio.</p>':'';
 const variants=(d.variants||[]).filter(v=>v.field==='/schedules').map(v=>`<details class="r2-variants"><summary>Altri orari conservati dalle fonti</summary>${v.values.map(slots=>`<p>${escapeHtml(Array.isArray(slots)?[...new Set(slots.map(slot=>slot.text||''))].join('; '):typeof slots==='string'?slots:JSON.stringify(slots))}</p>`).join('')}${evidence('variant:'+d.variants.indexOf(v),v.evidence)}</details>`).join('');
 const preference=d.source_preference?`<p>Orari di riferimento: ${escapeHtml(d.source_preference.source)}.</p>`:'';
 const weekly=new Map();
 for(const [key,g] of groups){
  const rowKey=g.days.length?JSON.stringify([g.purpose,g.title,[...new Set(g.days)].sort((a,b)=>a-b)]):key;
  if(!weekly.has(rowKey))weekly.set(rowKey,{...g});
  else{const row=weekly.get(rowKey);row.text+=', '+g.text;row.keys.push(...g.keys);row.evidence.push(...g.evidence);}
 }
 const renderedNotes=new Set();
 return section(sectionId,'Orari',preference+variants+warning+`<div data-map-field-group="schedules">`+todayHtml+(weekly.size?[...weekly.values()].map(g=>{
  const note=g.note&&!renderedNotes.has(g.note)?[...g.note.text].map(text=>`<p class="r2-hours-note">${escapeHtml(text)}</p>`).join(''):'';if(g.note)renderedNotes.add(g.note);
  return `<div class="r2-hours-row" data-map-field="schedules" data-map-occurrences="${[...new Set(g.keys)].join(',')}">${g.title?`<h4>${escapeHtml(g.title)}</h4>`:''}<p>${g.days.length?`<strong>${weekdayLabel(g.days)}</strong> `:''}${escapeHtml(g.text)} ${evidence('schedule:'+g.keys.join(','),g.evidence)}</p>${note}</div>`;
 }).join(''):unassigned?'<p>Orari presenti nella fonte, da attribuire a questo servizio.</p>':'<p>Orari non indicati.</p>')+'</div>');
}

// A service may list both its own page and its provider's home page.
// A path alone is insufficient to identify a service on a directory or social site.
function websiteLabel(c, contacts) {
 if (c.channel !== 'website') return;
 let url;
 try { url = new URL(c.value); } catch { return; }
 const host = url.hostname.replace(/^www\./, '');
 if (!/^https?:$/.test(url.protocol) || /(^|\.)(facebook\.com|instagram\.com|wa\.me|youtube\.com|scuolemigranti\.org)$/.test(host)) return;
 if (url.pathname === '/' && !url.search && !url.hash) {
  const hasServicePage = contacts.some(other => {
   if (other.channel !== 'website' || other.owner !== 'service') return false;
   try {
    const page = new URL(other.value);
    return page.hostname.replace(/^www\./, '') === host && page.pathname !== '/';
   } catch { return false; }
  });
  if (c.owner === 'organization' || hasServicePage) return 'Sito dell’ente';
 } else if (c.owner === 'service' && /\/(?:pagina-|servizi?\/|services\/|attivita\/|corso-|corsi-|scuola-|sportell[oi]|centro-di-|progetto\/)/i.test(url.pathname) && !/\.pdf$/i.test(url.pathname)) {
  return 'Pagina del servizio';
 }
}

/** Equal direct contact representations share one action and retain all quotations. */
export function r2Contacts(raw,renderContact, {sectionId='contatti'}={}){
 const groups=new Map();
 for(const [i,c] of (raw.r2_detail?.contacts||[]).entries()){
  const key=JSON.stringify([c.channel,c.value]);if(!groups.has(key))groups.set(key,{...c,keys:[],evidence:[],purposes:[]});groups.get(key).keys.push(i);groups.get(key).evidence.push(...c.evidence);if(c.purpose&&!['unknown','narrative owner unresolved','source organization page'].includes(c.purpose))groups.get(key).purposes.push(c.purpose);
 }
 const labels={phone:'Telefono',email:'E-mail',website:'Sito web',other:'Contatto'};
 return section(sectionId,'Contatti',groups.size?`<div class="r2-contacts">${[...groups.values()].map(c=>{
  const value=c.display||c.literal||c.value,href=c.channel==='phone'&&/^\+?[0-9]{6,15}$/.test(c.value)?'tel:'+c.value:c.channel==='email'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.value)?'mailto:'+c.value:c.channel==='website'&&/^https?:\/\//i.test(c.value)?c.value:null;
  const contact={type:c.channel,value,label:value,source_note:[...new Set(c.purposes)].join(' · '),dial:c.channel==='phone'&&href?c.value:null};
  return `<div class="r2-contact-row" data-map-field="contacts" data-map-occurrences="${c.keys.join(',')}">${href&&renderContact?renderContact(contact, websiteLabel(c, raw.r2_detail.contacts)):`<p>${escapeHtml(value)}<small>${labels[c.channel]||'Contatto'}</small></p>`}${evidence('contact:'+c.keys.join(','),c.evidence)}</div>`;
 }).join('')}</div>`:'<p>Contatti non indicati.</p>');
}

/** Attribution appears once, with evidence available through the adjacent controls. */
export function r2Sources(raw){
 return section('fonti','Fonti',`<ul>${(raw.r2_detail?.sources||[]).map(source=>`<li><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.name)}</a>${source.scope==='organization'?' · dati dell’ente':''}</li>`).join('')}</ul><p class="source-note">Catalogo provvisorio. Orari e posizioni derivano dalle fonti; verifica con chi eroga il servizio.</p>`);
}

/** Resolve a compact evidence button to literal source quotations, not debug identifiers. */
function observations(raw,key){
 const d=raw.r2_detail||{};
 if(key==='description')return d.description_evidence||[];
 if(key.startsWith('variant:'))return d.variants?.[Number(key.split(':')[1])]?.evidence||[];
 if(key.startsWith('site:'))return d.directory_sites?.[Number(key.split(':')[1])]?.evidence||[];
 const [kind,indexes]=key.split(':'),sectionKey={prestation:'prestations',activity:'activities',condition:'conditions',cost:'costs',contact:'contacts',schedule:'schedules'}[kind];
 return unique(indexes.split(',').flatMap(i=>d[sectionKey]?.[Number(i)]?.evidence||[]));
}

/** Native dialog provides keyboard/Escape/focus return and follows the service lifecycle. */
export function bindR2Evidence(root,raw,signal){
 root.querySelectorAll('dialog.r2-evidence-dialog').forEach(node=>node.remove());
 for(const button of root.querySelectorAll('[data-r2-evidence]'))button.addEventListener('click',()=>{
  const items=observations(raw,button.dataset.r2Evidence),dialog=document.createElement('dialog');dialog.className='r2-evidence-dialog';dialog.setAttribute('aria-labelledby','r2-evidence-title');
  const note=button.dataset.moderationSourceNote;
  dialog.innerHTML=`<header><h2 id="r2-evidence-title">Osservazioni originali</h2><button type="button" aria-label="Chiudi osservazioni">×</button></header>${note?`<p><strong>Nota redazionale</strong> · ${escapeHtml(note)}</p>`:''}${items.map((item,i)=>/^https?:\/\//.test(item.url||'')?
    `<article><a href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.source)}</a></article>`:
    `<article><h3>${i+1}. ${escapeHtml(item.source)}</h3><pre>${escapeHtml(item.text)}</pre>${item.truncated?'<p>Estratto abbreviato; il riferimento conserva l’originale completo.</p>':''}<details><summary>Riferimento originale</summary><p>${escapeHtml(item.artifact)}</p><code>${escapeHtml(item.locator)}</code></details></article>`).join('')}`;
  document.body.append(dialog);dialog.querySelector('button').onclick=()=>dialog.close();dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>{dialog.remove();if(button.isConnected)button.focus();},{once:true});
  signal?.addEventListener('abort',()=>dialog.remove(),{once:true});dialog.showModal();dialog.querySelector('button').focus();
 },{signal});
}
