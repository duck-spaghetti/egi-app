import {matchingLiveSites} from '../services/site-filters.js';
import {isPrivateCatalogue,isLiveCatalogue} from '../services/local-catalogue.js';
import {folded} from "../../format.js";

/** createSites owns its behavior; dependencies and snapshots are explicit. */
export function createSites({context,snapshot}) {
const canonical=context.canonical||context.localCatalogue?.selected==='legacy';

function sourceSiteKey(poi) {
  if(isLiveCatalogue(context))return Number.isFinite(poi.latitude)&&Number.isFinite(poi.longitude)&&poi.site_id?`live:${poi.site_namespace}:${poi.site_id}`:Number.isFinite(poi.latitude)&&Number.isFinite(poi.longitude)&&poi.raw?.place?.id?`live:${context.localCatalogue.selected}:${poi.raw.place.id}`:null;
  if(isPrivateCatalogue(context))return poi.preview_address_anchor_key||null;
  if (!Number.isFinite(poi.latitude) || !Number.isFinite(poi.longitude) || poi.raw?.placement?.section === "directory") return null;
  if (canonical) {if(indexed!==snapshot().pois)reset();return canonicalKeys.get(poi.id)||`service:${poi.id}`;}
  const raw=poi.raw;
  const sourceGroup=raw?.source_group?.external_key;
  const position=[poi.latitude,poi.longitude];
  if(sourceGroup&&(!raw.source_group.service_count||raw.source_group.service_count>1)){
   return JSON.stringify(['source-group',raw.source_code,sourceGroup,...position,Boolean(raw.itinerant_source)]);
  }
  const organisation=folded(raw?.organization_raw),address=folded(poi.address);
  // A fixed source record with the same stated organisation, address and point can share its preview sheet.
  if(!raw?.itinerant_source&&organisation&&address)return JSON.stringify(['source-address',organisation,address,...position]);
  return `service:${poi.id}`;
}

/** Render view-only clones at retained anchors, leaving logical rows and missing geometries unchanged. */
function anchored(list){
 return list.flatMap(poi=>(poi.raw?.preview_places||[]).map(place=>{
  const anchors=[...(groupAnchors.get(place.address_key)?.keys()||[])].sort();
  return {...poi,latitude:place.latitude,longitude:place.longitude,address:place.address,
   preview_address_anchor_key:place.key,preview_address_group_key:place.address_key,preview_place_title:place.address,
   preview_anchor_count:anchors.length,preview_label_carrier:place.key===anchors[0],preview_complete_address:place.complete_address};
 }));
}
/** Expand only explicit server bindings for rendering; logical service rows stay unique. */
function liveAnchors(list){
 return list.flatMap(poi=>(matchingLiveSites(poi,snapshot())||(poi.raw?.places?.length?poi.raw.places:poi.raw?.place?[poi.raw.place]:[])).filter(place=>place.geometry?.type==='Point').map(place=>({
  ...poi,latitude:place.geometry.coordinates[1],longitude:place.geometry.coordinates[0],address:place.address,
  site_id:place.site_id||place.id,site_namespace:place.site_namespace||context.localCatalogue.selected,
  associations:place.binding_id?[{item_id:poi.id,binding_id:place.binding_id}]:[],
  raw:{...poi.raw,selected_binding_id:place.binding_id,place,geography:place.geography,actions:place.actions||poi.raw.actions}
 })));
}
function siteGroups(list) {
  if(isLiveCatalogue(context)){
   const groups=new Map();for(const poi of liveAnchors(list)){const key=sourceSiteKey(poi);if(!key)continue;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(poi);}return [...groups.values()];
  }
  if(isPrivateCatalogue(context)){
   if(indexed!==snapshot().pois)reset();
   const keys=new Set(anchored(list).map(p=>p.preview_address_group_key)),groups=new Map();
   for(const poi of anchored(snapshot().pois)){
    const key=sourceSiteKey(poi);if(!keys.has(poi.preview_address_group_key))continue;
    if(!groups.has(key))groups.set(key,[]);groups.get(key).push(poi);
   }
   return [...groups.values()];
  }

  // A matching service reveals its source site, including siblings in other categories.
  const keys = new Set(list.map(sourceSiteKey).filter(Boolean));
  const groups = new Map();
  (canonical ? list : snapshot().pois).forEach(poi => {
    const key = sourceSiteKey(poi);
    if (!keys.has(key)) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(poi);
  });
  return [...groups.values()];
}

let indexed=null,bySite=new Map(),canonicalKeys=new Map(),byAddress=new Map(),groupAnchors=new Map();
/** Presentation grouping uses a complete published address, never protected or remote locations. */
function fixedSite(poi){
 const raw=poi.raw,address=addressKey(poi.address);
 if(!['in_person','itinerant'].includes(raw?.delivery_mode)||raw?.place?.is_protected_address||!address)return null;
 if(!Number.isFinite(poi.latitude)||!Number.isFinite(poi.longitude)||raw?.placement?.section==='directory')return null;
 return JSON.stringify(['address',raw.area_id||poi.area_id||context.cityId||'',address]);
}
/** Union explicit place identity with published address evidence, deterministically. */
function indexCanonical(){
 canonicalKeys=new Map();const parent=new Map(),identities=new Map();
 const find=id=>{let root=id;while(parent.get(root)!==root)root=parent.get(root);return root;};
 for(const poi of indexed){
  parent.set(poi.id,poi.id);
  for(const token of [poi.place_id&&`place:${poi.place_id}`,fixedSite(poi)].filter(Boolean)){
   if(identities.has(token)){const a=find(poi.id),b=find(identities.get(token));parent.set(a,b);}
   else identities.set(token,poi.id);
  }
 }
 const labels=new Map();
 for(const poi of indexed){const root=find(poi.id),label=poi.place_id?`place:${poi.place_id}`:`service:${poi.id}`;
  if(!labels.has(root)||label<labels.get(root))labels.set(root,label);}
 for(const poi of indexed)canonicalKeys.set(poi.id,labels.get(find(poi.id)));
}
/** Index the same identity for marker groups and the services shown in their sheet. */
function reset(){
 indexed=snapshot().pois;bySite=new Map();byAddress=new Map();groupAnchors=new Map();if(canonical)indexCanonical();
 if(!isLiveCatalogue(context)&&isPrivateCatalogue(context))for(const poi of indexed)for(const place of poi.raw?.preview_places||[]){
  if(!groupAnchors.has(place.address_key))groupAnchors.set(place.address_key,new Map());groupAnchors.get(place.address_key).set(place.key,place);
 }
 for(const poi of isLiveCatalogue(context)?liveAnchors(indexed):isPrivateCatalogue(context)?anchored(indexed):indexed){
  const key=sourceSiteKey(poi);
  if(!key)continue;
  if(!bySite.has(key))bySite.set(key,[]);
  bySite.get(key).push(poi);
  if(poi.preview_address_group_key){if(!byAddress.has(poi.preview_address_group_key))byAddress.set(poi.preview_address_group_key,new Map());byAddress.get(poi.preview_address_group_key).set(poi.id,poi);}
 }
}
function siblings(poi){
 if(indexed!==snapshot().pois)reset();
 if(poi.preview_address_group_key)return [...(byAddress.get(poi.preview_address_group_key)?.values()||[poi])];
 return bySite.get(sourceSiteKey(poi))||[poi];
}

return {key:sourceSiteKey,groupKey:poi=>poi.preview_address_group_key||sourceSiteKey(poi),groups:siteGroups,siblings,reset,dispose(){indexed=null;bySite.clear();canonicalKeys.clear();byAddress.clear();groupAnchors.clear();}};
}


/** Normalize postal formatting without dropping a street, civic number or municipality. */
export function addressKey(address){
 return folded(address).replace(/(^|,)\s*\d{5}\s+(?=\p{L})/gu,'$1').replace(/[.,]/g,' ').replace(/\s+/g,' ').trim();
}

/** All place surfaces choose the same existing representative, independent of filters. */
export function orderedSiblings(items){
 return items.slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));
}

/** A stable published address shared by every member, including postal-format variants. */
export function placeAddress(items){
 const ordered=orderedSiblings(items);
 const address=ordered[0]?.address?.trim()||'';
 return address&&items.every(p=>addressKey(p.address)===addressKey(address))?address:'';
}

/** A shared facility title wins; distinct facilities at one address use that address. */
export function placeTitle(items){
 if(items[0]?.preview_place_title)return items[0].preview_place_title;
 for(const read of [p=>p.raw?.facility_name||p.raw?.place?.name||p.raw?.name,p=>p.raw?.organization_raw]){
  const names=items.map(p=>(read(p)||'').trim());
  if(names[0]&&names.every(name=>folded(name)===folded(names[0])))return names[0];
 }
 return placeAddress(items);
}
