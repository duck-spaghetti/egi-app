import {bindingCards,bindingCard} from './binding-cards.js';
import {loadMapProjection} from './map-projection.js';
import {sourceScheduleDisplay} from './source-schedule.js';
import {catalogueRuntime,catalogueSnapshot} from './local-catalogue.js';

/** Adapt context.v1 compact pages; bounded field references/fragments are separate from bulk catalogue reads. */
export function createLiveCatalogue({context,http,scope,cleanup=(url,options)=>globalThis.fetch(url,options)}){
 const runtime=catalogueRuntime(context),selected=context.localCatalogue;
 const descriptor=runtime?.selected||selected;
 const expected=catalogueSnapshot(descriptor);
 const base='/api/community/catalogo';
 let categories=[],concepts=[],access=[],lastPage=null;const abort=new AbortController();
 let projectionJob=null,projectionLease=null;
 const cancelProjection=()=>{
  if(!projectionJob||!projectionLease)return;
  const job=projectionJob,lease=projectionLease;projectionLease=null;
  void cleanup(`/api/community/map-projections/${encodeURIComponent(job)}`,{method:'DELETE',keepalive:true,credentials:'same-origin',headers:{'X-EGI-Local-Catalogue':selected.selected,'X-EGI-Catalogue-Snapshot':JSON.stringify(expected),'X-EGI-Local-Token':selected.local_token,'X-EGI-Map-Lease':lease}}).catch(()=>{});
 };
 abort.signal.addEventListener('abort',cancelProjection,{once:true});
 const cards=new Map();
 const details=new Map();scope.own?.(()=>{abort.abort();details.clear();});
 async function request(path,options={},isolated=false){
  const response=await http.request(path,{...options,signal:options.signal||abort.signal,headers:{'X-EGI-Local-Catalogue':selected.selected,'X-EGI-Catalogue-Snapshot':JSON.stringify(expected),...options.headers}});
  const value=await response.json();scope.check();
  if(!response.ok){if(!isolated)runtime?.error(value);throw Object.assign(Error(value.error||'context_unavailable'),value,{code:value.error||'context_unavailable'});}
  if(value.context_key!==expected.context_key||value.catalogue_revision!==expected.catalogue_revision||value.row_schema_version!==1){const error={code:'catalogue_changed',actions:[{key:'reload_context',available:true}]};if(!isolated)runtime?.error(error);throw Object.assign(Error(error.code),error);}
  return value;
 }
 function adapt(row,detail={},siteContext=null,canonicalDisplay=null){
  if(row.row_schema_version!==1||row.context_key!==expected.context_key||!row.id)throw Object.assign(Error('context_unavailable'),{code:'context_unavailable'});
  const display=row.display_fields||{},primary=display.primary_category_code||row.categories?.[0];
  const category=categories.find(value=>value.slug===primary)||null;
  const text=value=>typeof value==='string'?value:value?.text||'';
  const contacts=(detail.contacts||[]).map(value=>({...value,type:value.channel||value.type,label:text(value.display||value.label)||value.value}));
  const mode=display.delivery_mode||detail.delivery_mode;
  const remote=['telephone','online'].includes(mode);
  // Original CM occurrence codes and aggregate filter keys are distinct domains.
  const siteOffers=(row.places||[]).flatMap(place=>(place.filter_facts?.prestations||[]).map(value=>({code:value.code,label:value.label,need:value.category})));
  const offers=[...new Map((row.site_count>0&&(row.mode==='trial'||row.places?.every(place=>place.filter_facts))?siteOffers:display.offers||[]).map(offer=>{
   const concept=concepts.find(value=>value.category===offer.need&&(value.key===offer.code||value.code===offer.code||value.original_codes?.includes(offer.code)));
   const value=concept?{...offer,code:concept.key||concept.code,label:concept.label,need:concept.category}:offer;
   return [JSON.stringify([value.need,value.code]),value];
  })).values()];
  const places=(row.places||[]).map(place=>({...place,display_offers:(place.filter_facts?.prestations||[]).map(value=>{
   const concept=concepts.find(row=>row.category===value.category&&(row.key===value.code||row.original_codes?.includes(value.code)));
   return {code:concept?.key||concept?.code||value.code,need:value.category,label:concept?.label||value.label};
  }),access_tags:place.filter_facts?.access||(place.filter_facts?.conditions||[]).filter(value=>value.type).map(value=>({code:'cm-condition/'+value.type,label:access.find(row=>row.code==='cm-condition/'+value.type)?.label||value.type}))}));
  return {...canonicalDisplay,...row,category,category_id:category?.id,needs:row.categories||[],offers,
   data_status:row.mode==='published'?'approved_canonical_local':'egi_live_trial',
   delivery_mode:mode,organization_raw:display.organization||'',operational_status:row.status,
   sources:canonicalDisplay?.sources||(display.source_names||[]).map(name=>({source_name:name})),
   place:row.place,places,geography:row.geography,access_tags:canonicalDisplay?.access_tags||places.flatMap(place=>place.access_tags),
   site_context:siteContext,
   hours_display:row.mode==='published'?canonicalDisplay?.hours_display:siteContext?.sites?.length?{opening_note:'Scegli una sede per consultarne gli orari'}:sourceScheduleDisplay(detail.schedules,{timezone:context.profile?.timezone||'Europe/Rome'}),
   placement:{section:remote?'directory':(row.places||[]).some(place=>place.geometry)||row.place?.geometry?'services':'needs_position',issue:!(row.places||[]).some(place=>place.geometry)&&!row.place?.geometry&&!remote?'no_coordinates':null},
   preview_detail_available:true,description:text(detail.description),contacts:canonicalDisplay?.contacts||contacts,
   schedules:detail.schedules||[],conditions:canonicalDisplay?.conditions||detail.conditions||[],costs:detail.costs||[],
   // The structured fields remain the actual read result; the UI selects its render path.
   catalogue_details:detail};
 }
 async function load(language){
  try{
   let vocabulary,rows;
   if(selected.map_projection?.schema_version===1){
    const projection=await loadMapProjection({request,language,token:selected.local_token,progress:value=>runtime?.progress?.(value),check:()=>scope.check(),signal:abort.signal,onJob:(id,lease)=>{projectionJob=id;projectionLease=lease;}});
    vocabulary={vocabulary:projection.vocabulary};rows=projection.rows;lastPage=projection.page;
   }else{
   const [vocabularyValue,first]=await Promise.all([
    request(`${base}/tassonomia?language=${encodeURIComponent(language)}`),
    request(`${base}?limit=200&language=${encodeURIComponent(language)}`)
   ]);
   const pages=[first],offsets=[];
   for(let offset=first.coverage.next_offset;offset!==null&&offset<first.coverage.total;offset+=200)offsets.push(offset);
   // Every transport response stays bounded; concurrency is bounded too. Only
   // compact rows are collected to supply the current client-side map/facet model.
   for(let index=0;index<offsets.length;index+=3){
    const group=await Promise.all(offsets.slice(index,index+3).map(offset=>request(`${base}?offset=${offset}&limit=200&language=${encodeURIComponent(language)}`)));
    pages.push(...group);scope.check();
   }
   rows=pages.flatMap(page=>page.items);const ids=new Set(rows.map(row=>String(row.id)));
   if(ids.size!==rows.length||rows.length!==first.coverage.total)throw Object.assign(Error('catalogue_changed'),{code:'catalogue_changed'});
   lastPage={...first,loaded_coverage:{pages:pages.map(page=>page.coverage),loaded_rows:rows.length,total:first.coverage.total,complete:rows.length===first.coverage.total}};
   vocabulary=vocabularyValue;
   }
   concepts=vocabulary.vocabulary.concepts||[];access=vocabulary.vocabulary.access||[];
   categories=vocabulary.vocabulary.categories.map((row,index)=>({id:index+1,area_id:null,slug:row.code,label:row.label||row.code,color:row.color||'#555',icon_path:row.icon_path,sort_order:row.sort_order||index+1}));
   const adapted=bindingCards(rows.map(row=>adapt(row)));
   cards.clear();for(const card of adapted)cards.set(String(card.id),card);
   lastPage={...lastPage,source_result_counts:lastPage.result_counts,
    result_counts:{...lastPage.result_counts,services_total:adapted.length},
    card_coverage:{cards:adapted.length,source_rows:rows.length}};
   cancelProjection();runtime?.state(lastPage);
   const area=context.profile||{},bounds=area.bounds||[12,41,13,43],center=area.center||[12.5,41.9];
   return {categories,rows:adapted,languages:[{id:1,code:language,name:language}],categoryTranslations:[],
    areas:[{id:context.cityId||1,slug:area.territory_code||'roma',name:area.name||context.cityName||'Roma',country_code:'IT',default_center:{type:'Point',coordinates:center},geometry_bbox:{type:'Polygon',coordinates:[[[bounds[0],bounds[1]],[bounds[2],bounds[1]],[bounds[2],bounds[3]],[bounds[0],bounds[3]],[bounds[0],bounds[1]]]]}}],
    taxonomy:{needs:categories,offers:concepts.map(row=>({code:row.key||row.code,label:row.label,need:row.category})),audiences:vocabulary.vocabulary.audiences||[],access:vocabulary.vocabulary.access||[],meal_times:vocabulary.vocabulary.meal_times||[],paths:[],course_levels:vocabulary.vocabulary.course_levels||[]}};
  }catch(error){abort.abort();runtime?.error(error);throw error;}
 }
 async function detail(id,language){
  const card=cards.get(String(id)),parent=card?.parent_item_id||id;
  const key=JSON.stringify([expected.context_key,expected.catalogue_revision,language,parent]);
  if(details.has(key)){const row=await details.get(key);return card?.selected_binding_id?bindingCard(row,card.selected_binding_id):row;}
  const promise=request(`${base}/${encodeURIComponent(parent)}?language=${encodeURIComponent(language)}`).then(value=>adapt(value.item,value.details,value.site_context,value.canonical_display));
  details.set(key,promise);try{const row=await promise;return card?.selected_binding_id?bindingCard(row,card.selected_binding_id):row;}catch(error){details.delete(key);throw error;}
 }
 /** Evidence failures stay local to their popup and never clear the readable card. */
 async function evidence(id,language,reference=null,signal=null){
  const card=cards.get(String(id));if(!card)throw Object.assign(Error('context_not_found'),{code:'context_not_found'});
  const params=new URLSearchParams({version:card.item_version_id||card.service_revision_id,language});
  if(card.selected_binding_id)params.set('binding',card.selected_binding_id);
  if(reference)params.set('reference',reference);
  return request(`${base}/${encodeURIComponent(card.parent_item_id||card.id)}/fonti?${params}`,{signal:signal?AbortSignal.any([signal,abort.signal]):abort.signal},true);
 }
 /** Reporting uses the same B101 identity, with local errors and no catalogue clearing. */
 async function reportRequest(path,options={},signal=null){
  const response=await http.request(path,{...options,signal:signal?AbortSignal.any([signal,abort.signal]):abort.signal,headers:{'Content-Type':'application/json','X-EGI-Local-Token':selected.local_token,...options.headers}});
  const value=await response.json();scope.check();
  if(!response.ok)throw Object.assign(Error(value.error||'report_unavailable'),{code:value.error,status:response.status});
  return value;
 }
 function reportPath(){if(selected.mode!=='trial'||!selected.preparation_id)throw Error('report_unavailable');return `/api/community/preparazioni/${encodeURIComponent(selected.preparation_id)}/segnalazioni`;}
 async function reportTargets(raw,signal){const params=new URLSearchParams({item:raw.parent_item_id||raw.id,version:raw.item_version_id||raw.service_revision_id});if(raw.selected_binding_id)params.set('binding',raw.selected_binding_id);return reportRequest(reportPath()+'/campi-mappa?'+params,{},signal);}
 async function submitReport(body){return reportRequest(reportPath()+'/contestuali',{method:'POST',body:JSON.stringify(body)});}
 return {load,evidence,reportTargets,submitReport,services:async language=>(await load(language)).rows,detail,
  state:()=>lastPage,clear:()=>{abort.abort();details.clear();cards.clear();lastPage=null;}};
}
