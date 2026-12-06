/** Literal completion cannot silently accept fuzzy corrections, civic identity or ambiguous streets. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{const {literalCompletion,exactSuggestion}=await environment().load('features/origin/catalogue.js');
 const row={kind:'street',label:'VIA OSTIENSE, Roma',address:{street:'VIA OSTIENSE',civic:null},display_label:'Via Ostiense, Roma',display_address:{street:'Via Ostiense',civic:null}};
 assert.equal(literalCompletion(row,'Osti'),'Ostiense');assert.equal(literalCompletion(row,'Ostiensse'),null);
 assert.equal(exactSuggestion(row,'Ostiense'),true);assert.equal(exactSuggestion(row,'Ostiensse'),false);
 assert.equal(literalCompletion({...row,kind:'civic',display_address:{street:'Via Ostiense',civic:'12/A'}},'Via Ostiense 12/'),'Via Ostiense 12/A');
 assert.equal(exactSuggestion({...row,kind:'street_type'},'Via'),false);
 console.log('PASS: literal completion, fuzzy rejection, name-only submission and civic suffix preservation');
})().catch(error=>{console.error(error);process.exitCode=1;});

(async()=>{
 const env=environment({requestAnimationFrame:()=>1,cancelAnimationFrame(){}});const {createAddressCatalogue}=await env.load('features/origin/catalogue.js');let projections=0;
 const base={kind:'street',street_id:'1',snapshot_id:'12345678-1234-1234-1234-123456789012',label:'Via Ostiense',address:{street:'Via Ostiense',civic:null}};
 const suggestions=[base,...Array.from({length:4},(_,i)=>({...base,street_id:String(i+2),label:'Via altra '+i,address:{street:'Via altra '+i}})),{...base,street_id:'6'}];
 const api=createAddressCatalogue({scope:{signal:new AbortController().signal},translate:key=>key,onSelectIntent(){},select(){},http:{async request(url,options){
  if(url.endsWith('/map-point')){projections++;throw Error('must remain ambiguous');}
  return {ok:true,json:async()=>({suggestions,input_revision:JSON.parse(options.body).input_revision})};
 }}});
 await api.search('Via Ostiense');assert.equal(projections,0,'a sixth exact candidate must still prevent automatic selection');
 assert.equal(env.get('address-results').children.length,5,'only visible choices are capped');api.dispose();
 console.log('PASS: five-row UI cap preserves ambiguity across all returned candidates');
})().catch(error=>{console.error(error);process.exitCode=1;});
