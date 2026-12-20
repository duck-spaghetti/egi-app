import {escapeHtml} from "../../format.js";
import {createAddressCatalogue} from './catalogue.js';
/** createOrigin owns its behavior; dependencies and snapshots are explicit. */
export function createOrigin({context,scope,http,contains,translate,emit,distanceFromCenter=()=>null}) {
let state={};const runtime={addressRequest:null};const locStatus=document.getElementById("loc-status");const t=translate;const isWithinCityBounds=contains;const managedFetch=http.request;const toast=message=>emit("toast",{message});
let selectedPosition=null, locating=false, generation=0, centered=false, restored=false;
const positionKey='egi.map.position.'+(context.cityId||context.cityName);
try{const fix=JSON.parse(globalThis.sessionStorage?.getItem(positionKey)||'null');if(Number.isFinite(fix?.lat)&&Number.isFinite(fix?.lng)&&isWithinCityBounds(fix.lat,fix.lng))selectedPosition={lat:fix.lat,lng:fix.lng,label:String(fix.label||t('map.position'))};}catch{/* Optional tab storage never grants device access. */}
const navigation=document.getElementById('recenter-map');
const geoButton=document.getElementById('geo-btn');
const catalogue=(context.canonical||context.localCatalogue?.addressCatalogue)?createAddressCatalogue({scope,http,translate,select:setUserLocation,onSelectIntent:cancelDevice}):null;

/** Invalidate a device callback as soon as a newer explicit reference intent starts. */
function cancelDevice(){
  generation++;locating=false;geoButton.disabled=false;geoButton.removeAttribute('aria-busy');navigationState();
}

/** A newer reference intent invalidates both catalogue replies and device-fix callbacks. */
function cancelPending(){
  cancelDevice();catalogue?.cancel();
}

/** GPS, address and map selection share one current position and centering target. */
function navigationState(){
  if(!navigation)return;
  const position=state.userLoc||selectedPosition,distance=position?distanceFromCenter(position):null;centered=Number.isFinite(distance)&&distance<=16;
  navigation.dataset.centered=String(centered);
  navigation.setAttribute('aria-pressed',String(centered));
  navigation.setAttribute('aria-busy',String(locating));
  navigation.setAttribute('aria-label',t(position?'map.geo.recenter':'map.find_my_position'));
}

/** Surface the browser's distinct failure without discarding the previous reference. */
function locationError(key){
  locating=false;geoButton.disabled=false;geoButton.removeAttribute('aria-busy');
  locStatus.className='loc-status err';locStatus.textContent=t(key);navigationState();
  emit('openSheet',{id:'sheet-location'});
}

/** Request only after a user action; retry a failed precise fix once with coarse accuracy. */
function locateUser() {
  if(locating)return;
  cancelPending();
  if(!navigator.geolocation){locationError('map.geo.unsupported');return;}
  if(globalThis.isSecureContext===false){locationError('map.geo.insecure');return;}
  const request=++generation;
  locating=true;geoButton.disabled=true;geoButton.setAttribute('aria-busy','true');
  locStatus.className='loc-status';locStatus.textContent=t('map.geo.searching');navigationState();
  const current=()=>!scope.signal.aborted&&request===generation;
  const success=position=>{
    if(!current())return;
    const {latitude:lat,longitude:lng}=position.coords;
    if(!Number.isFinite(lat)||!Number.isFinite(lng)){locationError('map.geo.unavailable');return;}
    if(!isWithinCityBounds(lat,lng)){locationError('map.geo.outside');return;}
    locating=false;geoButton.disabled=false;geoButton.removeAttribute('aria-busy');
    const label=t('map.position');
    emit('deviceLocation',{lat,lng,label});
    setUserLocation(lat,lng,label);
    navigationState();
  };
  const failed=(error,retried)=>{
    if(!current())return;
    if(error.code!==1&&!retried){requestFix(false);return;}
    locationError(error.code===1?'map.geo.denied':error.code===3?'map.geo.timeout':'map.geo.unavailable');
  };
  const requestFix=precise=>{
    try{navigator.geolocation.getCurrentPosition(success,error=>failed(error,!precise),
      {enableHighAccuracy:precise,timeout:precise?12000:10000,maximumAge:60000});}
    catch{if(current())locationError('map.geo.unavailable');}
  };
  requestFix(true);
}

/** Return to the latest selected position without requesting GPS again. */
function recenter(){
  const position=state.userLoc||selectedPosition;
  if(!position){locateUser();return;}
  emit('center',{lat:position.lat,lng:position.lng});navigationState();
}

/** Camera comparisons also catch service focus, zoom gestures and programmatic pans. */
function camera(){navigationState();}

function setUserLocation(lat,lng,label) {
  cancelPending();
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) return toast("Coordinate non valide");
  if (!isWithinCityBounds(lat,lng)) return toast(`Scegli un punto nell’area di ${context.cityName}`);
  selectedPosition={lat,lng,label:label||t('map.position')};
  try{globalThis.sessionStorage?.setItem(positionKey,JSON.stringify(selectedPosition));}catch{/* Selection still works without tab storage. */}
  emit("reference",{...selectedPosition});
  document.getElementById("sort-services").value="distance";
  showReference(selectedPosition);
  emit("center",{lat,lng});
  emit("closeSheets");
}

/** Keep the same chosen-reference description through device and filter refreshes. */
function showReference({lat,lng,label=t('map.position')}){
 const display=`${t('map.position')} · ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
 document.getElementById('reference-status').textContent=`Distanze in linea d’aria da ${display}`;
 locStatus.className='loc-status ok';locStatus.textContent=display;
}

async function geocodeAddress(address) {
  if(catalogue)return catalogue.search(address);
  if (address.length<3) return;
  runtime.addressRequest?.abort();
  const current=new AbortController(); runtime.addressRequest=current;
  const status=document.getElementById("address-search-status");
  const results=document.getElementById("address-results");
  results.replaceChildren(); status.textContent="Cerco indirizzo…";
  try {
    const response=await managedFetch("/api/preview/address-search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({query:address}),signal:current.signal});
    if (!response.ok) throw Error("unavailable");
    const data=await response.json();
    if (scope.signal.aborted || current.signal.aborted) return;
    status.textContent=data.results.length ? "Scegli un risultato:" : `Nessun risultato nell’area di ${context.cityName}. Prova un indirizzo più preciso o scegli sulla mappa.`;
    for (const row of data.results) {
      const button=document.createElement("button"); button.type="button"; button.className="address-result"; button.textContent=row.label;
      button.addEventListener("click",()=>{setUserLocation(row.lat,row.lon,row.label); results.replaceChildren(); status.textContent="Indirizzo selezionato.";}, {signal: scope.signal});
      results.appendChild(button);
    }
  } catch(error) {
    if (scope.signal.aborted || current.signal.aborted) return;
    status.textContent="Ricerca indirizzo non disponibile. Puoi usare la geolocalizzazione o scegliere sulla mappa.";
  }
}

function chooseReferencePoint() {
  cancelPending();
  emit("chooseReference");
  document.getElementById("reference-status").textContent = "Tocca la mappa per impostare la tua posizione";
  toast("Tocca la mappa per impostare la tua posizione");
}

function update(snapshot){
  state=snapshot;if(!restored){restored=true;if(!state.userLoc&&selectedPosition)emit('reference',{...selectedPosition});}navigationState();
  if(state.userLoc){
    showReference(state.userLoc);
  }
}
/** Removing the position also removes its tab restoration value. */
function clear(){cancelPending();selectedPosition=null;try{globalThis.sessionStorage?.removeItem(positionKey);}catch{/* Optional tab storage. */}}
function dispose(){generation++;runtime.addressRequest?.abort();catalogue?.dispose();}

return {update,recenter,camera,locate:locateUser,search:geocodeAddress,choose:chooseReferencePoint,set:setUserLocation,cancel:cancelPending,clear,dispose};
}
