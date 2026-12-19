/** Shared synthetic contract examples exercise production quote and source helpers. */
const assert=require('node:assert/strict');
const corpus=require('./fixtures/map_contracts.json');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();
 const {renderSourceQuote,sourceNumbers}=await env.load('features/services/field-evidence.js');
 for(const item of corpus.quotes)for(const [language,expected] of Object.entries(item.expected)){
  const input=typeof item.value==='string'?item.value:JSON.stringify(item.value);
  const html=renderSourceQuote(input,{language});
  for(const text of expected)assert(html.includes('<mark>'+text+'</mark>'),item.id+' '+language);
  assert(!html.includes('SYNTHETIC-ID'));
 }
 const numbers=sourceNumbers(corpus.references.map(ref=>({source_id:ref.source})));
 assert.equal(numbers.size,2);
 assert.equal(numbers.get(corpus.references[0].source),numbers.get(corpus.references[2].source));
 const {positionMarkers}=await env.load('features/map/pins.js');
 const manual=corpus.position.manual,gps=corpus.position.gps;
 assert.deepEqual(positionMarkers({userLoc:{lng:manual[0],lat:manual[1]}}),
  positionMarkers({deviceLoc:{lng:gps[0],lat:gps[1]}}));
 const {createSites}=await env.load('features/map/sites.js');
 const logical=corpus.sites.map((site,index)=>({id:site.service,raw:{mode:'trial',places:[{
  binding_id:'binding-'+index,site_id:site.site,site_namespace:'synthetic',
  geometry:{type:'Point',coordinates:site.coordinates}
 }]}}));
 const sites=createSites({context:{localCatalogue:{schema_version:1,protocol:'context.v1'}},snapshot:()=>({})});
 const groups=sites.groups(logical);
 assert.deepEqual(JSON.parse(JSON.stringify(groups.map(group=>group.map(poi=>poi.id)))),[
  ['service-a','service-b'],['service-c'],['service-d']
 ]);
 sites.dispose();
 const {sourceScheduleDisplay}=await env.load('features/services/source-schedule.js');
 const {createPresentation}=await env.load('features/services/presentation.js');
 const model=createPresentation({snapshot:()=>({lang:'it'}),context:{profile:{timezone:'Europe/Rome'}},translate:(_k,_p,f)=>f});
 for(const item of corpus.schedules){
  const before=JSON.stringify(item.value);
  const display=sourceScheduleDisplay([item.value],{now:new Date('2026-12-17T00:00:00Z')});
  if(item.id==='partial')assert.equal(model.sourceOpeningStatus(display,new Date('2026-12-17T00:00:00Z')).kind,'unknown');
  if(item.id==='overnight')assert.equal(model.sourceOpeningStatus(display,new Date('2026-12-17T00:00:00Z')).kind,'closing');
  assert.equal(JSON.stringify(item.value),before);
 }
 console.log('PASS shared Map contract corpus');
})().catch(error=>{console.error(error);process.exitCode=1;});
