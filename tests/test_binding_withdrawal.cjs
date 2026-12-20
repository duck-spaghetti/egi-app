/** Actual page withdrawal events retire all binding views of an unavailable saved parent. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment({setInterval:()=>1,clearInterval(){}}),{createMapPage}=await env.load('pages/map.js'),{bindingCardId}=await env.load('features/services/binding-cards.js');
 let emit,state,cleared=0,closed=0;
 const pois=['AX','AY'].map(binding=>({id:bindingCardId('A',binding),raw:{parent_item_id:'A',selected_binding_id:binding}}));
 pois.push({id:bindingCardId('B','BX'),raw:{parent_item_id:'B',selected_binding_id:'BX'}});
 const feature={update(){},mount(){},dispose(){},summaries(){},detail(){},origin(){},referenceChanged(){}};
 const page=createMapPage({canonical:true,localLayers:false,localCatalogue:{schema_version:1,protocol:'context.v1',mode:'published',selected:'published',items:[]}},
  {http:{},i18n:{setLanguage:async()=>{},t:(k,p,f)=>f||k},browser:{location:{pathname:'/map',search:''}},factories:{
   services:args=>{emit=args.emit;return {...feature,load:async()=>({pois}),show(){},refreshHours(){},describe:()=>({}),clearDetail(){cleared++;}};},
   search:()=>({select:view=>view.pois,update(){}}),map:()=>({...feature,attach(){}}),origin:()=>feature,transport:()=>feature,cycleways:()=>feature,
   shell:args=>{state=args.state;return {bind(){},layout(){},translate(){},close(){closed++;},update(){},languages(){},cities(){},toast(){}};}}});
 await page.mount();emit('select',{id:pois[0].id});assert.equal(state.selectedId,pois[0].id);
 emit('favoritesChanged',{unavailable:['A']});assert.equal(state.pois.length,1);assert.equal(state.pois[0].raw.parent_item_id,'B');
 assert.equal(state.selectedId,null);assert.equal(cleared,1);assert.equal(closed,0,'hidden detail needs no foreign sheet close');
 page.dispose();console.log('PASS withdrawn parent removes both binding cards and clears its selected detail');
})().catch(error=>{console.error(error);process.exitCode=1;});
