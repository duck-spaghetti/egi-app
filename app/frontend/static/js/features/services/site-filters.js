/** Keep site-specific criteria conjunctive for logical rows, facets and marker clones. */
export function matchingLiveSites(poi,{filters={},taxonomy={}}={},skip=null){
 const sites=poi.raw?.places;
 if(poi.raw?.mode!=='trial' || !sites?.length)return null;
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
