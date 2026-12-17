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
 if(sites?.length){const selected=sites.find(site=>site.binding_id===raw.selected_binding_id);return selected?sourceScheduleDisplay(selected.effective?.schedules,options):{opening_note:'Scegli una sede per consultarne gli orari'};}
 return sourceScheduleDisplay(raw.catalogue_details?.schedules||raw.schedules,options);
}
