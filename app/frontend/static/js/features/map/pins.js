import {escapeHtml,categoryCaption} from "../../format.js";
/** Site pin markup shared by the map modules (Leaflet and 3D).
 *
 * siteMarkers(list,{sites,describe}) turns the filtered services into one marker
 * description per site: position, pin HTML, accessible label and the services to
 * open on selection. pinHtml draws the anchored conic-gradient dot; USER_DOT_HTML the chosen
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

export function pinHtml(poi, describe) {
  const categories = poi.site_categories || [describe(poi).category || {label:poi.category_label,color:poi.category_color,icon_path:poi.category_icon_path}];
  const weights = poi.site_weights || categories.map(()=>1);
  const total = weights.reduce((a,b)=>a+b,0);
  let position=0;
  const colorStops=categories.map((c,i)=>{const start=position; position+=weights[i]/total*100; return `${c.color || "#555"} ${start}% ${position}%`;}).join(",");
  const category=categories[0]||{};
  const icon=iconPath(categories.length>1?'icons/categories/multiservizi.svg':category.icon_path);
  const glyph=icon?`<img src="${escapeHtml(icon)}" alt="">`:escapeHtml(String(category.label||category.slug||'•').trim().charAt(0).toUpperCase());
  const content=(categories.length>1?'':`<span class="place-glyph">${glyph}</span>`)+(poi.group_count>1?`<span class="site-total">${poi.group_count}</span>`:'');
  return `<span class="site-pin place-dot ${poi.group_count>1 ? "multi" : "single"}" style="background:conic-gradient(${colorStops})" aria-hidden="true">${content}</span>`;
}

export const PIN_SIZE=[44,44], PIN_ANCHOR=[22,22];
export const USER_DOT_HTML='<div class="user-dot"></div>', USER_DOT_SIZE=[18,18];
export const USER_DOT_LABEL="Punto di riferimento scelto";

/** One marker description per site among the filtered services. */
export function siteMarkers(list,{sites,describe,selectedId,translate=(key,params,fallback)=>fallback}) {
  const matched = new Set(list.map(p => p.id)),descriptions=new Map();
  const presentation=poi=>{const key=poi.id??poi;if(!descriptions.has(key))descriptions.set(key,describe(poi));return descriptions.get(key);};
  return sites.groups(list).map(items => {
    const categories = [...new Map(items.map(p => {const c=presentation(p).category; return [c?.slug,c];})).values()].filter(Boolean);
    const poi = {...items[0], group_count:items.length, site_categories:categories, site_weights:categories.map(c=>items.filter(item=>presentation(item).category?.slug===c.slug).length)};
    const placeName=items.map(p=>p.raw?.facility_name||p.raw?.place?.name).find(name=>typeof name==='string'&&name.trim());
    const categoryNames=categories.map(c=>categoryCaption(c.label||c.slug));
    const extra=Math.max(0,categoryNames.length-2);
    const categoryName=categoryNames.slice(0,2).join(' · ')+(extra?` +${extra}`:'');
    const compactName=translate('map.places.several',{},'Diversi servizi');
    const name=placeName?.trim()||(items.length===1?(presentation(items[0]).title||poi.title):categoryName||compactName);
    const label=translate('map.places.accessible',{name,count:items.length,categories:categoryNames.join(', ')},`${name}: ${items.length} servizi · ${categoryNames.join(', ')}`);
    const siblings=sites.siblings(poi);
    const allCategories=[...new Map(siblings.map(p=>{const c=presentation(p).category;return [c?.slug,c];})).values()].filter(Boolean)
      .map(c=>({...c,matched:categories.some(m=>m.slug===c.slug)}));
    const selected=siblings.find(p=>String(p.id)===String(selectedId));
    const view=selected?presentation(selected):null;
    const detail=view?{name:view.title||selected.title,kinds:[view.kind].filter(Boolean),statuses:[view.status],allCategories}:null;
    return {detail,lat:poi.latitude,lng:poi.longitude,html:pinHtml(poi,presentation),label,
      name,compactName:!placeName&&items.length>1?compactName:name,kinds:[...new Set(items.map(p=>presentation(p).kind).filter(Boolean))],items,serviceIds:siblings.map(p=>String(p.id)),categories,allCategories,
      statuses:items.map(p=>presentation(p).status),choose:()=>({items:siblings,matched})};
  });
}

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
