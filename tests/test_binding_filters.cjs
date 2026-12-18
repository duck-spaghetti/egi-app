/** Exercise actual filter/render count paths on independently counted binding cards. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment(),{createSearch}=await env.load('features/search/index.js');
 const describe=p=>({category:p.category||{slug:'food',label:'Food'},title:p.title||p.id,kind:'',sourceCode:'source',sourceName:'Source',status:{kind:'unknown'},categoryBadge:'Food'});
 const search=createSearch({scope:{signal:new AbortController().signal},describe,emit(){}});
 const offer=code=>({code,label:code,need:'food'});
 const poi=(id,offers,access=[])=>({id,title:id,raw:{mode:'trial',selected_binding_id:id,parent_item_id:id.slice(0,1),needs:['food'],offers:offers.map(offer),access_tags:access.map(code=>({code,label:code})),
  places:[{binding_id:id,geometry:null,display_offers:offers.map(offer),access_tags:access.map(code=>({code,label:code}))}],placement:{section:'needs_position'}}});
 const state={pois:[poi('AX',['P','P','Q']),poi('AY',['Q'],['X']),poi('BX',['P'])],categories:[{slug:'food',label:'Food'}],taxonomy:{offers:['P','Q'].map(offer)},filters:{cats:new Set(['food']),offersOff:new Set(),offersSelected:new Set(),q:'',section:'all',order:'name'}};
 assert.equal(search.select(state).length,3);search.update(state);assert.match(env.get('filter-total').textContent,/3 servizi disponibili/);
 const groups=env.get('offer-groups').innerHTML;
 assert.match(groups,/P <span>2<\/span>/);assert.match(groups,/Q <span>2<\/span>/);
 assert.match(env.get('list-offers').innerHTML,/Tutte: 3 servizi/);
 assert.match(env.get('list-offers').innerHTML,/P: 2 servizi/);
 assert.match(env.get('list-categories').innerHTML,/cat-count/);
 state.pois.push({id:'remote',title:'Remote',raw:{mode:'trial',needs:['food'],offers:[],placement:{section:'directory'}}});
 assert.equal(search.select(state).length,4);search.update(state);assert.match(env.get('list-offers').innerHTML,/Tutte: 4 servizi/,'Category-only exception also belongs to Tutte');
 state.pois.push(poi('CY',['Q']));search.select(state);search.update(state);const ordered=env.get('list-offers').innerHTML;assert(ordered.indexOf('data-browse-offer="Q"')<ordered.indexOf('data-browse-offer="P"'),'larger count precedes smaller');state.pois.pop();
 state.filters.offersSelected.add('P');state.filters.access='X';
 assert.equal(search.select(state).length,0,'P at X cannot combine with access at Y');
 search.update(state);assert.match(env.get('offer-groups').innerHTML,/Q <span>1<\/span>/);
 state.filters.access='';assert.equal(search.select(state).length,2);
 state.filters.q='AY';assert.equal(search.select(state).length,0);
 state.filters.offersSelected.clear();assert.equal(search.select(state).length,1);
 search.dispose();console.log('PASS distinct binding counts, duplicate offers once, contextual facets and cross-site negative control');
})().catch(error=>{console.error(error);process.exitCode=1;});
