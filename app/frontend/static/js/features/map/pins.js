import {geographyPresentation, geographyMarkerHint} from '../community/geography-presentation.js';
import {placeTitle,placeAddress,orderedSiblings} from "./sites.js";
import {escapeHtml,categoryCaption} from "../../format.js";
/** Site pin markup shared by the map modules (Leaflet and 3D).
 *
 * siteMarkers(list,{sites,describe}) turns the filtered services into one marker
 * description per site: position, pin HTML, accessible label and the services to
 * open on selection. pinHtml draws the anchored category or multi-service dot; USER_DOT_HTML the chosen
 * reference point. Map modules only wrap this markup in their own marker type.
 */

export function iconPath(iconPath) {
  const raw = String(iconPath || "").trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^\/+/, "");
  if (!cleaned.endsWith(".svg")) return null;
  if (/^static\/assets\/icons\/[a-zA-Z0-9_ /-]+\.svg$/.test(cleaned)) return `/${cleaned}`;
  if (cleaned.startsWith("icons/")) return `/static/assets/${cleaned}`;
  if (cleaned.startsWith("assets/icons/")) return `/static/${cleaned}`;
  return null;
}

export function pinHtml(poi, describe, geographies = [poi.raw?.geography]) {
  const categories = poi.site_categories || [describe(poi).category || {label:poi.category_label,color:poi.category_color,icon_path:poi.category_icon_path}];
  const multi=poi.group_count>1, mixed=multi||(categories.length>1&&poi.raw?.data_status==='unreviewed_operator_export');
  const category=categories[0]||{};
  const icon=iconPath(mixed?'icons/ui/multiple-services.svg':category.icon_path);
  const glyph=icon?`<img src="${escapeHtml(icon)}" alt="">`:escapeHtml(String(category.label||category.slug||'•').trim().charAt(0).toUpperCase());
  const content=`<span class="place-glyph">${glyph}</span>`+(multi?`<span class="site-total">${poi.group_count}</span>`:'');
  const hints=[...new Set(geographies.map(geography=>geographyMarkerHint(geography)).filter(Boolean))].join('');
  return `<span class="site-pin place-dot ${mixed ? "multi" : "single"}"${mixed?'':` style="background:${escapeHtml(category.color||'#555')}"`} aria-hidden="true">${content}</span>${hints?`<span class="geography-marker-hints">${hints}</span>`:''}`;
}

export const PIN_SIZE=[44,44], PIN_ANCHOR=[22,22];
export const USER_DOT_HTML='<div class="user-dot"></div>', USER_DOT_SIZE=[18,18];
export const USER_DOT_LABEL="Punto di riferimento scelto";

/** Device fixes and chosen search references have independent markers and identities. */
export function positionMarkers(state,t=(_key,_params,fallback)=>fallback){
 const result=[],device=state.deviceLoc,reference=state.userLoc;
 if(reference&&(!device||Math.abs(reference.lat-device.lat)>1e-8||Math.abs(reference.lng-device.lng)>1e-8))result.push({...reference,key:'reference',html:'<div class="user-dot reference-dot"></div>',label:t('map.reference_position',{},USER_DOT_LABEL)});
 if(device)result.push({...device,key:'device',html:USER_DOT_HTML,label:t('map.detected_position',{},'Posizione rilevata')});
 return result;
}

/** Preserve explicit binding associations; service counts never count bindings twice. */
function uniqueServices(items) {
 return [...new Map(items.map(item=>[String(item.id),item])).values()];
}
function siteAssociations(items) {
 return [...new Map(items.flatMap(item=>Array.isArray(item.associations)?item.associations:[])
  .filter(value=>typeof value?.item_id==='string'&&value.item_id&&typeof value.binding_id==='string'&&value.binding_id)
  .map(value=>[JSON.stringify([value.item_id,value.binding_id]),{item_id:value.item_id,binding_id:value.binding_id}])).values()];
}
const bindingGeography=poi=>Object.hasOwn(poi,'geography')?poi.geography:poi.raw?.geography;

/** One marker description per site among the filtered services. */
export function siteMarkers(list,{sites,describe,selectedId,translate=(key,params,fallback)=>fallback}) {
  const matched = new Set(list.map(p => p.id)),descriptions=new Map();
  const presentation=poi=>{if(!descriptions.has(poi))descriptions.set(poi,describe(poi));return descriptions.get(poi);};
  const itemCategories=p=>p.raw?.preview_categories?.length?p.raw.preview_categories:[presentation(p).category].filter(Boolean);
  const result=sites.groups(list).map(items => {
    const matchedItems=uniqueServices(items);
    const bindingItems=sites.siblings(items[0]),siblings=uniqueServices(bindingItems),associations=siteAssociations(bindingItems);
    const explicitSite=typeof items[0].site_id==='string'&&items[0].site_id&&typeof items[0].site_namespace==='string'&&items[0].site_namespace;
    const categories=[...new Map(items.flatMap(p=>itemCategories(p).map(c=>[c.slug,c]))).values()];
    const completeCategories=[...new Map(bindingItems.flatMap(p=>itemCategories(p).map(c=>[c.slug,c]))).values()];
    const representative=orderedSiblings(siblings)[0];
    const poi = {...representative,...(explicitSite||items[0].preview_address_group_key?{latitude:items[0].latitude,longitude:items[0].longitude}:{}), group_count:siblings.length, site_categories:completeCategories};
    const placeName=placeTitle(siblings);
    const categoryNames=categories.map(c=>categoryCaption(c.label||c.slug));
    const extra=Math.max(0,categoryNames.length-2);
    const categoryName=categoryNames.slice(0,2).join(' · ')+(extra?` +${extra}`:'');
    const sourceUnits=siblings.every(p=>p.raw?.preview_unit);
    const compactName=sourceUnits?'Più unità della fonte':translate('map.places.several',{},'Diversi servizi');
    const baseName=placeName?.trim()||(matchedItems.length===1?(presentation(matchedItems[0]).title||poi.title):categoryName||compactName);
    // Explicit bindings may share a service title and point: retain their factual address in every caption.
    const siteAddress=explicitSite?placeAddress(items):'';
    const name=siteAddress&&!String(baseName).toLocaleLowerCase('it').includes(siteAddress.toLocaleLowerCase('it'))?`${baseName} · ${siteAddress}`:baseName;
    const label=sourceUnits?`${name}: ${siblings.length} unità della fonte${categoryNames.length?' · '+categoryNames.join(', '):''}`:translate('map.places.accessible',{name,count:siblings.length,categories:categoryNames.join(', ')},`${name}: ${siblings.length} servizi · ${categoryNames.join(', ')}`);
    const geographyLabels=[...new Set(bindingItems.map(p=>geographyPresentation(bindingGeography(p), {translate}).markerLabel).filter(Boolean))];
    const allCategories=[...new Map(bindingItems.flatMap(p=>itemCategories(p).map(c=>[c.slug,c]))).values()]
      .map(c=>({...c,matched:categories.some(m=>m.slug===c.slug)}));
    const selected=siblings.find(p=>String(p.id)===String(selectedId));
    const view=selected?presentation(selected):null;
    const detail=view?{name:view.title||selected.title,kinds:[view.kind].filter(Boolean),statuses:[view.status],allCategories}:null;
    return {detail,lat:poi.latitude,lng:poi.longitude,html:pinHtml(poi,presentation,bindingItems.map(bindingGeography)),label:[label,...geographyLabels].join(' · '),serviceCount:siblings.length,
      viewKey:explicitSite?JSON.stringify([items[0].site_namespace,items[0].site_id]):items[0].preview_address_anchor_key,
      ...(explicitSite?{site_id:items[0].site_id,site_namespace:items[0].site_namespace,associations}:{}),placeGroupKeys:!explicitSite&&items[0].preview_address_group_key?[items[0].preview_address_group_key]:null,
      suppressName:!explicitSite&&items[0].preview_label_carrier===false,anchorCount:!explicitSite&&items[0].preview_anchor_count||1,
      incompleteObservation:!explicitSite&&items[0].preview_complete_address===false,
      name:!explicitSite&&items[0].preview_anchor_count>1?`${name} · ${items[0].preview_anchor_count} posizioni osservate`:name,compactName:!placeName&&matchedItems.length>1?compactName:name,kinds:[...new Set(items.map(p=>presentation(p).kind).filter(Boolean))],items,serviceIds:siblings.map(p=>String(p.id)),categories,allCategories,
      statuses:matchedItems.map(p=>presentation(p).status),choose:()=>({items:siblings,matched,...(explicitSite?{associations,site_id:items[0].site_id,site_namespace:items[0].site_namespace}:{}),...(!explicitSite&&items[0].preview_address_group_key?{anchor:{lat:poi.latitude,lng:poi.longitude,key:items[0].preview_address_anchor_key}}:{})})};
  });
  return localObservationStacks(result);
}

/** A textual incomplete-address coincidence is a visual stack, never a service or physical-place merge. */
function localObservationStacks(sites){
 const result=[],stacks=new Map();
 for(const site of sites){
  if(!site.incompleteObservation){result.push(site);continue;}
  const key=JSON.stringify([site.lat,site.lng,site.name.toLocaleLowerCase('it').replace(/\s+/g,' ').trim()]);
  if(!stacks.has(key)){stacks.set(key,site);result.push(site);continue;}
  const first=stacks.get(key),items=[...new Map([...first.choose().items,...site.choose().items].map(p=>[p.id,p])).values()],matched=new Set([...first.choose().matched,...site.choose().matched]);
  first.placeGroupKeys=[...new Set([...first.placeGroupKeys,...site.placeGroupKeys])];first.serviceIds=items.map(p=>String(p.id));first.serviceCount=items.length;
  first.viewKey='incomplete-observation:'+key;first.items=items;first.choose=()=>({items,matched});
  first.categories=[...new Map([...first.categories,...site.categories].map(c=>[c.slug,c])).values()];first.allCategories=first.categories;
  first.html=pinHtml({...items[0],group_count:items.length,site_categories:first.categories},()=>({}),items.map(p=>p.raw?.geography));
  first.label=`${first.name}: ${items.length} schede · ${first.placeGroupKeys.length} gruppi di indirizzo incompleto, coordinate coincidenti da verificare${[...new Set(items.map(p=>geographyPresentation(p.raw?.geography).markerLabel).filter(Boolean))].map(label=>' · '+label).join('')}`;
 }
 return result;
}

/** Count visual address-group identities once even when their independent observed anchors repeat. */
export function placeGroupCount(sites){return new Set(sites.flatMap(site=>site.placeGroupKeys||[site])).size;}

/** Labels reuse the existing service opening statuses, including unknown and unverified states. */
export function siteLabel(site,detail,translate){
 const name=site.name||site.label.split(':')[0];
 if(!detail)return `<span class="map3d-site-label" aria-hidden="true"><strong title="${escapeHtml(name)}">${escapeHtml(name)}</strong></span>`;
 const statuses=(site.statuses||[]).filter(Boolean),live=statuses.filter(s=>s.kind==='open'||s.kind==='closing');
 const kind=live.some(s=>s.kind==='open')?'open':live.length?'closing':statuses.length&&statuses.every(s=>s.kind==='closed')?'closed':'unknown';
 const label=statuses.length===1?statuses[0].label:live.length?translate('map.map3d.site_open',{open:live.length,total:statuses.length},`${live.length}/${statuses.length} servizi aperti`):kind==='closed'?statuses[0].label:translate('map.map3d.hours_unknown',{},'Orario non disponibile');
 const verification=[...new Set(statuses.map(s=>s.verificationLabel).filter(Boolean))].join(' · ');
 const visibleLabel=statuses.length>1&&verification&&!label.includes(verification)?`${verification} · ${label}`:label;
 const categorySet=site.allCategories||site.categories||[];
 const categories=categorySet.length>1?categorySet.map(c=>{
  const caption=categoryCaption(c.label||c.slug),outside=c.matched===false;
  const title=outside?translate('map.map3d.category_outside',{category:caption},`${caption} · fuori dai filtri`):caption;
  const icon=iconPath(c.icon_path);
  return `<span class="map3d-category${outside?' outside-search':''}" style="background:${escapeHtml(c.color||'#555')}" title="${escapeHtml(title)}">${icon?`<img src="${escapeHtml(icon)}" alt="${escapeHtml(caption)}">`:escapeHtml(caption)}</span>`;
 }).join(''):'';
 const kinds=(site.kinds||[]).join(' · ');
 const secondary=categorySet.length>1?`<span class="map3d-category-row">${categories}</span>`:kinds?`<small class="map3d-site-kind" title="${escapeHtml(kinds)}">${escapeHtml(kinds)}</small>`:'';
 return `<span class="map3d-site-label" aria-hidden="true"><strong title="${escapeHtml(name)}">${escapeHtml(name)}</strong>${secondary}<small class="map3d-site-status ${kind}" title="${escapeHtml(statuses.map(s=>[s.label,s.note].filter(Boolean).join(' · ')).join('; '))}"><i></i>${escapeHtml(visibleLabel)}</small></span>`;
}
