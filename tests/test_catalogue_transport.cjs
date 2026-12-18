/** Live item/site identities never enter the legacy public-preview place reader. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment(),{createTransport}=await env.load('features/transport/index.js');
 const requests=[],events=[];
 const dependencies={scope:{signal:new AbortController().signal,check(){}},http:{request:async url=>{requests.push(url);return {ok:true,json:async()=>({availability:'available',places:{}})};}},sites:{},emit:(...args)=>events.push(args)};
 const live=createTransport({...dependencies,placeLookupAvailable:false});
 const poi={id:'private-item',place_id:'private-site',latitude:41.9,longitude:12.5,raw:{placement:{section:'services'}}};
 await live.summaries();await live.detail(poi);
 assert.equal(requests.length,0,'neither an item nor a site UUID reaches the public reader');
 assert.deepEqual(JSON.parse(JSON.stringify(events)),[['transit',{availability:'unavailable',places:{}}]]);
 assert(live.shell(poi).includes('non disponibili per questo catalogo'));
 assert(!live.shell(poi).includes('data-transit-place'));
 assert.equal(live.shell({...poi,latitude:null,longitude:null}),'');
 const legacy=createTransport(dependencies);await legacy.summaries();
 assert.deepEqual(requests,['/api/preview/transit/places'],'legacy keeps the existing provider');
 console.log('PASS live catalogue transport capability: explicit unavailable, zero public site lookup, legacy retained');
})().catch(error=>{console.error(error);process.exitCode=1;});
