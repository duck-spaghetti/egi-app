const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {createSites}=await env.load('features/map/sites.js');
 const coords=()=>({key:'address19:41:12',address:'Via Roma 19',latitude:41,longitude:12});
 const rows=[{id:'one',latitude:null,longitude:null,raw:{preview_places:[coords(),{...coords(),key:'address19:42:13',latitude:42,longitude:13}]}},{id:'missing',latitude:null,longitude:null,raw:{preview_places:[coords()]}}];
 const original=JSON.stringify(rows),sites=createSites({context:{localCatalogue:{selected:'provisional'}},snapshot:()=>({pois:rows})});
 const groups=sites.groups(rows);assert.deepEqual(Array.from(groups,g=>g.length),[2,1]);
 assert.equal(sites.siblings(groups[0][0]).length,2);assert.equal(groups[0][1].latitude,41);assert.equal(rows[1].latitude,null);assert.equal(JSON.stringify(rows),original);
 assert.equal(sites.groups([rows[1]])[0].length,2,'a matching row reveals the address group without assigning its geometry');
 const {createPresentation}=await env.load('features/services/presentation.js');const presentation=createPresentation({snapshot:()=>({categories:[]}),context:{},translate:(k,p,f)=>f||k});
 const raw={id:'a',data_status:'unreviewed_operator_export',place:{geometry:null},preview_categories:[{slug:'salute',label:'Salute'},{slug:'istruzione',label:'Istruzione'}],contacts:[{type:'phone',value:'06123456'}],sources:[{source_name:'One',source_title:'A',source_url:'http://127.0.0.1:4396/?inspect=one'},{source_name:'Two',source_title:'B',source_url:'http://127.0.0.1:4396/?inspect=two'}],preview_hours:[{source:'One',title:'A',values:[{scope:'Iscrizioni',text:'giovedì'}]}]};
 const poi=presentation.normalizePublicService(raw);const hours=presentation.renderHoursSection(poi);assert(hours.includes('Iscrizioni'));assert(!hours.includes('Calendario interpretato come completo'));
 assert(presentation.renderServiceHeader(poi).includes('Salute'));assert(presentation.renderServiceHeader(poi).includes('Istruzione'));
 assert(!presentation.renderServiceHeader(poi).includes('tel:'));assert(presentation.renderContactsSection(poi).includes('tel:'));
 assert(presentation.renderSourcesSection(poi).includes('inspect=one'));assert(presentation.renderSourcesSection(poi).includes('inspect=two'));
 assert.equal(presentation.sourceOpeningStatus({days:[],scope:'unknown'}).kind,'unknown');
 const {createLoader}=await env.load('features/services/loader.js');const seen=[];const loader=createLoader({context:{cityId:1,apiBase:'/api/preview',localCatalogue:{selected:'provisional'}},scope:{check(){},own(){}},http:{request:async(url,options)=>{seen.push([url,options]);return {ok:true,json:async()=>[]};}}});await Promise.all([loader.load('it'),loader.load('it')]);assert.equal(seen.length,6);assert(seen.every(([,o])=>o.headers['X-EGI-Local-Catalogue']==='provisional'));

 // Exact lazy details coalesce per version/language/id; failures never poison retry.
 let detailCalls=0,release,fail=false;const detailContext={apiBase:'/api/preview',localCatalogue:{selected:'provisional',viewDigest:'v1'}};
 const lazy=createLoader({context:detailContext,scope:{check(){},own(){}},http:{request:async(url,options)=>{detailCalls++;await new Promise(r=>{release=r;});return {ok:!fail,json:async()=>[{id:options.headers['X-EGI-Local-Entry'],preview_view_digest:detailContext.localCatalogue.viewDigest}]};}}});
 const d1=lazy.detail('one','it'),d2=lazy.detail('one','it');assert.equal(detailCalls,1);release();assert.equal((await d1).id,'one');await d2;await lazy.detail('one','it');assert.equal(detailCalls,1);
 const other=lazy.detail('one','en');assert.equal(detailCalls,2);release();await other;
 const failed=lazy.detail('bad','it');fail=true;release();await assert.rejects(failed);fail=false;
 const retried=lazy.detail('bad','it');assert.equal(detailCalls,4);release();await retried;
 detailContext.localCatalogue.viewDigest='v2';const versioned=lazy.detail('one','it');assert.equal(detailCalls,5);release();await versioned;
 let disposed=false;const cancelled=createLoader({context:detailContext,scope:{check(){if(disposed)throw Error('disposed');},own(){}},http:{request:async()=>{await new Promise(r=>{release=r;});return {ok:true,json:async()=>[{id:'x',preview_view_digest:'v2'}]};}}});
 const stale=cancelled.detail('x','it');disposed=true;release();await assert.rejects(stale,/disposed/);
 const {selectLocalCatalogue}=await env.load('features/services/local-catalogue.js');let changed,assigned;
 const control={value:'',addEventListener(event,callback){changed=callback;}},status={},localContext={localCatalogue:{enabled:true,counts:{display_cards:1327}}};
 selectLocalCatalogue(localContext,{getElementById:id=>id==='local-catalogue'?control:status},{href:'http://127.0.0.1:4399/map?catalogue=provisional&servizio=trial-a',assign:url=>{assigned=url;}});
 assert.equal(localContext.localCatalogue.selected,'provisional');control.value='legacy';changed();assert.equal(new URL(assigned).searchParams.get('catalogue'),'legacy');assert(!new URL(assigned).searchParams.has('servizio'));
 assert.throws(()=>selectLocalCatalogue({localCatalogue:{enabled:true}},null,{href:'http://127.0.0.1:4399/map?catalogue=outside'}));
 const {createSearch}=await env.load('features/search/index.js');const search=createSearch({scope:{signal:new AbortController().signal},describe:p=>({sourceCode:p.raw.source_code,sourceName:p.raw.sources?.[0]?.source_name||'legacy',title:p.title||p.id,kind:'',category:null}),emit(){}});
 const sourceRows=[['help',['helpinet']],['school',['scuolemigranti']],['dove',['dove-roma-web']],['group',['helpinet','scuolemigranti','dove-roma-web','dove-roma-web']]].map(([id,sources])=>({id,title:id,latitude:null,longitude:null,raw:{data_status:'unreviewed_operator_export',source_code:'trial',sources:sources.map(source_name=>({source_name}))}}));
 const state={pois:sourceRows,categories:[],taxonomy:{},filters:{cats:new Set(),offersOff:new Set(),q:'',source:'',section:'all'}};
 search.update(state);const sourceHtml=env.get('source-filter').innerHTML;for(const name of ['helpinet','scuolemigranti','dove-roma-web'])assert(sourceHtml.includes(`${name} (2)`));assert(!sourceHtml.includes('value="trial"'));
 for(const source of ['helpinet','scuolemigranti','dove-roma-web']){state.filters.source=source;assert.equal(search.select(state).length,2);assert.equal(search.select(state).filter(p=>p.id==='group').length,1);}
 state.filters.source='legacy-code';state.pois=[{id:'legacy',raw:{source_code:'legacy-code',sources:[{source_name:'Old publisher'}]}}];assert.equal(search.select(state).length,1);

 const education={pois:[{id:'italian',raw:{data_status:'unreviewed_operator_export',needs:['istruzione'],offers:[{need:'istruzione',code:'italiano'}]}},{id:'parent-only-civicozero',raw:{data_status:'unreviewed_operator_export',needs:['istruzione'],offers:[]}}],categories:[],taxonomy:{offers:[{need:'istruzione',code:'italiano'},{need:'istruzione',code:'lingue'}]},filters:{cats:new Set(['istruzione']),offersOff:new Set(),section:'all'}};
 search.update(education);assert.equal(search.select(education).length,2,'parent/all types retains unresolved offering');education.filters.offersOff.add('lingue');assert.deepEqual(Array.from(search.select(education),p=>p.id),['italian'],'explicit subtype excludes parent-only offering');assert.equal(env.get('need-hint').hidden,true);
 const {saveHandoff,takeHandoff,switchUrl}=await env.load('features/map/view.js');const saved=new Map(),storage={getItem:k=>saved.get(k)||null,setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},handoff={filters:{cats:new Set(['istruzione']),offersOff:new Set(),q:'private search'},userLoc:null};
 saveHandoff({session:storage,local:storage},'3d',handoff,'provisional');assert.equal(takeHandoff(storage,'legacy'),null,'view handoff cannot bleed across catalogues');
 saveHandoff({session:storage,local:storage},'3d',handoff,'provisional');assert.equal(takeHandoff(storage,'provisional').filters.q,'private search');
 const switched=new URL(switchUrl({pathname:'/map',search:'?catalogue=legacy&private=query'},{view:'3d',lang:'it',service:'old-id',catalogue:'legacy'}),'http://127.0.0.1:4400');assert.equal(switched.searchParams.get('catalogue'),'legacy');assert(!switched.searchParams.has('private'));
 const {pinHtml}=await env.load('features/map/pins.js');assert(pinHtml({raw:{data_status:'unreviewed_operator_export'},group_count:1,site_categories:[{slug:'salute'},{slug:'istruzione'}]},()=>({})).includes('multiple-services.svg'),'one multi-need card never acquires an arbitrary primary color');
 console.log('PASS local catalogue anchor clones, missing geometry, all categories/provenance, scoped hours, no preferred contacts and request isolation');
})().catch(error=>{console.error(error);process.exitCode=1;});
