import {effectiveSiteDisplay} from './source-schedule.js';
/** Map cards retain explicit association identity separately from source item identity. */
export function bindingCardId(item, binding) {
 return `binding:${JSON.stringify([String(item),String(binding)])}`;
}

/** Select one declared binding without deriving identities or mutating the source row. */
export function bindingCard(row, bindingId) {
 const place=row.places?.find(value=>value.binding_id===bindingId);
 if(!place)throw Object.assign(Error('binding_unavailable'),{code:'binding_unavailable'});
 const parent=row.parent_item_id||row.id;
 const site=row.site_context?.sites?.find(value=>value.binding_id===bindingId);
 const facts=site?.effective;
 const projected=facts?effectiveSiteDisplay(facts,{timezone:row.hours_display?.timezone||'Europe/Rome'}):{};
 const remote=['telephone','online'].includes(row.delivery_mode);
 const declared=place.filter_facts;
 const siteActions=place.actions||[],overridden=new Set(siteActions.map(action=>action.key));
 const offers=place.effective_offers??(declared&&Array.isArray(declared.prestations)?place.display_offers:row.offers);
 const needs=place.filter_facts?.prestations? [...new Set((offers||[]).map(value=>value.need))]:row.needs;
 return {...row,id:bindingCardId(parent,bindingId),parent_item_id:parent,
  selected_binding_id:bindingId,place,places:[place],site_count:1,refinement:place.refinement??row.refinement,
  ...(row.catalogue_id?{place_id:place.id,contacts:place.effective_contacts,conditions:place.effective_conditions,
   hours_display:place.hours_display,canonical_opening:place.opening}:{}),
  offers,needs,access_tags:declared&&('access' in declared||'conditions' in declared)?place.access_tags:row.access_tags,
  ...(facts?{map_binding_facts:true,catalogue_details:{...row.catalogue_details,...facts},
   ...projected,schedules:facts.schedules,conditions:facts.conditions||[],costs:facts.costs||[],
   site_directions:facts.directions||''}:{}),
  geography:place.geography,
  actions:[...(row.actions||[]).filter(action=>!overridden.has(action.key)),...siteActions],
  placement:{...row.placement,section:remote?'directory':place.geometry?'services':'needs_position',issue:remote||place.geometry?null:'no_coordinates'}};
}

/** Expand explicit bindings once; retain one existing card when no binding is declared. */
export function bindingCards(rows) {
 const result=new Map();
 for(const row of rows){
  const bindings=[...new Set((row.places||[]).map(place=>place.binding_id).filter(Boolean))];
  for(const card of bindings.length?bindings.map(binding=>bindingCard(row,binding)):[row]){
   const key=JSON.stringify([row.context_key,card.id]);
   if(!result.has(key))result.set(key,card);
  }
 }
 return [...result.values()];
}

/** Decode only our explicit card identity; source IDs remain opaque. */
export function cardReference(id) {
 if(typeof id==='string'&&id.startsWith('binding:')){
  try {const value=JSON.parse(id.slice(8));if(Array.isArray(value)&&value.length===2&&value.every(part=>typeof part==='string'&&part))return {item:value[0],binding:value[1]};}catch{/* invalid references resolve to no readable card */}
 }
 return {item:String(id),binding:null};
}

/** Resolve old parent-only entries to all readable cards, never an arbitrary first site. */
export function resolveBindingCards(pois,id,binding=null) {
 const reference=cardReference(id),parent=reference.item,selected=binding||reference.binding;
 return pois.filter(poi=>{
  const raw=poi.raw||poi;
  return String(raw.parent_item_id||poi.id)===parent&&(!selected||raw.selected_binding_id===selected);
 });
}
