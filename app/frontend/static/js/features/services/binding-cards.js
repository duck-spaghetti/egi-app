/** Map cards retain explicit association identity separately from source item identity. */
export function bindingCardId(item, binding) {
 return `binding:${JSON.stringify([String(item),String(binding)])}`;
}

/** Select one declared binding without deriving identities or mutating the source row. */
export function bindingCard(row, bindingId) {
 const place=row.places?.find(value=>value.binding_id===bindingId);
 if(!place)throw Object.assign(Error('binding_unavailable'),{code:'binding_unavailable'});
 const parent=row.parent_item_id||row.id;
 const offers=place.display_offers??row.offers;
 const needs=place.filter_facts?.prestations? [...new Set((offers||[]).map(value=>value.need))]:row.needs;
 return {...row,id:bindingCardId(parent,bindingId),parent_item_id:parent,
  selected_binding_id:bindingId,place,places:[place],site_count:1,
  offers,needs,access_tags:place.access_tags??row.access_tags,
  geography:place.geography,actions:place.actions||row.actions,
  placement:{...row.placement,section:place.geometry?'services':'needs_position',issue:place.geometry?null:'no_coordinates'}};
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
