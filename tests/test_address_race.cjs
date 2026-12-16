/** A delayed catalogue projection cannot overwrite a more recent manual reference choice. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 let device;const env=environment({requestAnimationFrame:callback=>setTimeout(callback,16),cancelAnimationFrame:clearTimeout,
  navigator:{geolocation:{getCurrentPosition(ok){device=ok;}}}});
 const {createOrigin}=await env.load('features/origin/index.js');const references=[];let finish,ready;
 const pending=new Promise(resolve=>{finish=resolve;}),started=new Promise(resolve=>{ready=resolve;});
 const street={kind:'street',street_id:'1',snapshot_id:'12345678-1234-1234-1234-123456789012',label:'Via Ostiense, Roma',address:{street:'Via Ostiense',civic:null}};
 const origin=createOrigin({context:{canonical:true,cityName:'Roma'},scope:{signal:new AbortController().signal},contains:()=>true,translate:key=>key,
  emit:(type,value)=>{if(type==='reference')references.push(value);},http:{async request(url,options){
   if(url.endsWith('/suggest'))return {ok:true,json:async()=>({suggestions:[street],input_revision:JSON.parse(options.body).input_revision})};
   ready();return pending;
  }}});
 const old=origin.search('Via Ostiense');await started;
 origin.set(41.91,12.51,'New manual reference');
 finish({ok:true,json:async()=>({...street,point_kind:'street_representative',map_point:{latitude:41.9,longitude:12.5}})});
 await old;assert.equal(references.length,1);assert.equal(references[0].label,'New manual reference');
 let release,anncsuStarted;const projection=new Promise(resolve=>{release=resolve;}),waiting=new Promise(resolve=>{anncsuStarted=resolve;});
 const next=createOrigin({context:{canonical:true,cityName:'Roma'},scope:{signal:new AbortController().signal},contains:()=>true,translate:key=>key,
  emit:(type,value)=>{if(type==='reference')references.push(value);},http:{async request(url,options){
   if(url.endsWith('/suggest'))return {ok:true,json:async()=>({suggestions:[street],input_revision:JSON.parse(options.body).input_revision})};
   anncsuStarted();return projection;
  }}});
 next.locate();const submitted=next.search('Via Ostiense');await waiting;
 device({coords:{latitude:41.95,longitude:12.55}});
 assert.equal(references.length,1,'an earlier device callback must not supersede a newer submitted address');
 release({ok:true,json:async()=>({...street,point_kind:'street_representative',map_point:{latitude:41.9,longitude:12.5}})});
 await submitted;assert.equal(references.length,2);assert.equal(references.at(-1).lat,41.9);next.dispose();origin.dispose();
 console.log('PASS: an obsolete catalogue resolution cannot overwrite a later manual reference');
})().catch(error=>{console.error(error);process.exitCode=1;});
