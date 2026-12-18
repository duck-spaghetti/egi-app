/** Exercise actual B121 modules with bounded blocks and no partial adoption. */
const assert=require('node:assert/strict'),{webcrypto,createHash}=require('node:crypto');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment({crypto:webcrypto,TextEncoder});
 const {loadMapProjection,inflateMapRow}=await env.load('features/services/map-projection.js');
 const expected={schema_version:1,row_schema_version:1,context_key:'trial/test',catalogue_revision:'one',preparation_id:'prep',mode:'trial',access_scope:'local',geography_available:true};
 const rows=Array.from({length:401},(_,i)=>({id:String(i),name:'Service '+i,categories:[],sites:[],display_fields:{delivery_mode:'telephone',offers:[{code:'remote',need:'salute',label:'Remote'}]}}));
 const hash=createHash('sha256').update(rows.map(row=>row.id).sort().join('\n')).digest('hex');
 const job={...expected,projection_schema_version:1,job_id:'one',lease_id:'lease',state:'ready',loaded:401,total:401,cache_reused:false};
 const orderHash=createHash('sha256').update(rows.map(row=>row.id).join('\n')).digest('hex');
 const block=offset=>({...job,vocabulary:{categories:[],concepts:[]},row_ids_sha256:hash,row_order_sha256:orderHash,items:rows.slice(offset,offset+200),coverage:{offset,limit:200,total:401,returned:rows.slice(offset,offset+200).length,next_offset:offset+200<401?offset+200:null,complete:offset+200>=401}});
 const calls=[],progress=[];let release,lastPending=false;
 const promise=loadMapProjection({request:async(url,options)=>{
  calls.push({url,options});if(options?.method==='POST')return job;
  const offset=Number(new URL(url,'http://localhost').searchParams.get('offset'));
  if(offset===400){lastPending=true;await new Promise(resolve=>{release=resolve;});}return block(offset);
 },language:'it',token:'token',progress:value=>progress.push(value),check(){},signal:new AbortController().signal,onJob(){}});
 let settled=false;promise.then(()=>{settled=true;});
 while(!lastPending)await Promise.resolve();
 assert.equal(settled,false,'A first200 plus intermediate blocks must not adopt a partial catalogue');
 release();const value=await promise;assert.equal(value.rows.length,401);assert.equal(value.page.loaded_coverage.complete,true);assert.equal(value.page.projection_cache.cache_reused,false);
 assert.equal(value.rows[0].display_fields.offers[0].code,'remote');assert.equal(value.rows[0].site_count,0);
 assert.equal(calls[0].options.headers['X-EGI-Local-Token'],'token');assert.equal(calls[0].options.method,'POST');
 assert.equal(progress.at(-1).loaded,401);
 await assert.rejects(loadMapProjection({request:async(url,options)=>options?.method==='POST'?job:{...block(0),row_ids_sha256:'wrong',total:200,coverage:{offset:0,limit:200,total:200,returned:200,next_offset:null,complete:true}},language:'it',token:'token',check(){},signal:new AbortController().signal,onJob(){}}),error=>error.code==='catalogue_changed');
 for(const corruption of [{total:402},{row_ids_sha256:'other'},{row_order_sha256:'other'},{coverage:{...block(200).coverage,complete:true}}]){
  await assert.rejects(loadMapProjection({request:async(url,options)=>options?.method==='POST'?job:{...block(Number(new URL(url,'http://localhost').searchParams.get('offset'))),...(url.includes('offset=200')?corruption:{})},language:'it',token:'token',check(){},signal:new AbortController().signal,onJob(){}}),error=>error.code==='catalogue_changed');
 }
 for(const sites of [[],[{site_id:'a',address:'A'},{site_id:'b',address:'B'}]]){
  const row=inflateMapRow({id:'address',address:'Explicit source address',sites},expected);
  assert.equal(row.address,'Explicit source address');if(!sites.length)assert.equal(row.place.address,'Explicit source address');
 }
 for(const field of ['row_ids_sha256','row_order_sha256']){
  await assert.rejects(loadMapProjection({request:async(url,options)=>options?.method==='POST'?job:{...block(Number(new URL(url,'http://localhost').searchParams.get('offset'))),[field]:'wrong'},language:'it',token:'token',check(){},signal:new AbortController().signal,onJob(){}}),error=>error.code==='catalogue_changed');
 }
 const one=inflateMapRow({id:'selected',sites:[{site_id:'site',binding_id:'binding',address:'Via',geometry:null,geography:{state:'missing'}}]},expected);
 assert.equal(one.place,one.places[0]);assert.equal(one.geography.state,'missing');assert.equal(one.item_id,'selected');
 const {createLiveCatalogue}=await env.load('features/services/live-catalogue.js');const seen=[];
 const loader=createLiveCatalogue({context:{localCatalogue:{...expected,protocol:'context.v1',selected:'trial/test',local_token:'token',map_projection:{schema_version:1}}},scope:{check(){},own(){}},cleanup:async(url,options)=>{seen.push({url,options});},http:{async request(url,options){
  seen.push({url,options});return {ok:true,json:async()=>options.method==='POST'?{...job,total:401}:block(Number(new URL(url,'http://localhost').searchParams.get('offset')))};
 }}});
 const bundle=await loader.load('it');assert.equal(bundle.rows.length,401);assert.equal(bundle.rows[0].offers[0].code,'remote');assert.equal(loader.state().loaded_coverage.total,401);
 assert.equal(seen.filter(value=>value.options.method==='DELETE').length,1,'Release read lease immediately after adoption');loader.clear();assert.equal(seen.filter(value=>value.options.method==='DELETE').length,1,'No late cancellation after lease release');
 assert(!seen.some(value=>value.url.includes('tassonomia')),'Vocabulary belongs to the same projection build');
 console.log('PASS B121 full-block adoption, identity digest/refusal, wire aliases, zero-site remote offers, cache provenance and actual loader opt-in');
})().catch(error=>{console.error(error);process.exitCode=1;});
