/** Resolve one need's positive choice; old exclusion-only handoffs remain readable. */
export function offerSelection(filters,taxonomy,need){
 const offers=(taxonomy.offers||[]).filter(row=>row.need===need);
 const positive=new Set(offers.filter(row=>filters.offersSelected?.has(row.code)).map(row=>row.code));
 const off=filters.offersOff||new Set(),explicit=positive.size>0;
 return {explicit,narrowed:explicit||offers.some(row=>off.has(row.code)),
  includes:code=>explicit?positive.has(code):!off.has(code),
  codes:offers.filter(row=>explicit?positive.has(row.code):!off.has(row.code)).map(row=>row.code)};
}

/** Clear one need only; a positive selection never creates sentinel offer codes. */
export function clearOfferSelection(filters,taxonomy,need){
 filters.offersSelected??=new Set();filters.offersOff??=new Set();
 for(const row of taxonomy.offers||[])if(row.need===need){filters.offersSelected.delete(row.code);filters.offersOff.delete(row.code);}
}

/** Keep browse chips and panel toggles in one model, including singleton choices. */
export function changeOfferSelection(filters,taxonomy,need,code,{toggle=false}={}){
 const offers=(taxonomy.offers||[]).filter(row=>row.need===need);
 if(code&&!offers.some(row=>row.code===code))return;
 const current=offerSelection(filters,taxonomy,need);
 const selected=new Set(toggle||current.explicit?current.codes:[]);
 if(code){if(selected.has(code))selected.delete(code);else selected.add(code);}
 clearOfferSelection(filters,taxonomy,need);
 if(!code)return;
 if(!selected.size){if(toggle)offers.forEach(row=>filters.offersOff.add(row.code));return;}
 selected.forEach(value=>filters.offersSelected.add(value));
}

/** Keep site-specific criteria conjunctive for logical rows, facets and marker clones. */
export function matchingLiveSites(poi,{filters={},taxonomy={}}={},skip=null){
 const sites=poi.raw?.places;
 if(!['trial','published'].includes(poi.raw?.mode) || !sites?.length || poi.raw.mode==='published'&&!sites.every(site=>site.filter_facts))return null;
 const cats=filters.cats||new Set();
 return sites.filter(site=>{
  if(skip!=='access' && filters.access && !site.access_tags?.some(row=>row.code===filters.access))return false;
  if(skip==='cats' || !cats.size)return true;
  return [...cats].some(need=>{
   const offers=(site.display_offers||[]).filter(row=>row.need===need);
   const selected=offerSelection(filters,taxonomy,need),narrowed=selected.narrowed;
   if(skip==='offer')return offers.length>0 || !narrowed&&poi.raw.needs?.includes(need);
   return offers.length?offers.some(row=>selected.includes(row.code)):!narrowed&&poi.raw.needs?.includes(need);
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
