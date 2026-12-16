import {setupQueues} from './catalogue-queues.js';
import {setupNewServices} from './new-services.js';
let queues;
import {createPresentation} from '/static/js/features/services/presentation.js';
import {bindR2Evidence} from '/static/js/features/services/r2-card.js';
import {createAgentQueue,publicCopy} from './agent-queue.js';
import {createReviewWorkflow} from './review-workflow.js';
import {createIdentityReview} from './identity-review.js';
import {STRUCTURED,stable,renderEditors,editStructured,structuredAction,editConcept,syncContacts,qualifyCostDisplay,preserveScheduleText,courseScheduleGroups,messagingAction,weeklyHoursMarkup,parseWeeklyIntervals} from './structured-fields.js';
import {bindSourceControls,decorateValueProvenance,draftLinks,provenanceHistory,cardWebSources,webCitationIndex} from './provenance.js';

const $=id=>document.getElementById(id);
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const agent=createAgentQueue({escape,inlineDiff});
bindSourceControls(document,()=>agent.state().evidence_sources||{},escape);
const storageKey='egi-moderation-prototype-v1';
const viewsKey='egi-moderation-subsets-v1';
const statuses={active:'Attivo',temporarily_closed:'Temporaneamente chiuso',inactive:'Inattivo',defunct:'Cessato',unknown:'Non noto'};
const filterIds=['search','publication','service-status','review','proposals','category','source','problem','sort','queue-origin','review-batch','agent-origin'];
let catalogue, rows=[], selected=null, original=null, draft=null, page=0, dirty=false, saving=false, pendingEvents=[], evidenceController;
let saved={};
let views=[];
const workflow=createReviewWorkflow({escape,agent,visibleIds:()=>visibleRows().map(r=>r.id),draft:()=>draft,isDirty:()=>dirty,refresh:async()=>{await agent.load();queues.refresh();list();if(selected)await open(selected);},message:text=>{$('message').textContent=text;}});
workflow.init();
const identity=createIdentityReview({escape,agent,isDirty:()=>dirty,renderCards:renderIdentityCards,refresh:async()=>{await agent.load();queues.refresh();list();if(selected)await open(selected);},message:text=>{$('dup-message').textContent=text;}});
identity.init();
try{saved=JSON.parse(localStorage.getItem(storageKey)||'{}');}catch{saved={};}
try{const stored=JSON.parse(localStorage.getItem(viewsKey)||'[]');if(Array.isArray(stored))views=stored.filter(v=>v&&typeof v.name==='string'&&typeof v.id==='string'&&v.filters);}catch{views=[];}
const hash=s=>[...s].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0);
const meta=row=>{
 const seed=hash(row.id),local=agent.has(row.id)?agent.saved(row.id):saved[row.id];
 if(agent.has(row.id))return {...agent.metadata(row.id),publication:local.public_revision?'Pubblicato':'Non pubblicato',status:local.edits?.operational_status??row.status,name:local.edits?.name??row.name,address:local.edits?.address??row.address};
 if(catalogue.isolated_run)return {publication:'Non collegata',review:'Nessuna revisione',hasProposals:false,pending:false,status:row.status,name:row.name,address:row.address};
 return {publication:local?.publication??(seed%4===0?'Non pubblicato':'Pubblicato'),review:local?.review || (seed%3===0?'Da esaminare':seed%7===0?'In lavorazione':'Nessuna revisione'),
  hasProposals:seed%3===0, pending:seed%3===0 && (!local?.choices?.description||local.choices.description==='deferred'),
  status:local?.edits?.operational_status??row.status,name:local?.edits?.name??row.name,address:local?.edits?.address??row.address};
};
const renderer=createPresentation({snapshot:()=>({lang:'it',userLoc:null,categories:catalogue.categories,languages:[],categoryTranslations:[]}),context:{profile:{timezone:'Europe/Rome'},view:{mode:'2d'}},translate:(key,values,fallback)=>fallback||key});

function problems(row,local=saved[row.id]){
 if(agent.has(row.id))return agent.issues(row.id,local?.agentDecisions?local:undefined);
 if(catalogue.isolated_run)return [];
 const result=[];
 const examples=[['Nome ente errato','ente'],['Numero errato','contatti'],['Prestazione non confermata','info']];
 const [label,target]=examples[hash(row.id)%examples.length];
 if(hash(row.id)%11===0&&!local?.issueDecisions?.interpretation)result.push({code:'interpretation',rank:2,label,target});
 const missing=local?.edits?!(local.edits.description||'').trim():row.description_missing;
 if(missing)result.push({code:'description',rank:1,label:'Descrizione mancante',detail:'La descrizione è vuota. La completezza editoriale ha precedenza inferiore a un errore di interpretazione.'});
 return result;
}
function visibleRows(ignoreProblem=false){
 const query=$('search').value.toLocaleLowerCase('it');
 return rows.filter(row=>{const m=meta(row);return (!query||[m.name,m.address,...row.sources].join(' ').toLocaleLowerCase('it').includes(query))
  && (!$('publication').value||m.publication===$('publication').value)
  && (!$('service-status').value||m.status===$('service-status').value)
  && (!$('review').value||m.review===$('review').value)
  && (!$('proposals').value||m.pending===($('proposals').value==='yes'))
  && (!$('category').value||String(row.category?.id)===$('category').value)
  && (!$('source').value||row.sources.includes($('source').value))
  && (!$('queue-origin').value||agent.reviewed(row.id))
  && (!$('review-batch').value||agent.inBatch(row.id,$('review-batch').value))
  && (!$('agent-origin').value||($('agent-origin').value==='reviewer'?agent.sourceInfo(row.id).reviewer:$('agent-origin').value==='deduplicator'?agent.sourceInfo(row.id).deduplicator:$('agent-origin').value==='both'?agent.sourceInfo(row.id).reviewer&&agent.sourceInfo(row.id).deduplicator:agent.sourceInfo(row.id).reconcile))
  && (ignoreProblem||!$('problem').value||($('problem').value==='none'?!problems(row).length:problems(row).some(p=>p.code===$('problem').value)));
 }).sort((a,b)=>($('sort').value==='priority'?Math.max(0,...problems(b).map(p=>p.rank))-Math.max(0,...problems(a).map(p=>p.rank)):0)||meta(a).name.localeCompare(meta(b).name,'it')||a.id.localeCompare(b.id));
}
function list(){
 $('agent-origin').value='';const batch=$('review-batch').value;$('review-batch').innerHTML='<option value="">Tutti i gruppi di revisione</option>'+Object.values(agent.state().review_batches||{}).map(b=>`<option value="${escape(b.batch_id)}">${escape(b.title)}</option>`).join('');$('review-batch').value=batch;
 const filtered=visibleRows(),pages=Math.max(1,Math.ceil(filtered.length/12));page=Math.min(page,pages-1);
 $('count').textContent=`${filtered.length.toLocaleString('it')} di ${rows.length.toLocaleString('it')} servizi`;
 $('results').innerHTML=filtered.slice(page*12,page*12+12).map(row=>{const m=meta(row),issues=problems(row);return `<button class="result" data-id="${escape(row.id)}" aria-current="${row.id===selected}"><strong>${escape(m.name)}</strong><small>${escape(m.address||'Sede non indicata')}</small><small>${escape(row.sources.join(' · '))}</small><span class="row-tags"><span class="tag">${m.publication}</span><span class="tag">${escape(statuses[m.status]||m.status)}</span><span class="tag">${m.review}</span>${m.pending?`<span class="tag proposal">${m.pendingCount||1} ${(m.pendingCount||1)===1?'proposta':'proposte'}</span>`:''}${issues.map(p=>`<span class="tag priority-${p.rank}">${(p.rank===2?'Alta':'Bassa')+' · '+escape(p.label)+(p.real?'':p.rank===2?' · demo':'')}</span>`).join('')}</span></button>`;}).join('');
 $('page').textContent=`${page+1} / ${pages}`;$('prev').disabled=page===0;$('next').disabled=page===pages-1;
 if(selected && !filtered.some(r=>r.id===selected))$('message').textContent='La scheda aperta è fuori dal sottoinsieme corrente; rimane disponibile per completare il lavoro.';
 const scope=visibleRows(true);
 $('problem-counts').innerHTML=[['interpretation','Correttezza / conflitti'],['description','Bassa · descrizione mancante']].map(([code,label])=>`<button data-problem="${code}" aria-pressed="${$('problem').value===code}">${label} <strong>${scope.filter(r=>problems(r).some(p=>p.code===code)).length}</strong></button>`).join('');
}
function viewControls(){
 const current=$('saved-view').value;
 $('saved-view').innerHTML='<option value="">Scegli un sottoinsieme…</option>'+views.map(v=>`<option value="${escape(v.id)}">${escape(v.name)}</option>`).join('');
 $('saved-view').value=current;
}
function persistViews(next,message){
 try{localStorage.setItem(viewsKey,JSON.stringify(next));views=next;viewControls();$('view-message').textContent=message;return true;}
 catch{$('view-message').textContent='Salvataggio locale non disponibile. I sottoinsiemi precedenti sono conservati.';return false;}
}
function editsOf(raw){
 return {name:raw.name,description:raw.r2_detail?.description||raw.description||'',address:raw.place?.address||'',operational_status:raw.operational_status||'unknown',...(agent.has(raw.id)?{phones:[...new Set((raw.r2_detail?.contacts||[]).filter(c=>c.channel==='phone').map(c=>c.value))],...Object.fromEntries(STRUCTURED.map(field=>[field,structuredClone(raw.r2_detail?.[field]||[])]))}:{})};
}
function applyEdits(raw,edits){
 const next=structuredClone(raw);next.name=edits.name;next.service_title=edits.name;next.facility_name=edits.name;
 next.description=edits.description;next.place={...next.place,address:edits.address};next.operational_status=edits.operational_status;
 if(edits.address!==editsOf(raw).address){
  next.place={address:edits.address,geometry:null};
  next.preview_places=edits.address?[{address:edits.address,latitude:null,longitude:null}]:[];
  next.preview_has_own_coordinates=false;
 }
 if(next.r2_detail && edits.description!==editsOf(raw).description){next.r2_detail.description=edits.description;next.r2_detail.description_evidence=[];}
 if(agent.has(raw.id)){
  const baseline=editsOf(raw);next.r2_detail??={};
  for(const field of STRUCTURED)if(stable(edits[field])!==stable(baseline[field]))next.r2_detail[field]=structuredClone(edits[field]).map(row=>({...row,evidence:row.evidence||[]}));
  if(stable(edits.prestations)!==stable(baseline.prestations))next.offers=edits.prestations.map(p=>({code:p.code,label:p.label,need:p.category}));
  if(stable(edits.contacts)!==stable(baseline.contacts))next.contacts=edits.contacts.map(c=>({type:c.channel,value:c.value,label:c.display||c.value,purpose:c.purpose,dial:c.channel==='phone'&&/^\+?\d{6,15}$/.test(c.value)?c.value:null}));
  if(stable(edits.schedules)!==stable(baseline.schedules)){
   next.canonical_opening=null;next.hours_display=null;if(next.summary)next.summary={...next.summary,phone_h24:false,physical_note:''};
  }
 }

 return next;
}
function samePhones(a,b){return JSON.stringify(a)===JSON.stringify(b);}
function proposal(){
 const labels=[...new Set((original.offers||[]).map(o=>o.label))];
 const text=editsOf(original).description;
 return {field:'description',value:`${labels.length?'Prestazioni: '+labels.join(', ')+'.\n\n':''}${text}`.trim()||original.name,
  reason:'Esempio di riscrittura editoriale: mette in apertura le prestazioni già presenti nella scheda. Non aggiunge informazioni verificate.'};
}
/** Escape a bounded word-level comparison; preserve the exact text on both sides. */
// Keep each interval's evidence button. Equal day labels alone do not prove equal scope.
function groupHours(root,raw){
 let last=null;
 for(const row of root.querySelectorAll('.r2-hours-row')){
  if(row.closest('.course-originals')||row.querySelector('.course-originals')){last=null;continue;}
  const line=row.querySelector('p'),days=line?.querySelector('strong');
  const keys=line?.querySelector('[data-r2-evidence]')?.dataset.r2Evidence;
  if(!days||!/^schedule:[0-9,]+$/.test(keys||'')){last=null;continue;}
  const slots=keys.slice(9).split(',').map(i=>raw.r2_detail?.schedules?.[i]);
  if(slots.some(s=>!s||s.valid_from||s.valid_to||s.calendar_state)){last=null;continue;}
  const key=stable([days.textContent,row.querySelector('h4')?.textContent||'',
   [...new Set(slots.map(({intervals,text,evidence,notes,...qualifications})=>stable(qualifications)))].sort()]);
  if(slots.some(s=>s.review_state==='conflicting'))line.insertAdjacentHTML('beforeend',conflictingHours);
  if(last?.key===key&&last.row===row.previousElementSibling){
   if(!last.bands){
    const first=document.createElement('span'),bands=document.createElement('span');
    while(last.days.nextSibling)first.append(last.days.nextSibling);
    bands.className='weekly-hours-bands';
    bands.append(first);
    last.line.classList.add('weekly-hours');
    last.line.append(bands);
    last.bands=bands;
   }
   days.remove();
   const band=document.createElement('span');
   band.append(...line.childNodes);
   last.bands.append(band);
   const time=part=>part.textContent.match(/\b\d{2}:\d{2}/)?.[0]||'';
   for(const part of [...last.bands.children].sort((a,b)=>time(a).localeCompare(time(b))))last.bands.append(part);
   row.remove();
  }else last={key,row,line,days};
 }
}
const conflictingHours=' <span class="schedule-source-conflict">Fonte discordante</span>';
function inlineDiff(before,after){
 const a=String(before??'').match(/[^\n]*\n|[^\n]+$/g)||[],b=String(after??'').match(/[^\n]*\n|[^\n]+$/g)||[];
 let first=0,last=0;
 while(first<a.length&&first<b.length&&a[first]===b[first])first++;
 while(last<a.length-first&&last<b.length-first&&a[a.length-1-last]===b[b.length-1-last])last++;
 const left=a.slice(first,a.length-last),right=b.slice(first,b.length-last),parts=[];
 const add=(kind,text)=>{if(!text)return;const previous=parts.at(-1);if(previous?.kind===kind)previous.text+=text;else parts.push({kind,text});};
 add('same',a.slice(0,first).join(''));
 if(left.length*right.length>250000){add('del',left.join(''));add('ins',right.join(''));}
 else{
  const width=right.length+1,table=new Uint16Array((left.length+1)*width);
  for(let i=left.length-1;i>=0;i--)for(let j=right.length-1;j>=0;j--)table[i*width+j]=left[i]===right[j]?1+table[(i+1)*width+j+1]:Math.max(table[(i+1)*width+j],table[i*width+j+1]);
  let i=0,j=0;
  while(i<left.length||j<right.length){
   if(i<left.length&&j<right.length&&left[i]===right[j]){add('same',left[i]);i++;j++;}
   else if(i<left.length&&(j===right.length||table[(i+1)*width+j]>=table[i*width+j+1]))add('del',left[i++]);
   else add('ins',right[j++]);
  }
 }
 add('same',last?a.slice(a.length-last).join(''):'');
 return parts.map(part=>part.kind==='same'?escape(part.text):`<${part.kind} class="line-change">${escape(part.text)}</${part.kind}>`).join('')||'<span class="small">Non indicata</span>';
}
function markChanged(){dirty=true;$('dirty').textContent='Modifiche da salvare';badges();}
function badges(){
 const row=rows.find(r=>r.id===selected),m=meta(row);
 $('selected-title').textContent=draft.edits.name;
 $('badges').innerHTML=`<span class="tag">${agent.has(selected)?'Community · revisione':draft.publication+' · simulato'}</span><span class="tag">Servizio: ${escape(statuses[draft.edits.operational_status]||draft.edits.operational_status)}</span><span class="tag">Revisione: ${escape(draft.review)}</span>${row.pending?'<span class="tag proposal">Lotto locale in attesa</span>':''}`;
 const published=draft.publication==='Pubblicato'&&draft.publishedVersion===JSON.stringify(draft.edits);
 $('publish').disabled=dirty||draft.review!=='Approvata'||published;
 $('publish').textContent=published?'Già pubblicato · simulazione':draft.publication==='Pubblicato'?'Pubblica aggiornamento · simulazione':'Pubblica · simulazione';
 if(agent.has(selected)){$('publish').disabled=true;$('publish').textContent='Pubblicazione non collegata';}
}
function serviceProblems(){
 $('review-summary').innerHTML=workflow.summary(selected);
 $('related-services').innerHTML=queues.context(rows.find(r=>r.id===selected));
 const row=rows.find(r=>r.id===selected),items=problems(row,draft);
 if(agent.has(selected)){
  $('service-problems').innerHTML='<h3>Segnalazioni del revisore</h3>'+[2,1].map(rank=>{const group=items.filter(p=>p.rank===rank);return group.length?`<div class="problem-line"><span class="tag priority-${rank}">${rank===2?'Alta':'Bassa'}</span><ul>${group.map(p=>`<li><button class="problem-link" data-issue="inspect" data-target="${escape(p.target)}">${escape(p.label)}${p.stale?' · superata':''}</button></li>`).join('')}</ul></div>`:'';}).join('')+(!items.length?'<span class="small">Nessuna segnalazione aperta nel perimetro esaminato.</span>':'');return;
 }
 $('service-problems').innerHTML='<h3>Problemi</h3>'+[2,1].map(rank=>{const group=items.filter(p=>p.rank===rank);return group.length?`<div class="problem-line"><span class="tag priority-${rank}">${rank===2?'Alta':'Bassa'}</span><ul>${group.map(p=>`<li><button class="problem-link" data-issue="${p.code==='description'?'description':'inspect'}" data-target="${escape(p.target||'info')}">${p.label}${rank===2?' <small>· demo</small>':''}</button></li>`).join('')}</ul>${rank===2?'<button class="quiet" data-issue="resolve">Segna verificato</button>':''}</div>`:'';}).join('')+(!items.length?'<span class="small">Nessun problema segnalato.</span>':'')+(draft.issueDecisions?.interpretation?'<button class="quiet" data-issue="reopen">Riapri verifica · demo</button>':'');
}
/** Reserve compact annotation slots beside the matching native information fields. */
function proposalSlots(info){
 const needed=new Set(agent.findings(selected).flatMap(f=>f.options.flatMap(o=>Object.keys(o.changes||{[f.target]:o.value}))));
 for(const key of queues.extraFields(selected))needed.add(key);
 const heading=text=>[...info.querySelectorAll('h4')].find(node=>node.textContent===text);
 const slot=(key,title,anchor)=>{
  const node=document.createElement('div');node.dataset.proposalSlot=key;
  if(anchor)anchor.after(node);else{const h=document.createElement('h4');h.textContent=title;info.append(h,node);}
 };
 if(needed.has('prestations'))slot('prestations','Prestazioni',info.querySelector('.r2-prestations')||heading('Prestazioni'));
 if(needed.has('conditions')){
  for(const [key,title] of [['access','Indicazioni di accesso'],['audience','Destinatari']]){
   const h=heading(title),list=h?.nextElementSibling;
   slot(key,title,list?.matches('ul.r2-facts')?list:h);
  }
 }
 if(needed.has('costs'))slot('costs','Costi',[...info.querySelectorAll('p')].filter(p=>p.querySelector('strong')?.textContent==='Costi:').map(p=>p.nextElementSibling?.matches('.cost-details')?p.nextElementSibling:p).at(-1));
 if(needed.has('operational_status'))slot('operational_status','Stato del servizio',null);
}
// Keep the stored contact untouched. Project explicit chat channels to clickable card rows.
function renderCardContacts(raw,poi){
 const rendered=renderer.renderContactsSection(poi);
 const contacts=raw.r2_detail?.contacts||[];
 if(!contacts.length)return rendered;
 const groups=new Map();
 for(const contact of contacts){
  const key=JSON.stringify([contact.channel,contact.value]);
  if(!groups.has(key))groups.set(key,{contact,actions:new Map(),purposes:new Set(),sourceNotes:new Set()});
  const note=contact.purpose?.match(/\s*\((presente in PDF[^()]*)\)\s*$/i);
  if(note)groups.get(key).sourceNotes.add(note[1]);
  const purpose=(note?contact.purpose.slice(0,note.index):contact.purpose)?.trim().replace(/^Tel\.\s+uffici\b/i,'Uffici');
  if(purpose&&!['unknown','unknown_service','narrative owner unresolved','source organization page'].includes(purpose)){
   groups.get(key).purposes.add(purpose);
  }
  const action=messagingAction(contact);
  if(action)groups.get(key).actions.set(action.title,action);
 }
 const template=document.createElement('template');
 template.innerHTML=rendered;
 const rows=template.content.querySelectorAll('.r2-contact-row');
 if(rows.length!==groups.size)return rendered;
 const entries=[...groups].map(([key,{contact,actions,purposes,sourceNotes}],index)=>{
  const row=rows[index];
  row.dataset.contactKey=key;
  const label=row.querySelector('.contact-row-text small,.r2-contact-row > p > small');
  if(label&&purposes.size)label.textContent=[...purposes].join(' · ');
  const marker=row.querySelector('[data-r2-evidence]');
  if(marker&&sourceNotes.size)marker.dataset.moderationSourceNote=[...sourceNotes].join(' · ');
  if(actions.size){
   const links='<div class="messaging-actions">'+[...actions.values()].map(({title,href})=>
    `<a class="contact-row messaging-contact" href="${escape(href)}" target="_blank" rel="noopener noreferrer">${title}</a>`).join('')+'</div>';
   const content=row.querySelector('p,.contact-list');
   if(content)content.outerHTML=links;
   else row.insertAdjacentHTML('afterbegin',links);
  }else if(contact.channel==='website'){
   const label=row.querySelector('.contact-row-value');
   const href=row.querySelector('a[href]')?.getAttribute('href');
   if(label&&href&&/^https?:\/\//i.test(href)){
    const url=new URL(href);
    const route=(url.pathname==='/'?'':url.pathname)+url.search+url.hash;
    if(route)label.textContent=url.hostname.replace(/^www\./,'')+route;
   }
  }
  const rank=contact.channel==='phone'?0:actions.size?1:contact.channel==='email'?2:contact.channel==='website'?3:4;
  return {row,rank};
 });
 const host=rows[0]?.parentElement;
 if(host)for(const {row} of entries.sort((a,b)=>a.rank-b.rank))host.append(row);
 return template.innerHTML;
}
function cardMarkup(raw,{keepScheduleText=false}={}){
 const poi=renderer.normalizePublicService(raw);
 const info={...poi,raw:{...poi.raw,moderationPresentation:true}};
 return renderer.renderServiceHeader(poi)+qualifyCostDisplay(renderer.renderInfoSection(info),raw.r2_detail?.costs||[],escape,{compact:true})+
  renderer.renderHoursSection(keepScheduleText?preserveScheduleText(poi):poi)+renderCardContacts(raw,poi)+renderer.renderSourcesSection(poi);
}
function consolidateCourseRows(root,raw){
 for(const group of courseScheduleGroups(raw.r2_detail||{})){
  const candidates=[...root.querySelectorAll('.r2-hours-row')];
  const matched=new Set();
  const rows=group.indexes.map(index=>{
   const cited=root.querySelector('[data-r2-evidence="schedule:'+index+'"]')?.closest('.r2-hours-row');
   const row=cited||candidates.find(node=>!matched.has(node)&&node.querySelector('h4')?.textContent==='Corso o percorso'&&
    node.querySelector('p')?.textContent.trim()===raw.r2_detail.schedules[index].text?.trim());
   if(row)matched.add(row);
   return row;
  });
  if(rows.some(row=>!row))continue;
  const details=document.createElement('details');
  details.className='r2-variants course-originals';
  const heading=document.createElement('summary');
  heading.textContent='Formulazioni originali';
  details.append(heading);
  const summary=document.createElement('div');
  summary.className='r2-hours-row';
  const line=document.createElement('p');
  const title=document.createElement('strong');
  title.textContent='Corsi '+group.title;
  line.append(title,' · '+group.label);
  const count=new Set(group.indexes.flatMap(index=>(raw.r2_detail.schedules[index].evidence||[]).map(ref=>ref.id))).size;
  if(count){
   const ref=document.createElement('button');
   ref.type='button';ref.className='r2-evidence';
   ref.dataset.r2Evidence='schedule:'+group.indexes.join(',');
   ref.textContent='['+count+']';ref.setAttribute('aria-label','Mostra le fonti della fascia');
   line.append(' ',ref);
  }
  summary.append(line,details);
  rows[0].before(summary);
  for(const row of rows)details.append(row);
  for(const index of new Set(group.activityIndexes)){
   const original=root.querySelector('[data-r2-evidence="activity:'+index+'"]')?.closest('p.source-hours-text');
   if(original)details.append(original);
  }
 }
}
function preferStructuredHours(root,raw){
 const rows=[...root.querySelectorAll('.r2-hours-row')].filter(row=>!row.closest('.course-originals')&&!row.querySelector('.course-originals'));
 const used=new Set();
 for(const [index,schedule] of (raw.r2_detail?.schedules||[]).entries()){
  if(schedule.calendar_state)continue;
  const conflict=schedule.review_state==='conflicting';
  const intervals=schedule.intervals?.length?schedule.intervals:
   conflict&&/ da confermare prima di andare\.$/i.test(schedule.text||'')?parseWeeklyIntervals(schedule.text.replace(/ da confermare prima di andare\.$/i,'')):null;
  if(!intervals?.length)continue;
  const line=rows.find(row=>!used.has(row)&&row.querySelector('[data-r2-evidence="schedule:'+index+'"]'))?.querySelector('p')||
   rows.find(row=>!used.has(row)&&schedule.text?.trim()&&row.querySelector('p')?.textContent.trim()===schedule.text.trim())?.querySelector('p');
  if(!line||line.querySelector('strong'))continue;
  const row=line.closest('.r2-hours-row');
  used.add(row);
  const marker=line.querySelector('.r2-reference,[data-r2-evidence]');
  const extra=[schedule.text,...(schedule.constraints||[])].filter(Boolean);
  line.innerHTML=weeklyHoursMarkup(intervals,escape)+(conflict?conflictingHours:'');
  if(schedule.appointment_required&&!row.querySelector('h4')?.textContent.includes('appuntamento'))line.append(' · Su appuntamento');
  if(marker)line.append(' ',marker);
  if(extra.length){
   const details=document.createElement('details'),summary=document.createElement('summary'),text=document.createElement('p');
   details.className='course-originals';summary.textContent='Indicazione originale e condizioni';
   text.textContent=[...new Set(extra)].join(' · ');
   details.append(summary,text);row.append(details);
  }
 }
}
function showCardCitations(root,fields,links,findings){
 const section=root.querySelector('#sec-fonti');
 const sources=agent.state().evidence_sources||{};
 const index=webCitationIndex(fields,links,sources,findings);
 const html=cardWebSources(fields,links,sources,escape,findings,index);
 if(section&&html)(section.querySelector('.source-note')||section.lastElementChild).insertAdjacentHTML('beforebegin',html);
 decorateValueProvenance(root,fields,links,sources,escape,index);
}
function bindCardEvidence(root,raw,signal){
 bindR2Evidence(root,raw,signal);
 for(const row of root.querySelectorAll('[data-cost-note]')){
  row.querySelector('[data-cost-alert]')?.addEventListener('click',event=>{
   const trigger=event.currentTarget,dialog=document.createElement('dialog');
   dialog.className='provenance-dialog';
   dialog.setAttribute('aria-label','Avviso sul costo');
   dialog.innerHTML='<header><h2>Avviso sul costo</h2><button type="button" aria-label="Chiudi">×</button></header><p>'+escape(row.dataset.costNote)+'</p>';
   document.body.append(dialog);
   dialog.querySelector('button').onclick=()=>dialog.close();
   dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus();},{once:true});
   signal?.addEventListener('abort',()=>dialog.remove(),{once:true});
   dialog.showModal();
  },{signal});
 }
}
const previewEvidence=new WeakMap();
function renderProposalPreview(button,show=false){
 const dialog=button?.closest('dialog'),host=dialog?.querySelector('.proposal-preview');
 if(!host)return;
 const values=agent.projectedEdits(button,draft);
 if(!values)return;
 const raw=applyEdits(original,values);
 host.innerHTML='<h3>Come apparirà la scheda</h3>'+cardMarkup(raw,{keepScheduleText:stable(values.schedules)!==stable(editsOf(original).schedules)});
 consolidateCourseRows(host,raw);
 groupHours(host,raw);
 preferStructuredHours(host,raw);
 const finding=agent.findings(draft.serviceId).find(f=>f.finding_id===button.closest('[data-agent-finding]').dataset.agentFinding);
 const proposed=(finding?.assertions||[]).filter(assertion=>assertion.proposal.option_id===button.dataset.option);
 showCardCitations(host,values,[...draftLinks(draft,agent.state()),...proposed.map(assertion=>({assertion}))],finding?[finding]:[]);
 for(const node of host.querySelectorAll('[id]'))node.id='proposal-preview-'+node.id;
 host.hidden=false;
 previewEvidence.get(host)?.abort();
 const controller=new AbortController();
 previewEvidence.set(host,controller);
 evidenceController.signal.addEventListener('abort',()=>controller.abort(),{once:true,signal:controller.signal});
 bindCardEvidence(host,raw,controller.signal);
 if(show)host.scrollIntoView({block:'nearest'});
}
function preview(){
 badges();
 evidenceController?.abort();evidenceController=new AbortController();
 const raw=applyEdits(original,draft.edits);
 const root=$('detail-content');
 root.innerHTML=cardMarkup(raw,{keepScheduleText:stable(draft.edits.schedules)!==stable(editsOf(original).schedules)});
 consolidateCourseRows(root,raw);
 const title=$('detail-content').querySelector('.service-title'),address=$('detail-content').querySelector('.service-where');
 if(title&&original.name!==draft.edits.name)title.innerHTML=inlineDiff(original.name,draft.edits.name);
 if(address&&editsOf(original).address!==draft.edits.address)address.innerHTML=inlineDiff(editsOf(original).address,draft.edits.address);
 const info=$('detail-content').querySelector('#sec-info');
 let heading=[...info.querySelectorAll('h4')].find(el=>el.textContent==='Descrizione');
 if(!heading){heading=document.createElement('h4');heading.textContent='Descrizione';const prestations=info.querySelector('.r2-prestations');if(prestations)prestations.after(heading);else info.append(heading);}
 else if(heading.nextElementSibling?.querySelector('[data-r2-evidence="description"]')||raw.r2_detail?.description&&heading.nextElementSibling?.matches('p.source-hours-text'))heading.nextElementSibling.remove();
 const host=document.createElement('div');host.id='suggestion-items';heading.after(host);suggestions();
 proposalSlots(info);
 if(agent.has(selected)){if($('agent-origin').value==='deduplicator')host.textContent=draft.edits.description||'Non indicata';else{agent.render($('detail-content'),original,draft);workflow.decorate($('detail-content'));}}
 // The source prose and variants belong to the current description, above any advice.
 const anchor=host.querySelector('.current-field-value')||host.firstElementChild;
 if(anchor){
  let cursor=anchor;
  while(host.nextElementSibling?.matches('p.source-hours-text,.r2-variants')){
   const context=host.nextElementSibling;
   cursor.after(context);cursor=context;
  }
 }
 // Quote controls always refer to retained source observations, never to the diff text.
 groupHours(root,raw);
 preferStructuredHours(root,raw);
 bindCardEvidence(root,agent.has(selected)?raw:original,evidenceController.signal);
 queues.serviceExtras(selected);
 if(agent.has(selected)){
  const links=draftLinks(draft,agent.state());
  showCardCitations(root,draft.edits,links,agent.findings(selected));
 }
}
function fields(){
 $('fields').innerHTML=`<label>Nome del servizio<input data-field="name" value="${escape(draft.edits.name)}" required></label><label>Descrizione<textarea data-field="description">${escape(draft.edits.description)}</textarea></label><label>Indirizzo visualizzato<input data-field="address" value="${escape(draft.edits.address)}"></label><label>Stato del servizio<select data-field="operational_status">${Object.entries(statuses).map(([v,label])=>`<option value="${v}" ${draft.edits.operational_status===v?'selected':''}>${label}</option>`).join('')}</select></label><p class="small">${agent.has(selected)?'Le modifiche restano nella bozza locale; le prove originali sono conservate nelle segnalazioni.':'Nel prototipo sono modificabili questi quattro campi. Orari, contatti e fonti restano consultabili nella scheda.'}</p>`;
 if(agent.has(selected))$('fields').insertAdjacentHTML('beforeend',`<label>Telefoni · uno per riga<textarea data-field="phones">${escape(draft.edits.phones.join('\n'))}</textarea></label>`+renderEditors(draft,escape,queues.concepts()));
}
function suggestions(){
 if(agent.has(selected))return;
 const has=meta(rows.find(r=>r.id===selected)).hasProposals;
 const choice=draft.choices.description;
 $('proposal-count').textContent=choice==='deferred'?'1 rinviata':has&&!choice?'1 in attesa':'0 in attesa';
 const baseline=editsOf(original).description,edited=baseline!==draft.edits.description;
 const citation=(original.r2_detail?.description_evidence||[]).length?'<button class="r2-evidence" data-r2-evidence="description">Citazioni originali</button>':'';
 if(!has){$('suggestion-items').innerHTML=`<p class="field-diff">${inlineDiff(baseline,draft.edits.description)}</p>${edited?'<p class="diff-explanation">Modifica manuale nella bozza.</p>':''}${citation}`;return;}
 const p=proposal();
 const inactive=['rejected','deferred'].includes(choice),comparison=inlineDiff(baseline,choice==='accepted'||choice==='edited'?draft.edits.description:p.value);
 const state=({accepted:'Accolta nella bozza',rejected:'Rifiutata',edited:'Modificata manualmente',deferred:'Rinviata esplicitamente'})[choice]||'Proposta · demo';
 $('suggestion-items').innerHTML=`<article class="inline-proposal" aria-label="Confronto della descrizione"><div class="proposal-state">${state}</div>${inactive?`<p class="field-diff">${inlineDiff(baseline,draft.edits.description)}</p><details><summary>Confronta la proposta ${choice==='rejected'?'rifiutata':'rinviata'}</summary><p class="field-diff">${comparison}</p></details>`:`<p class="field-diff">${comparison}</p>`}<p class="diff-explanation">${choice==='edited'?'Modifica manuale della proposta.':escape(p.reason)}</p><div class="proposal-tools">${choice?'<button data-action="reopen">Riapri decisione</button>':'<button data-action="accept" class="primary">Accogli</button><button data-action="edit">Modifica</button><button data-action="reject">Rifiuta</button>'}${citation}<details><summary>Fonti${choice?'':' e rinvio'}</summary>${(original.sources||[]).map(s=>`<p>${escape(s.source_name||s.source_title||'Fonte')} ${/^https?:\/\//i.test(s.source_url||'')?`<a href="${escape(s.source_url)}" target="_blank" rel="noopener noreferrer">Apri fonte</a>`:''}</p>`).join('')}${!choice?`<label>Motivo del rinvio<input id="defer-reason" value="${escape(draft.deferReason)}" maxlength="300" placeholder="Es. attendo conferma dall’ente"></label><button data-action="defer">Rinvia proposta</button>`:''}${choice==='deferred'?`<p>Motivo: ${escape(draft.deferReason)}</p>`:''}</details></div></article>`;
}
function history(){
 const events=agent.has(selected)?agent.history(selected):[...(saved[selected]?.history||[]),...pendingEvents];
 $('history-items').innerHTML=events.length?events.slice().reverse().map(e=>`<p><strong>${escape(e.label)}</strong><br>${escape(e.time)}${e.from!==undefined?`<details><summary>Confronta prima e dopo</summary><p>Prima: ${escape(e.from)}</p><p>Dopo: ${escape(e.to)}</p></details>`:''}</p>`).join(''):'<p class="small">Nessuna decisione salvata in questo prototipo.</p>';
 if(agent.has(selected))$('history-items').insertAdjacentHTML('beforeend',provenanceHistory(agent.saved(selected),agent.state().evidence_sources||{},escape));
}
function event(label,extra={}){pendingEvents.push({label,time:new Date().toLocaleString('it-IT'),...extra});}
function showTab(name){
 for(const tab of ['preview','edit','history']){$(tab).hidden=tab!==name;$('tab-'+tab).setAttribute('aria-selected',String(tab===name));}
 if(name==='history')history();
}
let queueReady;
async function open(id){
 if(agent.pending()){$('message').textContent='Riprova il salvataggio incerto prima di aprire un’altra scheda.';return;}
 if(dirty&&!confirm('Ci sono modifiche non salvate. Vuoi scartarle e aprire un altro servizio?'))return;
 selected=id;dirty=false;pendingEvents=[];$('dirty').textContent='';$('desk').hidden=true;$('message').textContent='Caricamento della scheda…';list();
 try{
  const [response]=await Promise.all([fetch('/api/service?id='+encodeURIComponent(id)),queueReady]);if(!response.ok)throw Error('detail');const data=await response.json();if(selected!==id)return;
  original=data;const local=agent.has(id)?agent.saved(id):saved[id];draft={serviceId:id,edits:{...editsOf(original),...local?.edits},choices:{...local?.choices},issueDecisions:{...local?.issueDecisions},deferReason:local?.deferReason||'',publishedVersion:local?.publishedVersion??JSON.stringify(editsOf(original)),publication:meta(rows.find(r=>r.id===id)).publication,review:local?.review||meta(rows.find(r=>r.id===id)).review};
  if(agent.has(id))agent.hydrate(id,draft);
  $('empty').hidden=true;$('desk').hidden=false;$('selected-title').textContent=draft.edits.name;$('decision').value=draft.review;
  preview();fields();serviceProblems();history();showTab('preview');$('message').textContent='';
 }catch{$('desk').hidden=true;$('empty').hidden=false;$('empty').textContent='Impossibile caricare la scheda. Riprova selezionandola dal catalogo.';}
}
function reset(){filterIds.forEach(id=>$(id).value=id==='sort'?'priority':'');$('saved-view').value='';page=0;document.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset==='all')));list();}
$('results').addEventListener('click',e=>{const b=e.target.closest('[data-id]');if(b)open(b.dataset.id);});
filterIds.forEach(id=>$(id).addEventListener(id==='search'?'input':'change',()=>{page=0;document.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed','false'));list();if(selected&&draft){serviceProblems();preview();}}));
document.querySelectorAll('[data-preset]').forEach(button=>button.addEventListener('click',()=>{reset();const p=button.dataset.preset;if(p==='real')$('queue-origin').value='real';if(p==='small'){$('queue-origin').value='real';$('review-batch').value='small-review-20261215';}if(p==='published')$('publication').value='Pubblicato';if(p==='proposals'||p==='manual')$('proposals').value=p==='proposals'?'yes':'no';document.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));list();}));
$('clear').onclick=reset;$('prev').onclick=()=>{page--;list();};$('next').onclick=()=>{page++;list();};
$('refresh-queue').onclick=async()=>{if(dirty||agent.pending()){$('message').textContent='Salva o scarta la bozza prima di aggiornare la coda.';return;}try{await agent.load();queues.refresh();list();if(selected)await open(selected);$('message').textContent='Coda aggiornata.';}catch{$('message').textContent='Impossibile aggiornare la coda. Riprova.';}};
$('problem-counts').onclick=e=>{const code=e.target.closest('[data-problem]')?.dataset.problem;if(!code)return;$('problem').value=$('problem').value===code?'':code;page=0;list();};
$('save-view').onclick=()=>{
 const name=$('view-name').value.trim();if(!name){$('view-message').textContent='Inserisci un nome per il sottoinsieme.';$('view-name').focus();return;}
 const existing=views.find(v=>v.name.toLocaleLowerCase('it')===name.toLocaleLowerCase('it'));
 const view={id:existing?.id||crypto.randomUUID(),name,filters:Object.fromEntries(filterIds.map(id=>[id,$(id).value]))};
 if(persistViews([...views.filter(v=>v.id!==view.id),view],existing?'Sottoinsieme aggiornato.':'Sottoinsieme salvato: potrai riaprirlo anche dopo aver ricaricato la pagina.'))$('saved-view').value=view.id;
};
$('load-view').onclick=()=>{
 const view=views.find(v=>v.id===$('saved-view').value);if(!view){$('view-message').textContent='Scegli un sottoinsieme salvato.';return;}
 filterIds.forEach(id=>$(id).value=view.filters[id]??(id==='sort'?'priority':''));page=0;$('view-name').value=view.name;
 document.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed','false'));list();$('view-message').textContent='Aperto «'+view.name+'». I filtri restano modificabili.';
};
$('delete-view').onclick=()=>{const id=$('saved-view').value;if(id)persistViews(views.filter(v=>v.id!==id),'Sottoinsieme eliminato. I filtri correnti restano attivi.');};
for(const name of ['preview','edit','history'])$('tab-'+name).onclick=()=>showTab(name);
$('fields').addEventListener('input',e=>{
 if(e.target.matches('[data-concept]')){
  if(!editConcept(e,draft,queues.concepts()))return;
  agent.changeField('prestations',draft);markChanged();preview();serviceProblems();return;
 }
 const structured=agent.has(selected)?editStructured(e,draft):null;
 if(structured==='prestations'){
  const select=e.target.closest('fieldset').querySelector('[data-concept]');
  if(select){const row=draft.edits.prestations[Number(select.dataset.concept)];select.value=row.category+':'+row.label;}
 }
 const field=structured||e.target.dataset.field;if(!field)return;
 if(!structured){
  draft.edits[field]=field==='phones'?e.target.value.split('\n').map(s=>s.trim()).filter(Boolean):e.target.value;
  if(agent.has(selected))try{syncContacts(draft.edits,field);}catch(error){
   if(error.message!=='linked_contact_in_use')throw error;
   e.target.value=draft.edits.phones.join('\n');$('message').textContent='Il recapito è collegato a un orario. Modificalo nella sezione Contatti; per rimuoverlo, rimuovi prima l’orario collegato.';return;
  }
 }
 if(agent.has(selected)){agent.changeField(field,draft);if(field==='phones')agent.changeField('contacts',draft);if(field==='contacts')agent.changeField('phones',draft);}
 else if(field==='description'&&meta(rows.find(r=>r.id===selected)).hasProposals)draft.choices.description='edited';
 markChanged();preview();serviceProblems();
});
$('fields').addEventListener('click',e=>{
 if(!agent.has(selected))return;let field;
 try{field=structuredAction(e,draft);}catch(error){
  if(error.message==='schedule_text_ambiguous'){
   $('message').textContent='Giorni e fasce non ricavabili con certezza. Compilali a mano oppure conserva l’indicazione testuale.';
   return;
  }
  if(error.message!=='linked_contact_in_use')throw error;
  $('message').textContent='Il recapito è collegato a un orario. Per rimuoverlo, rimuovi prima l’orario collegato.';return;
 }
 if(!field)return;
 agent.changeField(field,draft);markChanged();fields();$('fields').querySelector('[data-editor="'+field+'"]').open=true;preview();serviceProblems();
});
$('decision').onchange=()=>{draft.review=$('decision').value;markChanged();badges();};
$('detail-content').addEventListener('click',e=>{
 const trigger=e.target.closest('[data-proposal-dialog]');
 if(trigger){
  const dialog=trigger.closest('[data-agent-finding]').querySelector('[data-dialog="'+trigger.dataset.proposalDialog+'"]');
  agent.preparePopup(dialog,draft,queues.concepts());
  trigger.closest('dialog')?.close();
  dialog.showModal();
  return;
 }
 const previewButton=e.target.closest('[data-show-proposal-preview]');
 if(previewButton){renderProposalPreview(previewButton,true);return;}
 const close=e.target.closest('[data-close-proposal]');
 if(close){close.closest('dialog').close();return;}
 if(agent.has(selected)){if(agent.popupAction(e)){
  const dialog=e.target.closest('dialog')||document.querySelector('.proposal-dialog[open]');
  if(dialog&&!dialog.querySelector('.proposal-preview')?.hidden)renderProposalPreview(dialog.querySelector('[data-show-proposal-preview]'));
  return;
 }const result=agent.handle(e,original,draft);if(!result)return;if(result.error){
  const error=e.target.closest('.proposal-dialog')?.querySelector('.proposal-error');
  (error||$('message')).textContent=result.error;
  return;
 }markChanged();fields();preview();serviceProblems();if(result.edit){showTab('edit');const section=$('fields').querySelector('[data-editor="'+result.edit+'"]');if(section){section.open=true;section.querySelector('input,select,button')?.focus();}else $('fields').querySelector('[data-field="'+result.edit+'"]')?.focus();}return;}
 const action=e.target.closest('[data-action]')?.dataset.action;if(!action)return;
 if(action==='edit'){draft.edits.description=proposal().value;draft.choices.description='edited';event('Proposta aperta per modifica manuale');fields();showTab('edit');$('fields').querySelector('textarea').focus();}
 if(action==='accept'){draft.edits.description=proposal().value;draft.choices.description='accepted';event('Suggerimento accolto nella bozza');fields();}
 if(action==='reject'){draft.choices.description='rejected';event('Suggerimento rifiutato');}
 if(action==='defer'){const reason=$('defer-reason').value.trim();if(!reason){$('message').textContent='Indica il motivo del rinvio.';$('defer-reason').focus();return;}draft.choices.description='deferred';draft.deferReason=reason;event('Proposta rinviata: '+reason);}
 if(action==='reopen'){delete draft.choices.description;draft.deferReason='';event('Decisione sul suggerimento riaperta');$('message').textContent='Decisione riaperta. Il testo nella bozza rimane modificabile.';}
 markChanged();preview();serviceProblems();history();
});
$('detail-content').addEventListener('input',e=>{if(agent.has(selected)){agent.popupInput(e);
 const dialog=e.target.closest('dialog');
 if(e.target.closest('[data-popup-editor],[data-proposal-text]')&&dialog&&!dialog.querySelector('.proposal-preview')?.hidden)
  renderProposalPreview(dialog.querySelector('[data-show-proposal-preview]'));
 if(agent.note(e,draft))markChanged();return;}if(e.target.id==='defer-reason'){draft.deferReason=e.target.value;markChanged();}});
$('service-problems').onclick=e=>{
 const action=e.target.closest('[data-issue]')?.dataset.issue;if(!action)return;
 if(action==='description'){showTab('edit');$('fields').querySelector('textarea').focus();return;}
 if(action==='inspect'){showTab('preview');const target=e.target.closest('[data-target]').dataset.target;const field=$('detail-content').querySelector(target==='ente'?'.service-organizers':'#sec-'+target);if(field){field.scrollIntoView({block:'center',behavior:'smooth'});field.classList.add('review-focus');setTimeout(()=>field.classList.remove('review-focus'),1800);}return;}
 if(action==='resolve'){draft.issueDecisions.interpretation='resolved';event('Verifica interpretazione completata · scenario demo');}
 if(action==='reopen'){delete draft.issueDecisions.interpretation;event('Verifica interpretazione riaperta · scenario demo');}
 markChanged();serviceProblems();
};
async function saveDraft(){
 if(agent.has(selected)){
  if(saving)return false;saving=true;$('save').disabled=true;$('save-next').disabled=true;
  const controls=[...document.querySelectorAll('#fields input,#fields textarea,#fields select,#fields button,#decision,#detail-content button,#detail-content input,#service-problems button')];controls.forEach(c=>c.disabled=true);
  try{const receipt=await agent.save(draft);dirty=false;pendingEvents=[];draft.agentVersion=receipt.version;agent.hydrate(selected,draft);list();preview();fields();serviceProblems();history();$('dirty').textContent='Salvata nella coda locale';$('message').textContent='Bozza e decisioni salvate · ricevuta '+receipt.receipt;return true;}
  catch(error){$('message').textContent=error.message;return false;}
  finally{saving=false;$('save').disabled=false;$('save-next').disabled=false;if(!agent.pending())controls.forEach(c=>{if(c.isConnected)c.disabled=false;});}
 }
 if(!draft.edits.name.trim()){$('message').textContent='Inserisci un nome per il servizio.';showTab('edit');return false;}
 const needsDecision=meta(rows.find(r=>r.id===selected)).hasProposals&&!draft.choices.description;
 if(['Approvata','Respinta'].includes(draft.review)&&needsDecision){$('message').textContent='Per concludere la revisione, accogli, modifica, rifiuta o rinvia esplicitamente la proposta. Puoi salvare lasciando la revisione «In lavorazione».';return false;}
 if(draft.choices.description==='deferred'&&!draft.deferReason.trim()){$('message').textContent='Serve un motivo per il rinvio della proposta.';return false;}
 const previous=saved[selected]?.edits||editsOf(original);
 const delta=Object.keys(draft.edits).filter(k=>draft.edits[k]!==previous[k]);
 const changes=delta.map(key=>({label:'Modifica del campo '+({name:'nome',description:'descrizione',address:'indirizzo',operational_status:'stato del servizio'})[key],time:new Date().toLocaleString('it-IT'),from:previous[key],to:draft.edits[key]}));
 const entry={...structuredClone(draft),history:[...(saved[selected]?.history||[]),...pendingEvents,...changes,{label:'Bozza salvata · revisione: '+draft.review,time:new Date().toLocaleString('it-IT')}]};
 try{localStorage.setItem(storageKey,JSON.stringify({...saved,[selected]:entry}));saved[selected]=entry;pendingEvents=[];dirty=false;$('dirty').textContent='Salvata in questo browser';list();history();badges();$('message').textContent='Bozza locale salvata. Pubblicazione: '+draft.publication.toLocaleLowerCase('it')+' (simulata).';return true;}
 catch{$('message').textContent='Spazio locale non disponibile: la bozza non è stata salvata. Le modifiche restano aperte.';return false;}
}
$('save').onclick=saveDraft;
$('save-next').onclick=async()=>{
 const sampleIds=queues.sampleIds(),subset=()=>sampleIds?rows.filter(r=>sampleIds.has(r.id)):visibleRows();
 const before=subset().map(r=>r.id),index=before.indexOf(selected);
 if(!await saveDraft())return;
 const after=subset(),allowed=new Set(after.map(r=>r.id));
 const next=(index<0?after.map(r=>r.id):before.slice(index+1)).find(id=>allowed.has(id));
 if(!next){$('message').textContent=after.length?'Bozza salvata. Hai raggiunto la fine del sottoinsieme in questo ordine.':'Bozza salvata. Sottoinsieme completato: nessun servizio corrisponde più ai filtri.';return;}
 page=Math.floor(after.findIndex(r=>r.id===next)/12);await open(next);$('message').textContent='Bozza precedente salvata. Aperto il servizio successivo; filtri e ordinamento conservati.';
};
$('publish').onclick=()=>{
 if(dirty||draft.review!=='Approvata'){ $('message').textContent='Salva prima una revisione approvata.';return;}
 const next={...structuredClone(saved[selected]),publication:'Pubblicato',publishedVersion:JSON.stringify(draft.edits)};
 if(!next.edits)return;
 next.history.push({label:'Pubblicazione simulata della revisione approvata',time:new Date().toLocaleString('it-IT')});
 try{localStorage.setItem(storageKey,JSON.stringify({...saved,[selected]:next}));saved[selected]=next;draft.publication=next.publication;draft.publishedVersion=next.publishedVersion;badges();list();history();$('message').textContent='Pubblicazione simulata registrata solo in questo browser.';}
 catch{$('message').textContent='Pubblicazione simulata non salvata: spazio locale non disponibile.';}
};
$('discard').onclick=()=>{if(agent.pending()){$('message').textContent='Riprova prima il salvataggio incerto.';return;}if(!dirty||confirm('Scartare le modifiche non salvate?')){dirty=false;open(selected);}};
window.addEventListener('beforeunload',event=>{if(dirty){event.preventDefault();event.returnValue='';}});
try{
 $('empty').textContent='Caricamento delle schede, delle proposte e delle fonti…';
 queueReady=agent.load();
 queueReady.catch(()=>{});
 const response=await fetch('/api/catalogue');
 if(!response.ok)throw Error('catalogue');
 catalogue=await response.json();rows=catalogue.rows;
 if(catalogue.isolated_run){
  $('dup-state').querySelector('[value="sample"]').remove();
  $('dup-state').value='any';
 }
 queues=setupQueues({rows,concepts:catalogue.concepts,agent,identity,escape,open,meta,publicCopy,waitForQueue:()=>queueReady,reloadQueue:()=>{queueReady=agent.load();return queueReady;},edits:id=>(agent.has(id)?agent.saved(id):saved[id])?.edits,busy:()=>dirty||saving||agent.pending()||identity.pending(),renderCards:async id=>{
  const response=await fetch('/api/service?id='+encodeURIComponent(id));
  if(!response.ok)throw Error('service');
  const raw=await response.json(),fields={...editsOf(raw),...agent.saved(id).edits};
  return renderIdentityCards({members:[{service_id:id,fields,name:fields.name}],result:fields,standalone:true},[raw]);
 }});
 $('total').textContent=rows.length.toLocaleString('it')+' servizi';
 $('category').innerHTML+=[...new Map(rows.filter(r=>r.category).map(r=>[r.category.id,r.category])).values()].map(c=>`<option value="${c.id}">${escape(c.label)}</option>`).join('');
 $('source').innerHTML+=[...new Set(rows.flatMap(r=>r.sources))].sort().map(s=>`<option>${escape(s)}</option>`).join('');
 setupNewServices({document,rows,agent,escape,waitForQueue:()=>queueReady});
 viewControls();list();await queues.start();if(location.hash==='#dedup'){document.querySelector('[data-queue=dedup]').click();$('dup-state').value='';queues.refresh(false);}
 $('queue-loading').textContent='Caricamento delle segnalazioni…';
 queueReady.then(()=>{
  $('queue-loading').textContent='';
  if(agent.all().length){$('queue-origin').value='real';document.querySelectorAll('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset==='real')));}
  queues.refresh(false);list();
 }).catch(()=>{$('queue-loading').textContent='Segnalazioni non disponibili. Usa Aggiorna per riprovare.';});
}catch{$('dup-count').textContent=$('count').textContent='Catalogo non disponibile. Ricarica la pagina per riprovare.';}

async function renderIdentityCards(plan,loaded){
 const sources=loaded||await Promise.all(plan.members.map(async member=>{const response=await fetch('/api/service?id='+encodeURIComponent(member.service_id));if(!response.ok)throw Error('Scheda non disponibile');return response.json();}));
 const cards=plan.members.map((member,i)=>({raw:applyEdits(sources[i],member.fields),label:member.name+(plan.standalone?'':' · originale')}));
 const result=applyEdits(sources[0],plan.result);
 if(!plan.standalone&&plan.result.organization){result.organizers=structuredClone(plan.result.organization);result.organization_raw=plan.result.organization.map(o=>o.name).join(' · ');}
 if(plan.kind==='service'&&plan.action==='merge'){
  result.sources=[...new Map(sources.flatMap(row=>row.sources||[]).map(s=>[JSON.stringify(s),s])).values()];
  for(const field of ['sources','activities','variants','directory_sites'])result.r2_detail[field]=[...new Map(sources.flatMap(row=>row.r2_detail?.[field]||[]).map(s=>[JSON.stringify(s),s])).values()];
 }
 if(!plan.standalone)cards.push({raw:result,label:plan.kind==='service'&&plan.action==='merge'?'Risultato combinato previsto · piano non applicato':'Risultato del criterio · esempio sulla prima scheda'});
 const html=cards.map((card,index)=>{const content=cardMarkup(card.raw,{keepScheduleText:true});return `<section class="identity-native-card" data-comparison-index="${index}"><h3>${escape(card.label)}</h3>${content.replace(/id="([^"]+)"/g,(_,id)=>`id="${plan.standalone?'standalone':'identity'}-${index}-${id}"`)}</section>`;}).join('');
 return {html,bind:host=>cards.map((card,index)=>{const controller=new AbortController(),node=host.querySelector('[data-comparison-index="'+index+'"]');consolidateCourseRows(node,card.raw);groupHours(node,card.raw);preferStructuredHours(node,card.raw);bindCardEvidence(node,card.raw,controller.signal);
  const member=plan.members[index],links=member?(plan.provenance?.members?.[member.service_id]||[]).map(link=>({...link,status:'Provenienza della scheda originale · da ricontrollare nel piano'})):(plan.provenance?.result||[]).filter(link=>link.represented_in_result).map(link=>({...link,status:'Fonte conservata dal soggetto originale · richiede verifica sulla nuova base'}));
  decorateValueProvenance(node,member?member.fields:plan.result,links,agent.state().evidence_sources||{},escape);return ()=>controller.abort();})};
}
