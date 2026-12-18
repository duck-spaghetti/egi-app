/** Compare isolated CPU paths on equal source fixtures; no network, database or GPU claim. */
const path=require('node:path'),{performance}=require('node:perf_hooks'),os=require('node:os');
const root=path.resolve(__dirname,'..'),base=process.argv[2];
if(!base)throw Error('Provide an unchanged base checkout/export');
const descriptor={schema_version:1,row_schema_version:1,context_key:'trial/performance',catalogue_revision:'one',mode:'trial',access_scope:'local'};
const offer={code:'P',label:'Food',category:'food'};
const facts={prestations:[offer],schedules:[{scope:'service',intervals:[{weekday:1,start:'09:00',end:'12:00'}]}],conditions:[{type:'audience',text:'Adulti',scope:'service'}],costs:[{state:'free',scope:'service'}],contacts:[{channel:'phone',value:'+3906123'}]};
function fixture(total,multiple){return Array.from({length:total},(_,i)=>({...descriptor,id:'item-'+i,item_id:'item-'+i,name:'Service '+i,refinement:facts,categories:['food'],site_count:multiple?2:i<1688?1:0,
 places:Array.from({length:multiple?2:i<1688?1:0},(_,j)=>({id:'site-'+i+'-'+j,binding_id:'binding-'+i+'-'+j,address:'Via '+i,geometry:i%4?{type:'Point',coordinates:[12.5,41.9]}:null,refinement:facts,filter_facts:{prestations:[offer],access:[]}})),
 display_fields:{delivery_mode:'in_person',primary_category_code:'food',offers:[{code:'P',label:'Food',need:'food'}]}}));}
const percentile=(values,p)=>[...values].sort((a,b)=>a-b)[Math.min(values.length-1,Math.ceil(values.length*p)-1)];
async function measure(directory,rows){
 const {environment}=require(path.join(directory,'tests/module_fixture.cjs')),env=environment();
 const {createLiveCatalogue}=await env.load('features/services/live-catalogue.js'),{createPresentation}=await env.load('features/services/presentation.js'),{createSearch}=await env.load('features/search/index.js');
 const context={localCatalogue:{...descriptor,protocol:'context.v1',selected:descriptor.context_key},profile:{timezone:'Europe/Rome'}};
 let state={lang:'it',categories:[],pois:[],taxonomy:{},filters:{cats:new Set(['food']),offersOff:new Set(),offersSelected:new Set(),section:'all',q:'',order:'name'}};
 const model=createPresentation({snapshot:()=>state,context,translate:(_k,_p,f)=>f||''});
 const search=createSearch({scope:{signal:new AbortController().signal},describe:model.describe,emit(){}}),samples={adapt:[],filter_refresh:[],detail_sections:[]};let cards=0;
 for(let iteration=0;iteration<33;iteration++){
  const loader=createLiveCatalogue({context,scope:{check(){},own(){}},http:{async request(url){
   const parsed=new URL(url,'http://localhost');let value;
   if(parsed.pathname.endsWith('/tassonomia'))value={...descriptor,vocabulary:{categories:[{code:'food',label:'Food'}],concepts:[{key:'P',code:'P',category:'food',label:'Food'}]}};
   else if(parsed.pathname.endsWith('/item-0'))value={...descriptor,item:rows[0],details:{...facts,description:'Description'},site_context:{common:facts,sites:rows[0].places.map(place=>({...place,effective:facts,inherited_keys:[]}))}};
   else {const offset=Number(parsed.searchParams.get('offset')||0);value={...descriptor,items:rows.slice(offset,offset+200),coverage:{total:rows.length,next_offset:offset+200<rows.length?offset+200:null}};}
   return {ok:true,json:async()=>value};
  }}});
  let start=performance.now();const bundle=await loader.load('it');const adaptation=performance.now()-start;cards=bundle.rows.length;
  state={...state,categories:bundle.categories,taxonomy:bundle.taxonomy,pois:bundle.rows.map(model.normalizePublicService)};
  start=performance.now();search.select(state);search.update(state);const filtering=performance.now()-start;
  start=performance.now();const detail=await loader.detail(bundle.rows[0].id,'it'),poi=model.normalizePublicService(detail);model.renderServiceHeader(poi);model.renderInfoSection(poi);model.renderHoursSection(poi);model.renderContactsSection(poi);const rendering=performance.now()-start;
  if(iteration>=3){samples.adapt.push(adaptation);samples.filter_refresh.push(filtering);samples.detail_sections.push(rendering);}
 }
 search.dispose();return {source_rows:rows.length,cards,samples:30,milliseconds:Object.fromEntries(Object.entries(samples).map(([name,values])=>[name,{median:percentile(values,.5),p95:percentile(values,.95)}]))};
}
(async()=>{
 const report={environment:{node:process.version,platform:process.platform,architecture:process.arch,cpu:os.cpus()[0].model},measurement:'CPU with fixture HTTP and strict DOM fixture; excludes real network, DOM layout, map/GPU and chooser mount',scenarios:{}};
 for(const [name,rows] of [['rome-shaped',fixture(1785,false)],['two-sites-per-service',fixture(1000,true)]])report.scenarios[name]={base:await measure(path.resolve(base),rows),candidate:await measure(root,rows)};
 console.log(JSON.stringify(report,null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
