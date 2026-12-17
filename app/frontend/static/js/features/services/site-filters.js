/** Keep site-specific criteria conjunctive for logical rows, facets and marker clones. */
export function matchingLiveSites(poi,{filters={},taxonomy={}}={},skip=null){
 const sites=poi.raw?.places;
 if(!['trial','published'].includes(poi.raw?.mode) || !sites?.length || poi.raw.mode==='published'&&!sites.every(site=>site.filter_facts))return null;
 const cats=filters.cats||new Set(),off=filters.offersOff||new Set();
 return sites.filter(site=>{
  if(skip!=='access' && filters.access && !site.access_tags?.some(row=>row.code===filters.access))return false;
  if(skip==='cats' || !cats.size)return true;
  return [...cats].some(need=>{
   const offers=(site.display_offers||[]).filter(row=>row.need===need);
   const narrowed=(taxonomy.offers||[]).some(row=>row.need===need&&off.has(row.code));
   if(skip==='offer')return offers.length>0 || !narrowed&&poi.raw.needs?.includes(need);
   return offers.length?offers.some(row=>!off.has(row.code)):!narrowed&&poi.raw.needs?.includes(need);
  });
 });
}

/** Count a criterion only at sites satisfying the other active site criteria. */
export function liveSiteFacetValues(poi,state,facet){
 if(!['offer','access'].includes(facet))return null;
 const sites=matchingLiveSites(poi,state,facet);
 if(sites===null)return null;
 return [...new Set(sites.flatMap(site=>(facet==='offer'?site.display_offers:site.access_tags)||[]).map(row=>row.code))];
}

/** Count a located service only when one matching binding has a real point. */
export function hasMatchingPoint(poi,state){
 const sites=matchingLiveSites(poi,state);
 if(sites!==null)return sites.some(site=>site.geometry?.type==='Point');
 return Number.isFinite(poi.latitude)&&Number.isFinite(poi.longitude);
}
