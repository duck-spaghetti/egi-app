import {bindListBrowse} from './list-browse.js';
import {bindSheetGestures} from './sheet-gestures.js';
import {createTransportSheet} from './transport-sheet.js';
import {createServiceDrawer} from './service-drawer.js';
import {DEFAULT_PACE,WALKING_PACES} from '../features/walking/pace.js';
import {normalizeLang} from "../format.js";
import {escapeHtml} from "../format.js";
/** createShell owns its behavior; dependencies and snapshots are explicit. */
export function createShell({state,scope,i18n,actions,emit}) {
let sheetReturnFocus=null,activeSheet=null,settingsPage="main";
const sheetHistory=[];
const backdrop=document.getElementById("backdrop");
const viewToggle=document.getElementById("view-toggle");
const serviceQuery=document.getElementById("service-query");
const clearServiceQuery=document.getElementById("service-query-clear");
const viewToggleLabel=document.getElementById("view-toggle-label");
const cityLabel=document.getElementById("city-label");
const cityValue=document.getElementById("city-value");
const langValue=document.getElementById("lang-value");
const locStatus=document.getElementById("loc-status");
const suggestions=document.getElementById("suggestions");
const toast=document.getElementById("toast");
const t=i18n.t;
// Programmatic focus still enters the sheet; pointer activation needs no keyboard ring.
const inputRoot=document.documentElement;
inputRoot.dataset.mapInput='pointer';
document.addEventListener('pointerdown',()=>{inputRoot.dataset.mapInput='pointer';},{capture:true,signal:scope.signal});
document.addEventListener('keydown',event=>{if(!['Shift','Control','Alt','Meta'].includes(event.key))inputRoot.dataset.mapInput='keyboard';},{capture:true,signal:scope.signal});
scope.own(()=>{delete inputRoot.dataset.mapInput;});
const browse=bindListBrowse({scope,translate:t});
const {refresh,renderFilters,resetFilters,chooseReferencePoint,geocodeAddress,locateUser}=actions;
const drawer=createServiceDrawer({scope,translate:t,onChange(open){
  state.view=open?'list':'map';
  viewToggleLabel.textContent=t(open?'map.map_view':'map.list');
  emit('refresh');
}});

const detailGestures=bindSheetGestures({scope,panel:document.getElementById('sheet-detail'),handle:document.getElementById('detail-toggle'),body:document.getElementById('detail-body'),header:document.getElementById('detail-top'),
 expandOnScroll:()=>window.innerWidth<960&&document.getElementById('sheet-detail').classList.contains('service-mode')});
const transportSheet=createTransportSheet({scope,show:()=>openSheet('sheet-transit'),hide:()=>{if(activeSheet==='sheet-transit')closeSheets();}});
const locationPanel=document.getElementById('sheet-location');
const locationGestures=bindSheetGestures({scope,panel:locationPanel,handle:document.getElementById('location-toggle'),body:locationPanel.querySelector('.sheet-body'),header:locationPanel.querySelector('.sheet-head')});
/** Keep the reference sheet below the live header and inside the visible keyboard viewport. */
function fitLocationViewport(){
 const viewport=window.visualViewport;
 const height=viewport?.height||window.innerHeight,top=viewport?.offsetTop||0;
 const headerBottom=document.querySelector('.map-topbar')?.getBoundingClientRect().bottom||0;
 const available=Math.max(0,top+height-Math.max(top,headerBottom)-16);
 locationPanel.classList.toggle('location-short',available<450);
 locationPanel.style.setProperty('--location-height',`${height}px`);
 locationPanel.style.setProperty('--location-available-height',`${available}px`);
 locationPanel.style.setProperty('--location-bottom',`${Math.max(0,window.innerHeight-top-height)}px`);
}
window.visualViewport?.addEventListener('resize',fitLocationViewport,{signal:scope.signal});
window.visualViewport?.addEventListener('scroll',fitLocationViewport,{signal:scope.signal});
window.addEventListener('resize',fitLocationViewport,{signal:scope.signal});
fitLocationViewport();
if(globalThis.ResizeObserver){
 const header=document.querySelector('.map-topbar');
 if(header){const observer=new ResizeObserver(fitLocationViewport);observer.observe(header);scope.own(()=>observer.disconnect());}
}

function bindUi() {
  const pace=document.getElementById('walking-pace');
  const cityPicker=document.getElementById('map-city-picker');
  if(pace){
    const badge=document.getElementById('walking-pace-value');
    pace.value=String(WALKING_PACES.indexOf(state.walkingPace));
    function showPace(){
      const speed=WALKING_PACES[Number(pace.value)] ?? DEFAULT_PACE;
      pace.setAttribute('aria-valuetext',`${speed} km/h`);
      badge.textContent=String(speed);
      return speed;
    }
    showPace();
    pace.addEventListener('input',()=>emit('walkingPace',{value:showPace()}),{signal:scope.signal});
  }
  document.addEventListener('click',event=>{if(cityPicker?.open&&!cityPicker.contains(event.target))cityPicker.open=false;},{signal:scope.signal});
  cityPicker?.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&cityPicker.open){event.stopPropagation();cityPicker.open=false;cityPicker.querySelector('summary').focus();}
  },{signal:scope.signal});
  document.getElementById('open-favorites')?.addEventListener('click',()=>emit('showFavorites'),{signal:scope.signal});
  document.getElementById('saved-map-back')?.addEventListener('click',()=>emit('showFavorites'),{signal:scope.signal});
  document.getElementById('saved-list-back')?.addEventListener('click',()=>emit('showFavorites'),{signal:scope.signal});
  document.getElementById('saved-map-exit')?.addEventListener('click',()=>emit('allServices'),{signal:scope.signal});
  document.getElementById('favorites-menu-all')?.addEventListener('click',()=>emit('allServices'),{signal:scope.signal});
  document.getElementById('favorites-show-all')?.addEventListener('click',()=>emit('allServices'),{signal:scope.signal});
  document.getElementById("open-now-filter").addEventListener("change",event=>{state.filters.openNow=event.target.checked; refresh();}, {signal: scope.signal});
  function applyServiceQuery(){
    state.filters.q=serviceQuery.value;refresh();
  }
  serviceQuery.addEventListener("input",applyServiceQuery,{signal:scope.signal});
  clearServiceQuery.addEventListener("click",()=>{
    serviceQuery.value="";
    const focusTarget=state.view==="list"?serviceQuery:viewToggle;
    focusTarget.focus({preventScroll:true});
    applyServiceQuery();
  },{signal:scope.signal});
  for (const [id,key] of [["source-filter","source"],["issue-filter","issue"],["access-filter","access"],["audience-filter","audience"],["section-filter","section"],["sort-services","order"]]) {
    document.getElementById(id).addEventListener("change",event=>{
      state.filters[key]=event.target.value;
      if (key==="order" && event.target.value==="distance" && !state.userLoc) openSheet("sheet-location");
      refresh();
    }, {signal: scope.signal});
  }
  document.getElementById('source-presence-filter')?.addEventListener('change',event=>{state.filters.sourcePresence=event.target.value;refresh();},{signal:scope.signal});
  document.getElementById("pick-reference").addEventListener("click",chooseReferencePoint, {signal: scope.signal});
  document.getElementById("pick-reference-location").addEventListener("click",chooseReferencePoint, {signal: scope.signal});
  document.getElementById("address-search-form").addEventListener("submit", event => {
    event.preventDefault();
    void geocodeAddress(document.getElementById("addr-input").value.trim());
  }, {signal: scope.signal});
  document.getElementById("open-emergency").addEventListener("click", () => openSheet("sheet-sos"), {signal: scope.signal});
  document.getElementById("sos-directory")?.addEventListener("click", () => document.getElementById("open-directory").click(), {signal: scope.signal});
  document.getElementById("open-directory").addEventListener("click", () => {
    state.filters.favoritesOnly=false;
    state.filters.section="directory";
    state.filters.q=""; state.filters.source=""; state.filters.issue=""; state.filters.access=""; state.filters.audience=""; state.filters.meal=""; state.filters.level="";
    state.filters.refinement={};state.filters.openNow=false; state.filters.cats=new Set(); state.filters.offersOff=new Set(); state.filters.offersSelected=new Set();
    document.getElementById("section-filter").value="directory";
    document.getElementById("service-query").value="";
    document.getElementById("open-now-filter").checked=false;
    renderFilters(); closeSheets();
    if (state.view!=="list") toggleView();else refresh();
  }, {signal: scope.signal});
  document.addEventListener("keydown", event => {
    if(document.querySelector('dialog[open]'))return;
    if (event.key==="Escape") {if(document.querySelector("#sheet-detail.shown"))emit("closeService");else if(document.querySelector(".sheet.shown"))dismissSheets();else if(state.view==='list'){drawer.set('compact');viewToggle.focus();}}
    if (event.key!=="Tab") return;
    const sheet=document.querySelector(".sheet.shown");
    if (!sheet || ['sheet-detail','sheet-transit'].includes(sheet.id)) return;
    const controls=[...sheet.querySelectorAll('button,input,select,a[href],summary,[tabindex="0"]')].filter(el=>el.getClientRects().length && !el.disabled);
    const first=controls[0], last=controls.at(-1);
    if (event.shiftKey && (document.activeElement===first || !sheet.contains(document.activeElement))) {event.preventDefault();last?.focus();}
    else if (!event.shiftKey && (document.activeElement===last || !sheet.contains(document.activeElement))) {event.preventDefault();first?.focus();}
  }, {signal: scope.signal});
  document.getElementById("clear-reference").addEventListener("click",()=>{
    state.userLoc=null; state.choosingReference=false; state.filters.order="name";
    document.getElementById("sort-services").value="name";
    document.getElementById("reference-status").textContent="Scegli una posizione per ordinare per distanza";
    emit("referenceCleared");
    locStatus.className="loc-status";locStatus.textContent="Nessun riferimento scelto";
    refresh();
  }, {signal: scope.signal});
  document.querySelectorAll(".nav-btn").forEach((button) => {
    button.addEventListener("click", () => openSheet(`sheet-${button.dataset.sheet}`), {signal: scope.signal});
  });
  document.querySelectorAll("[data-sheet-open]").forEach((button) => {
    button.addEventListener("click", () => openSheet(`sheet-${button.dataset.sheetOpen}`), {signal: scope.signal});
  });
  document.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click",()=>button.closest('#sheet-detail')?emit('closeService'):dismissSheets(), {signal: scope.signal});
  });
  backdrop.addEventListener("click", dismissSheets, {signal: scope.signal});

  updateViewToggle();
  document.querySelectorAll('[data-reset-browse]').forEach(button=>button.addEventListener('click',()=>{resetFilters();viewToggle.focus({preventScroll:true});},{signal:scope.signal}));
  document.getElementById("reset-filters").addEventListener("click", resetFilters, {signal: scope.signal});
  document.getElementById("filters-search").addEventListener("click", () => {
    closeSheets();
    if (state.view !== "map") toggleView();
  }, {signal: scope.signal});
  document.getElementById("geo-btn").addEventListener("click", locateUser, {signal: scope.signal});
  document.getElementById("recenter-map").addEventListener("click", actions.recenter, {signal:scope.signal});
  document.querySelectorAll("[data-sub]").forEach((row) => {
    row.addEventListener("click", () => showSettingsPage(row.dataset.sub), {signal: scope.signal});
  });
  document.querySelectorAll("[data-back]").forEach((button) => {
    button.addEventListener("click", () => showSettingsPage("main"), {signal: scope.signal});
  });
  document.querySelectorAll("[data-detail-back]").forEach(button=>button.addEventListener("click",()=>emit("backService"),{signal:scope.signal}));
  document.querySelectorAll("[data-panel-back]").forEach(button=>button.addEventListener("click",backPanel,{signal:scope.signal}));
}

function openSheet(id,remember=true) {
  if(remember&&activeSheet&&activeSheet!==id&&document.getElementById(activeSheet)?.classList.contains('shown')){
    sheetHistory.push({id:activeSheet,focus:document.activeElement,settings:settingsPage});
    if(sheetHistory.length>12)sheetHistory.shift();
  }
  activeSheet=id;
  document.getElementById('stage').classList.add('sheet-open');
  if (!document.activeElement?.closest?.('.sheet')) sheetReturnFocus = document.activeElement;
  document.querySelectorAll(".sheet").forEach((sheet) => {sheet.classList.remove("shown");if(sheet.id==='sheet-saved'){sheet.inert=true;sheet.setAttribute('aria-hidden','true');}});
  const sheet = document.getElementById(id);
  if (sheet) {
    sheet.classList.add("shown");if(id==='sheet-saved'){sheet.inert=false;sheet.setAttribute('aria-hidden','false');}
    sheet.querySelector("button,input,select")?.focus();
  }
  if(id==='sheet-credits'){
    const active=document.querySelector('.maplibregl-ctrl-attrib-inner')||document.querySelector('.leaflet-control-attribution');
    const credit=document.getElementById('credits-active');if(active)credit.innerHTML=active.innerHTML;
  }
  document.getElementById('stage').classList.toggle('detail-preview',['sheet-detail','sheet-transit'].includes(id));
  document.getElementById('service-drawer').inert=['sheet-detail','sheet-transit'].includes(id);
  if(id==='sheet-detail')detailGestures.setExpanded(window.innerWidth>=960||!sheet.classList.contains('service-mode'));
  backdrop.classList.toggle("shown",!['sheet-detail','sheet-transit'].includes(id));
  document.querySelectorAll(".nav-btn").forEach((button) => button.classList.remove("active"));
  if (id === "sheet-filters") document.querySelector('[data-sheet="filters"]').classList.add("active");
  if (id === "sheet-sos") document.querySelector('[data-sheet="settings"]').classList.add("active");
  if (id === "sheet-location") document.querySelector('[data-sheet="location"]').classList.add("active");
  if (id === 'sheet-location')locationGestures.setExpanded(false);
  if (id === "sheet-settings") document.querySelector('[data-sheet="settings"]').classList.add("active");
}

/** Return through utility panels, then to the underlying map/list without losing filters. */
function backPanel(){
  if(activeSheet==='sheet-settings'&&settingsPage!=='main'){
    const previous=settingsPage;showSettingsPage('main');
    document.querySelector(`[data-sub="${previous}"]`)?.focus();return;
  }
  const previous=sheetHistory.pop();
  if(!previous){dismissSheets();return;}
  openSheet(previous.id,false);if(previous.id==='sheet-settings')showSettingsPage(previous.settings);
  previous.focus?.focus?.();
}

/** User dismissal abandons reference selection; programmatic sheet changes keep it. */
function dismissSheets() {emit('cancelReference');closeSheets();}

function closeSheets() {
  transportSheet.dismiss(false);activeSheet=null;sheetHistory.length=0;
  document.querySelectorAll(".sheet").forEach((sheet) => {sheet.classList.remove("shown");if(sheet.id==='sheet-saved'){sheet.inert=true;sheet.setAttribute('aria-hidden','true');}});
  document.getElementById('stage').classList.remove('detail-preview','sheet-open');
  document.getElementById('service-drawer').inert=false;
  backdrop.classList.remove("shown");
  document.querySelectorAll(".nav-btn").forEach((button) => button.classList.remove("active"));
  showSettingsPage("main");
  sheetReturnFocus?.focus?.();
}

function toggleView() {
  closeSheets();
  drawer.set(state.view==='map'?'half':'compact');
  updateViewToggle();
}

function syncFilterLayout() {
  // One filter tree for map and list; the list toolbar opens the same sheet.
  document.getElementById("filter-sheet-host").appendChild(document.getElementById("filter-controls"));
}

function updateViewToggle() {
  const showMapAction = state.view === "list";
  viewToggleLabel.textContent = showMapAction ? t("map.map_view") : t("map.list");
}

/** "Azzera filtri": back to every service, as when the map opens (filters r4). The source
 * selector is a debugging aid kept across resets (user, 2026-11-16; removed in the final app). */

function renderLanguageList() {
  const wrap = document.getElementById("lang-list");
  wrap.innerHTML = "";

  state.languages.forEach((language) => {
    const code = normalizeLang(language.code);
    const button = document.createElement("button");
    button.className = `pill${state.lang === code ? " active" : ""}`;
    button.textContent = code.toUpperCase();
    button.addEventListener("click", () => {
      emit("language",{language:code});
    }, {signal: scope.signal});
    wrap.append(button);
  });
}

function renderCityList() {
  const wrap = document.getElementById("city-list");
  wrap.innerHTML = "";
  if(!state.cityOptions.length){const note=document.createElement('p');note.textContent=state.city;wrap.append(note);}

  state.cityOptions.forEach((city) => {
    const row = document.createElement("a");
    row.className = "row";
    row.href = `/map?city_id=${city.id}&lang=${encodeURIComponent(normalizeLang(state.lang))}`;
    row.innerHTML = `
      <div class="left">
        <div class="text">
          <div class="name">${escapeHtml(city.name)}</div>
          <div class="desc">${escapeHtml(city.countryCode)}</div>
        </div>
      </div>
      <div class="value">${city.name === state.city ? "●" : "○"}</div>
    `;
    wrap.append(row);
  });
  const dropdown=document.getElementById("map-city-options");
  if(dropdown)dropdown.replaceChildren(...Array.from(wrap.children,row=>row.cloneNode(true)));
}

function renderSettings() {
  const title=document.getElementById('list-title');
  if(title){title.classList.toggle('sr-only',!state.filters.favoritesOnly);title.textContent=state.filters.favoritesOnly ? state.savedListName || t('favorites.title') : t('map.nearby_places');
    if(state.filters.savedCollection && state.filters.savedCollection!=='favorites')delete title.dataset.i18n;
    else title.dataset.i18n=state.filters.favoritesOnly ? 'favorites.title' : 'map.nearby_places';}
  const all=document.getElementById('favorites-show-all');if(all)all.hidden=!state.filters.favoritesOnly;
  const mapNav=document.getElementById('saved-map-nav');if(mapNav)mapNav.hidden=!state.filters.favoritesOnly;
  const mapName=document.getElementById('saved-map-name');if(mapName)mapName.textContent=state.savedListName || t('favorites.title');
  const listBack=document.getElementById('saved-list-back');if(listBack)listBack.hidden=!state.filters.favoritesOnly;
  const mapExit=document.getElementById('saved-map-exit');if(mapExit)mapExit.hidden=!state.filters.favoritesOnly;
  const menuAll=document.getElementById('favorites-menu-all');if(menuAll)menuAll.hidden=!state.filters.favoritesOnly;
  const menu=document.getElementById('open-favorites');if(menu){
    menu.classList.toggle('selected',!!state.filters.favoritesOnly);
    menu.setAttribute('aria-current',state.filters.favoritesOnly ? 'page' : 'false');}

  if(cityLabel)cityLabel.textContent = state.city;
  cityValue.textContent = state.city;
  langValue.textContent = state.lang.toUpperCase();
}

function applyShellTranslations() {
  i18n.translatePage();
  document.title = `EGI — ${state.city}`;
  drawer.translate();browse.translate();
  viewToggleLabel.textContent = state.view === "list" ? t("map.map_view") : t("map.list");

  if (!state.userLoc) {
    locStatus.className = "loc-status";
    locStatus.innerHTML = `<span class="label">${escapeHtml(t("map.position"))}</span>${escapeHtml(t("map.no_position_set"))}`;
  }
}

function showSettingsPage(name) {
  settingsPage=name;
  document.getElementById("settings-main").style.display = name === "main" ? "block" : "none";
  document.getElementById("sub-language").classList.toggle("shown", name === "language");
  document.getElementById("sub-city").classList.toggle("shown", name === "city");

}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("shown");
  clearTimeout(showToast._timeout);
  showToast._timeout = scope.later(() => {
    toast.classList.remove("shown");
  }, 1800);
}

return {collapseDetail(){const panel=document.getElementById('sheet-detail');if(!panel.classList.contains('detail-expanded'))return false;detailGestures.setExpanded(false);return true;},info:transportSheet.open,expandDetail:()=>detailGestures.setExpanded(true),bind:bindUi,open:openSheet,close:closeSheets,back:backPanel,toggle:toggleView,layout:syncFilterLayout,update(){clearServiceQuery.hidden=!serviceQuery.value;renderSettings();},translate:applyShellTranslations,languages:renderLanguageList,cities:renderCityList,toast:showToast};
}
