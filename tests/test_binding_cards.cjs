/** Exercise real catalogue loading with distinct bindings and a parent-qualified detail read. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment(),{createLiveCatalogue}=await env.load('features/services/live-catalogue.js');
 const {bindingCard,bindingCards,bindingCardId}=await env.load('features/services/binding-cards.js');
 const snapshot={schema_version:1,row_schema_version:1,context_key:'trial/p',catalogue_revision:'one',mode:'trial',access_scope:'local'};
 const place=(binding,id,geometry=null)=>({binding_id:binding,id,address:'Same address',geometry,filter_facts:{prestations:[{code:'P',label:'Food',category:'food'}],access:[]}});
 const rows=[{...snapshot,id:'A',name:'A',categories:['food'],site_count:2,places:[place('AX','X'),place('AY','Y')],actions:[{key:'report_error',available:true,href:'/community/report?item=A&version=one'}],display_fields:{}},
  {...snapshot,id:'B',name:'B',categories:['food'],site_count:1,places:[place('BX','X')],display_fields:{}},
  {...snapshot,id:'remote',name:'Remote',site_count:0,places:[],display_fields:{delivery_mode:'telephone'}}];
 const seen=[],loader=createLiveCatalogue({context:{localCatalogue:{...snapshot,protocol:'context.v1',selected:'trial/p'}},scope:{check(){},own(){}},http:{async request(url){
  seen.push(url);return {ok:true,json:async()=>url.includes('tassonomia')?{...snapshot,vocabulary:{categories:[{code:'food'}],concepts:[]}}:url.includes('/A?')?{...snapshot,item:rows[0],details:{description:'Parent description'}}:{...snapshot,items:rows,coverage:{total:3,next_offset:null}}};
 }}});
 const bundle=await loader.load('it');assert.equal(bundle.rows.length,4);assert.equal(seen.length,2,'No request per binding');
 assert.equal(new Set(bundle.rows.map(row=>row.id)).size,4);assert.equal(bundle.rows[0].place.id,'X');assert.equal(bundle.rows[1].place.id,'Y');
 assert.equal(bundle.rows[0].actions.find(action=>action.key==='report_error').href,'/community/report?item=A&version=one');
 assert.equal(bundle.rows[0].places.length,1);assert.equal(bundle.rows[0].parent_item_id,'A');assert.equal(bundle.rows[3].id,'remote');
 assert.equal(bindingCards([...bundle.rows,bundle.rows[0]]).length,4,'Repeated bindings do not multiply cards');
 const detail=await loader.detail(bindingCardId('A','AY'),'it');assert.equal(detail.place.id,'Y');assert.equal(detail.description,'Parent description');
 await loader.detail(bindingCardId('A','AX'),'it');assert.equal(seen.filter(url=>url.includes('/A?')).length,1,'Bindings share one parent detail read');
 assert.equal(loader.state().card_coverage.cards,4);assert.equal(loader.state().card_coverage.source_rows,3);
 const parent={id:'published',mode:'published',offers:[{code:'P',need:'food'}],access_tags:[{code:'X'}],needs:['food'],places:[{binding_id:'x',display_offers:[],access_tags:[]}]};
 const inherited=bindingCard(parent,'x');assert.equal(inherited.offers.length,1);assert.equal(inherited.access_tags.length,1);
 parent.places[0].filter_facts={prestations:[],access:[]};const cleared=bindingCard(parent,'x');assert.equal(cleared.offers.length,0);assert.equal(cleared.access_tags.length,0);
 for(const mode of ['telephone','online'])for(const geometry of [null,{type:'Point',coordinates:[12.5,41.9]}]){const remote=bindingCard({...parent,delivery_mode:mode,places:[{binding_id:'x',geometry}]},'x');assert.equal(remote.placement.section,'directory');assert.equal(remote.placement.issue,null);}
 console.log('PASS association cards: A-X/A-Y/B-X, zero bindings, absent coordinates, no N+1 and exact parent detail');
})().catch(error=>{console.error(error);process.exitCode=1;});
