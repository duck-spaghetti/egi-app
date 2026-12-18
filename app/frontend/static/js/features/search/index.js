import {offerSelection,matchingLiveSites,liveSiteFacetValues,hasMatchingPoint} from '../services/site-filters.js';
import {reconcileMarkup,forgetMarkup} from '../../reconcile.js';
import {escapeHtml,categoryCaption,folded,distanceKm} from "../../format.js";
/** createSearch owns its behavior; dependencies and snapshots are explicit. */
export function createSearch({scope,describe,emit,debug=false,translate=(_key,_params,fallback)=>fallback}) {
let state={pois:[],categories:[],filters:{cats:new Set(),offersOff:new Set()},taxonomy:{}};
let facets=null;
const DEBUG_MODE=debug;
const POSITION_ISSUES={no_address:'Indirizzo mancante',no_street:'Via mancante',no_street_unresolved:'Via mancante, non trovata',unresolved:'Indirizzo non trovato',municipality_only:'Trovato solo il comune',postcode_area_only:'Trovato solo il CAP',ambiguous:'Indirizzo ambiguo',no_coordinates:'Coordinate mancanti (Helpinet)'};

function activeFilterLabels(withSource = true) {
  const f = state.filters;
  const needLabel = Object.fromEntries((state.taxonomy.needs || []).map(n => [n.slug, n.label]));
  return [
    ...[...f.cats].map(slug => categoryCaption(needLabel[slug] || slug)),
    f.sourcePresence==='multiple'?'Schede composte da più fonti':f.sourcePresence==='address'?'Indirizzi sulla mappa con più fonti':'',
    f.offersSelected?.size ? `${f.offersSelected.size} prestazioni selezionate` : "",
    f.offersOff.size ? `${f.offersOff.size} ${f.offersOff.size === 1 ? "prestazione esclusa" : "prestazioni escluse"}` : "",
    f.q?.trim() ? `“${f.q.trim()}”` : "",
    f.openNow ? "Aperti ora" : "",
    f.source && withSource ? selectedLabel("source-filter", f.source) : "",
    f.issue ? selectedLabel("issue-filter", f.issue) : "",
    f.audience ? selectedLabel("audience-filter", f.audience) : "",
    f.meal ? ((state.taxonomy.meal_times || []).find(m => m.code === f.meal) || {}).label || f.meal : "",
    f.level ? `Livello ${((state.taxonomy.course_levels||[]).find(row=>row.code===f.level)?.label||f.level)}` : "",
    f.access ? selectedLabel("access-filter", f.access) : "",
    f.section !== "all" ? document.getElementById("section-filter")?.selectedOptions?.[0]?.textContent : "",
  ].filter(Boolean);
}

/** Choose black or white against an explicit hexadecimal taxonomy color. */
function categoryInk(color){
 const value=String(color||'#555').replace(/^#/,'');
 const hex=value.length===3?[...value].map(c=>c+c).join(''):value;
 if(!/^[a-f0-9]{6}$/i.test(hex))return '#000';
 const rgb=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const light=rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
 return 1.05/(light+.05)>=(light+.05)/.05?'#fff':'#000';
}

/** Both category surfaces use the same badges and selected filter state. */
function categoryChoice(category,count=false){
  const slug=category.slug,n=facets?.cats.get(slug)||0,on=state.filters.cats.has(slug);
  return `<button type="button" class="cat-tile${on?' active':''}${n?'':' empty'}" data-need="${escapeHtml(slug)}" style="--category-color:${escapeHtml(category.color||'#555')};--category-ink:${categoryInk(category.color)}" aria-pressed="${on}">${describe({category,category_id:category.id,raw:{}}).categoryBadge}${count?`<span class="cat-count" aria-label="${escapeHtml(translate('map.filter_count',{label:category.label||slug,count:n},`${category.label||slug}: ${n} servizi`))}">${n}</span>`:''}</button>`;
}
function renderCatGrid() {
  const wrap = document.getElementById("cat-grid");
  reconcileMarkup(wrap,state.categories.map(category=>categoryChoice(category,true)).join(''),{fallback:()=>document.querySelector('#sheet-filters.shown [data-close]')||document.getElementById('view-toggle')});
  const browse=document.getElementById('list-categories');
  if(browse)reconcileMarkup(browse,`<button type="button" class="category-explore" id="explore-categories" aria-pressed="${!state.filters.cats.size}">${escapeHtml(translate('map.explore',{},'Esplora'))}</button>${state.categories.map(category=>categoryChoice(category,true)).join('')}`);
  renderOfferGroups();
  renderOfferBrowse();
}

/** A single category exposes the same offer exclusions as the full filter panel. */
function renderOfferBrowse(){
 const host=document.getElementById('list-offers');if(!host)return;
 const category=state.filters.cats.size===1?state.categories.find(c=>state.filters.cats.has(c.slug)):null;
 const offers=category?(state.taxonomy.offers||[]).filter(o=>o.need===category.slug&&(facets?.offer.get(o.code)||state.filters.offersOff.has(o.code)||state.filters.offersSelected?.has(o.code))):[];
 const collator=new Intl.Collator(state.lang||'it');
 offers.sort((a,b)=>(facets?.offer.get(b.code)||0)-(facets?.offer.get(a.code)||0)||collator.compare(a.label,b.label)||String(a.code).localeCompare(String(b.code)));
 const selected=category?offerSelection(state.filters,state.taxonomy,category.slug):null,all=selected&&!selected.narrowed;
 const button=(code,label,on)=>{const count=code?facets?.offer.get(code)||0:facets?.allOffers.get(category.slug)||0;return `<button type="button" id="browse-offer-${escapeHtml(category.slug)}-${escapeHtml(code||'all')}" class="offer-chip" data-browse-offer="${escapeHtml(code)}" data-need="${escapeHtml(category.slug)}" aria-pressed="${on}" aria-label="${escapeHtml(translate('map.filter_count',{label,count},`${label}: ${count} servizi`))}"><span class="offer-label">${escapeHtml(label)}</span><span aria-hidden="true"> - </span><span class="offer-count" aria-hidden="true">${count}</span></button>`;};
 host.style.setProperty('--category-color',category?.color||'#555');
 host.style.setProperty('--category-ink',categoryInk(category?.color));
 reconcileMarkup(host,offers.length?button('',translate('map.all_subcategories',{},'Tutte'),all)+offers.map(o=>button(o.code,o.label,!all&&selected.includes(o.code))).join(''):'',{fallback:()=>document.querySelector('#list-categories [aria-pressed="true"]')||document.getElementById('explore-categories')});
 host.hidden=!offers.length;
}

/** For each chosen need, its offers as chips (all on at first) and, for Mangiare, the meal. */

function renderOfferGroups() {
  const wrap = document.getElementById("offer-groups");
  const hint = document.getElementById("need-hint");
  if (!wrap) return;
  const f = state.filters;
  if (hint) hint.hidden = f.cats.size > 0;
  const counts = facets?.offer || new Map();
  const mealCounts = facets?.meal || new Map();
  const levelCounts = facets?.level || new Map();
  const html = state.categories.filter(c => f.cats.has(c.slug)).map(c => {
    const offers = (state.taxonomy.offers || []).filter(o => o.need === c.slug && (counts.get(o.code)||f.offersOff.has(o.code)||f.offersSelected?.has(o.code)));
    const chips = offers.map(o => {
      const on = offerSelection(f,state.taxonomy,c.slug).includes(o.code);
      return `<button type="button" class="offer-chip${on ? " on" : ""}" aria-pressed="${on}" data-offer="${escapeHtml(o.code)}">${escapeHtml(o.label)} <span>${counts.get(o.code)||0}</span></button>`;
    }).join("");
    const meals = c.slug === "mangiare" ? (state.taxonomy.meal_times || []).filter(m => mealCounts.get(m.code) || f.meal === m.code) : [];
    const meal = meals.length ? `<label class="offer-meal" data-control="meal">Pasto <select data-meal><option value="">Qualsiasi</option>${meals.map(m => `<option value="${escapeHtml(m.code)}"${f.meal === m.code ? " selected" : ""}>${escapeHtml(m.label)} (${mealCounts.get(m.code) || 0})</option>`).join("")}</select></label>` : "";
    // Course level (Scuolemigranti, user 2026-11-16): only sites that state that level.
    const levels = c.slug === "istruzione" ? (state.taxonomy.course_levels || []).filter(l => levelCounts.get(l.code) || f.level === l.code) : [];
    const level = levels.length ? `<label class="offer-meal" data-control="level">Livello del corso <select data-level><option value="">Qualsiasi</option>${levels.map(l => `<option value="${escapeHtml(l.code)}"${f.level === l.code ? " selected" : ""}>${escapeHtml(l.label)} (${levelCounts.get(l.code) || 0})</option>`).join("")}</select></label>` : "";
    return `<div class="offer-group" data-need-group="${escapeHtml(c.slug)}"><h4>${escapeHtml(categoryCaption(c.label || c.slug))}</h4><div class="offer-chips">${chips || '<span class="source-note">Nessuna prestazione con i filtri attivi.</span>'}</div>${meal}${level}</div>`;
  }).join("");
  reconcileMarkup(wrap,html,{fallback:()=>document.querySelector('#sheet-filters.shown [data-close]')||document.getElementById('view-toggle')});
  const meal=wrap.querySelector('[data-meal]'),level=wrap.querySelector('[data-level]');
  if(meal)meal.value=f.meal||'';if(level)level.value=f.level||'';
}

function selectedLabel(id, fallback) {
  return (document.getElementById(id)?.selectedOptions?.[0]?.textContent || fallback).replace(/ \(\d+\)$/, "");
}

/** Describe active filters in the full filter panel. */

function renderActiveFilters() {
  const chips = activeFilterLabels();
  const resettable=activeFilterLabels(false).length>0;
  document.querySelectorAll("[data-reset-browse]").forEach(button=>{button.hidden=!resettable;});
  const reset = document.getElementById("reset-filters");
  if (reset) reset.hidden = !resettable;  // the source survives a reset
  const summary = document.getElementById("active-filter-summary");
  if (!summary) return;
  summary.innerHTML = chips.length
    ? chips.map(c => `<span class="filter-chip">${escapeHtml(c)}</span>`).join("")
    : `<span class="filter-none">${state.filters.favoritesOnly ? escapeHtml(translate('favorites.onDevice',{},'Servizi salvati sul dispositivo')) : "Nessun filtro attivo · tutti i servizi"}</span>`;
}

function searchTerms() {
  return state.filters.q?.trim() ? folded(state.filters.q).split(/\s+/).filter(Boolean) : [];
}

/** A provisional composition belongs to every contributing source, without choosing one as primary. */
function sourceFacets(poi){
 if(poi.raw?.data_status==='unreviewed_operator_export')return [...new Set((poi.raw.sources||[]).map(s=>s.source_name).filter(Boolean))].map(name=>({code:name,label:name}));
 return [{code:describe(poi).sourceCode,label:describe(poi).sourceName}];
}

/** Values a POI contributes to one filter facet (for counts and matching). */

function facetValues(poi, facet) {
  const raw = poi.raw || {};
  if (facet === "cats" && raw.selected_binding_id && Array.isArray(raw.needs)) return raw.needs;
  if (facet === "cats") return raw.needs?.length ? raw.needs : [describe(poi).category?.slug || "other"];
  if (facet === "source") return sourceFacets(poi).map(source=>source.code);
  if (facet === "offer") return (raw.offers || []).map(o => o.code);
  if (facet === "audience") return (raw.audiences || []).map(a => a.code);
  if (facet === "meal") return (raw.meal_times || []).map(m => m.code);
  if (facet === "level") return raw.course_levels || [];
  if (facet === "issue") return raw.placement?.issue && raw.placement.issue !== "ok" && raw.placement.issue !== "manual" ? [raw.placement.issue] : [];
  if (facet === "access") return raw.access_tags ? raw.access_tags.map(a => a.code) : Object.entries(raw.access_raw || {}).filter(([, v]) => v === true).map(([k]) => k);
  return [];
}

/** Does a POI pass every active filter, optionally ignoring one facet (faceted counts)? */

function passesFilters(p, skip = null, now = new Date(), terms = searchTerms()) {
  const f = state.filters;
  if(f.sourcePresence==='multiple'&&!(p.raw?.preview_source_count>1))return false;
  if(f.sourcePresence==='address'&&!(p.raw?.preview_address_source_count>1))return false;
  // Need first (filters r4): no need chosen = every service; within a chosen need the
  // service passes unless all its offers there are switched off.
  if (skip !== "cats" && f.cats.size) {
    const offers = p.raw?.offers || [];
    const ok = facetValues(p, "cats").some(slug => {
      if (!f.cats.has(slug)) return false;
      const mine = offers.filter(o => o.need === slug);
      const selected=offerSelection(f,state.taxonomy,slug),narrowed=selected.narrowed;
      return skip === "offer" || (!mine.length ? !(['trial','published'].includes(p.raw?.mode)&&selected.explicit)&&!(p.raw?.data_status==='unreviewed_operator_export'&&narrowed) : mine.some(o => selected.includes(o.code)));
    });
    if (!ok) return false;
  }
  for (const facet of ["source", "issue", "access", "audience"]) {
    if (skip !== facet && f[facet] && !facetValues(p, facet).includes(f[facet])) return false;
  }
  if (skip !== "meal" && f.meal && f.cats.has("mangiare") && !facetValues(p, "meal").includes(f.meal)) return false;
  if (skip !== "level" && f.level && f.cats.has("istruzione") && !facetValues(p, "level").includes(f.level)) return false;
  if (terms.length && !terms.every(term => searchableService(p).includes(term))) return false;
  const matchingSites=matchingLiveSites(p,state,skip);
  if(matchingSites && !matchingSites.length)return false;
  const section = p.raw?.placement?.section;
  if (f.section === "directory" && section !== "directory") return false;
  if (f.section === "services" && section === "directory") return false;
  if (f.section === "needs_position" && (p.raw?.data_status==='unreviewed_operator_export'
    ? p.raw.preview_has_own_coordinates : section === "directory" || hasMatchingPoint(p,state))) return false;
  if (f.openNow && !["open", "closing"].includes(describe(p,now).status.kind)) return false;
  return true;
}

/** Per-facet counts: each value counted under all the other active filters. */

function facetCounts(now = new Date()) {
  const terms = searchTerms();
  const counts = {cats: new Map(), source: new Map(), issue: new Map(), offer: new Map(), access: new Map(), audience: new Map(), meal: new Map(), level: new Map(), allOffers: new Map(), shown: 0};
  for (const p of state.pois) {
    if (passesFilters(p, null, now, terms)) counts.shown++;
    for (const facet of ["cats", "source", "issue", "offer", "access", "audience", "meal", "level"]) {
      if (!passesFilters(p, facet, now, terms)) continue;
      const values=new Set(liveSiteFacetValues(p,state,facet)||facetValues(p,facet));
      for(const v of values)counts[facet].set(v,(counts[facet].get(v)||0)+1);
      if(facet==="offer")for(const need of new Set(facetValues(p,"cats"))){
       counts.allOffers.set(need,(counts.allOffers.get(need)||0)+1);
      }
    }
  }
  return counts;
}

function filteredPois(now = new Date()) {
  const terms = searchTerms();
  let list = state.pois.filter(p => passesFilters(p, null, now, terms)).map(poi=>({...poi,
    category_slug: describe(poi).category?.slug || "other",
    category_color: describe(poi).category?.color || "var(--cat-other)",
    category_label: describe(poi).category?.label || "Altro",
    category_icon_path: describe(poi).category?.icon_path || null}));
  if (state.userLoc) list=list.map(p=>({...p,_dist:p.raw?.placement?.section!=="directory" && Number.isFinite(p.latitude) && Number.isFinite(p.longitude) ? distanceKm(state.userLoc,{lat:p.latitude,lng:p.longitude}) : null}));
  return list.sort((a,b)=>{
    const distance=state.filters.order==="distance" && state.userLoc ? (a._dist??Infinity)-(b._dist??Infinity) : 0;
    // "Nome" sorts by the title the card shows (layout r3), then by facility.
    return (Number.isNaN(distance)?0:distance) || describe(a).title.localeCompare(describe(b).title,"it")
      || describe(a).kind.localeCompare(describe(b).kind,"it") || String(a.id).localeCompare(String(b.id));
  });
}

function searchableService(poi) {
  const raw = poi.raw || {};
  return folded([poi.title, raw.name, raw.facility_name, poi.address, raw.organization_raw,
    raw.description, raw.derived_summary?.text, raw.native_classifications?.bisogno,
    raw.native_classifications?.tipologia,
    ...(raw.native_classifications?.prestazioni || []).map(p => p.nome),
    ...(raw.access_display?.sections || []).flatMap(s => s.entries.map(e => e.label)),
    raw.itinerant_source ? "itinerante" : "", describe(poi).sourceName, raw.hours_display?.raw_text,
    ...(raw.hours_display?.days || []).filter(d=>d.intervals.length).flatMap(d=>[d.label,...d.intervals.map(v=>v.label)]),
    ...(raw.contacts || []).map(c => c.value)].filter(Boolean).join(" "));
}

/** Why a service has no map point (importer `issue`, see app/backend/preview.py). */

function fillFacetSelect(select, facet, allLabel, labels) {
  const counts = facets?.[facet] || new Map();
  const selected = state.filters[facet];
  const values = [...labels.keys()].filter(v => counts.get(v) || v === selected)
    .sort((a, b) => labels.get(a).localeCompare(labels.get(b), "it"));
  if (selected && !labels.has(selected)) emit("filter",{key:facet,value:""});
  reconcileMarkup(select,`<option value="">${escapeHtml(allLabel)}</option>` + values.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(labels.get(v))} (${counts.get(v) || 0})</option>`).join(""));
  select.value = state.filters[facet];
}

function renderSearchOptions() {
  const access = document.getElementById("access-filter");
  const sources = document.getElementById("source-filter");
  if (!access) return;
  if (!facets) facets = facetCounts();
  const labels = {access: new Map(), audience: new Map(), source: new Map()};
  for (const p of state.pois) {
    const raw = p.raw || {};
    (raw.audiences || []).forEach(a => labels.audience.set(a.code, a.label));
    if (raw.access_tags) raw.access_tags.forEach(a => labels.access.set(a.code, a.label));
    else (raw.access_display?.sections || []).forEach(s => s.entries.filter(e => e.value === true).forEach(e => labels.access.set(e.code, e.label)));
    for(const source of sourceFacets(p))labels.source.set(source.code,source.label);
  }
  fillFacetSelect(access, "access", "Qualsiasi modalità di accesso", labels.access);
  const audience = document.getElementById("audience-filter");
  if (audience) fillFacetSelect(audience, "audience", "Per tutte e tutti", labels.audience);
  if (sources) fillFacetSelect(sources, "source", "Tutte le fonti", labels.source);
  const presence=document.getElementById('source-presence-filter');if(presence)presence.value=state.filters.sourcePresence||'';
  const counts=document.getElementById('source-presence-counts');if(counts)counts.textContent=`${state.pois.filter(p=>p.raw?.preview_source_count>1).length} schede composte da più fonti · ${state.pois.filter(p=>p.raw?.preview_address_source_count>1).length} schede che menzionano indirizzi sulla mappa con più fonti. La coincidenza di indirizzo non prova lo stesso servizio.`;
  const issues = document.getElementById("issue-filter");
  if (issues) issues.closest?.(".issue-filter-wrap")?.toggleAttribute("hidden", !DEBUG_MODE);
  if (issues && DEBUG_MODE) fillFacetSelect(issues, "issue", "Qualsiasi (anche posizioni presenti)", new Map(Object.entries(POSITION_ISSUES)));
}

/** Recount facets and update the filter sheet: total, need tiles and selects. */

function renderFacets(now=new Date()) {
  facets = facetCounts(now);
  const total = document.getElementById("filter-total");
  if (total) {
    const all = state.pois.length;
    total.textContent = facets.shown === all ? `${all} servizi disponibili` : `${facets.shown} servizi su ${all} con i filtri attivi`;
  }
  renderCatGrid();
  renderSearchOptions();
}

/** Source of a service row: Helpinet or one of the map exports (see app/backend/preview.py). */

// Delegate once: removed controls never leave one AbortSignal listener per refresh.
const grid=document.getElementById('cat-grid'),offers=document.getElementById('offer-groups');
for(const host of [grid,document.getElementById('list-categories')].filter(Boolean))host.addEventListener('click',event=>{const tile=event.target.closest('[data-need]');if(tile&&host.contains(tile))emit('toggleNeed',{slug:tile.dataset.need});else if(event.target.closest('#explore-categories'))emit('clearNeeds');},{signal:scope.signal});
document.getElementById('list-offers')?.addEventListener('click',event=>{const chip=event.target.closest('[data-browse-offer]');if(chip)emit('chooseOffer',{need:chip.dataset.need,code:chip.dataset.browseOffer});},{signal:scope.signal});
offers?.addEventListener('click',event=>{const chip=event.target.closest('[data-offer]');if(chip&&offers.contains(chip))emit('toggleOffer',{code:chip.dataset.offer});},{signal:scope.signal});
offers?.addEventListener('change',event=>{if(event.target.matches('[data-meal]'))emit('filter',{key:'meal',value:event.target.value});else if(event.target.matches('[data-level]'))emit('filter',{key:'level',value:event.target.value});},{signal:scope.signal});
function update(snapshot,now=new Date()){state=snapshot;renderFacets(now);renderActiveFilters();}
function select(snapshot,now=new Date()){state=snapshot;return filteredPois(now);}

return {update,select,matches:(poi,now)=>passesFilters(poi,null,now),dispose(){state={pois:[],categories:[],filters:{cats:new Set(),offersOff:new Set()},taxonomy:{}};facets=null;for(const id of ['list-categories','list-offers','cat-grid','offer-groups','access-filter','audience-filter','source-filter','issue-filter'])forgetMarkup(document.getElementById(id));}};
}
