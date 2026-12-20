/** Binding navigation keeps opaque source IDs and validates against readable cards. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment(),{bindingCardId,cardReference,resolveBindingCards}=await env.load('features/services/binding-cards.js');
 const {switchUrl}=await env.load('features/map/view.js');
 const card=(item,binding)=>({id:bindingCardId(item,binding),raw:{parent_item_id:item,selected_binding_id:binding}});
 const cards=[card('A','AX'),card('A','AY'),card('B','BX'),{id:'remote',raw:{}}];
 assert.equal(resolveBindingCards(cards,'A').length,2);
 assert.equal(resolveBindingCards(cards,'A','AY')[0].id,cards[1].id);
 assert.equal(resolveBindingCards(cards,bindingCardId('A','AY'))[0].id,cards[1].id);
 assert.equal(resolveBindingCards(cards,'A','BX').length,0);
 assert.equal(resolveBindingCards(cards,bindingCardId('A','missing')).length,0);
 assert.equal(resolveBindingCards(cards,'remote').length,1);
 const opaque='source "/?&',binding='binding "/?&';
 const url=new URL(switchUrl({pathname:'/map',search:''},{view:'3d',lang:'it',service:bindingCardId(opaque,binding),catalogue:'trial/p',catalogueKeys:['trial/p']}),'http://localhost');
 assert.equal(url.searchParams.get('servizio'),opaque);assert.equal(url.searchParams.get('binding'),binding);
 assert.equal(cardReference(bindingCardId(opaque,binding)).binding,binding);
 assert.equal(url.searchParams.get('catalogue'),'trial/p');
 console.log('PASS exact binding links, view switches, missing/foreign binding and legacy ambiguity');
})().catch(error=>{console.error(error);process.exitCode=1;});
