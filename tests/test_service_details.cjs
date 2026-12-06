/** Real service presentation: territory-local calendar emphasis and the directions choice. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 class FrozenDate extends Date{constructor(...args){super(...(args.length?args:['2026-11-26T23:30:00Z']));}}
 const {createPresentation}=await environment({Date:FrozenDate}).load('features/services/presentation.js');
 const days=['lun','mar','mer','gio','ven','sab','dom'].map(day=>({day,label:day,intervals:[],state:'closed'}));
 const poi={id:'test',latitude:41.9,longitude:12.5,contacts:[],raw:{data_status:'approved_canonical_local',hours_display:{days}}};
 const model=createPresentation({snapshot:()=>({categories:[]}),context:{view:{mode:'3d',available:true},profile:{timezone:'Europe/Rome'}},translate:(k,p,f)=>f||k});
 const html=model.renderHoursSection(poi);assert.equal((html.match(/aria-current="date"/g)||[]).length,1);assert(html.includes('<th scope="row" data-calendar-day="ven" aria-current="date">ven</th>'),'Rome Friday highlighted while UTC is still Thursday');
 const today=markup=>markup.split('<div class="hours-today">')[1].split('</section>')[0];
 assert.match(today(html),/Oggi, Venerdì:.*Chiuso/s);
 const friday=days.find(day=>day.day==='ven');
 friday.state='unknown';
 assert.match(today(model.renderHoursSection(poi)),/Orari da verificare/);
 friday.intervals=[{opens_raw:'14:30',label:'14:30–17:00'},{opens_raw:'09:00',label:'09:00–12:30'}];
 const split=model.renderHoursSection(poi);
 assert.match(today(split),/09:00–12:30.*14:30–17:00/s);
 assert.match(split,/<details class="hours-week"><summary>Tutti gli orari<\/summary>/);
 const previewPoi={...poi,raw:{hours_display:{days:[
  {day:'gio',label:'gio',issues:[],intervals:[{opens_raw:'22:00',closes_raw:'02:00',overnight:true,label:'22:00–02:00 (del giorno dopo)'}]},
  {day:'ven',label:'ven',issues:[],intervals:[{opens_raw:'09:00',closes_raw:'17:00',label:'09:00–17:00'}]}
 ]}}};
 assert.match(today(model.renderHoursSection(previewPoi)),/00:00–02:00.*09:00–17:00/s);
 const rawHours=model.renderHoursSection({...poi,raw:{hours_display:{raw_text:'Solo su appuntamento'}}});
 assert.match(rawHours,/Solo su appuntamento/);
 assert(!rawHours.includes('hours-week'));
 const bar=model.renderServiceBar(poi);assert(bar.includes('Indicazioni'));assert(bar.includes('Apri Google Maps'));assert(bar.includes('data-walk-in-app'));assert(bar.includes('target="_blank" rel="noopener noreferrer"'));assert(!bar.includes('data-walk-in-app disabled'));
 const addressOnly=model.renderServiceBar({...poi,address:'Via Roma 1',latitude:null,longitude:null});assert(addressOnly.includes('Apri Google Maps'));assert(addressOnly.includes('data-walk-in-app disabled'),'address-only Google fallback must not enable in-app routing');
 const unavailable=createPresentation({snapshot:()=>({categories:[]}),context:{view:{mode:'2d',available:false}},translate:(k,p,f)=>f||k});assert(unavailable.renderServiceBar(poi).includes('data-walk-in-app disabled'),'no dead route action without 3D');
 const contacts=[{type:'website',value:'https://example.org'},{type:'email',value:'a@example.org'},{type:'phone',value:'06123'},{type:'phone',value:'06456'}];
 const preview=model.renderServiceHeader({...poi,contacts});
 const quick=preview.split('<div class="service-quick-actions">')[1].split('<p class="service-status')[0];
 assert(quick.includes('tel:06123'));assert(!quick.includes('mailto:a@example.org'));assert(!quick.includes('06456'));assert(!quick.includes('https://example.org'));
 assert(model.renderServiceHeader({...poi,contacts:contacts.slice(0,1)}).includes('https://example.org'),'website fills a missing phone/email slot');
 assert(!model.renderServiceHeader({...poi,contacts:[{type:'phone',value:'06123',is_active:false}]}).includes('tel:06123'));
 assert(!model.renderServiceBar(poi).includes('>Mail<'),'absent contacts do not create disabled entries');
 assert(!model.renderServiceHeader(poi).includes('>Distanza<'),'absent reference does not create a distance placeholder');
 const located=createPresentation({snapshot:()=>({categories:[],userLoc:{lat:41.91,lng:12.51}}),context:{},translate:(k,p,f)=>f||k});
 assert(located.renderServiceHeader(poi).includes('>Distanza<'),'computed reference distance stays visible');
 const emailPreview=model.renderServiceHeader({...poi,contacts:contacts.slice(0,2)});
 assert(emailPreview.includes('mailto:a@example.org'),'email is preferred to website when phone is missing');
 const status=(opening,now='2026-11-27T09:00:00Z')=>model.sourceOpeningStatus({canonical_opening:opening},new FrozenDate(now));
 assert.match(status({status:'open',closes_at:'2026-11-27T17:00:00Z'}).label,/chiude alle 18:00/);
 assert.equal(status({status:'open',closes_at:'2026-11-27T17:00:00Z'}).kind,'open');
 assert.equal(status({status:'open',closes_at:'2026-11-27T09:30:00Z'}).kind,'closing');
 assert.match(status({status:'closed',next_status:'open',next_transition_at:'2026-11-27T17:00:00Z'}).label,/apre alle 18:00/);
 assert.match(status({status:'closed',next_status:'open',next_transition_at:'2026-11-28T08:00:00Z'}).label,/apre domani alle 09:00/);
 assert.match(status({status:'open',closes_at:'2026-11-28T01:00:00Z'}).label,/chiude domani alle 02:00/);
 assert.match(status({status:'closed',next_status:'open',next_transition_at:'2026-10-25T08:00:00Z'},'2026-10-24T21:30:00Z').label,/domani alle 09:00/,'civil tomorrow across DST');
 assert.match(status({status:'closed',next_status:'open',next_transition_at:'2026-11-30T08:00:00Z'}).label,/lunedì 30\/11 alle 09:00/);
 assert(!status({status:'closed',next_status:'unknown',next_transition_at:'2026-11-27T17:00:00Z'}).label.includes('apre'));
 assert(!status({status:'open',closes_at:'invalid'}).label.includes('chiude'));
 assert(!status({status:'open'}).label.includes('chiude'),'24h without boundary has no invented closing');
 assert.equal(status({status:'closed',next_status:'open',next_transition_at:'2000-01-01T00:00:00Z'}).kind,'unknown');
 assert(!status({status:'closed',next_status:'open',next_transition_at:'2026-11-27T17:00:00Z'}).label.includes('da verificare'));
 const access=model.serviceAccess({raw:{conditions:[{text:'Su appuntamento',state:'unknown'}],access_tags:[{label:'Su appuntamento'},{label:'Accesso libero'}]}});
 assert.deepEqual(Array.from(access),['Su appuntamento · da verificare','Accesso libero'],'duplicate tags do not remove explicit uncertainty');
 console.log('PASS: local calendar day, integrated Google/in-app choice, unavailable route state and shared access facts');
})().catch(e=>{console.error(e);process.exitCode=1;});
