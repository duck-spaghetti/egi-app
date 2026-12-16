import {escapeHtml} from "../../format.js";
import {createAddressCatalogue} from './catalogue.js';
/** createOrigin owns its behavior; dependencies and snapshots are explicit. */
export function createOrigin({context,scope,http,contains,translate,emit}) {
let state={};const runtime={addressRequest:null};const locStatus=document.getElementById("loc-status");const t=translate;const isWithinCityBounds=contains;const managedFetch=http.request;const toast=message=>emit("toast",{message});
let detected=null, locating=false, generation=0, centered=false;
const navigation=document.getElementById('recenter-map');
const geoButton=document.getElementById('geo-btn');
const catalogue=(context.canonical||context.localCatalogue?.addressCatalogue)?createAddressCatalogue({scope,http,translate,select:setUserLocation,onSelectIntent:cancelDevice}):null;

/** Invalidate a device callback as soon as a newer explicit reference intent starts. */
function cancelDevice(){
  generation++;locating=false;geoButton.disabled=false;geoButton.removeAttribute('aria-busy');
}

/** A newer reference intent invalidates both catalogue replies and device-fix callbacks. */
function cancelPending(){
  cancelDevice();catalogue?.cancel();
}

/** Reflect an actual detected position, independently of a manually chosen reference. */
function navigationState(){
  if(!navigation)return;
  navigation.dataset.centered=String(centered);
  navigation.setAttribute('aria-pressed',String(centered));
  navigation.setAttribute('aria-busy',String(locating));
  navigation.setAttribute('aria-label',t(detected?'map.geo.recenter':'map.find_my_position'));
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
    detected={lat,lng,label:t('map.detected_position')};centered=true;
    setUserLocation(lat,lng,detected.label);navigationState();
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

/** Return to the last device fix; choosing an address never overwrites that fix. */
function recenter(){
  if(!detected){locateUser();return;}
  centered=true;setUserLocation(detected.lat,detected.lng,detected.label);navigationState();
}

/** Camera comparisons also catch service focus, zoom gestures and programmatic pans. */
function camera({lat,lng}){
  centered=Boolean(detected&&Math.abs(lat-detected.lat)<.0001&&Math.abs(lng-detected.lng)<.0001);
  navigationState();
}

function setUserLocation(lat,lng,label) {
  cancelPending();
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat)>90 || Math.abs(lng)>180) return toast("Coordinate non valide");
  if (!isWithinCityBounds(lat,lng)) return toast(`Scegli un punto nell’area di ${context.cityName}`);
  emit("reference",{lat,lng,label});
  document.getElementById("sort-services").value="distance";
  const named = !/^(Punto|Posizione rilevata|Detected)/i.test(label);
  const display = named ? label : `${label} · ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  document.getElementById("reference-status").textContent=`Distanze in linea d’aria da ${display}`;
  locStatus.className="loc-status ok";
  locStatus.textContent=display;
  emit("center",{lat,lng});
  emit("closeSheets");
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
  document.getElementById("reference-status").textContent = "Tocca un punto sulla mappa come riferimento";
  toast("Tocca la mappa per scegliere il riferimento");
}

function update(snapshot){
  state=snapshot;navigationState();
  if(state.userLoc){
    const label=state.userLoc.label||t('map.position');
    locStatus.className='loc-status ok';locStatus.textContent=label;
    document.getElementById('reference-status').textContent=label;
  }
}
function dispose(){generation++;runtime.addressRequest?.abort();catalogue?.dispose();}

return {update,recenter,camera,locate:locateUser,search:geocodeAddress,choose:chooseReferencePoint,set:setUserLocation,cancel:cancelPending,dispose};
}
