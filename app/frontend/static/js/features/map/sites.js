import {folded} from "../../format.js";

/** createSites owns its behavior; dependencies and snapshots are explicit. */
export function createSites({context,snapshot}) {

function sourceSiteKey(poi) {
  if (!Number.isFinite(poi.latitude) || !Number.isFinite(poi.longitude) || poi.raw?.placement?.section === "directory") return null;
  if (context.canonical) return poi.place_id ? `place:${poi.place_id}` : `service:${poi.id}`;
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

function siteGroups(list) {
  // A matching service reveals its source site, including siblings in other categories.
  const keys = new Set(list.map(sourceSiteKey).filter(Boolean));
  const groups = new Map();
  (context.canonical ? list : snapshot().pois).forEach(poi => {
    const key = sourceSiteKey(poi);
    if (!keys.has(key)) return;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(poi);
  });
  return [...groups.values()];
}

let indexed=null,bySite=new Map();
/** Index the same identity for marker groups and the services shown in their sheet. */
function reset(){
 indexed=snapshot().pois;bySite=new Map();
 for(const poi of indexed){
  const key=sourceSiteKey(poi);
  if(!key)continue;
  if(!bySite.has(key))bySite.set(key,[]);
  bySite.get(key).push(poi);
 }
}
function siblings(poi){
 if(indexed!==snapshot().pois)reset();
 return bySite.get(sourceSiteKey(poi))||[poi];
}

return {key:sourceSiteKey,groups:siteGroups,siblings,reset,dispose(){indexed=null;bySite.clear();}};
}


/** Find the common facility name, or the organisation stated by every member of a source preview site. */
export function placeTitle(items){
 const names=items.map(p=>(p.raw?.facility_name||p.raw?.place?.name||'').trim()).filter(Boolean);
 if(names[0]&&names.every(name=>name===names[0]))return names[0];
 const organisation=items[0]?.raw?.organization_raw?.trim();
 return organisation&&items.every(p=>folded(p.raw?.organization_raw)===folded(organisation))?organisation:'';
}
