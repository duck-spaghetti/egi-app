/** The site adapter must retain vocabulary labels required by the existing facet sorter. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {createLiveCatalogue}=await env.load('features/services/live-catalogue.js');
 const snapshot={schema_version:1,row_schema_version:1,context_key:'trial/p',catalogue_revision:'one',preparation_id:'p',mode:'trial',access_scope:'local'};
 const access=[{code:'cm-condition/appointment',label:'Su appuntamento'},{code:'cm-condition/documents',label:'Documenti richiesti'}];
 const row={...snapshot,id:'a',item_id:'a',name:'A',categories:['salute'],site_count:1,display_fields:{offers:[{code:'stale-common',label:'Common P',need:'salute'}]},
  places:[{id:'site',site_id:'site',binding_id:'binding',site_namespace:'canonical',geometry:null,filter_facts:{conditions:[{type:'appointment'},{type:'documents'}],prestations:[]}}]};
 const loader=createLiveCatalogue({context:{localCatalogue:{...snapshot,protocol:'context.v1',selected:'trial/p'}},scope:{check(){},own(){}},
  http:{async request(url){return {ok:true,json:async()=>url.includes('tassonomia')?{...snapshot,vocabulary:{categories:[],concepts:[],access}}:{...snapshot,items:[row],result_counts:{services_total:1},coverage:{total:1,next_offset:null,complete:true}}};}}});
 const loaded=await loader.load('it'),tags=loaded.rows[0].access_tags;
 assert.equal(loaded.rows[0].offers.length,0,'Explicit empty site prestations must not revive the common offers');
 assert.equal(tags.length,2);assert(tags.every(tag=>typeof tag.label==='string'&&tag.label));
 assert.equal(JSON.stringify(tags.map(tag=>tag.label).sort((a,b)=>a.localeCompare(b,'it'))),JSON.stringify(['Documenti richiesti','Su appuntamento']));
 console.log('PASS site access labels survive adapter and existing facet localeCompare');
})().catch(error=>{console.error(error);process.exitCode=1;});
