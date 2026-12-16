/** Connect explicit prototype proposals to the real Geocoder; never infer provider precision. */
import {editField,record,geocoderSnapshot,geocoderReliable,positionStatus,needsGeocoding,suggestCoordinateMapping,sourceCoordinatePlan,applySourceCoordinatePlan,sourcePositionStatus,sourceCoordinateSnapshot} from './model.mjs';

/** Own geographic proposals, selected-cell normalization and an isolated autocomplete editor. */
export function createLiveGeocoder({state,selectedRows,visibleRows=selectedRows,selectedCells,save,render,modal,toast,esc,button,api,previewChanges}){
 const s=()=>state();
 let catalog=null,loading=null,busy=false,generation=0,controller=null,timer=null,editor=null,suggestions=[],selection=null,coordinatePlan=null,coordinateOwner=null,coordinateRows=[],sourceDraft=null;
 const snapshot=row=>geocoderSnapshot(s(),row);
 const rowById=id=>s().rows.find(row=>row.id===Number(id)&&!row.mergedInto);
 const current=row=>!!row.geo?.real&&row.geo.guard===snapshot(row);
 const providers=()=>catalog?.providers.filter(p=>p.configured).map(p=>p.provider)||[];
 const configured=()=>s().geocoderProviders||providers();

 /** Dispatch same-origin lab calls with the shared form token and abort support. */
 async function request(path,body,signal){
  if(api)return api(path,body,{signal});
  const response=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Lab-Token':document.body.dataset.token},body:JSON.stringify(body),signal}:{signal});
  const result=await response.json();if(!response.ok)throw Error(result.detail||result.error||'Geocoder non disponibile');return result;
 }
 /** Fetch only local readiness; mounting or rendering never calls a provider. */
 async function load(refresh=false){
  if(refresh)loading=null;
  if(!loading)loading=request('/geocoder/catalog').then(value=>{catalog=value;return value;}).catch(error=>{loading=null;throw error;});
  return loading;
 }
 /** Freeze the row and user choices so returned geometry cannot overwrite an edited address. */
 async function call(method,extra={},signal){
  await load();const external=['autocomplete','resolve'].includes(method);
  return request('/geocoder/call',{method,providers:external?configured():[],live:external&&s().geocoderEnabled===true,...extra},signal);
 }
 /** Show attributable failures rather than fabricated positions. */
 function resultText(result){
  const codes=(result.attempts||[]).map(a=>a.provider+': '+a.code).join(' · ');
  return [result.outcome,...(result.reasons||[]),codes].filter(Boolean).join(' · ');
 }
 /** Render returned alternatives without choosing geometry or changing its assessment. */
 function candidateList(result){
  const candidates=(Array.isArray(result?.candidates)?result.candidates:[]).filter(point=>point.id!==result.selected);
  if(!candidates.length)return '';
  return `<div class="geocoder-candidates"><small>${candidates.length} candidati restituiti · non selezionati, da verificare</small>${candidates.map(point=>`<div class="geocoder-candidate"><b>Non selezionato · ${esc(point.origin)}</b><small>${esc(point.line1)}${point.municipality?', '+esc(point.municipality):''}${point.country?' · '+esc(point.country):''}</small><small>Coordinate: ${esc(point.latitude)}, ${esc(point.longitude)} · precisione: ${esc(point.precision)}</small>${point.attribution?`<small>${esc(point.attribution)}</small>`:''}</div>`).join('')}</div>`;
 }
 /** Display original coordinate evidence without inventing provider precision or human acceptance. */
 function sourcePosition(row){
  const observation=row.sourcePosition,status=sourcePositionStatus(s(),row),point=observation.point;
  return `<b>${status==='missing'?'Coordinate assenti nella fonte':status==='review'||row.positionReviewRequested?'Coordinate fonte · da verificare':'Coordinate fonte disponibili'}</b>${point?`<small>${esc(point.latitude)}, ${esc(point.longitude)} · precisione non dichiarata</small>${Number.isFinite(point.latitude)&&Number.isFinite(point.longitude)?`<a href="https://www.openstreetmap.org/?mlat=${point.latitude}&amp;mlon=${point.longitude}#map=16/${point.latitude}/${point.longitude}" target="_blank" rel="noopener noreferrer">Apri coordinate sulla mappa</a>`:''}`:''}<small>${esc(observation.issue||'')}${observation.guard!==sourceCoordinateSnapshot(s(),row,observation.mapping)?' Indirizzo o coordinate cambiati dopo il recupero.':''}</small><details><summary>Provenienza coordinate</summary><small>${esc(observation.mapping?.latitude)}: ${esc(observation.raw?.latitude)} · ${esc(observation.mapping?.longitude)}: ${esc(observation.raw?.longitude)}</small><small>${esc(observation.source?.name)} · ${esc(observation.source?.external_id)}</small><small>${esc(observation.source?.url)} · ${esc(observation.source?.captured_at)}</small><small>${esc(observation.source?.reference)}</small></details><small>Dato della fonte: non equivale a posizione geografica verificata.</small>`;
 }
 /** Choose paired source columns explicitly; recovery covers all active rows, not only the current filter. */
 function coordinateColumns(){
  if(s().pendingOperation)throw Error('Conferma o annulla prima l’anteprima del foglio.');
  const mapping=s().coordinateMapping||suggestCoordinateMapping(s().headers);
  modal('Recupera coordinate dalla fonte',`<p>Tutte le ${s().rows.filter(row=>!row.mergedInto).length} schede attive, indipendentemente dal filtro. Originali, proposte e conferme precedenti restano conservati.</p>${[['latitude','Latitudine'],['longitude','Longitudine']].map(([axis,label])=>`<label>${label}<select id="source-coordinate-${axis}"><option value="">Scegli una colonna originale…</option>${s().headers.map(key=>`<option value="${esc(key)}" ${mapping[axis]===key?'selected':''}>${esc(key)}</option>`).join('')}</select></label>`).join('')}<p>Coordinate finite: latitudine da −90 a 90, longitudine da −180 a 180; numeri con punto decimale. Nessuna ricerca online.</p>`,button('Annulla','close')+button('Mostra anteprima coordinate','geo-source-preview','primary'));
 }
 function coordinatePreview(){
  coordinatePlan=sourceCoordinatePlan(s(),{latitude:document.querySelector('#source-coordinate-latitude').value,longitude:document.querySelector('#source-coordinate-longitude').value});
  coordinateOwner=s();coordinateRows=coordinatePlan.entries.map(entry=>rowById(entry.id));
  const entries=coordinatePlan.entries,count=kind=>entries.filter(entry=>entry.observation.kind===kind).length;
  modal('Anteprima coordinate fonte',`<p>${entries.length} schede · ${count('source')} coppie disponibili · ${count('missing')} assenti · ${count('review')} da verificare.</p><p>${entries.filter(entry=>entry.preservedProvider).length} proposte Geocoder già presenti restano conservate. Il recupero non conferma precisione, civico o pubblicabilità.</p><div class="table-scroll"><table><thead><tr><th>Riga</th><th>Latitudine fonte</th><th>Longitudine fonte</th><th>Esito</th></tr></thead><tbody>${entries.slice(0,12).map(entry=>`<tr><td>${entry.id}</td><td>${esc(entry.observation.raw.latitude)}</td><td>${esc(entry.observation.raw.longitude)}</td><td>${esc(entry.observation.issue||({source:'Disponibile',missing:'Assente',review:'Da verificare'}[entry.observation.kind]))}</td></tr>`).join('')}</tbody></table></div><small>Prime ${Math.min(12,entries.length)} righe; l’esito complessivo considera tutte le schede attive.</small>`,button('Annulla','close')+button('Recupera coordinate','geo-source-apply','primary'));
 }
 function reviewSource(row){
  if(!row?.sourcePosition||row.geo?.real)throw Error('Le coordinate fonte non sono la posizione attiva.');
  sourceDraft={id:row.id,owner:s(),row,guard:sourceCoordinateSnapshot(s(),row,row.sourcePosition.mapping)};
  const canKeep=sourcePositionStatus(s(),{...row,sourcePosition:{...row.sourcePosition,issue:''}})==='source';
  modal('Riesamina coordinate fonte',`<p>Riga ${row.id} · ${esc(row.values.name)}</p><p>Indirizzo di lavoro: ${esc(row.values.address)}</p>${sourcePosition(row)}<label>Nota di verifica<textarea id="source-coordinate-note" rows="3"></textarea></label><p>Mantenere le coordinate le rende disponibili per il lavoro; la conferma di precisione e posizione geografica resta distinta.</p>`,button('Annulla','close')+button('Richiedi geocodifica','geo-source-recheck:'+row.id)+button('Mantieni coordinate fonte','geo-source-keep:'+row.id,'primary',!canKeep?'disabled':''));
 }
 /** Render selected geometry and unselected observations as distinct evidence. */
 function position(row){
  if(!row.geo?.real&&row.sharedPosition)return `<b>Coordinate riutilizzate da sede condivisa</b><p>Riga fonte ${row.sharedPosition.donor} · ${esc(JSON.stringify(row.sharedPosition.point))}</p><small>${positionStatus(row,s())==='source'?'Disponibili per il lavoro; precisione geografica non confermata':'Collegamento o fonte cambiati: da verificare'}</small><p>${esc(row.sharedPosition.note)}</p>${button('Richiedi verifica della posizione','geo-shared-review:'+row.id,'small-button')}`;
  if(!row.geo?.real&&row.sourcePosition)return sourcePosition(row);
  if(!row.geo?.real)return row.geo?'<span>Proposta precedente simulata · da rigenerare</span>':'Nessuna posizione proposta';
  const geo=row.geo,point=geo.point,candidates=geo.result?.candidates||[];
  const title=row.positionReviewRequested?'Posizione contrassegnata per verifica':geocoderReliable(s(),row)?'Candidato affidabile':point?'Approssimata · da verificare':candidates.length?'Candidati ricevuti · nessuna posizione selezionata':'Nessuna posizione';
  const attempts=(geo.result?.attempts||[]).map(attempt=>attempt.provider+': '+(attempt.code==='succeeded'?'risposta ricevuta · candidati: '+candidates.filter(candidate=>candidate.origin===attempt.provider).length:attempt.code)).join(' · ');
  return `<b>${title}</b>${!current(row)?'<strong>Proposta superata: indirizzo o contesto modificati</strong>':''}<small>${esc([geo.result?.outcome,...(geo.result?.reasons||[]),attempts].filter(Boolean).join(' · ')||geo.label)}</small>${point?`<small>${esc(point.latitude)}, ${esc(point.longitude)} · ${esc(point.precision)} · ${esc(point.origin)}</small>`:''}${geo.result?.address?.diagnoses?.length?`<small>Diagnosi indirizzo: ${esc(geo.result.address.diagnoses.join(' · '))}</small>`:''}${candidateList(geo.result)}${!point?'<small>Una risposta del provider non equivale a una posizione affidabile o confermata.</small>':''}<details><summary>Provenienza e tentativi</summary><pre>${esc(JSON.stringify(geo.result,null,2))}</pre></details>${row.sourcePosition?`<details><summary>Coordinate presenti nella fonte</summary>${sourcePosition(row)}</details>`:''}`;
 }
 /** Preserve existing filters and visible-row selection while replacing the simulation controls. */
 function view(){
  const rows=visibleRows(),selectedIds=new Set(selectedRows().map(row=>row.id));
  return `<div class="intro"><h2>Geocodifica gli indirizzi</h2><p>Classe Geocoder reale. Ogni ricerca è esplicita; una proposta non verifica né pubblica una sede.</p></div><div class="operation-bar"><div><b>5.1 · Geocoder</b><span>${s().geocoderEnabled?'Provider reali abilitati':'Richieste online disattivate'} · Lazio e priorità Roma per autocomplete</span></div><div>${button('Recupera coordinate fonte','geo-source-import','quiet',busy?'disabled':'')}${button(s().geocoderEnabled?'Configura Geocoder':'Abilita Geocoder reale','geo-config','quiet')}${button('Cerca la posizione selezionata','geo-resolve','primary',busy||selectedRows().length!==1||!needsGeocoding(s(),selectedRows()[0])||!selectedRows()[0].values.address?.trim()?'disabled':'')}</div></div>${catalog&&!catalog.registry_available?'<p class="warning-text">Registro temporaneo non disponibile. Avvia il laboratorio Geocoder prima della risoluzione.</p>':''}<p>Seleziona una sola riga visibile per ogni ricerca manuale. Coordinate fonte disponibili e candidati affidabili non richiedono una nuova ricerca. Contrassegna una posizione per verificarla; le approssimate restano in coda.</p><div class="table-scroll"><table class="geocoding-table"><thead><tr><th></th><th>Scheda / indirizzo</th><th>Posizione proposta</th><th>Azioni</th></tr></thead><tbody>${rows.map(row=>`<tr class="geo-${positionStatus(row,s())}"><td><input type="checkbox" data-select="${row.id}" aria-label="Seleziona riga ${row.id}" ${selectedIds.has(row.id)?'checked':''}></td><td><b>${esc(row.values.name)}</b><small>${esc(row.values.address)||'Indirizzo assente'}</small></td><td>${position(row)}</td><td>${!row.geo?.real&&row.sourcePosition?button('Riesamina coordinate fonte','geo-source-review:'+row.id,'small-button',busy?'disabled':''):''}${row.geo?.point?button('Segnala posizione da verificare','geo-review:'+row.id,'small-button',busy?'disabled':''):''}${button('Correggi / completa indirizzo',`geo-editor:${row.id}`,'small-button',busy?'disabled':'')}${geocoderReliable(s(),row)?row.geoAccepted?'<span>Confermata esplicitamente</span>':button('Conferma posizione',`geo-accept:${row.id}`,'small-button'):''}</td></tr>`).join('')}</tbody></table></div>`;
 }
 /** Explain external disclosure once per preparation and let the user select capabilities. */
 async function configure(){
  await load(true);
  modal('Configura Geocoder reale',`<p>Abilita solo per indirizzi pubblici. Le richieste selezionate saranno inviate ai provider configurati. Chiavi e cache restano sul server. Nominatim pubblico: solo ricerca manuale, mai autocomplete o batch.</p>${catalog.providers.map(p=>`<label><input type="checkbox" data-geo-provider="${esc(p.provider)}" ${configured().includes(p.provider)?'checked':''} ${p.configured?'':'disabled'}> ${esc(p.provider)} · ${p.configured?esc(p.operations.join(', ')):'chiave mancante'}</label>`).join('')}<p>Limiti locali: 50 chiamate/sessione, 100/provider/giorno. © OpenStreetMap contributors; attribuzioni complete nelle risposte. Le quote gratuite dell’account restano da verificare.</p>`,button('Annulla','close')+button('Disattiva richieste online','geo-disable')+button('Abilita per questa preparazione','geo-enable','primary'));
 }
 /** Resolve a single intentional search, preserving failures and requiring later confirmation. */
 async function resolve(row,pointSelection=null,address=null){
  if(!needsGeocoding(s(),row))throw Error('Posizione già disponibile: contrassegnala per verifica prima di una nuova ricerca.');
  if(!row.values.address?.trim())throw Error('Completa prima un indirizzo utilizzabile per la ricerca.');
  await load();
  if(!s().geocoderEnabled)throw Error('Abilita prima il Geocoder reale.');
  if(!configured().length)throw Error('Seleziona almeno un provider configurato.');
  if(s().pendingOperation)throw Error('Conferma o annulla prima l’anteprima del foglio.');
  const guard=snapshot(row),step=s().step,own=++generation;busy=true;controller?.abort();controller=new AbortController();render();
  try{
   const response=await call('resolve',{address:address||{text:row.values.address||'',country:'IT'},coordinates:null,revision:guard,...(pointSelection?{suggestion_id:pointSelection}:{})},controller.signal);
   if(own!==generation||step!==s().step||rowById(row.id)!==row||guard!==snapshot(row)||selectedRows().length!==1||selectedRows()[0]!==row||!visibleRows().some(r=>r.id===row.id)){toast('Proposta scartata: dati o selezione visibile cambiati.');return;}
   const result=response.result,point=result.candidates?.find(p=>p.id===result.selected)||null;
   const proposal={real:true,label:resultText(result),precise:true,point,result,guard};
   proposal.precise=geocoderReliable(s(),{...row,positionReviewRequested:false,geo:proposal});
   if(row.geo)(row.geoHistory??=[]).push({event:'replaced',geo:structuredClone(row.geo),accepted:row.geoAccepted,at:new Date().toISOString()});
   row.geo=proposal;if(proposal.precise)row.positionReviewRequested=false;row.geoAccepted=false;row.ready=false;record(s(),'Geocoder reale: proposta per riga '+row.id);save();
  }finally{busy=false;render();}
 }
 /** Normalize only selected visible address cells through the real local class method. */
 async function normalize(){
  const cells=selectedCells().filter(c=>c.field==='address');
  if(!cells.length)throw Error('Seleziona le celle Indirizzo da normalizzare.');
  if(s().pendingOperation)throw Error('Conferma o annulla prima l’anteprima esistente.');
  const preparation=s(),step=s().step,references=cells.map(c=>rowById(c.id));
  const scope=cells.map(c=>({id:c.id,before:rowById(c.id)?.values.address||''}));
  const guard=JSON.stringify({scope,context:s().context,source:s().source}),own=++generation;
  const changes=[];busy=true;controller?.abort();controller=new AbortController();
  try{
   for(const cell of scope){
    const result=(await call('normalize',{address:{text:cell.before,country:'IT'},live:false},controller.signal)).result;
    if(result.status==='parsed'&&result.formatted_address&&result.formatted_address!==cell.before)changes.push({id:cell.id,field:'address',before:cell.before,after:result.formatted_address,evidence:rowById(cell.id)?.evidence.address,geocoderNormalization:result});
   }
   const now=selectedCells().filter(c=>c.field==='address').map(c=>({id:c.id,before:rowById(c.id)?.values.address||''}));
   if(own!==generation||step!==s().step||preparation!==s()||references.some((row,i)=>rowById(scope[i].id)!==row)||guard!==JSON.stringify({scope:now,context:s().context,source:s().source}))throw Error('Normalizzazione superata: selezione o dati cambiati.');
   if(changes.length<scope.length)toast('Celle senza modifica certa lasciate invariate: dati mancanti o ambigui richiedono controllo.');
   previewChanges(changes,'normalization');
  }finally{busy=false;}

 }
 /** Open a draft editor: typing suggestions never directly edits the source or proposal. */
 async function openEditor(row){
  await load();controller?.abort();clearTimeout(timer);generation++;suggestions=[];selection=null;
  editor={id:row.id,guard:snapshot(row)};
  modal('Completa l’indirizzo',`<p>Lazio come limite, Roma come preferenza. Puoi salvare anche senza suggerimenti; nessun civico viene inventato.</p><label>Indirizzo<input id="geo-query" value="${esc(row.values.address||'')}"></label><label><input type="checkbox" id="geo-typing" ${s().geocoderEnabled?'':'disabled'}> Cerca suggerimenti online mentre digito</label><p id="geo-typing-status" role="status">${s().geocoderEnabled?'Attiva la ricerca e digita almeno tre caratteri.':'Abilita il Geocoder nella configurazione per usare i suggerimenti.'}</p><div id="geo-suggestions"></div>`,button('Annulla','close')+button('Salva indirizzo',`geo-save:${row.id}`,'primary'));
 }
 /** Require the same draft, row and context before applying an address edit. */
 function saveEditor(){
  const row=rowById(editor?.id),input=document.querySelector('#geo-query');
  if(!row||!input||snapshot(row)!==editor.guard)throw Error('Indirizzo superato: riapri l’editor.');
  controller?.abort();clearTimeout(timer);generation++;
  const chosen=selection&&input.value===selection.address.formatted_address?selection:null;
  editField(s(),row.id,'address',input.value);row.geo=null;row.geoAccepted=false;row.ready=false;
  if(chosen)row.geocoderSelection={id:chosen.id,address:Object.fromEntries(['street','civic','city','province','zip','country'].map(key=>[key,chosen.address[key]]).filter(([,value])=>value)),guard:snapshot(row)};
  else delete row.geocoderSelection;
  save();document.querySelector('#dialog').close();render();
 }
 /** Debounce partial text, discard stale results and expose actual provider errors inline. */
 async function typeahead(){
  controller?.abort();clearTimeout(timer);const own=++generation;selection=null;suggestions=[];
  const input=document.querySelector('#geo-query'),status=document.querySelector('#geo-typing-status'),box=document.querySelector('#geo-suggestions');
  if(!input||!status||!box)return;box.replaceChildren();
  if(!document.querySelector('#geo-typing')?.checked){status.textContent='Suggerimenti online disattivati.';return;}
  const text=input.value;
  if(text.replace(/\W/g,'').length<3){status.textContent='Digita almeno tre caratteri.';return;}
  status.textContent='Ricerca dopo una pausa di 400 ms…';
  timer=setTimeout(async()=>{
   controller=new AbortController();status.textContent='Ricerca dei suggerimenti…';
   try{
    const response=await call('autocomplete',{query:{text,country:'IT',language:'it',region:'Lazio',prefer_city:'Roma'},revision:String(own)},controller.signal);
    const row=rowById(editor?.id);
    if(own!==generation||!row||snapshot(row)!==editor.guard||!input.isConnected||input.value!==text)return;
    suggestions=response.result.suggestions||[];
    status.textContent=suggestions.length?'Scegli un suggerimento. Civico e precisione restano quelli restituiti.':resultText(response.result);
    box.innerHTML=suggestions.map((value,index)=>button(esc(value.address.formatted_address+' · '+value.point.precision+' · '+value.point.origin),`geo-pick:${index}`,'small-button')).join('');
   }catch(error){if(error.name!=='AbortError'&&own===generation&&status.isConnected)status.textContent=error.message;}
  },400);
 }
 /** Route only this controller's actions; integration keeps other workflow handlers unchanged. */
 async function handle(action){
  const [verb,id]=action.split(':');
  if(!verb.startsWith('geo-'))return false;
  if(busy&&!['geo-cancel'].includes(verb))throw Error('Attendi la ricerca Geocoder in corso.');
  if(verb==='geo-source-import')coordinateColumns();
  else if(verb==='geo-source-preview')coordinatePreview();
  else if(verb==='geo-source-apply'){
   if(!coordinatePlan||coordinateOwner!==s()||coordinatePlan.entries.some((entry,index)=>rowById(entry.id)!==coordinateRows[index]))throw Error('Riapri l’anteprima coordinate: preparazione cambiata.');
   const count=applySourceCoordinatePlan(s(),coordinatePlan);coordinatePlan=null;s().geoFilter='needs';save();document.querySelector('#dialog').close();render();toast(`${count} osservazioni fonte recuperate; nessuna ricerca online.`);
  }
  else if(verb==='geo-shared-review'){const row=rowById(id);if(!row?.sharedPosition)throw Error('Nessuna posizione condivisa');row.positionReviewRequested={at:new Date().toISOString(),reason:'Verifica esplicita della posizione condivisa'};row.geoAccepted=false;row.ready=false;save();render();}
  else if(verb==='geo-source-review')reviewSource(rowById(id));
  else if(verb==='geo-source-recheck'||verb==='geo-source-keep'){
   const row=rowById(id),observation=row?.sourcePosition,note=document.querySelector('#source-coordinate-note');
   if(!note||sourceDraft?.id!==row?.id||sourceDraft.owner!==s()||sourceDraft.row!==row||row.geo?.real||!observation||sourceDraft.guard!==sourceCoordinateSnapshot(s(),row,observation.mapping))throw Error('Coordinate superate: recupera o riapri l’anteprima prima della decisione.');
   const keep=verb==='geo-source-keep';if(keep&&sourcePositionStatus(s(),{...row,sourcePosition:{...observation,issue:''}})!=='source')throw Error('Coordinate assenti o non valide: serve una posizione utilizzabile.');
   if(observation.review)(observation.reviewHistory??=[]).push(structuredClone(observation.review));
   observation.review={outcome:keep?'use_source':'needs_geocoding',note:note.value.trim(),guard:sourceDraft.guard,at:new Date().toISOString()};row.positionReviewRequested=!keep;
   if(!keep){row.geoAccepted=false;row.ready=false;}record(s(),`${keep?'Mantenute coordinate fonte':'Richiesta verifica posizione'} per riga ${row.id}`);save();document.querySelector('#dialog').close();render();
  }
  else if(verb==='geo-review'){const row=rowById(id);if(!row?.geo?.point)throw Error('Nessuna posizione da riesaminare.');(row.geoHistory??=[]).push({event:'review_requested',geo:structuredClone(row.geo),accepted:row.geoAccepted,at:new Date().toISOString()});row.positionReviewRequested=true;row.geoAccepted=false;row.ready=false;record(s(),'Posizione contrassegnata per verifica: riga '+row.id);save();render();}
  else   if(verb==='geo-config')await configure();
  else if(verb==='geo-enable'){s().geocoderProviders=[...document.querySelectorAll('[data-geo-provider]:checked')].map(el=>el.dataset.geoProvider);s().geocoderEnabled=true;save();document.querySelector('#dialog').close();render();}
  else if(verb==='geo-disable'){s().geocoderEnabled=false;generation++;controller?.abort();save();document.querySelector('#dialog').close();render();}
  else if(verb==='geo-resolve'){const rows=selectedRows();if(rows.length!==1)throw Error('Seleziona una sola riga visibile per la ricerca manuale.');const row=rows[0],chosen=row.geocoderSelection;await resolve(row,chosen?.guard===snapshot(row)?chosen.id:null,chosen?.guard===snapshot(row)?chosen.address:null);}
  else if(verb==='geo-editor')await openEditor(rowById(id));
  else if(verb==='geo-save')saveEditor();
  else if(verb==='geo-pick'){selection=suggestions[Number(id)];if(!selection)throw Error('Suggerimento superato.');document.querySelector('#geo-query').value=selection.address.formatted_address;document.querySelector('#geo-suggestions').replaceChildren();document.querySelector('#geo-typing-status').textContent='Selezionato: '+selection.address.formatted_address;}
  else if(verb==='geo-normalize')await normalize();
  else if(verb==='geo-accept'){const row=rowById(id);if(!row||!geocoderReliable(s(),row))throw Error('Posizione assente, approssimata o superata.');row.geoAccepted=true;row.ready=false;record(s(),'Conferma esplicita della posizione per riga '+id);save();render();}
  else if(verb==='geo-cancel'){generation++;controller?.abort();clearTimeout(timer);}
  else return false;
  return true;
 }
 /** Bind only isolated editor inputs; page rendering itself never schedules provider work. */
 document.addEventListener('input',event=>{if(event.target.id==='geo-query')typeahead();});
 document.addEventListener('change',event=>{if(event.target.id==='geo-typing')typeahead();});
 document.addEventListener('close',event=>{if(event.target.id==='dialog'){generation++;controller?.abort();clearTimeout(timer);editor=null;}},true);
 return {view,handle,load,isCurrent:current,normalize,openEditor};
}
