/** Row-local references shared by contact and schedule items; no canonical IDs are inferred. */
export function checkedReference(reference){
 if(reference===undefined)return {value:undefined,issues:[]};
 if(!reference||typeof reference!=='object'||!['service','office','prestations'].includes(reference.kind))return {issues:['Riferimento non valido: scegli servizio, segreteria o prestazioni.']};
 if(reference.kind!=='prestations')return {value:{kind:reference.kind},issues:[]};
 const names=reference.prestations;
 if(!Array.isArray(names)||!names.length||names.some(name=>typeof name!=='string'||!name.trim()))return {issues:['Scegli almeno una prestazione per il riferimento.']};
 return {value:{kind:'prestations',prestations:[...new Set(names.map(name=>name.trim()))]},issues:[]};
}
export function itemReference(item){return item.reference||{kind:item.association?.scope==='office'?'office':'service'};}
export function referenceLabel(item){const ref=itemReference(item);return ref.kind==='office'?'Segreteria':ref.kind==='prestations'?(ref.prestations||[]).join(' · ')||'Prestazione da scegliere':'Servizio';}
/** Present only declared names, retaining removed selections as explicit unresolved choices. */
export function prestationNames(value){
 let items;try{items=JSON.parse(value);}catch{items=String(value||'').split(/[\n;,]+/);}
 if(!Array.isArray(items))items=[items];
 return [...new Set(items.map(item=>typeof item==='string'?item:item?.name?.it||item?.name||item?.nome||item?.label).filter(name=>typeof name==='string'&&name.trim()).map(name=>name.trim()))];
}
export function referenceControls(item,offers,esc,attributes){
 const ref=itemReference(item),selected=ref.prestations||[],all=[...new Set([...offers,...selected])];
 return `<label>Si riferisce a<select ${attributes} data-reference-part="kind"><option value="service" ${ref.kind==='service'?'selected':''}>Servizio</option><option value="office" ${ref.kind==='office'?'selected':''}>Segreteria</option><option value="prestations" ${ref.kind==='prestations'?'selected':''}>Prestazioni offerte</option></select></label>${ref.kind==='prestations'?`<label>Prestazioni · selezionane una o più<select multiple size="${Math.max(2,Math.min(5,all.length))}" ${attributes} data-reference-part="prestations">${all.map(name=>`<option value="${esc(name)}" ${selected.includes(name)?'selected':''}>${esc(name)}${offers.includes(name)?'':' · non presente tra le prestazioni offerte'}</option>`).join('')}</select></label>${!offers.length?'<small>Aggiungi prima i nomi nel campo Prestazioni offerte del servizio.</small>':''}`:''}`;
}
export function updateReference(item,part,control){
 if(part==='kind'){item.reference={kind:control.value,...(control.value==='prestations'?{prestations:[]}: {})};}
 else item.reference={kind:'prestations',prestations:[...control.selectedOptions].map(option=>option.value)};
}

/** Resolve explicit schedule targets; labels alone never create a new prestation. */
export function scheduleTargets(item){
 const association=item.association||{};
 let ref=item.reference;
 if(!ref){const declared=association.course||association.level;const heading=association.source_label;
  if(declared)ref={kind:'prestations',prestations:prestationNames(declared)};
  else if(heading&&/^(?:(?:pre[- ]?alfa|analfabeti|base|avanzato|[abc][0-9])(?:[\s,;/–—-]+|$))+$/i.test(heading.trim()))ref={kind:'prestations',prestations:prestationNames(heading)};
  else ref=itemReference(item);
 }
 const context=Object.fromEntries(Object.entries(association).filter(([key])=>!['course','level','scope','source_label','note'].includes(key)).sort(([a],[b])=>a.localeCompare(b)));
 // Retain explicit legacy scopes outside the service/secretariat distinction.
 if(!item.reference&&association.scope&&!['service','office','lesson'].includes(association.scope))context.scope=association.scope;
 const names=ref.kind==='prestations'?ref.prestations||[]:[ref.kind==='office'?'Segreteria':'Servizio'];
 return [...new Set(names)].map(name=>({key:JSON.stringify([ref.kind,String(name).normalize('NFC').trim().toLocaleLowerCase('it'),context]),label:name}));
}
