/** Legacy unknown offers stay included; live catalogue positive choices stay strict. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {createSearch}=await env.load('features/search/index.js');
 const search=createSearch({scope:{signal:new AbortController().signal},describe:p=>({title:p.id,kind:'',category:{slug:'food'},status:{kind:'unknown'}}),emit(){}});
 const taxonomy={offers:[{need:'food',code:'meal'},{need:'food',code:'takeaway'},{need:'food',code:'parcel'}]};
 const state={taxonomy,pois:[],categories:[],filters:{cats:new Set(['food']),offersSelected:new Set(['meal']),offersOff:new Set(),order:'name',q:''}};
 const row=(id,codes,extra={})=>({id,raw:{needs:['food'],offers:codes.map(code=>({need:'food',code})),...extra}});
 state.pois=[row('meal',['meal']),row('both',['meal','takeaway']),row('takeaway',['takeaway']),row('parcel',['parcel']),row('unknown',[])];
 const ids=()=>Array.from(search.select(state),p=>p.id).sort();
 assert.deepEqual(ids(),['both','meal','unknown'],'legacy positive UI selection retains unknown offering, as the exclusion model did');
 state.filters.offersSelected.add('takeaway');assert.deepEqual(ids(),['both','meal','takeaway','unknown']);
 state.filters.offersSelected.clear();state.filters.offersOff.add('parcel');assert.deepEqual(ids(),['both','meal','takeaway','unknown']);
 state.filters.offersOff.clear();state.filters.offersSelected.add('meal');
 state.pois=[row('trial-unknown',[],{mode:'trial',places:[]}),row('published-unknown',[],{mode:'published',places:[]}),row('live-meal',['meal'],{mode:'trial',places:[]})];
 assert.deepEqual(ids(),['live-meal'],'explicit positive live catalogue selection never admits a missing offer');
 search.dispose();console.log('PASS legacy unknown-offer compatibility and strict positive live catalogue selection');
})().catch(error=>{console.error(error);process.exitCode=1;});
