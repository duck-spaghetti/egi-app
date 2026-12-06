
/** createSites owns its behavior; dependencies and snapshots are explicit. */
export function createSites({context,snapshot}) {

function sourceSiteKey(poi) {
  if (!Number.isFinite(poi.latitude) || !Number.isFinite(poi.longitude) || poi.raw?.placement?.section === "directory") return null;
  if (context.canonical) return poi.place_id ? `place:${poi.place_id}` : `service:${poi.id}`;
  return [poi.raw?.source_group?.external_key || poi.id,poi.latitude,poi.longitude,poi.raw?.itinerant_source ? "itinerant" : "fixed"].join(":");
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
