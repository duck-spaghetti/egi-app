import {sourceScheduleDisplay} from '../services/source-schedule.js';

/** Extra filters use only structured facts on the selected binding, never prose inference. */
export const refinementAxes=['audiences','costs','access','levels','meals'];
const uncertain=value=>value.scope==='unknown'||value.scope_uncertain===true;
const distinct=values=>[...new Map(values.map(value=>[value.code,value])).values()];

/** Reader facts are authoritative; legacy complete records retain their typed classifications. */
export function refinementFacts(poi){
 const raw=poi.raw||poi,data=raw.refinement;
 if(data){
  const audience=(data.conditions||[]).filter(value=>value.type==='audience'&&!uncertain(value)&&(value.code||value.text));
  return {...data,operational_status:data.operational_status??raw.operational_status,
   audiences:distinct(audience.map(value=>({code:value.code?'term:'+value.code:'literal:'+value.text,label:value.text||value.code}))),
   costs:distinct((data.costs||[]).filter(value=>!uncertain(value)&&['free','paid','contribution','variable'].includes(value.state)).map(value=>({code:value.state,label:value.state}))),
   access:raw.access_tags||[],levels:(raw.course_levels||[]).map(value=>({code:value,label:value})),meals:(raw.meal_times||[]).map(value=>typeof value==='string'?{code:value,label:value}:value)};
 }
 if(['trial','published'].includes(raw.mode))return {};
 return {audiences:raw.audiences||[],costs:raw.cost_tag&&raw.cost_tag!=='unknown'?[{code:raw.cost_tag,label:raw.cost_tag}]:[],access:raw.access_tags||[],levels:(raw.course_levels||[]).map(value=>({code:value,label:value})),meals:raw.meal_times||[]};
}

/** Civil dates and clocks stay in the schedule's territory, not the browser timezone. */
function civil(now,timezone,chosen){
 if(chosen){
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(chosen))return null;
  const [date,time]=chosen.split('T'),stamp=new Date(date+'T12:00:00Z');
  if(!Number.isFinite(stamp.getTime())||stamp.toISOString().slice(0,10)!==date)return null;
  const [hour,minute]=time.split(':').map(Number);if(hour>23||minute>59)return null;
  return {date,minute:hour*60+minute,weekday:(stamp.getUTCDay()+6)%7};
 }
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(value=>[value.type,value.value]));
 return civil(now,timezone,`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`);
}
const minutes=value=>{const match=String(value||'').match(/^(\d{2}):(\d{2})(?::00)?$/);return match&&+match[1]<24&&+match[2]<60?+match[1]*60+(+match[2]):null;};
const valid=(value,date)=>['valid_from','valid_to','valid_until'].every(key=>!value[key]||(/^\d{4}-\d{2}-\d{2}$/.test(value[key])&&Number.isFinite(Date.parse(value[key]))&&(key==='valid_from'?date>=value[key]:date<=value[key])));
const previousDate=date=>new Date(new Date(date+'T12:00:00Z').getTime()-86400000).toISOString().slice(0,10);

/** Match the provider's canonical eligibility, completeness and exception semantics. */
function canonicalOpening(data,now,chosen){
 const groups=new Map();
 for(const row of data.canonical_hours||[]){if(row.scope_code!=='service')continue;const list=groups.get(row.schedule_id)||[];list.push(row);groups.set(row.schedule_id,list);}
 const schedules=data.canonical_schedules||[...groups].map(([id,rows])=>({...rows[0],schedule_id:id}));
 const eligible=[];
 for(const schedule of schedules){
  const current=civil(now,schedule.timezone_name||'Europe/Rome',chosen);if(!current)return 'unknown';
  const rows=groups.get(schedule.schedule_id)||[],prior=previousDate(current.date);
  if(schedule.valid_from&&current.date<schedule.valid_from)continue;
  if(schedule.valid_until&&current.date>schedule.valid_until){
   const priorRows=rows.filter(row=>Number(row.iso_weekday)===(current.weekday+6)%7+1);
   const carry=prior===schedule.valid_until&&(priorRows.some(row=>Number(row.end_day_offset)===1&&minutes(row.closes_at)!==null&&current.minute<minutes(row.closes_at))||schedule.completeness!=='complete'||!priorRows.some(row=>row.day_completeness==='complete'&&row.day_state!=='unknown'));
   if(!carry)continue;
  }
  eligible.push({schedule,current,rows});
 }
 if(eligible.length!==1)return 'unknown';
 const {schedule,current,rows}=eligible[0];
 const inInterval=(start,finish,offset,prior)=>{const a=minutes(start),b=minutes(finish);return a!==null&&b!==null&&(prior?Number(offset)===1&&current.minute<b:current.minute>=a&&(Number(offset)===1||current.minute<b));};
 let unknown=false,open=false;
 for(const prior of [false,true]){
  const date=prior?previousDate(current.date):current.date,weekday=prior?(current.weekday+6)%7+1:current.weekday+1;
  if(!valid(schedule,date))continue;
  const day=rows.filter(row=>Number(row.iso_weekday)===weekday);
  if(schedule.completeness!=='complete'||!day.length||day.some(row=>row.day_state==='unknown'||row.day_completeness!=='complete'))unknown=true;
  if(day.some(row=>row.day_state==='intervals'&&inInterval(row.opens_at,row.closes_at,row.end_day_offset,prior)))open=true;
 }
 let status=open?'open':unknown?'unknown':'closed',effects=[];
 for(const event of data.calendar_events||[]){
  if(event.schedule_id!==schedule.schedule_id||current.date<event.date_from||previousDate(current.date)>event.date_until)continue;
  if(event.event_kind==='advisory'){if(current.date<=event.date_until)return 'unknown';continue;}
  if(!event.effect_kind)return 'unknown';
  const exceptionOpen=[false,true].some(prior=>{const date=prior?previousDate(current.date):current.date;return date>=event.date_from&&date<=event.date_until&&(event.intervals||[]).some(row=>inInterval(row.opens,row.closes,row.end_day_offset,prior));});
  if(current.date>event.date_until){if(event.effect_kind==='closed'||!exceptionOpen)continue;effects.push('open');}
  else effects.push(event.effect_kind==='closed'?'closed':event.effect_kind==='replace'?(exceptionOpen?'open':'closed'):exceptionOpen?'open':status);
 }
 if(effects.length>1)return 'unknown';
 return effects[0]||status;
}

/** Source schedules share the existing strict structured-interval projection. */
export function refinementOpening(data,now=new Date(),chosen=null,timezone='Europe/Rome'){
 try{
  if(['temporarily_closed','defunct'].includes(data.operational_status))return 'closed';
  if(data.canonical_hours)return canonicalOpening(data,now,chosen);
  const schedules=data.schedules||[],zones=[...new Set(schedules.map(value=>value.timezone).filter(Boolean))];if(zones.length>1)return 'unknown';timezone=zones[0]||timezone;
  const current=civil(now,timezone,chosen);if(!current||!schedules.length||schedules.some(value=>!valid(value,current.date)))return 'unknown';
  const display=sourceScheduleDisplay(schedules.map(value=>({...value,valid_from:null,valid_to:null})),{timezone,now});
  if(!display.days)return 'unknown';
  const today=display.days[current.weekday],yesterday=display.days[(current.weekday+6)%7];
  if(today.intervals.some(value=>{const start=minutes(value.opens_raw),end=minutes(value.closes_raw);return current.minute>=start&&(end<start||current.minute<end);})||schedules.every(value=>valid(value,previousDate(current.date)))&&yesterday.intervals.some(value=>{const start=minutes(value.opens_raw),end=minutes(value.closes_raw);return end<start&&current.minute<end;}))return 'open';
  return today.state==='declared'?'closed':'unknown';
 }catch{return 'unknown';}
}

/** Match all selected axes on this card, with explicit per-group inclusion of unknowns. */
export function matchesRefinement(poi,filter={},skip=null,now=new Date(),timezone='Europe/Rome'){
 if(!refinementAxes.some(axis=>filter[axis]?.length)&&!filter.openNow&&!filter.at)return true;
 const facts=refinementFacts(poi);
 for(const axis of refinementAxes){
  const selected=filter[axis]||[];if(!selected.length||skip==='extra-'+axis)continue;
  const values=(facts[axis]||[]).map(value=>value.code);
  if(!values.some(value=>selected.includes(value))&&!(filter.unknown?.[axis]&&!values.length))return false;
 }
 if((filter.openNow||filter.at)&&skip!=='extra-opening'){
  const status=refinementOpening(facts,now,filter.openNow?null:filter.at,timezone);
  if(status!=='open'&&!(status==='unknown'&&filter.unknown?.opening))return false;
 }
 return true;
}
