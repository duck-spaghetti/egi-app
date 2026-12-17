/** Exercise bounded context.v1 transport and real site grouping beyond the old cap. */
const assert=require('node:assert/strict');
const {environment}=require('./module_fixture.cjs');
(async()=>{
 const env=environment();const {createLiveCatalogue}=await env.load('features/services/live-catalogue.js');
 const {createSites}=await env.load('features/map/sites.js');
 const expected={schema_version:1,row_schema_version:1,context_key:'trial/test',catalogue_revision:'one',preparation_id:'prep',mode:'trial',access_scope:'local'};
 const context={cityId:1,canonical:true,localCatalogue:{...expected,label:'Roma – 💡',protocol:'context.v1',selected:'trial/test',items:[expected]}};
 const total=10001,seen=[];let fail=false;
 const row=index=>({...expected,id:'item-'+index,item_id:'item-'+index,service_id:'canonical-'+index,
  name:'Service '+index,address:'Via test',categories:['salute'],active_proposals:0,
  place:{id:'place-'+Math.floor(index/2),address:'Via test',geometry:index%3?{type:'Point',coordinates:[12.5,41.9]}:null},
  geography:{state:index%3?'to_verify':'missing',valid:false},display_fields:{delivery_mode:'in_person',primary_category_code:'salute',offers:[{code:'original-occurrence',need:'salute',label:'Original title'},{code:'duplicate-occurrence',need:'salute',label:'Second occurrence'}]}});
 const loader=createLiveCatalogue({context,scope:{check(){},own(){}},http:{async request(url,options){
  seen.push([url,options]);assert.equal(options.headers['X-EGI-Local-Catalogue'],'trial/test');assert(!options.headers['X-EGI-Catalogue-Snapshot'].includes('💡'));assert(!JSON.parse(options.headers['X-EGI-Catalogue-Snapshot']).label);
  if(fail)return {ok:false,status:409,json:async()=>({error:'catalogue_changed',actions:[]})};
  const parsed=new URL(url,'http://localhost');let value;
  if(parsed.pathname.endsWith('/tassonomia'))value={...expected,vocabulary:{categories:[{code:'salute',label:'Salute'}],concepts:[{key:'salute:Supporto',category:'salute',label:'Supporto',original_codes:['original-occurrence','duplicate-occurrence']}]}};
  else if(parsed.pathname.endsWith('/item-1'))value={...expected,item:row(1),details:{description:'Selected detail',contacts:[{channel:'phone',value:'123'}]}};
  else{const offset=Number(parsed.searchParams.get('offset')||0),limit=Number(parsed.searchParams.get('limit'));assert.equal(limit,200);value={...expected,items:Array.from({length:Math.min(limit,total-offset)},(_,i)=>row(offset+i)),result_counts:{services_total:total},coverage:{offset,limit,total,next_offset:offset+limit<total?offset+limit:null,complete:offset+limit>=total}};}
  if(fail)return {ok:false,status:409,json:async()=>({error:'catalogue_changed',actions:[]})};
  return {ok:true,status:200,json:async()=>value};
 }}});
 const bundle=await loader.load('it');assert.equal(bundle.taxonomy.offers[0].code,'salute:Supporto');assert.equal(bundle.rows[0].offers.length,1);assert.equal(bundle.rows[0].offers[0].code,'salute:Supporto');assert.equal(bundle.rows[0].offers[0].need,'salute');assert.equal(bundle.rows.length,total);assert.equal(new Set(bundle.rows.map(row=>row.id)).size,total);
 assert.equal(loader.state().loaded_coverage.complete,true);assert.equal(loader.state().loaded_coverage.pages.length,51);
 assert.equal(loader.state().coverage.returned,undefined,'native first page is not relabelled as the whole corpus');
 assert.equal(bundle.rows.filter(row=>row.place.geometry===null).length,3334);
 const pois=bundle.rows.map(raw=>({id:raw.id,raw,latitude:raw.place.geometry?.coordinates[1]??null,longitude:raw.place.geometry?.coordinates[0]??null}));
 const sites=createSites({context,snapshot:()=>({pois})});assert.equal(sites.groups(pois).length,5001);
 assert.equal(sites.siblings(pois[1]).length,1);assert.equal(sites.siblings(pois[2]).length,1);
 const detail=await loader.detail('item-1','it');assert.equal(detail.description,'Selected detail');
 const before=seen.length;await loader.detail('item-1','it');assert.equal(seen.length,before);
 fail=true;await assert.rejects(loader.detail('other','it'),error=>error.code==='catalogue_changed');
 console.log('PASS context.v1: 10001 compact rows over 51 bounded pages, exact coverage, null geometry, shared sites, lazy details and SQL conflict transport');
})().catch(error=>{console.error(error);process.exitCode=1;});
