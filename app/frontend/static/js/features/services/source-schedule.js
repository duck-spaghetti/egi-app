/** Adapt already structured CM service intervals; never parse schedule prose. */
const days=[['lun','Lunedì'],['mar','Martedì'],['mer','Mercoledì'],['gio','Giovedì'],['ven','Venerdì'],['sab','Sabato'],['dom','Domenica']];
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
export function sourceScheduleDisplay(schedules,{timezone='Europe/Rome',now=new Date()}={}){
 const rows=Array.isArray(schedules)?schedules:[];
 const unknown=note=>({timezone,opening_note:note,raw_text:rows.map(row=>row.text||'').filter(Boolean).join(' · ')});
 if(!rows.length)return unknown('La scheda non indica orari per questo ambito');
 let today;try{today=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}catch{return unknown('Orari da verificare');}
 const result=days.map(([day,label])=>({day,label,intervals:[],issues:[],state:'unknown'}));
 for(const row of rows){
  if(!['service','delivery'].includes(row.scope)||row.appointment_required||row.prestation_refs?.length||
   row.calendar_state&&!['weekly','recurring','regular'].includes(row.calendar_state)||
   ['ambiguous','conflicting','unresolved'].includes(row.review_state))return unknown('Ambito o calendario degli orari da verificare');
  for(const key of ['valid_from','valid_to'])if(row[key]&&(!/^\d{4}-\d{2}-\d{2}$/.test(row[key])||(key==='valid_from'?today<row[key]:today>row[key])))return unknown('Periodo degli orari da verificare');
  if(!Array.isArray(row.intervals)||!row.intervals.length)return unknown('Orari solo testuali o incompleti: da verificare');
  for(const value of row.intervals){
   if(!Number.isInteger(value.weekday)||value.weekday<1||value.weekday>7||!clock.test(value.start)||!clock.test(value.end)||value.start===value.end||value.start>value.end&&value.overnight===false)return unknown('Intervalli degli orari da verificare');
   const day=result[value.weekday-1];day.state='declared';day.intervals.push({opens_raw:value.start,closes_raw:value.end,overnight:value.start>value.end,label:`${value.start}–${value.end}`,review_note:null});
  }
 }
 return {timezone,days:result,opening_note:'Calcolato dagli orari dichiarati nella scheda di prova; da verificare con chi eroga il servizio'};
}
/** An explicit site owns its effective schedule, including an explicit empty override. */
export function trialOpeningDisplay(raw,options={}){
 if(raw.data_status!=='egi_live_trial')return raw.hours_display;
 const sites=raw.site_context?.sites;
 if(sites?.length){const selected=sites.find(site=>site.binding_id===raw.selected_binding_id);return selected?effectiveSiteDisplay(selected.effective||{},options).hours_display:{opening_note:'Scegli una sede per consultarne gli orari'};}
 return effectiveSiteDisplay({schedules:raw.catalogue_details?.schedules||raw.schedules},options).hours_display;
}


/** One owner adapts effective contact and timetable facts for cards and their actions. */
export function effectiveSiteDisplay(facts,options={}){
 const schedules=Array.isArray(facts.schedules)?facts.schedules:[];
 const zones=[...new Set(schedules.map(row=>row.timezone).filter(Boolean))];
 const display=zones.length>1?{opening_note:'Fusi orari discordanti: da verificare'}:
  sourceScheduleDisplay(schedules,{...options,timezone:zones[0]||options.timezone||'Europe/Rome'});
 const contacts=(Array.isArray(facts.contacts)?facts.contacts:[]).map(row=>({...row,
  type:row.channel==='website'?'web':row.channel||row.type,label:row.display||row.label||row.value}));
 return {contacts,hours_display:display};
}

/** Header/actions consume the same effective projection as the selected detail sections. */
export function siteActionView(poi,selected,options={}){
 if(!selected)return poi;
 const projected=effectiveSiteDisplay(selected.effective||{},options);
 if(poi.raw?.data_status==='approved_canonical_local'&&projected.hours_display.days)projected.hours_display.opening_note='Calcolato dagli orari dichiarati per la sede selezionata; verificare con chi eroga il servizio';
 return {...poi,contacts:projected.contacts,place_contacts:[],raw:{...poi.raw,...projected}};
}
