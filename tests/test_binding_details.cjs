/** Effective site facts use the real Map renderers, including empty published overrides. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment(),{bindingCard}=await env.load('features/services/binding-cards.js');
 const {createPresentation}=await env.load('features/services/presentation.js');
 const model=createPresentation({snapshot:()=>({categories:[],lang:'it'}),context:{localCatalogue:{mode:'trial'}},translate:(_k,_p,f)=>f||''});
 const common={description:'Parent description',prestations:[{label:'Common offer'}],contacts:[{channel:'phone',value:'111'}],schedules:[{scope:'service',intervals:[{weekday:1,start:'09:00',end:'10:00'}]}],conditions:[],costs:[]};
 const facts={...common,contacts:[{channel:'phone',value:'222'}],prestations:[{label:'Site Y offer'}],schedules:[{scope:'service',intervals:[{weekday:2,start:'11:00',end:'12:00'}]}]};
 for(const status of ['egi_live_trial','approved_canonical_local']){
  const row={id:'A',data_status:status,name:'Service',places:[{binding_id:'X',address:'X'},{binding_id:'Y',address:'Y'}],catalogue_details:common,
   site_context:{sites:[{binding_id:'X',effective:{...common,schedules:[],contacts:[],prestations:[]}},{binding_id:'Y',effective:facts}]}};
  const before=JSON.stringify(row),y=bindingCard(row,'Y'),x=bindingCard(row,'X');
  const yp=model.normalizePublicService(y),xp=model.normalizePublicService(x);
  const ym=model.renderInfoSection(yp)+model.renderHoursSection(yp)+model.renderContactsSection(yp);
  assert.match(ym,/Site Y offer/);assert.match(ym,/11:00–12:00/);assert.match(ym,/222/);assert.doesNotMatch(ym,/09:00–10:00|tel:111|Common offer/);
  const xm=model.renderInfoSection(xp)+model.renderHoursSection(xp)+model.renderContactsSection(xp);
  assert.doesNotMatch(xm,/09:00–10:00|tel:111|Common offer/);assert.equal(x.contacts.length,0);
  assert.equal(model.renderSiteCount(yp),'');assert.equal((ym.match(/id="sec-info"/g)||[]).length,1);
  assert.equal(JSON.stringify(row),before);
 }
 console.log('PASS single effective trial/published sheet; empty overrides, no sibling facts and immutable input');
})().catch(error=>{console.error(error);process.exitCode=1;});
