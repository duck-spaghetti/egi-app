/** Trial headers show factual summary cells without guessing missing organiser/time/position. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const {createPresentation}=await environment().load('features/services/presentation.js');
 let userLoc=null;const model=createPresentation({snapshot:()=>({categories:[],lang:'it',userLoc}),context:{profile:{timezone:'Europe/Rome'}},translate:(key,values,fallback)=>fallback||key});
 const now=new Date('2026-12-17T17:30:00Z');
 const serd={id:'8b4c1331-38a6-5501-90f9-d7e6bc48e849',latitude:41.9,longitude:12.5,address:'Via dei Riari, 48',raw:{data_status:'egi_live_trial',name:'SERD ASL RM1 - Via dei Riari, 48',organization_raw:null,catalogue_details:{description:'ASL Roma 1',schedules:[]}}};
 const before=JSON.stringify(serd),missing=model.renderServiceHeader(serd,{now});
 assert.match(missing,/service-organizers[\s\S]*?<span>Non indicato<\/span>/);assert.match(missing,/Scegli un punto di riferimento/);assert.match(missing,/data-opening-persistent/);assert.match(missing,/data-opening-cell><span/);assert.match(missing,/>Non disponibile<\/strong>/);
 userLoc={lat:41.901,lng:12.501};
 const days=['lun','mar','mer','gio','ven','sab','dom'].map((day,i)=>({day,label:day,issues:[],intervals:[0,3].includes(i)?[{opens_raw:'18:00',closes_raw:'19:30',label:'18:00–19:30'}]:[]}));
 const available={...serd,id:'bce31a9e-122d-522d-8bdc-52933eb3a9be',raw:{...serd.raw,name:'A.A. Gruppo Antelao',organization_raw:'A.A. Alcolisti Anonimi APS',hours_display:{timezone:'Europe/Rome',days}}};
 const header=model.renderServiceHeader(available,{now});assert.match(header,/A\.A\. Alcolisti Anonimi APS/);assert.match(header,/Aperto ora/);assert.match(header,/class="service-distance">\d+ m<\/span>/);
 const withoutPoint=model.renderServiceHeader({...available,latitude:null,longitude:null},{now});assert.match(withoutPoint,/Non disponibile per questa sede/);
 const multiple={...available,raw:{...available.raw,site_context:{sites:[{},{}]},selected_binding_id:null}};assert.match(model.renderServiceHeader(multiple,{now}),/Scegli una sede/);assert.doesNotMatch(model.renderServiceHeader(multiple,{now}),/Aperto ora/);
 const selected={...multiple,raw:{...multiple.raw,selected_binding_id:'chosen'}};assert.match(model.renderServiceHeader(selected,{now}),/Aperto ora/);
 assert.equal(JSON.stringify(serd),before);console.log('PASS: missing/available trial header, distance reference, explicit site and no text inference');
})().catch(error=>{console.error(error);process.exitCode=1;});
