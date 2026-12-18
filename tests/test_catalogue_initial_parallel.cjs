/** Start two bounded same-snapshot reads, adapt after vocabulary, abort on conflict. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {createLiveCatalogue}=await env.load('features/services/live-catalogue.js');
 const expected={schema_version:1,row_schema_version:1,context_key:'trial/p',catalogue_revision:'one',preparation_id:'p',mode:'trial',access_scope:'local'};
 const context=()=>({localCatalogue:{...expected,protocol:'context.v1',selected:'trial/p'}});
 const vocabulary={...expected,vocabulary:{categories:[{code:'salute',label:'Salute'}],concepts:[{key:'health:P',category:'salute',label:'Mapped P',original_codes:['source-P']}]}};
 const page={...expected,items:[{...expected,id:'one',name:'One',categories:['salute'],site_count:1,places:[{id:'site',site_id:'site',site_namespace:'canonical',binding_id:'binding',geometry:null,filter_facts:{prestations:[{code:'source-P',category:'salute',label:'Source P'}]}}]}],result_counts:{services_total:1},coverage:{total:1,next_offset:null,complete:true}};
 const requests=[];let resolveTaxonomy,resolvePage;
 const loader=createLiveCatalogue({context:context(),scope:{check(){},own(){}},http:{request(url,options){
  requests.push({url,options});return new Promise(resolve=>{if(url.includes('tassonomia'))resolveTaxonomy=resolve;else resolvePage=resolve;});
 }}});
 let settled=false;const loaded=loader.load('it').then(value=>{settled=true;return value;});
 await Promise.resolve();assert.equal(requests.length,2,'Vocabulary and first page must start before either response');
 assert.equal(requests[0].options.headers['X-EGI-Catalogue-Snapshot'],requests[1].options.headers['X-EGI-Catalogue-Snapshot']);
 resolvePage({ok:true,json:async()=>page});await Promise.resolve();await Promise.resolve();assert.equal(settled,false,'No rows adapted before vocabulary');
 resolveTaxonomy({ok:true,json:async()=>vocabulary});const value=await loaded;assert.equal(value.rows[0].offers[0].code,'health:P');
 let pageSignal;const conflict=createLiveCatalogue({context:context(),scope:{check(){},own(){}},http:{request(url,options){
  if(url.includes('tassonomia'))return Promise.resolve({ok:false,status:409,json:async()=>({error:'catalogue_changed',actions:[]})});
  pageSignal=options.signal;return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
 }}});
 await assert.rejects(conflict.load('it'),error=>error.code==='catalogue_changed');assert.equal(pageSignal.aborted,true,'409 aborts the concurrent page without successful rows');
 const signals=[];const cancelled=createLiveCatalogue({context:context(),scope:{check(){},own(){}},http:{request(url,options){signals.push(options.signal);return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));}}});
 const pending=cancelled.load('it');assert.equal(signals.length,2);cancelled.clear();await assert.rejects(pending,error=>error.name==='AbortError');assert(signals.every(signal=>signal.aborted));
 console.log('PASS initial pair concurrency, shared snapshot, vocabulary-before-adaptation,409 abort and cancellation');
})().catch(error=>{console.error(error);process.exitCode=1;});
