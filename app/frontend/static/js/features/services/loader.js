import {isPrivateCatalogue,isLiveCatalogue} from './local-catalogue.js';
import {createLiveCatalogue} from './live-catalogue.js';
import {bindingCards,cardReference} from './binding-cards.js';

/** createLoader owns its behavior; dependencies and snapshots are explicit. */
export function createLoader({context,http,scope,debug=false}) {
if(isLiveCatalogue(context))return createLiveCatalogue({context,http,scope});


const catalogue=context.localCatalogue?.selected;
const managedFetch=(url,options={})=>http.request(url,catalogue?{...options,headers:{...options.headers,'X-EGI-Local-Catalogue':catalogue}}:options);
// Only concurrent requests share a bundle. Settlement always permits a fresh read.
const pending=new Map(),details=new Map();scope.own?.(()=>{pending.clear();details.clear();});
async function readJson(response){if(!response.ok)throw Error('unavailable');return response.json();}
async function services(language) {
 if(context.catalogueId)return (await load(language)).rows;
 const params=new URLSearchParams({area_id:String(context.cityId),language,limit:'5000'});
 if(debug)params.set('include_unplaced','true');
 return readJson(await managedFetch(`${context.apiBase||'/api/preview'}/services?${params}`));
}
async function readBundle(language) {
 if(context.catalogueId){
  const params=new URLSearchParams({lang:language,view:'map'});
  if(context.territoryId)params.set('territory_id',context.territoryId);
  const bundle=await readJson(await managedFetch('/api/cataloghi/'+encodeURIComponent(context.catalogueId)+'?'+params));
  if(bundle.catalogue_id!==context.catalogueId||bundle.language!==language||!bundle.release_id)throw Error('wrong_catalogue');
  scope.check();
  return {...bundle,rows:bindingCards(bundle.rows)};
 }
 const base=context.apiBase||'/api/preview';
 const read=path=>managedFetch(`${base}/${path}`).then(readJson);
 const [categories,rows,languages,areas,categoryTranslations,taxonomy]=await Promise.all([
  read('categories?sort_by=sort_order&sort_order=asc&limit=1000'),services(language),
  read('languages'),read('areas'),
  read('category-translations?limit=1000'),
  managedFetch(`${base}/taxonomy`).then(readJson).catch(error=>{scope.check();return {needs:[],offers:[],audiences:[],access:[],meal_times:[],paths:[],course_levels:[]};})
 ]);
 scope.check();
 return {categories,rows,languages,areas,categoryTranslations,taxonomy};
}

function load(language) {
 scope.check();
 const key=JSON.stringify([catalogue||null,language]);
 if(pending.has(key))return pending.get(key);
 const request=readBundle(language).finally(()=>{if(pending.get(key)===request)pending.delete(key);});
 pending.set(key,request);return request;
}
/** An exact version-qualified local row is read only after selection; failed reads remain retryable. */
async function detail(id,language){
 scope.check();
 if(context.catalogueId){
  const {item}=cardReference(id);
  const params=new URLSearchParams({language,catalogue_id:context.catalogueId});
  if(context.territoryId)params.set('territory_id',context.territoryId);
  const res=await managedFetch('/api/public/services/'+encodeURIComponent(item)+'?'+params);
  if([403,404].includes(res.status))return null;
  const row=await readJson(res);
  if(row.catalogue_id!==context.catalogueId)throw Error('wrong_catalogue');
  return bindingCards([row]).find(card=>card.id===id)||null;
 }
 if(!isPrivateCatalogue(context))throw Error('Local details unavailable');
 const key=JSON.stringify([catalogue,language,context.localCatalogue?.viewDigest,id]);
 if(details.has(key))return details.get(key);
 const promise=(async()=>{const rows=await readJson(await managedFetch(`${context.apiBase||'/api/preview'}/services?limit=1&language=${encodeURIComponent(language)}`,{headers:{'X-EGI-Local-Entry':String(id)}}));scope.check();if(rows.length!==1||String(rows[0].id)!==String(id)||context.localCatalogue?.viewDigest&&rows[0].preview_view_digest!==context.localCatalogue.viewDigest)throw Error('Local detail version unavailable');return rows[0];})();
 details.set(key,promise);try{return await promise;}catch(error){details.delete(key);throw error;}
}
return {load,services,detail};
}
