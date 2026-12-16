/** Human-readable structured changes and ordinary form controls for array fields. */
export const STRUCTURED=['schedules','conditions','contacts','costs','prestations'];
export const labels={prestations:'Prestazioni',schedules:'Orari',conditions:'Accesso e destinatari',contacts:'Contatti',costs:'Costi',description:'Descrizione',phones:'Telefoni',name:'Nome',address:'Indirizzo',operational_status:'Stato'};
/** Match proposal and accepted-value annotations to the native card field. */
export function fieldSelector(field,row=null){
 if(field==='description')return '#suggestion-items';
 if(field==='name')return '.service-title';
 if(field==='address')return '.service-where';
 if(['contacts','phones'].includes(field))return '#sec-contatti';
 if(field==='schedules')return '#sec-orari';
 const slot=field==='conditions'?(row?.type==='audience'?'audience':'access'):field;
 return `[data-proposal-slot="${slot}"]`;
}
const scopes={service:'Servizio',location:'Sede',delivery:'Erogazione',contact:'Contatto / segreteria',enrolment:'Iscrizioni',activity:'Attività',unknown:'Ambito da chiarire',prestation:'Prestazione',access:'Accesso'};
const kinds={audience:'Destinatari',eligibility:'Requisito',booking:'Prenotazione',referral:'Invio',documents:'Documenti',other:'Indicazione generica di accesso'};
const days=['','Lun','Mar','Mer','Gio','Ven','Sab','Dom'];
export const stable=value=>JSON.stringify(value&&typeof value==='object'?Array.isArray(value)?value.map(v=>JSON.parse(stable(v))):Object.fromEntries(Object.keys(value).sort().map(k=>[k,JSON.parse(stable(value[k]))])):value);
export const changesOf=(finding,option)=>option.changes||{[finding.target]:option.value};
/** Show full timetable qualifications in a display-only native-card projection.
 * Numeric intervals, draft values and provenance remain untouched. The shared
 * card otherwise groups intervals and omits text such as "information only".
 */
export function preserveScheduleText(poi){
 const detail=poi.raw?.r2_detail;if(!detail?.schedules)return poi;
 const schedules=detail.schedules.map(row=>{
  const constraints=Array.isArray(row.constraints)?row.constraints.filter(value=>typeof value==='string'&&value.trim()).map(value=>value.trim()):[];
  const extra=[...new Set(constraints)].filter(value=>!row.text?.includes(value));
  const fallback=(row.intervals||[]).map(value=>`${days[value.weekday]||'?'} ${value.start}–${value.end}${value.overnight?' (+1 giorno)':''}`).join('; ');
  const text=extra.length?[row.text?.trim()||fallback,...extra].filter(Boolean).join(' · '):row.text;
  const displayRow=extra.length?{...row,text}:row;
  if(!text?.trim()||!['delivery','service','prestation'].includes(row.scope))return displayRow;
  const {intervals,...qualifiedRow}=displayRow;return qualifiedRow;
 });
 return {...poi,raw:{...poi.raw,r2_detail:{...detail,schedules}}};
}
/** Preserve price qualifications omitted by the shared card's short cost labels. */
export function qualifyCostDisplay(html,costs,escape,{compact=false}={}){
 let index=0;
 return html.replace(/(<p><strong>Costi:<\/strong>)([\s\S]*?)(<\/p>)/g,(whole,start,body,end)=>{
  const row=costs[index++];if(!row)return whole;
  const marker=body.indexOf('<sup class="r2-reference">');
  const label=body.slice(0,marker<0?body.length:marker).trim();
  const amount=[row.amount,row.currency].filter(v=>v!==undefined&&v!==null&&v!=='').join(' ');
  const note=row.text?.trim();
  const genericFree=note?.replace(/^Ambito da chiarire \(scheda condivisa\):\s*/i,'')==='Publisher gratuito:true; applicability/conditions unresolved';
  const qualification=genericFree?'Gratuità indicata dalla fonte; ambito da verificare.':note;
  // Keep concrete pricing restrictions visible. The generic review note belongs with its evidence.
  const sourceOnly=genericFree||
   note==='Gratuità indicata dalla fonte; ambito da verificare.';
  if(compact&&sourceOnly){
   const shownLabel=label.replace(/^Applicabilità da chiarire · /,'');
   const inline=amount&&escape(amount)!==shownLabel?' · '+escape(amount):'';
   const copy=qualification&&escape(qualification)!==label?qualification:'';
   const reference=marker<0?'':body.slice(marker);
   const detail=copy&&!reference?'<details class="cost-details"><summary>Dettagli del costo</summary><p>'+escape(copy)+'</p></details>':'';
   const note=copy&&reference?' data-cost-note="'+escape(copy)+'"':'';
   return '<p'+note+'><strong>Costi:</strong>'+ (shownLabel?' '+shownLabel:'')+inline+(reference?' '+reference+' <button type="button" class="cost-alert" aria-label="Avviso sul costo" data-cost-alert>!</button>':'')+'</p>'+detail;
  }
  const details=[amount,qualification].filter(Boolean).map(escape).filter(text=>text!==label);
  if(!details.length)return whole;
  const detail=`<span class="cost-qualification"> · ${details.join(' · ')}</span>`;
  return start+(marker<0?body+detail:body.slice(0,marker)+detail+' '+body.slice(marker))+end;
 });
}
function contactReferenceRows(schedules,previous,next){
 return (schedules||[]).map(row=>{
  if(!Array.isArray(row.contact_refs))return row;
  const refs=row.contact_refs.map(ref=>{
   if(typeof ref!=='string'||!/^\/contacts\/(0|[1-9]\d*)$/.test(ref))return ref;
   const contact=previous[Number(ref.split('/').pop())];if(!contact)return ref;
   const index=next.indexOf(contact);
   if(index<0||next.lastIndexOf(contact)!==index)throw Error('linked_contact_in_use');
   return '/contacts/'+index;
  });
  return stable(refs)===stable(row.contact_refs)?row:{...row,contact_refs:refs};
 });
}
export function syncContacts(edits,field){
 if(field==='contacts')edits.phones=[...new Set(edits.contacts.filter(c=>c.channel==='phone').map(c=>c.value))];
 if(field==='phones'){
  const previous=edits.contacts;
  const next=[...previous.filter(c=>c.channel!=='phone'),...edits.phones.map(value=>previous.find(c=>c.channel==='phone'&&c.value===value)||({channel:'phone',value,display:value,owner:'service',purpose:'Recapito interpretato nella bozza'}))];
  try{const schedules=contactReferenceRows(edits.schedules,previous,next);edits.contacts=next;edits.schedules=schedules;}
  catch(error){edits.phones=[...new Set(previous.filter(c=>c.channel==='phone').map(c=>c.value))];throw error;}
 }
}
/** Consolidate equivalent course timetable spellings in the card view. */
export function courseScheduleGroups(data){
 const groups=new Map();
 for(const [index,schedule] of (data.schedules||[]).entries()){
  const {scope_ref,text,evidence,notes=[],intervals,...qualifications}=schedule;
  if(schedule.scope!=='activity'||!intervals?.length||schedule.review_state)continue;
  const activity=(data.activities||[]).find(row=>row.role==='course'&&row.activity_id===scope_ref);
  const title=notes.find(note=>note.startsWith('Source course label: '))?.slice(21);
  if(!activity||!title)continue;
  // Retain rows with free-text instructions even if their clock and label agree.
  const remainder=(text||'').replace(title,'')
   .replace(/\b(?:lun(?:edì)?|mar(?:tedì)?|mer(?:coledì)?|gio(?:vedì)?|ven(?:erdì)?|sab(?:ato)?|dom(?:enica)?|dalle|alle)\b/giu,'')
   .replace(/\b\d{1,2}[:.]\d{2}\b/g,'').replace(/[\s,;|–—-]/g,'');
  if(remainder)continue;
  const {label,native,activity_id,evidence:activityEvidence,...activityScope}=activity;
  const byTime=new Map();
  for(const slot of intervals){
   const times=clockText(slot);
   if(!byTime.has(times))byTime.set(times,new Set());
   byTime.get(times).add(slot.weekday);
  }
  const key=stable([title,qualifications,activityScope,notes,[...intervals].sort((a,b)=>a.weekday-b.weekday||a.start.localeCompare(b.start))]);
  if(!groups.has(key))groups.set(key,{title,indexes:[],activityIndexes:[],refs:[],byTime});
  const group=groups.get(key);
  group.indexes.push(index);
  group.activityIndexes.push(data.activities.indexOf(activity));
  group.refs.push(...(evidence||[]),...(activityEvidence||[]));
 }
 return [...groups.values()].filter(group=>group.indexes.length>1).map(group=>({
  ...group,
  label:[...group.byTime].map(([time,weekdays])=>{
   const range=[...weekdays].sort((a,b)=>a-b);
   const weekdaysLong=['','lunedì','martedì','mercoledì','giovedì','venerdì','sabato','domenica'];
   const name=range.length>=3&&range.every((day,i)=>day===range[0]+i)?'Da '+weekdaysLong[range[0]]+' a '+weekdaysLong[range.at(-1)]:range.map(day=>days[day]).join(' · ');
   return name+' '+time;
  }).join('; ')
 }));
}
function clockText(slot){
 return (slot.start||'…')+'–'+(slot.end||'…')+(slot.overnight?' (+1 giorno)':'');
}

/** Build external actions only from explicit, internationally formatted messaging contacts. */
export function messagingAction(contact){
 const channel=String(contact.purpose||'').trim().toLowerCase();
 if(contact.channel!=='other'||!/^\+[1-9]\d{6,14}$/.test(contact.value))return null;
 if(channel==='whatsapp')return {title:'WhatsApp',href:'https://wa.me/'+contact.value.slice(1)};
 if(channel==='telegram')return {title:'Telegram',href:'https://t.me/'+contact.value};
 return null;
}

/** Group bands whose weekday sets match, retaining the indexes of all source intervals. */
export function weeklyGroups(intervals){
 const clocks=new Map(),groups=new Map();
 for(const [index,interval] of intervals.entries()){
  const {weekday,overnight,...clock}=interval;
  const key=stable([!!overnight,clock]);
  if(!clocks.has(key))clocks.set(key,[]);
  const copies=clocks.get(key);
  let band=copies.find(copy=>!copy.members.has(weekday));
  if(!band){band={clock:{...clock,overnight:!!overnight},members:new Map()};copies.push(band);}
  band.members.set(weekday,index);
 }
 for(const band of [...clocks.values()].flat()){
  const weekdays=[...band.members.keys()].sort((a,b)=>a-b);
  const key=weekdays.join(',');
  if(!groups.has(key))groups.set(key,{weekdays,bands:[]});
  groups.get(key).bands.push({...band,indexes:[...band.members.values()]});
 }
 const byStart=(a,b)=>(a.clock.start||'~').localeCompare(b.clock.start||'~')||
  (a.clock.end||'~').localeCompare(b.clock.end||'~');
 return [...groups.values()].sort((a,b)=>(a.weekdays[0]||8)-(b.weekdays[0]||8))
  .map(group=>({...group,bands:group.bands.sort(byStart)}));
}

export function formatWeeklyIntervals(intervals){
 return weeklyGroups(intervals).map(({weekdays,bands})=>
  weekdays.map(day=>days[day]||'?').join(' · ')+' '+[...new Set(bands.map(({clock})=>clockText(clock)))].join(', ')
 ).join('; ');
}

/** Present each set of weekdays as a heading over its column of time bands. */
export function weeklyHoursMarkup(intervals,escape){
 return weeklyGroups(intervals).map(({weekdays,bands})=>'<span class="weekly-hours"><strong>'+
  escape(weekdays.map(day=>days[day]||'?').join(' · '))+'</strong><span class="weekly-hours-bands">'+
  [...new Set(bands.map(({clock})=>clockText(clock)))].map(time=>'<span>'+escape(time)+'</span>').join('')+
  '</span></span>').join('');
}

/** Suggest structured intervals only for explicit weekdays and clock endpoints. */
export function parseWeeklyIntervals(text){
 const weekdays='lun(?:edì)?|mar(?:tedì)?|mer(?:coledì)?|gio(?:vedì)?|ven(?:erdì)?|sab(?:ato)?|dom(?:enica)?';
 const match=String(text||'').trim().match(new RegExp(
  '^('+weekdays+')((?:[ ,/·]+(?:e[ ]+)?(?:'+weekdays+'))*|[ ]*[-–][ ]*(?:'+weekdays+'))[ ]+'
  +'(?:dalle[ ]+)?(\\d{1,2})(?:[:.](\\d{2}))?[ ]*(?:alle|[-–])[ ]*(\\d{1,2})(?:[:.](\\d{2}))?$', 'i'
 ));
 if(!match)return null;
 const number=day=>days.findIndex(d=>d.toLowerCase()===day.slice(0,3).toLowerCase());
 const rest=match[2];
 const parsed=[number(match[1]),...(rest.match(new RegExp(weekdays,'gi'))||[]).map(number)];
 const range=/^\s*[-–]/.test(rest);
 if(range&&parsed[1]<parsed[0])return null;
 const selected=range?Array.from({length:parsed[1]-parsed[0]+1},(_,i)=>parsed[0]+i):[...new Set(parsed)];
 const clock=(hour,minute='00')=>Number(hour)<24&&Number(minute)<60?hour.padStart(2,'0')+':'+minute:null;
 const start=clock(match[3],match[4]),end=clock(match[5],match[6]);
 if(!start||!end||start>=end)return null;
 return selected.map(weekday=>({weekday,start,end,overnight:false}));
}

export function display(field,row){
 if(field==='prestations')return [row.label,row.branch].filter(Boolean).join(' · ');
 const scope=scopes[row.scope]||row.scope||'Ambito da chiarire';
 if(field==='schedules')return [scope,row.all_day?'H24':'',formatWeeklyIntervals(row.intervals||[]),row.text,...(Array.isArray(row.constraints)?row.constraints.filter(value=>typeof value==='string'&&value.trim()):[]),row.review_state==='conflicting'?'Discordante':'',row.appointment_required?'Su appuntamento':'',row.valid_from||'',row.valid_to||''].filter(Boolean).join(' · ');
 if(field==='conditions')return [row.type==='other'?'':kinds[row.type]||row.type,scope,row.text,row.combination==='any'?'Alternative':row.combination==='all'?'Requisiti congiunti':''].filter(Boolean).join(' · ');
 if(field==='contacts')return [({phone:'Telefono',email:'E-mail',website:'Sito web',other:'Altro canale'})[row.channel]||row.channel,row.display||row.value,row.purpose==='unknown_service'?'Uso da chiarire':row.purpose,({service:'Servizio',organization:'Ente',location:'Sede',delivery:'Erogazione',unknown:'Titolare da chiarire'})[row.owner]||row.owner].filter(Boolean).join(' · ');
 return [({free:'Gratuito',paid:'A pagamento',contribution:'Contributo',variable:'Variabile',unknown:'Da chiarire'})[row.state]||row.state,scope,row.amount,row.currency,row.text].filter(v=>v!==undefined&&v!=='').join(' · ');
}
export function renderDiff(field,old,next,escape){
 const oldKeys=old.map(stable),newKeys=next.map(stable);
 const removed=old.filter((v,i)=>!newKeys.includes(oldKeys[i])),added=next.filter((v,i)=>!oldKeys.includes(newKeys[i]));
 const kept=old.length-removed.length;
 return `<div class="structured-diff" aria-label="Confronto ${escape(labels[field])}">${removed.map(r=>`<del>− ${escape(display(field,r))}</del>`).join('')}${added.map(r=>`<ins>+ ${escape(display(field,r))}</ins>`).join('')}${!removed.length&&!added.length?'<span>Nessuna differenza nei valori.</span>':''}${kept?`<small>${kept} voce/i mantenute</small>`:''}</div>`;
}
const definitions={
 prestations:{label:'Prestazione',category:{cibo:'Cibo',dormire:'Ospitalità',igiene:'Igiene',beni_essenziali:'Beni essenziali',salute:'Salute',protezione:'Protezione',supporto_legale_documenti:'Supporto legale e documenti',lavoro:'Lavoro',istruzione_formazione:'Istruzione',ascolto_orientamento:'Ascolto e orientamento'},branch:'Ambito specialistico'},
 schedules:{scope:scopes,text:'Indicazione originale',timezone:'Fuso orario',scope_ref:'Attività / prestazione collegata',all_day:'H24',appointment_required:'Su appuntamento',review_state:{'':'Nessun conflitto',conflicting:'Discordante'},mode_label:'Modalità',audience:'Destinatari',appointment_scope:{'':'Definito',uncertain:'Da chiarire'},valid_from:'Dal',valid_to:'Al'},
 conditions:{type:kinds,scope:Object.fromEntries(Object.entries(scopes).filter(([k])=>k!=='access')),text:'Indicazione',scope_ref:'Attività / prestazione collegata',scope_uncertain:'Ambito incerto',combination:{unknown:'Da chiarire',all:'Tutti i requisiti',any:'Una delle alternative'}},
 contacts:{channel:{phone:'Telefono',email:'E-mail',website:'Sito web',other:'Altro canale'},value:'Recapito',display:'Testo visualizzato',purpose:'Uso / finalità',owner:{service:'Servizio',organization:'Ente',location:'Sede',delivery:'Erogazione',unknown:'Titolare da chiarire'},scope_ref:'Attività collegata'},
 costs:{state:{free:'Gratuito',paid:'A pagamento',contribution:'Contributo',variable:'Variabile',unknown:'Da chiarire'},scope:Object.fromEntries(Object.entries(scopes).filter(([k])=>!['access','prestation'].includes(k))),text:'Indicazione',amount:'Importo',currency:'Valuta',scope_ref:'Attività collegata'}
};
function control(field,index,key,definition,value,escape){
 const attrs=`data-structured-field="${field}" data-row="${index}" data-key="${key}"`;
 const bool=['all_day','appointment_required','scope_uncertain'].includes(key);
 if(bool)return `<label class="structured-check"><input type="checkbox" ${attrs} ${value?'checked':''}>${escape(definition)}</label>`;
 if(typeof definition==='object')return `<label>${escape(({category:'Categoria',scope:'Ambito',type:'Tipo',channel:'Canale',owner:'Titolare',state:'Costo',review_state:'Conflitto',appointment_scope:'Ambito appuntamento',combination:'Relazione'})[key])}<select ${attrs}>${value===undefined?'<option value="">Da specificare</option>':''}${Object.entries(definition).map(([v,label])=>`<option value="${escape(v)}" ${value===v?'selected':''}>${escape(label)}</option>`).join('')}</select></label>`;
 if(field==='schedules'&&key==='text')return `<label class="schedule-source-text">${escape(definition)}<textarea rows="2" ${attrs}>${escape(value??'')}</textarea></label>`;
 return `<label>${escape(definition)}<input ${attrs} value="${escape(value??'')}"></label>`;
}
function conceptSelector(row,index,concepts,escape){
 if(!concepts.length)return '';
 const key=row.category+':'+row.label;
 return '<label>Concetto del catalogo<select data-concept="'+index+'"><option value="">Voce manuale</option>'+
  concepts.map(t=>'<option value="'+escape(t.concept_key)+'" '+(key===t.concept_key?'selected':'')+'>'+escape(t.label)+' · '+escape(t.category)+'</option>').join('')+
  '</select></label><small>Riferimento locale · '+escape(row.prestation_id)+'</small>';
}
function scheduleEditor(row,index,escape){
 const attrs=`data-field-name="schedules" data-row="${index}"`;
 const action=(name,label,extra='')=>`<button type="button" data-structured-action="${name}" ${attrs} ${extra}>${label}</button>`;
 const grid=keys=>'<div class="structured-grid">'+keys.map(key=>control('schedules',index,key,definitions.schedules[key],row[key],escape)).join('')+'</div>';
 const groups=weeklyGroups(row.intervals||[]).map(({weekdays,bands})=>{
  const group=bands.flatMap(band=>band.indexes).join(',');
  const daysMarkup=days.slice(1).map((day,i)=>{
   const weekday=i+1,selected=weekdays.includes(weekday);
   return action('toggle-schedule-day',day,`data-intervals="${group}" data-day="${weekday}" aria-pressed="${selected}" ${selected&&weekdays.length===1?'disabled':''}`);
  }).join('');
  const bandsMarkup=bands.map(({clock,indexes})=>{
   const controls=`data-structured-field="schedules" data-row="${index}" data-intervals="${indexes.join(',')}"`;
   return `<div class="schedule-band">
    ${['start','end'].map(key=>`<label>${key==='start'?'Dalle':'Alle'}<input type="time" ${clock[key]?.length>5?'step="1"':''} ${controls} data-key="${key}" value="${escape(clock[key]||'')}"></label>`).join('')}
    <label class="structured-check"><input type="checkbox" ${controls} data-key="overnight" ${clock.overnight?'checked':''}>Notturno</label>
    ${action('remove-band','×',`data-intervals="${indexes.join(',')}" aria-label="Rimuovi fascia"`)}
   </div>`;
  }).join('');
  return `<div class="schedule-day-group"><div class="schedule-weekdays" role="group" aria-label="Giorni della settimana">${daysMarkup}</div>
   ${bandsMarkup}${action('add-band','Aggiungi fascia per questi giorni',`data-intervals="${group}"`)}</div>`;
 }).join('');
 const primary=['scope','all_day','appointment_required'];
 const advanced=Object.keys(definitions.schedules).filter(key=>key!=='scope_ref'&&!primary.includes(key));
 return grid(primary)+groups+
  action('add-interval',groups?'Aggiungi altri giorni':'Aggiungi giorni e fascia')+
  `<details class="schedule-advanced" data-schedule-advanced="${index}"><summary>Testo originale e altre impostazioni</summary>${grid(advanced)}
   ${!row.intervals?.length&&!row.calendar_state?action('parse-intervals','Ricava fasce dal testo'):''}</details>`;
}

export function renderEditors(draft,escape,concepts=[],fields=STRUCTURED,open=false){
 return fields.map(field=>{
  const rows=draft.edits[field];
  const contents=rows.map((row,index)=>{
   const group=field==='schedules'?scheduleEditor(row,index,escape):
    (field==='prestations'?conceptSelector(row,index,concepts,escape):'')+
    '<div class="structured-grid">'+Object.entries(definitions[field]).filter(([key])=>key!=='scope_ref')
     .map(([key,definition])=>control(field,index,key,definition,row[key],escape)).join('')+'</div>';
   const title=rows.length===1&&field==='schedules'?'Turno':`${labels[field]} ${index+1}`;
   return `<fieldset><legend>${title}</legend>${group}<button type="button" data-structured-action="remove-row" data-field-name="${field}" data-row="${index}">Rimuovi voce</button></fieldset>`;
  }).join('')+`<button type="button" data-structured-action="add-row" data-field-name="${field}">Aggiungi voce</button>`;
  return open&&field==='schedules'?'<div class="structured-editor schedule-editor" data-editor="schedules">'+contents+'</div>':
   `<details class="structured-editor" data-editor="${field}" ${open?'open':''}><summary>${labels[field]} · ${rows.length} voci</summary>${contents}</details>`;
 }).join('');
}
export function editConcept(event,draft,concepts){
 const input=event.target.closest('[data-concept]');
 if(!input)return false;
 const term=concepts.find(item=>item.concept_key===input.value);
 const row=draft.edits.prestations[Number(input.dataset.concept)];
 if(!term||row.label===term.label&&row.category===term.category)return false;
 Object.assign(row,{label:term.label,category:term.category,code:'draft:'+crypto.randomUUID(),source_labels:[]});
 delete row.evidence;
 delete row.branch;
 const fieldset=input.closest('fieldset');
 for(const key of ['label','category','branch']){
  const control=fieldset.querySelector('[data-key="'+key+'"]');
  if(control)control.value=row[key]||'';
 }
 return true;
}
export function editStructured(event,draft){
 const input=event.target.closest('[data-structured-field]');if(!input)return null;
 const field=input.dataset.structuredField,row=draft.edits[field][Number(input.dataset.row)],key=input.dataset.key;
 const targets=input.dataset.intervals?input.dataset.intervals.split(',').map(index=>row.intervals[Number(index)]):
  [input.dataset.interval===undefined?row:row.intervals[Number(input.dataset.interval)]];
 const value=input.type==='checkbox'?input.checked:key==='weekday'?Number(input.value):key==='amount'&&input.value!==''?Number(input.value):input.value;
 if(targets.every(target=>target[key]===value))return null;
 for(const target of targets){
  if(value===''&&!['text','value','start','end'].includes(key))delete target[key];else target[key]=value;
 }
 if(field==='prestations'&&['label','category','branch'].includes(key)){row.code='draft:'+crypto.randomUUID();row.source_labels=[];}
 delete row.evidence;syncContacts(draft.edits,field);return field;
}
function changeScheduleBands(row,button,action){
 const indexes=new Set(button.dataset.intervals.split(',').map(Number));
 const selected=row.intervals.filter((_,index)=>indexes.has(index));
 if(action==='add-band'){
  const weekdays=new Set(selected.map(interval=>interval.weekday));
  row.intervals.push(...[...weekdays].map(weekday=>({weekday,start:'',end:'',overnight:false})));
 }else if(action==='remove-band'){
  row.intervals=row.intervals.filter((_,index)=>!indexes.has(index));
 }else{
  const day=Number(button.dataset.day);
  if(selected.some(interval=>interval.weekday===day)){
   row.intervals=row.intervals.filter((interval,index)=>!indexes.has(index)||interval.weekday!==day);
  }else if(selected.every(interval=>interval.weekday===0)){
   for(const interval of selected)interval.weekday=day;
  }else{
   const firstDay=selected[0].weekday;
   row.intervals.push(...selected.filter(interval=>interval.weekday===firstDay).map(interval=>({...interval,weekday:day})));
  }
 }
 delete row.evidence;
}
export function structuredAction(event,draft){
 const button=event.target.closest('[data-structured-action]');if(!button)return null;
 const field=button.dataset.fieldName,index=Number(button.dataset.row),action=button.dataset.structuredAction;
 const row=draft.edits[field][index];
 if(action==='remove-row'){
  if(field==='contacts'){
   const next=draft.edits.contacts.filter((_,i)=>i!==index);
   const schedules=contactReferenceRows(draft.edits.schedules,draft.edits.contacts,next);
   draft.edits.contacts=next;draft.edits.schedules=schedules;
  }else draft.edits[field].splice(index,1);
 }
 if(action==='add-row')draft.edits[field].push(({prestations:{prestation_id:'draft:'+crypto.randomUUID(),code:'draft:'+crypto.randomUUID(),label:'',category:'salute'},schedules:{scope:'unknown',text:'',intervals:[]},conditions:{type:'other',scope:'unknown',text:''},contacts:{channel:'other',value:'',owner:'unknown'},costs:{state:'unknown',scope:'unknown'}})[field]);
 if(action==='parse-intervals'){
  const intervals=!row.calendar_state&&parseWeeklyIntervals(row.text);
  if(!intervals)throw Error('schedule_text_ambiguous');
  row.intervals=intervals;
  delete row.evidence;
 }
 if(action==='add-interval'){row.intervals??=[];row.intervals.push({weekday:0,start:'',end:'',overnight:false});delete row.evidence;}
 if(action==='remove-interval'){row.intervals.splice(Number(button.dataset.interval),1);delete row.evidence;}
 if(['add-band','remove-band','toggle-schedule-day'].includes(action))changeScheduleBands(row,button,action);
 syncContacts(draft.edits,field);return field;
}

/** Place alternatives beside the field they actually change, including contact aliases. */
export function proposalField(finding){
 const fields=[...new Set(finding.options.flatMap(option=>Object.keys(changesOf(finding,option))))];
 if(fields.length&&fields.every(field=>['phones','contacts'].includes(field)))return 'contacts';
 if(fields.length===1)return fields[0];
 return fields.includes(finding.target)?finding.target:fields[0]||finding.target;
}
