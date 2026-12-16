/** Exercise private source-unit consumers through their actual modules. */
const assert=require('node:assert/strict');const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment({Option:class{constructor(label,value){this.label=label;this.value=value;}}});
 const {renderUnitAssessment,problemLabel}=await env.load('features/services/unit-readiness.js');
 const occurrence={id:'claim',state:'unresolved',origin:'source',value:{text:'Le iscrizioni sono a settembre'},applies_to:{state:'bound',context_ids:['course']},evidence:[{record_id:'record',quote:'A literal quote'}]};
 const fact={owner_id:'service',field:'schedule',label:'Orario',occurrence_id:'claim',occurrence,display:'Non indicato',scope_label:'Solo nel corso',scope_details:[]};
 const member={entry_key:'service',source:'school',title:'Source title',kind:'service',facts:[fact],contexts:[],owner_needs:[],owner_offers:[],owner_audiences:[],owner_access:[],other_languages:[],source_url:''};
 const raw={preview_unit:{roles:['organization','location'],offering_count:0},preview_members:[member],preview_related_members:[],preview_readiness:{ready:false,export_object_count:2,problems:[{code:'unresolved_source_fact',path:'/fields/schedule',value_ids:['claim']},{code:'unresolved_source_fact',path:'/fields/schedule',value_ids:['claim']},{code:'owner_object_deferred',value_ids:['claim']}],export_objects:[{type:'location',value:{id:'full-object'}}]}};
 const before=JSON.stringify(raw),html=renderUnitAssessment(raw);
 assert(html.includes('Organizzazione / Sede'));assert(html.includes('0 offerte proposte contenute'));assert(html.includes('2 oggetti HSDS prodotti'));
 assert.equal(html.split('<h4>Orario o periodo da chiarire</h4>').length-1,1,'same problem cause is coalesced only for display');
 assert(html.includes('Le iscrizioni sono a settembre'));assert(html.includes('Solo nel corso'));assert(html.includes('data-unit-problem="2"'));
 assert(html.includes('Rappresentazione valida di tutti gli elementi previsti'));assert(!html.includes('Oggetti prodotti validi rispetto allo schema'));
 assert(html.indexOf('Orario o periodo da chiarire')<html.indexOf('Esito tecnico della valutazione'));
 assert(!html.includes('full-object'),'large structured graph is lazy, not embedded in collapsed markup');assert(!html.includes('href="undefined"'));
 assert.equal(JSON.stringify(raw),before);
 const {createPresentation}=await env.load('features/services/presentation.js');const presentation=createPresentation({snapshot:()=>({categories:[]}),context:{},translate:(k,p,f)=>f||k});const poi=presentation.normalizePublicService({...raw,id:'cpia',name:'CPIA',place:{geometry:null},data_status:'unreviewed_operator_export'});assert(presentation.renderServiceHeader(poi).includes('Unità della fonte'));assert(!presentation.renderServiceHeader(poi).includes('>Servizio<'));assert(presentation.describe(poi).categoryBadge.includes('Unità della fonte'));
 assert.equal(problemLabel({code:'bound_context_retained_unprojected'}),'Fatto del contesto acquisito ma non ancora rappresentato in HSDS');
 assert.equal(problemLabel({code:'required_value_missing',required_field:'operational_status'}),'Manca lo stato operativo del servizio');

 const addresses=structuredClone(raw);addresses.preview_readiness.problems=[{code:'address_required_components_missing',element_id:'site',value_ids:['address'],missing_fields:['country']},{code:'address_required_components_missing',element_id:'site',value_ids:['address']}];const addressHtml=renderUnitAssessment(addresses);assert.equal(addressHtml.split('<h4>Indirizzo da completare</h4>').length-1,1);assert(addressHtml.includes('paese'));assert(addressHtml.includes('data-unit-problem="1"'));
 const {siteMarkers}=await env.load('features/map/pins.js');const site={id:'org',title:'Institute',raw:{preview_unit:{offering_count:0}},latitude:41,longitude:12};const sites={groups:()=>[[site]],siblings:()=>[site]},describe=()=>({title:'Institute',category:null,status:{kind:'unknown',label:'Non disponibile'}});const unitPin=siteMarkers([site],{sites,describe,translate:()=> 'Old service label'})[0];assert(unitPin.label.includes('1 unità della fonte'));assert(!unitPin.label.includes('Old service label'));delete site.raw.preview_unit;assert.equal(siteMarkers([site],{sites,describe,translate:()=> 'Old service label'})[0].label,'Old service label','legacy label unchanged');
 const {selectLocalCatalogue}=await env.load('features/services/local-catalogue.js');let changed,assigned;
 const control={replaceChildren(...options){this.options=options;},addEventListener(_,callback){changed=callback;}},status={},label={},openNow={checked:true,closest:()=>label};
 const nodes={'local-catalogue':control,'local-catalogue-status':status,'open-now-filter':openNow};
 const context={localCatalogue:{enabled:true,views:[{key:'school-ready-r4',label:'Ready',kind:'source_units',mode:'private',partition:'ready',counts:{display_cards:0},assessment:{native_units:180}},{key:'school-problems-r4',label:'Problems',kind:'source_units',mode:'private',partition:'problem',counts:{display_cards:180},assessment:{native_units:180}}]}};
 selectLocalCatalogue(context,{getElementById:id=>nodes[id]||null},{href:'http://127.0.0.1/map?catalogue=school-ready-r4&servizio=old&site=old#old',assign:url=>{assigned=url;}});
 assert(status.textContent.includes('0 unità della fonte'));assert.equal(openNow.disabled,true);assert.equal(label.hidden,true);
 control.value='school-problems-r4';changed();const destination=new URL(assigned);assert.equal(destination.searchParams.get('catalogue'),'school-problems-r4');assert(!destination.searchParams.has('servizio'));assert(!destination.searchParams.has('site'));assert.equal(destination.hash,'');
 const {switchUrl}=await env.load('features/map/view.js');assert(new URL(switchUrl({pathname:'/map',search:''},{view:'3d',lang:'it',catalogue:'school-ready-r4',catalogueKeys:context.localCatalogue.views.map(v=>v.key)}),'http://localhost').searchParams.get('catalogue')==='school-ready-r4');
 const {createLoader}=await env.load('features/services/loader.js');let calls=0;
 const loader=createLoader({context:{apiBase:'/api/preview',localCatalogue:{mode:'private',selected:'school-problems-r4',viewDigest:'report'}},scope:{check(){},own(){}},http:{request:async(_,opts)=>{calls++;assert.equal(opts.headers['X-EGI-Local-Catalogue'],'school-problems-r4');return {ok:true,json:async()=>[{id:'unit',preview_view_digest:'report'}]};}}});
 assert.equal((await loader.detail('unit','it')).id,'unit');await loader.detail('unit','it');assert.equal(calls,1);
 console.log('PASS readable unit causes and scoped value_ids, lazy full graph, exact private selection/2D3D key, no operational filter or cross-catalogue detail');
})().catch(error=>{console.error(error);process.exitCode=1;});
