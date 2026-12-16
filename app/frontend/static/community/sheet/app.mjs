// EGI local transfer v1
import {createTaxonomyWorkspace} from './taxonomy-ui.mjs';
import {contractWorksheet} from './contract-worksheet.mjs';
import {clearWorksheetFilters} from './worksheet-scope.mjs';
import {rememberExtractionWork} from './extraction-work.mjs';
import {createContractWorksheet} from './contract-worksheet-ui.mjs';
import {createWorksheetHistory} from './worksheet-history.mjs';
import {createFieldComposition} from './field-composition.mjs';
import {createWorksheetChecklist} from './worksheet-checklist.mjs';
import {createCommonExtraction} from './common-extraction.mjs';
import {createSchoolPreparation} from './school-preparation.mjs';
import {createContractChecklist} from './contract-checklist.mjs';
import {createSourceRecovery} from './source-recovery.mjs';
import {createRelationships} from './relationships.mjs';
/** Guided prototype shell with local preparation and explicit provider controls. */
import {createPreparationStorage,storageError} from './storage.mjs';
import {renderTaxonomy,renderCellValue} from './cell-values.mjs';
import {createLiveGeocoder} from './live-geocoder.mjs';
import {createLiveAI} from './live-ai.mjs';
import {createSheet} from './sheet.mjs';
import {createPreparationReview} from './preparation-review.mjs';
import {preparationComplete,preparationProblems} from './preparation.mjs';
import {MAX_PREPARATION_ROWS,MAX_CSV_BYTES,sourceHeaders,sourceValue,restartPreparation,fields,steps,stepOrder,demoCSV,initialState,restoreState,loadCSV,applyMapping,extractionChanges,normalizationChanges,applyChanges,enrich,acceptEnrichment,scanDuplicates,resolvePair,issues,status,markReady,editField,counts,record,datasetProblems,positionStatus,needsGeocoding,acceptReliablePositions,eligibleForReview,markReadyMany} from './model.mjs';
/** Wizard-owned setup and later geocoding are outside this worksheet navigation. */
const worksheetSteps=stepOrder.filter(index=>![0,2,5].includes(index));
const qaParams=new URLSearchParams(location.search),qaName=(qaParams.get('qa')||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,64);
const qaSuffix=qaParams.has('qa')?'-qa'+(qaName?'-'+qaName:''):'';
const KEY='egi-community-ai-connected-v1'+qaSuffix;
const ORGS_KEY='egi-community-ai-connected-organizations-v1'+qaSuffix;
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let s=initialState(),selected=new Set(),filter='all',query='',reviewID=1,readyPreview=[];
let searchTextCache=new WeakMap(),checklistPanel=null,searchTimer=null;
const highlightedRoots=new WeakMap();
const storage=createPreparationStorage();
let storageReady=false,saveStatus='idle',saveMessage='Nessuna modifica da salvare',saveRevision=0,unsaved=false;
$('#app').textContent='Caricamento della preparazione…';
/** Validate both documents before exposing the restored state to editing. */
function restoreDocuments(stored){
  let restored=s;
  if(stored.preparation!==null){
    if(![1,2].includes(stored.preparation?.version)||!Array.isArray(stored.preparation.rows))throw new SyntaxError('Invalid preparation');
    restored=restoreState(stored.preparation);if(restored.step===1)restored.step=0;
  }
  if(stored.organizations!==null){
    if(!Array.isArray(stored.organizations))throw new SyntaxError('Invalid organizations');
    if(stored.organizations.length)restored.organizations=stored.organizations;
  }
  s=restored;
}
try{
  const stored=await storage.load(KEY,ORGS_KEY);
  if(!stored.preparation && qaParams.has('copia')){
    const response=await fetch('/community/fogli/'+encodeURIComponent(qaParams.get('copia')));
    if(!response.ok)throw Error('Copia non disponibile');
    const recovered=await response.json();
    if(recovered.key!==KEY)throw Error('Identificativo non valido');
    restoreDocuments(recovered);
    await storage.save(KEY,ORGS_KEY,s);
  }else restoreDocuments(stored);
  if(stored.preparation!==null){saveStatus='saved';saveMessage='● Salvato in questo browser';}
  storageReady=true;
}catch(error){
  // Never replace unreadable existing documents with a fresh, empty preparation.
  saveStatus='error';saveMessage=storageError(error)+' Ricarica prima di modificare.';
  try{
    const preparation=error?.name==='PreparationDeletedError'?null:JSON.parse(localStorage.getItem(KEY));
    if(preparation!==null){
      restoreDocuments({preparation,organizations:JSON.parse(localStorage.getItem(ORGS_KEY))});
      saveMessage+=' Copia precedente da localStorage, disponibile per esportazione.';
    }
  }catch{/* Keep every unreadable original in place for recovery. */}
}
const worksheetHistory=createWorksheetHistory(()=>s);
const labels={ready:'Pronte',conflict:'In conflitto',incomplete:'Incomplete',todo:'Da lavorare',merged:'Unite'};
const button=(text,action,cls='',extra='')=>`<button type="button" class="${cls}" data-action="${action}" ${extra}>${text}</button>`;
const pill=(text,cls='')=>`<span class="pill ${cls}">${esc(text)}</span>`;
const rowName=r=>r.values.name||r.raw[0]||`Riga ${r.id}`;
const targets=()=>selected.size?[...selected]:s.rows.filter(r=>!r.mergedInto).map(r=>r.id);
const targetText=()=>selected.size?`${selected.size} righe selezionate`:`tutte le ${s.rows.filter(r=>!r.mergedInto).length} righe`;
/** Cache searchable text only until the next data-changing full render. */
const activeRows=()=>{const needle=query.toLowerCase(),headers=needle?sourceHeaders(s):[];return s.rows.filter(r=>{
 if(([3,5,6,8].includes(s.step)&&s.checklistDrill&&!s.checklistDrill.ids.includes(r.id))||(filter!=='all'&&status(s,r)!==filter))return false;
 if(!needle)return true;let text=searchTextCache.get(r);if(text===undefined){text=[...headers.map(key=>sourceValue(s,r,{kind:'raw',key})),...Object.values(r.values),...Object.values(s.contractWorksheet?.rows.find(row=>row.id===r.id)?.values||{})].join(' ').toLowerCase();searchTextCache.set(r,text);}return text.includes(needle);
});};

/** Expose committed, pending and failed persistence independently of sheet rendering. */
function updateHistoryButtons(){for(const direction of ['undo','redo']){const control=document.querySelector('[data-action="worksheet-'+direction+'"]');if(control)control.disabled=!storageReady||!!s.pendingOperation||!!document.querySelector('#dialog')?.open||(direction==='undo'?!worksheetHistory.canUndo():!worksheetHistory.canRedo());}}
function updateSaveStatus(){
  for(const node of document.querySelectorAll('[data-save-state]')){
    node.dataset.saveState=saveStatus;node.textContent=saveMessage;
    node.title=saveMessage;
  }
}
/** Persist an invocation-time snapshot, showing success only for the latest completed commit. */
function save(){
  if(!storageReady){toast(saveMessage);return Promise.resolve(false);}
  rememberExtractionWork(s);worksheetHistory.observe();updateHistoryButtons();
  const revision=++saveRevision;unsaved=true;saveStatus='saving';saveMessage='Salvataggio in corso…';updateSaveStatus();
  return storage.save(KEY,ORGS_KEY,s).then(()=>{
    if(revision===saveRevision){unsaved=false;saveStatus='saved';saveMessage='● Salvato in questo browser';updateSaveStatus();}
    return true;
  }).catch(error=>{
    if(revision===saveRevision){saveStatus='error';saveMessage=storageError(error);updateSaveStatus();toast(saveMessage);}
    return false;
  });
}
window.addEventListener('beforeunload',event=>{if(unsaved){event.preventDefault();event.returnValue='';}});
/** Announce a completed local interaction. */
function toast(text){$('#toast').textContent=text;$('#toast').classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').classList.remove('show'),4500);}
/** Render the fixed header and navigable numbered steps. */
function header(){return `<header class="topbar"><a class="brand" href="/community/inserimento?tipo=gruppo"><span class="brandmark">e</span> EGI <span class="brandsection">/ Community</span></a><div class="top-actions">${button('Anteprima invio','community-preview','primary')}<a class="back-to-platform" href="/community/inserimento?tipo=gruppo">← Tutti i fogli</a><span class="save-state" role="status" data-save-state="${saveStatus}" title="${esc(saveMessage)}">${esc(saveMessage)}</span><span class="prototype-label" title="${esc(s.title)}">${esc(s.filename||'Foglio')}</span></div></header><div class="preparation-heading" ${s.rows.length||s.step>=2?'hidden':''}><div><div class="eyebrow">PREPARAZIONE</div><h1>${esc(s.created?s.title:'Nuova preparazione')}</h1></div></div><nav class="stepper" aria-label="Passi della preparazione">${worksheetSteps.map((i,idx)=>{const label=i===8?"Revisione":steps[i][1],n=idx+1;return `<button data-action="goto:${i}" ${i===s.step||i===3&&s.step===4?'aria-current="step"':''} class="step ${i===s.step||i===3&&s.step===4?'current':''} ${done(i)?'done':''}"><span class="step-number">${n}</span><span>${label}</span></button>`;}).join('')}</nav>`;}
/** Show progress as performed work, never infer human acceptance from visiting a step. */
function done(i){if(i===6)return !!Object.keys(s.taxonomyWork?.assignments||{}).length;if(i===10)return s.mapped;if(i===3)return !!s.expandedColumns?.length;return [s.created,!!s.source.name,!!s.rows.length,s.mapped,s.normalized,s.rows.some(r=>r.geo),s.rows.some(r=>r.category),s.scanned,s.rows.some(r=>status(s,r)==='ready'),false][i];}
/** Render preparation-level facets and a compact operation history. */
function sidebar(){const c=counts(s);return `<aside class="sidebar"><div class="aside-heading">NELLA PREPARAZIONE <span>${s.rows.length}</span></div><button class="facet ${filter==='all'?'active':''}" data-action="filter:all"><span>Tutte le righe</span><b>${s.rows.length}</b></button>${Object.keys(c).map(k=>`<button class="facet ${filter===k?'active':''}" data-action="filter:${k}"><span><i class="dot ${k}"></i>${labels[k]}</span><b>${c[k]}</b></button>`).join('')}<div class="aside-divider"></div><div class="aside-heading">FONTE</div><p class="aside-source">${esc(s.source.name||'Non ancora descritta')}</p><small>${esc(s.filename||'Nessun file caricato')}</small><div class="aside-divider"></div><div class="aside-heading">ULTIME OPERAZIONI</div><ol class="history">${s.log.slice(-4).reverse().map(l=>`<li><span>${esc(l.text)}</span><time>${l.time}</time></li>`).join('')||'<li>Le operazioni compariranno qui.</li>'}</ol>${button('Vedi cronologia','history','text-button')}</aside>`;}
/** Give every step a clear goal and one continuing action. */
function intro(title,description,tag=''){return `<div class="section-intro"><div><div class="eyebrow">PASSO ${steps[s.step][0]} ${tag?'· '+tag:''}</div><h2>${title}</h2>${description?`<p>${description}</p>`:''}</div></div>`;}
/** Always permit navigation back; prerequisites are explained on the destination. */
function footer(){const position=worksheetSteps.indexOf(s.step),nextIndex=worksheetSteps[position+1],prevIndex=worksheetSteps[position-1],next=steps[nextIndex];return `<footer class="step-footer"><span>${prevIndex!==undefined?button('← '+steps[prevIndex][1],`goto:${prevIndex}`,'quiet'):''}</span>${next?button('Continua · '+next[1]+' →',`goto:${nextIndex}`,'primary',!s.created?'disabled':''):button('Esporta resoconto','export','primary')}</footer>`;}
/** Start with creation; context remains optional and accessible at every step. */
function start(){const separate=s.context&&s.source.description&&s.context!==s.source.description;return `${intro('Preparazione e fonte','')}<section class="panel preparation-form"><div class="form-grid"><label>Nome della preparazione<input id="prep-title" value="${esc(s.title)}" maxlength="160"></label><label>Nome della fonte<input data-source="name" value="${esc(s.source.name)}" placeholder="Es. Helpinet"></label></div><label>Descrizione e contesto<textarea data-source="description" rows="4" placeholder="Origine dei dati, territorio e informazioni utili per interpretarli…">${esc(s.source.description||s.context)}</textarea></label><label>Indirizzo della fonte <span class="optional">facoltativo</span><input data-source="url" value="${esc(s.source.url)}" placeholder="https://…"></label>${separate?`<details><summary>Contesto IA distinto già salvato</summary><label>Contesto<textarea id="prep-context" rows="3">${esc(s.context)}</textarea></label></details>`:''}${button(s.created?'Salva e carica dati →':'Crea e carica dati →','create','primary')}</section>`;}
/** Keep old source-step bookmarks usable with the combined form. */
function source(){return start();}

/** Upload a synthetic CSV or use the included fixture; the sheet appears immediately. */
function upload(){if(s.rows.length)return `<section class="worksheet-upload"><div class="upload-sheet-tools"><b>${esc(s.filename)}</b>${button('Lavora sulle colonne →','goto:3','primary')}<label class="file-button">Sostituisci CSV<input type="file" id="csv-file" accept=".csv,text/csv" hidden></label></div>${rawTable()}</section>`;return `${intro('Carica i dati','Inserisci un CSV: vedrai subito le chiavi originali e i valori, prima di trasformarli.')}<section class="upload-area"><span class="file-symbol">▤</span><div><h3>${s.filename?esc(s.filename):'Il tuo foglio di partenza'}</h3><p>${s.filename?`${s.rows.length} righe · ${s.headers.length} colonne · originale conservato`:`CSV con intestazioni · fino a ${MAX_PREPARATION_ROWS} righe per questa prova`}</p></div><label class="file-button">${s.filename?'Sostituisci CSV':'Scegli un CSV'}<input type="file" id="csv-file" accept=".csv,text/csv" hidden></label>${button('Usa gli 8 dati sintetici','demo','primary')}</section><div class="inline-note">Il caricamento conserva i dati nel browser. Abilitando IA reale, i campioni e le richieste confermate vengono inviati a OpenAI. ${button('Carica due campioni reali Scuolemigranti','live-load-real')}${button('Scarica CSV di esempio','download-csv','text-button')}</div>${s.rows.length?`<div class="load-next-hint">${button('Apri le colonne e inizia a lavorare →','goto:3','primary')}<span>Il caricamento conserva i dati originali. Espandi e normalizza le colonne; associa i campi nel passo 4.5.</span></div>`+rawTable():`<div class="empty-sheet"><span>▦</span><h3>Il foglio apparirà qui</h3><p>Le trasformazioni sono nei prossimi passi; il mapping viene dopo.</p></div>`}`;}
/** Preserve the exact original column headers instead of displaying database indexes. */
function rawTable(){return `<div class="sheet-caption"><b>Dati originali</b><span>${s.rows.length} righe · nessuna trasformazione</span></div><div class="table-scroll"><table><thead><tr><th class="row-number">Riga</th>${s.headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.rows.map(r=>`<tr><td class="row-number">${r.id}</td>${r.raw.map(v=>`<td class="raw-cell"><div>${esc(v)||'<span class="empty-value">vuoto</span>'}</div></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;}
/** Show selection scope and filtering separately from transformation actions. */
function tableTools(visibleCount=activeRows().length){return `<div class="table-tools"><label class="search"><span>⌕</span><input id="search" type="search" placeholder="Cerca nei valori…" ${s.pendingOperation?'disabled':''} value="${esc(query)}" aria-label="Cerca nei valori"></label><span>${visibleCount} righe visibili</span><div class="selection-label">${[3,4].includes(s.step)?'Selezione precisa nel foglio':s.step===8?'Selezione per la dichiarazione di prontezza':s.step===5?'Ambito limitato alle righe visibili':selected.size?`${selected.size} selezionate · ${button('Deseleziona','clear-selection','text-button')}`:'Nessuna selezione · operazioni su tutte le righe'}</div></div>`;}
/** Consolidation keeps extraction and organization previews directly in the worksheet. */
function consolidate(){return `<section class="worksheet">${contractSheet.mode()?contractSheet.banner():''}${tableTools()}${sheet.view(true)}</section>`;}
/** Cleanup shows changed cells and a separate report of the accepted operation. */
function mappingStep(){return `<section class="worksheet">${tableTools()}${sheet.view()}</section>`;}
/** Normalize source columns before mapping them to EGI fields. */
function normalize(){return `<section class="worksheet">${tableTools()}${sheet.view(true)}</section>`;}
/** Filter the geocoding view without expanding its scope beyond visible rows. */
function geocodingRows(){const mode=s.geoFilter||'needs';return activeRows().filter(r=>!r.mergedInto&&(mode==='needs'?needsGeocoding(s,r):mode==='all'||positionStatus(r,s)===mode)&&(!s.geoProblemFilter||datasetProblems(s).some(p=>p.id===r.id&&p.code===s.geoProblemFilter)));}
/** Share normalization diagnostics and keep approximate locations visibly distinct. */
function geocoding(){const all=activeRows().filter(r=>!r.mergedInto),rows=geocodingRows(),reliable=rows.filter(r=>positionStatus(r,s)==='reliable'&&!r.geoAccepted),mode=s.geoFilter||'needs';return `${sheet.diagnostics('geo-problem',s.geoProblemFilter)}<div class="geocoding-filters"><label>Posizioni da visualizzare<select id="geo-filter"><option value="needs" ${mode==='needs'?'selected':''}>Da geocodificare o verificare (${all.filter(r=>needsGeocoding(s,r)).length})</option><option value="all" ${mode==='all'?'selected':''}>Tutte (${all.length})</option>${[['source','Coordinate fonte disponibili'],['review','Da verificare'],['reliable','Affidabili'],['approximate','Approssimate'],['missing','Senza posizione']].map(([key,label])=>`<option value="${key}" ${mode===key?'selected':''}>${label} (${all.filter(r=>positionStatus(r,s)===key).length})</option>`).join('')}</select></label>${button('Rimuovi filtri geocodifica','geo-reset','text-button')}${button('Conferma affidabili visibili ('+reliable.length+')','geo-confirm-reliable','primary',!reliable.length?'disabled':'')}</div><div class="source-coordinate-summary">${all.filter(r=>positionStatus(r,s)==='source').length} coordinate fonte disponibili · ${all.filter(r=>needsGeocoding(s,r)).length} posizioni da geocodificare o verificare · ${all.filter(r=>needsGeocoding(s,r)&&!r.values.address?.trim()).length} indirizzi da completare prima della ricerca. Le coordinate fonte non sono conferme di precisione geografica.</div>${tableTools(rows.length)}${geocoder.view()}`;}



/** Filter sufficiently complete rows using the same criteria as explicit readiness. */
function reviewRows(){return activeRows().filter(r=>!r.mergedInto&&(!s.reviewFilter||s.reviewFilter==='all'||s.reviewFilter==='eligible'&&eligibleForReview(s,r)||s.reviewFilter==='blocked'&&status(s,r)!=='ready'&&!eligibleForReview(s,r)||s.reviewFilter==='ready'&&status(s,r)==='ready'));}
/** Limit a bulk handoff to explicitly selected, visible, currently eligible rows. */
function reviewSelection(){const picked=new Set(s.reviewSelection||[]);return reviewRows().filter(r=>picked.has(r.id)&&eligibleForReview(s,r));}
/** Keep a row table for bulk selection and the existing per-card browser together. */
function reviewRoster(){const rows=reviewRows(),all=activeRows().filter(r=>!r.mergedInto),eligible=rows.filter(r=>eligibleForReview(s,r)),picked=new Set(s.reviewSelection||[]),chosen=reviewSelection();return `<section class="review-roster"><div class="review-bulk-toolbar"><label>Filtra le schede<select id="review-filter">${[['all','Tutte'],['eligible','Sufficientemente complete'],['blocked','Con punti aperti'],['ready','Già pronte']].map(([key,label])=>`<option value="${key}" ${s.reviewFilter===key?'selected':''}>${label} (${all.filter(r=>key==='all'||key==='eligible'&&eligibleForReview(s,r)||key==='blocked'&&status(s,r)!=='ready'&&!eligibleForReview(s,r)||key==='ready'&&status(s,r)==='ready').length})</option>`).join('')}</select></label>${button('Seleziona complete visibili ('+eligible.length+')','review-select-eligible','',!eligible.length?'disabled':'')}${button('Dichiara pronte le selezionate ('+chosen.length+')','review-ready-preview','primary',!chosen.length?'disabled':'')}${button('Deseleziona tutte','review-clear','quiet')}</div><p class="review-criteria">Sufficientemente completa: nome e indirizzo presenti, posizione affidabile e categoria confermate, doppioni verificati, nessun conflitto né flag «incompleta». La prontezza richiede sempre la tua conferma.</p><div class="table-scroll"><table class="review-rows"><thead><tr><th>Selezione</th><th>Scheda</th><th>Esito dei controlli</th><th></th></tr></thead><tbody>${rows.map(r=>{const eligible=eligibleForReview(s,r);return `<tr class="${eligible?'review-eligible':''}"><td><input type="checkbox" data-review-select="${r.id}" aria-label="Seleziona per prontezza riga ${r.id}" ${picked.has(r.id)&&eligible?'checked':''} ${!eligible?'disabled':''}></td><td><b>${esc(rowName(r))}</b><small>${esc(r.values.address)||'Indirizzo assente'}</small></td><td>${status(s,r)==='ready'?pill('Già pronta','ready'):eligible?pill('Sufficientemente completa','ready'):`<span class="warning-text">${esc([...issues(s,r),...(r.incomplete?['Flag incompleta']:[])].join(' · '))}</span>`}</td><td>${button('Sfoglia',`review-card:${r.id}`,'text-button')}</td></tr>`;}).join('')||'<tr><td colspan="4" class="empty">Nessuna scheda in questo filtro.</td></tr>'}</tbody></table></div><small>${chosen.length} selezionate, visibili e confermabili · le selezioni nascoste non vengono inviate</small></section>`;}

/** Keep geocoding and taxonomy as separate enrichment steps with independent inputs. */
function enrichment(kind){if(kind==='geocoding')return geocoding();const geo=false;return `${intro(geo?'Geocodifica gli indirizzi':'Classifica le offerte',geo?'Usa l’indirizzo consolidato per proporre una posizione.':'Considera tutti i campi della scheda, la fonte e il contesto; esamina gli elementi usati dalla proposta.','IA REALE · PROPOSTA DA CONFERMARE')}<div class="operation-bar"><div><b>${geo?'5.1 · Geocodifica':'5.2 · Tassonomia'}</b><span>Seleziona una sola scheda visibile · catalogo di prova v0.3</span></div><div class="row">${button('Contesto IA','context','quiet')}${button('Proponi tassonomia per la scheda selezionata','live-classify','primary')}</div></div>${live.panel()}${tableTools()}<div class="table-scroll"><table><thead><tr><th></th><th>Scheda / dati considerati</th><th>${geo?'Posizione proposta':'Tassonomia proposta'}</th></tr></thead><tbody>${activeRows().filter(r=>!r.mergedInto).map(r=>`<tr><td><input type="checkbox" data-select="${r.id}" aria-label="Seleziona riga ${r.id}" ${selected.has(r.id)?'checked':''}></td><td><b>${esc(rowName(r))}</b>${geo?`<small>${esc(r.values.address)||'Indirizzo mancante'}</small>`:`<details class="taxonomy-input"><summary>Tutti i campi e il contesto</summary>${Object.entries(fields).map(([k,l])=>`<div><b>${l}:</b> ${esc(r.category&&r.taxonomyContext?r.taxonomyContext.fields[k]:r.values[k])||'<em>non disponibile</em>'}</div>`).join('')}<div><b>Fonte:</b> ${esc(r.category&&r.taxonomyContext?r.taxonomyContext.source.name:s.source.name)} · ${esc(r.category&&r.taxonomyContext?r.taxonomyContext.source.description:s.source.description)}</div><div><b>Contesto:</b> ${esc(r.category&&r.taxonomyContext?r.taxonomyContext.context:s.context)||'non fornito'}</div><small>${r.category&&r.taxonomyContext?'La proposta conserva una copia degli input usati.':'Questi sono gli input che verranno passati alla classificazione.'}</small></details>`}</td><td>${geo?(r.geo?`<span class="${r.geo.precise?'':'warning-text'}">${esc(r.geo.label)}</span><small>Fixture locale · nessuna coordinata reale</small>${r.geoAccepted?pill('Confermata','ready'):button('Conferma posizione',`accept:${r.id}:geo`,'small-button',!r.geo.precise?'disabled':'')}`:'<span class="empty-value">Nessuna proposta</span>'):(r.category?`${renderTaxonomy(r,esc)}<small>${r.taxonomyReceipt?'Luna · proposta interpretativa':'Proposta precedente'} · conferma umana</small>${r.categoryAccepted?pill('Confermata','ready'):button('Conferma categoria',`accept:${r.id}:category`,'small-button')}`:'<span class="empty-value">Nessuna proposta</span>')}</td></tr>`).join('')}</tbody></table></div>`;}
/** Keep preparation completion and the pre-existing geographic/taxonomy review independent. */
function reviewModes(){return `<div class="row review-modes">${button('Preparazione','review-mode:preparation',s.reviewMode!=='publication'?'primary':'quiet')}${button('Posizione e categoria','review-mode:publication',s.reviewMode==='publication'?'primary':'quiet')}</div>`;}
/** Browse one card at a time, retaining original source and all independent blockers. */
function review(){if(s.reviewMode!=='publication')return reviewModes()+preparation.view();const rows=reviewRows();let r=rows.find(r=>r.id===reviewID)||rows[0];if(r)reviewID=r.id;const index=rows.indexOf(r);return `${reviewModes()}${intro('Sfoglia le schede e decidi','Filtra le schede sufficientemente complete, selezionale e dichiarale pronte insieme. Puoi anche sfogliarle e decidere una per volta.')}${tableTools(rows.length)}${reviewRoster()}<div class="review-toolbar"><div class="row">${button('←','review-prev','square',index<=0?'disabled aria-label="Scheda precedente"':'aria-label="Scheda precedente"')}<b>${r?index+1:0} / ${rows.length}</b>${button('→','review-next','square',index>=rows.length-1?'disabled aria-label="Scheda successiva"':'aria-label="Scheda successiva"')}</div><span>Filtro: ${filter==='all'?'tutte le righe':labels[filter]}</span>${button('Cambia filtro: tutte','filter:all','quiet')}</div>${r?`<div class="review-grid"><article class="service-card"><div class="card-top"><span class="eyebrow">RIGA ${r.id} · ${esc(s.source.name||'Fonte non descritta')}</span>${pill(labels[status(s,r)],status(s,r))}</div><span class="category-label">${esc(r.category||'Categoria da definire')}</span><h3>${esc(rowName(r))}</h3><p class="org">${esc(r.values.organization)}</p><div class="service-description">${esc(r.values.description)||'Descrizione non disponibile'}</div>${Object.entries(fields).filter(([k])=>!['name','organization','description'].includes(k)).map(([k,l])=>`<div class="card-field"><span>${l}</span><div>${renderCellValue(k,r.values[k],esc)||'<em>Non disponibile</em>'}</div>${button('Modifica',`edit:${r.id}:${k}`,'text-button')}</div>`).join('')}<div class="card-bottom">${button('Modifica nome e descrizione',`edit:${r.id}:name`,'quiet')}${button('Leggi dati originali',`original:${r.id}`,'quiet')}</div></article><aside class="review-decisions panel"><div class="eyebrow">PRIMA DELLA CONFERMA</div><h3>${issues(s,r).length?'Punti ancora aperti':'La scheda è verificabile'}</h3><ul class="checklist">${issues(s,r).map(text=>`<li><span class="warning-text">○</span>${esc(text)}</li>`).join('')||'<li><span class="positive-text">✓</span>Dati richiesti e conferme presenti</li>'}</ul><p class="hint">Per la prova: nome, indirizzo, posizione e categoria confermati, confronto doppioni eseguito. Questi criteri sono da validare insieme.</p>${r.ready?`<div class="note">${status(s,r)==='ready'?'Hai dichiarato pronta questa scheda.':'Dichiarazione precedente da riesaminare: ci sono controlli aperti.'}</div>${button('Riapri la scheda',`reopen:${r.id}`)}`:button('Dichiara pronta',`ready:${r.id}`,'primary full',issues(s,r).length?'disabled':'')}${button(r.incomplete?'Rimuovi flag incompleta':'Segna come incompleta',`incomplete:${r.id}`,'full')}<p class="hint">Le altre righe mantengono il loro stato. Puoi continuare a sfogliarle.</p>${button('Passa alla prossima →','review-next','text-button',index>=rows.length-1?'disabled':'')}</aside></div>`:'<div class="empty-sheet"><h3>Nessuna scheda in questo filtro</h3><p>Scegli un altro stato nella colonna a sinistra.</p></div>'}`;}
/** Summarize a preparation with mixed outcomes without pretending it was published. */
function summary(){const c=counts(s);return `${intro('Il resoconto della preparazione','Un riepilogo dei risultati e del lavoro ancora aperto. Le schede pronte sono state confermate da te.')}<p class="preparation-summary">Preparazione completata: ${s.rows.filter(r=>preparationComplete(s,r)).length} / ${s.rows.filter(r=>!r.mergedInto).length} · geocoding e tassonomia esclusi.</p><div class="summary-cards">${['ready','conflict','incomplete','todo'].map(k=>`<button class="summary-card ${k}" data-action="summary-filter:${k}"><span class="eyebrow">${labels[k]}</span><strong>${c[k]}</strong><span>Apri le schede →</span></button>`).join('')}</div><section class="panel summary-source"><div><div class="eyebrow">${esc(s.source.name||'Fonte non descritta')}</div><h3>${esc(s.filename)}</h3><p>${s.rows.length} righe originali · ${s.rows.length-c.merged} schede attive · ${c.merged} righe unite</p></div>${button('Esporta resoconto','export')}</section><div class="table-scroll"><table><thead><tr><th>Riga</th><th>Scheda</th><th>Stato posizione/categoria</th><th>Preparazione</th><th>Punti aperti</th><th></th></tr></thead><tbody>${s.rows.map(r=>`<tr><td>${r.id}</td><td><b>${esc(rowName(r))}</b></td><td>${pill(labels[status(s,r)],status(s,r))}</td><td>${preparationComplete(s,r)?'Completata':r.mergedInto?'Unita':preparationProblems(s,r).length+' controlli aperti'}</td><td>${r.mergedInto?'Unita nella riga '+r.mergedInto:esc(issues(s,r).join(' · '))||'—'}</td><td>${!r.mergedInto?button('Apri',`open-review:${r.id}`,'text-button'):''}</td></tr>`).join('')}</tbody></table></div><div class="note">Questo è il resoconto della preparazione. La prova non invia dati al catalogo e non pubblica schede.</div>`;}
/** Keep worksheet scroll/focus across same-step refreshes; navigation starts afresh. */
let renderedStep=null,renderRevision=0,viewportIntent=0,pointerViewport=null;
function captureViewport(){
  const grid=document.querySelector('.wand-scroll'),active=document.activeElement;
  const focus=active?.matches('[data-sheet-column],[data-sheet-cell]')?{attribute:active.hasAttribute('data-sheet-column')?'data-sheet-column':'data-sheet-cell',value:active.getAttribute(active.hasAttribute('data-sheet-column')?'data-sheet-column':'data-sheet-cell')}:null;
  return {step:renderedStep,x:scrollX,y:scrollY,grid:grid?{left:grid.scrollLeft,top:grid.scrollTop}:null,focus};
}
/** Restore focus before coordinates; engines may ignore preventScroll or defer layout. */
function restoreViewport(view){
  if(view.step!==s.step)return;
  const grid=document.querySelector('.wand-scroll');
  if(view.focus){const {attribute,value}=view.focus;if(attribute==='data-sheet-cell'){try{sheet.ensureRow(JSON.parse(value)[0]);}catch{}}[...document.querySelectorAll('['+attribute+']')].find(el=>el.getAttribute(attribute)===value)?.focus({preventScroll:true});}
  const apply=()=>{if(grid&&view.grid){grid.scrollLeft=view.grid.left;grid.scrollTop=view.grid.top;}window.scrollTo({left:view.x,top:view.y,behavior:'instant'});};
  apply();const revision=renderRevision,intent=viewportIntent;
  requestAnimationFrame(()=>{if(revision===renderRevision&&intent===viewportIntent&&view.step===s.step&&document.querySelector('.wand-scroll')===grid)apply();});
}
/** Capture mouse intent before native focus can scroll a large worksheet button. */
document.addEventListener('pointerdown',event=>{viewportIntent++;pointerViewport=null;if(event.pointerType==='mouse'&&event.target.closest('.wand-scroll'))pointerViewport=captureViewport();},{capture:true});
document.addEventListener('pointerup',()=>setTimeout(()=>{pointerViewport=null;},0),{capture:true});
for(const type of ['wheel','touchmove'])document.addEventListener(type,()=>{viewportIntent++;pointerViewport=null;},{capture:true,passive:true});
/** Render the active step with prerequisite explanations and continuous navigation. */
function render(){if([0,1,2,4,5].includes(s.step))s.step=3;if(searchTimer!==null){clearTimeout(searchTimer);searchTimer=null;}searchTextCache=new WeakMap();checklistPanel=null;if([10,11].includes(s.step)){s.step=3;s.sheetUI??={};s.sheetUI.checklistOpen=true;}sheet.releaseGrid();const currentViewport=captureViewport(),viewport=pointerViewport&&pointerViewport.step===s.step?{...pointerViewport,focus:currentViewport.focus}:currentViewport;renderRevision++;let content;if(!s.rows.length)content=`<section class="panel"><h2>Nessun dato in questa preparazione</h2><p>Nome, fonte e caricamento dei dati si gestiscono nel wizard della piattaforma.</p><a class="file-button" href="/community/inserimento?tipo=gruppo">Torna alle preparazioni</a></section>`;else content=[start,source,upload,consolidate,normalize,()=>enrichment('geocoding'),()=>taxonomy.view(),()=>relationships.view(),review,summary,mappingStep,()=>checklist.view(),()=>`<section class="worksheet">${contractSheet.banner()}${tableTools()}${sheet.view()}</section>`][s.step]();$('#app').innerHTML=header()+`<div class="workspace full-width"><main id="main" class="${s.rows.length||s.step>=2?'loaded-main':''}" tabindex="-1">${s.checklistDrill&&[3,5,6,8].includes(s.step)?`<div class="checklist-breadcrumb">${button('← Torna alla checklist','checklist-back','quiet')}<b>${esc(s.checklistDrill.label)}</b> · ${s.checklistDrill.ids.length} righe selezionate dal conteggio</div>`:''}${content}</main></div>`;if(s.rows.length)document.querySelectorAll('#main>.section-intro').forEach(el=>el.remove());arrangeWorkspaceTools();highlightSearch();sheet.bindHorizontalScrollbar();if(!storageReady||sheet.isFiltering())document.querySelectorAll('main button,main input,main select,main textarea,.stepper button').forEach(node=>{node.disabled=true;});const nav=$('.stepper'),current=$('.step.current');if(current)nav.scrollLeft=current.offsetLeft-nav.offsetLeft-nav.clientWidth/2+current.offsetWidth/2;restoreViewport(viewport);renderedStep=s.step;}
/** Highlight literal search matches in displayed cell text without changing values or markup. */
function highlightSearch(){
  const needle=query.toLowerCase();
  for(const root of document.querySelectorAll('.wand-sheet .cell-now,.wand-sheet .cell-origin,.wand-sheet .cell-was,.wand-sheet .cell-suggested')){
    if((highlightedRoots.get(root)||'')===needle)continue;
    for(const mark of root.querySelectorAll('mark.search-match'))mark.replaceWith(document.createTextNode(mark.textContent));root.normalize();highlightedRoots.set(root,needle);
    if(!needle)continue;
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
    for(const node of nodes){const text=node.nodeValue,lower=text.toLowerCase();let start=0,at=lower.indexOf(needle);if(at<0)continue;const fragment=document.createDocumentFragment();while(at>=0){fragment.append(document.createTextNode(text.slice(start,at)));const mark=document.createElement('mark');mark.className='search-match';mark.textContent=text.slice(at,at+query.length);fragment.append(mark);start=at+query.length;at=lower.indexOf(needle,start);}fragment.append(document.createTextNode(text.slice(start)));node.replaceWith(fragment);}
  }
}
/** Coalesce rapid search events while keeping query scope current for selection actions. */
function scheduleSearch(){
 if(searchTimer!==null)clearTimeout(searchTimer);
 searchTimer=setTimeout(()=>{searchTimer=null;const input=$('#search'),focused=document.activeElement===input,start=input?.selectionStart,end=input?.selectionEnd;if([3,4,12].includes(s.step)&&document.querySelector('.wand-sheet'))sheet.refreshSearch();else render();highlightSearch();const current=$('#search');if(focused&&current&&current!==input){current.focus({preventScroll:true});current.setSelectionRange(start,end);}if(!contractSheet.mode())live.selectionChanged();},40);
}
/** Mount just the checklist; keep the existing grid, focus, selection and cached row nodes. */
function mountWorksheetChecklist(grid){
 if(!checklistPanel){const template=document.createElement('template');template.innerHTML=worksheetChecklist.view();checklistPanel=template.content.firstElementChild;}
 const split=document.createElement('div');split.className='worksheet-split';if(contractSheet.gridState().sheetUI.checklistWidth)split.style.setProperty('--checklist-width',contractSheet.gridState().sheetUI.checklistWidth+'px');grid.before(split);split.append(grid);split.insertAdjacentHTML('beforeend','<div class="checklist-resizer" data-checklist-resize role="separator" aria-label="Ridimensiona checklist" aria-orientation="vertical" tabindex="0"></div>');split.append(checklistPanel);
}
/** Toggle the dock independently of data-changing renders; full renders invalidate its cached content. */
function toggleWorksheetChecklist(){
 const grid=document.querySelector('.worksheet .wand-scroll');if(!grid||![3,4,12].includes(s.step)){render();return;}
 const left=grid.scrollLeft,top=grid.scrollTop,split=grid.closest('.worksheet-split');
 if(contractSheet.gridState().sheetUI.checklistOpen){if(!split)mountWorksheetChecklist(grid);}else if(split){checklistPanel=split.querySelector('.worksheet-checklist');checklistPanel?.remove();split.replaceWith(grid);}
 const button=document.querySelector('.toolbar-fixed [data-action="sheet-checklist-toggle"]');button?.setAttribute('aria-expanded',String(!!contractSheet.gridState().sheetUI.checklistOpen));button?.classList.toggle('active',!!contractSheet.gridState().sheetUI.checklistOpen);button?.classList.toggle('quiet',!s.sheetUI.checklistOpen);
 grid.scrollLeft=left;grid.scrollTop=top;sheet.layoutChanged();
}
/** Arrange existing controls once per render without copying state or event handlers. */
function arrangeWorkspaceTools(){
  if(s.step<2||s.step===6)return;
  const main=$('#main'),bar=document.createElement('div');
  bar.className='workspace-toolbar';bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Strumenti del foglio');
  const fixed=document.createElement('div'),context=document.createElement('div');
  fixed.className='toolbar-fixed';context.className='toolbar-contextual';
  fixed.setAttribute('role','group');fixed.setAttribute('aria-label','Strumenti fissi');
  context.setAttribute('role','group');context.setAttribute('aria-label','Strumenti contestuali');
  bar.append(fixed,context);
  const move=(selector,target)=>main.querySelectorAll(selector).forEach(el=>target.append(el));
  const menu=(label,nodes,target=fixed)=>{
    if(!nodes.length)return;
    const details=document.createElement('details'),summary=document.createElement('summary'),panel=document.createElement('div');
    details.className='toolbar-menu';summary.textContent=label;panel.className='toolbar-popover';
    panel.append(...nodes);details.append(summary,panel);target.append(details);
  };
  move('.table-tools .search',fixed);
  if([3,4,12].includes(s.step)){
    const worksheetState=contractSheet.gridState();
    if(contractSheet.mode()!=='pick')fixed.insertAdjacentHTML('beforeend',button('Checklist','sheet-checklist-toggle',worksheetState.sheetUI?.checklistOpen?'active':'quiet',`aria-expanded="${!!worksheetState.sheetUI?.checklistOpen}"`));
    fixed.insertAdjacentHTML('beforeend',sheet.colorFilters());
    fixed.insertAdjacentHTML('beforeend',button('↶ Annulla','worksheet-undo','quiet',`${!worksheetHistory.canUndo()||s.pendingOperation?'disabled':''} title="Annulla · Ctrl/⌘+Z"`)+button('↷ Ripeti','worksheet-redo','quiet',`${!worksheetHistory.canRedo()||s.pendingOperation?'disabled':''} title="Ripeti · Ctrl/⌘+Maiusc+Z"`));
    menu('Colonne',[...main.querySelectorAll('.column-manager')]);
    main.querySelectorAll('.worksheet-controls').forEach(el=>el.remove());
    main.querySelectorAll('.table-tools').forEach(el=>el.remove());
    const worksheet=main.querySelector('.worksheet'),grid=worksheet?.querySelector('.wand-scroll');
    if(grid&&worksheetState.sheetUI?.checklistOpen&&contractSheet.mode()!=='pick')mountWorksheetChecklist(grid);
    main.prepend(bar);return;
  }
  move('.column-creation-tools>button,.column-manager',fixed);
  menu('Altri strumenti',[...main.querySelectorAll('.column-creation-tools>details,.wand-selection details')]);
  move('.upload-sheet-tools .file-button,.upload-area .file-button',fixed);
  move('.upload-area [data-action],.inline-note [data-action]',context);
  move('.upload-sheet-tools>button',context);
  move('.wand-selection,.column-context,.mapping-view-bar',context);
  move('.worksheet-controls>details,.worksheet-controls>.row',context);
  menu('Diagnostica',[...main.querySelectorAll('.dataset-diagnostics')],context);
  move('.worksheet-controls>.row,.geocoding-filters,.source-coordinate-summary,.review-modes,.sheet-filter-summary',context);
  move('.sheet-preview-bar .row,.column-preview-bar .row,.criteria-companion,.criteria-companion+small.warning-text',context);
  menu('Anteprima · dettagli',[...main.querySelectorAll('.sheet-preview-bar,.column-preview-bar')],context);
  move('.operation-bar button',context);
  move('.preparation-review>.row,.review-bulk-toolbar',context);
  menu('IA · stato e proposte',[...main.querySelectorAll(':scope>.live-ai-panel')],context);
  menu('Riepilogo',[...main.querySelectorAll('.summary-cards,.summary-source>div,.preparation-summary')],context);
  move('.summary-source>button',fixed);
  menu('Dettagli e indicazioni',[...main.querySelectorAll('.intro,.section-intro,.sheet-caption,.review-criteria,.preparation-review>p,:scope>p:not(.warning-text),.operation-bar>div:first-child,.inline-note,:scope>.note')]);
  main.querySelectorAll('.worksheet-controls,.table-tools,.upload-sheet-tools,.upload-area,.summary-source,.operation-bar').forEach(el=>{if(!el.querySelector('button,input,select,details'))el.remove();});
  main.prepend(bar);
  bindToolbarMenus(bar);
}
/** Bind new toolbar disclosures after an incremental selection refresh. */
function bindToolbarMenus(bar){
  if(!bar)return;
  // Disclosures float over the sheet; opening one never pushes its rows down.
  bar.querySelectorAll('details').forEach(details=>{
    if(details.closest('.toolbar-popover')||details.dataset.toolbarBound)return;details.dataset.toolbarBound='true';
    details.classList.add('toolbar-menu');
    const summary=details.querySelector(':scope>summary');if(!summary)return;
    if(!details.querySelector(':scope>.toolbar-popover')){
      const panel=document.createElement('div');panel.className='toolbar-popover';
      [...details.childNodes].filter(node=>node!==summary).forEach(node=>panel.append(node));details.append(panel);
    }
    details.addEventListener('keydown',event=>{if(event.key==='Escape'){details.open=false;summary.focus();}});
    details.addEventListener('toggle',()=>{if(details.open)bar.querySelectorAll('details.toolbar-menu').forEach(other=>{if(other!==details&&!other.contains(details)&&!details.contains(other))other.open=false;});});
  });
}
/** Retain form values when moving between configuration and preview dialogs. */
const dialogHistory=[];
function dialogSnapshot(){const d=$('#dialog');return {html:d.innerHTML,floating:d.classList.contains('floating-dialog'),wide:d.classList.contains('extraction-dialog'),dismissOnOutside:d.dataset.dismissOnOutside==='true',left:d.style.left,top:d.style.top,fields:[...d.querySelectorAll('input,select,textarea')].map(el=>({value:el.value,checked:el.checked})),scroll:d.scrollTop};}
/** Open column tools without a backdrop; retain native modal behaviour for other workflows. */
function modal(title,body,actions='',options={}){
  const d=$('#dialog'),previous=d.open?dialogSnapshot():null;
  if(previous&&!options.replace)dialogHistory.push(previous);else if(!previous)dialogHistory.length=0;
  const floating=options.floating??previous?.floating??false;
  if(d.open)d.close();d.classList.toggle('floating-dialog',floating);d.classList.toggle('extraction-dialog',!!options.wide);
  d.dataset.dismissOnOutside=String(!!options.dismissOnOutside);
  d.innerHTML=`<div class="dialog-heading"><h2>${title}</h2>${button('×','close','square','aria-label="Chiudi finestra"')}</div>${body}<div class="dialog-actions">${dialogHistory.length?button('← Indietro','dialog-back','quiet'):''}${actions}</div>`;
  if(floating){
    d.show();const anchor=options.anchor||{left:parseFloat(previous?.left)||20,top:parseFloat(previous?.top)||160};
    d.style.left=Math.max(8,Math.min(anchor.left,innerWidth-d.offsetWidth-8))+'px';d.style.top=Math.max(8,Math.min(anchor.top,innerHeight-d.offsetHeight-8))+'px';
  }else{d.style.left='';d.style.top='';d.showModal();}
}
/** Dismiss previews before closing or restoring a previous form. */
function dismissDialog(back=false){
  document.dispatchEvent(new CustomEvent('dialog-dismissing',{detail:{back}}));
  const d=$('#dialog'),previous=back?dialogHistory.pop():null;
  if(!previous){d.close();dialogHistory.length=0;return;}
  if(d.open)d.close();d.classList.toggle('floating-dialog',previous.floating);d.classList.toggle('extraction-dialog',!!previous.wide);d.innerHTML=previous.html;
  d.dataset.dismissOnOutside=String(!!previous.dismissOnOutside);
  [...d.querySelectorAll('input,select,textarea')].forEach((el,i)=>{if(previous.fields[i]){el.value=previous.fields[i].value;el.checked=previous.fields[i].checked;}});
  if(previous.floating){d.show();d.style.left=previous.left;d.style.top=previous.top;}else{d.style.left='';d.style.top='';d.showModal();}
  d.scrollTop=previous.scroll;d.querySelector('input,select,textarea,button')?.focus({preventScroll:true});
}
document.addEventListener('pointerdown',event=>{
  const d=$('#dialog');if(!d.open)return;const other=event.target.closest('dialog[open]');if(other&&other!==d)return;
  const rect=d.getBoundingClientRect(),outside=event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom;
  if(d.classList.contains('floating-dialog')&&!d.contains(event.target)||d.dataset.dismissOnOutside==='true'&&outside)dismissDialog();
},{capture:true});
$('#dialog').addEventListener('cancel',event=>{event.preventDefault();dismissDialog();});
window.addEventListener('resize',()=>{const d=$('#dialog');if(!d.open||!d.classList.contains('floating-dialog'))return;d.style.left=Math.max(8,Math.min(parseFloat(d.style.left)||8,innerWidth-d.offsetWidth-8))+'px';d.style.top=Math.max(8,Math.min(parseFloat(d.style.top)||8,innerHeight-d.offsetHeight-8))+'px';});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&$('#dialog').open&&$('#dialog').classList.contains('floating-dialog')){event.preventDefault();dismissDialog();}});
/** Download only a user-triggered, browser-generated local artifact. */
function download(filename,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
/** Dispatch actions using one state model so every step sees the same decisions. */
async function action(action){if(action==='community-preview')return submitRows();const [verb,id,field]=action.split(':');
  if(!storageReady&&!['export','menu','close','dialog-back'].includes(verb)){toast(saveMessage);return;}
  if(sheet.isFiltering()&&!['close','dialog-back','sheet-column-filter-confirm','sheet-column-unique'].includes(verb))throw Error('Applica o annulla prima l’anteprima del filtro.');
  if(verb==='worksheet-undo'||verb==='worksheet-redo'){
    if(s.pendingOperation||live.isBusy()||sheet.isFiltering()||$('#dialog').open)throw Error('Concludi prima l’operazione aperta.');
    const changed=verb==='worksheet-undo'?worksheetHistory.undo():worksheetHistory.redo();if(changed){await save();render();toast(verb==='worksheet-undo'?'Modifica annullata.':'Modifica ripetuta.');}return;
  }
  if(await taxonomy.handle(action))return;
  if(contractSheet.handle(action))return;
  if(contractSheet.mode()==='pick'&&!['close','dialog-back','goto','contract-pick','contract-cancel'].includes(verb)&&!/^sheet-(column-(menu|filter|unique|sort)|columns-show|filters-clear|cell-full|reset-filters|filter-reset)/.test(verb))throw Error('Durante la scelta delle fonti puoi selezionare, ordinare e filtrare le colonne.');
  if(verb==='sheet-ready'){if(s.pendingOperation)throw Error('Conferma prima l’anteprima.');worksheetChecklist.handle(action);return;}
  if(!['geo-problem','geo-reset','geo-confirm-reliable'].includes(verb)&&await geocoder.handle(action))return;
  if(await live.handle(action))return;
  if(fieldComposition.handle(action)||await common.handle(action)||schools.handle(action)||checklist.handle(action)||recovery.handle(action)||relationships.handle(action))return;
  if(preparation.handle(action))return;
  if(worksheetChecklist.handle(action)||sheet.handle(action))return;
  if(s.pendingOperation&&['goto','apply-mapping','view','edit','save-edit','demo','confirm-demo','reset','confirm-reset','filter'].includes(verb))throw Error('Conferma o annulla prima l’anteprima nel foglio.');
  if(verb==='goto'&&id==='11'&&s.checklistDrill){delete s.checklistDrill;}
  if(verb==='goto'){if($('#dialog').open&&$('#dialog').classList.contains('floating-dialog'))dismissDialog();s.step=[0,1,2,4,5,10,11].includes(Number(id))?3:Number(id);save();render();viewportIntent++;$('#main').focus({preventScroll:true});window.scrollTo({top:0,behavior:'instant'});return;}
  if(verb==='review-mode'){s.reviewMode=id;save();render();return;}
  if(verb==='filter'){filter=id;query='';render();live.selectionChanged();return;}
  if(verb==='close'){dismissDialog();return;}
  if(verb==='dialog-back'){dismissDialog(true);return;}
  if(verb==='context'){modal('Contesto per le funzioni di IA',`<p>Facoltativo. Puoi modificarlo in qualsiasi momento. Sarà usato nelle prossime operazioni.</p><label>Contesto<textarea id="context-edit" rows="5" placeholder="Territorio, destinatari, significato di sigle…">${esc(s.context)}</textarea></label><p class="hint">I risultati già accettati restano invariati. Puoi rigenerare le proposte dopo il cambiamento.</p>`,button('Annulla','close')+button('Salva contesto','save-context','primary'));return;}
  if(verb==='save-context'){s.context=$('#context-edit').value;save();$('#dialog').close();render();return;}
  if(verb==='create'){s.title=$('#prep-title').value.trim()||'Preparazione senza nome';s.source.name=document.querySelector('[data-source="name"]').value.trim();s.source.description=document.querySelector('[data-source="description"]').value;s.source.url=document.querySelector('[data-source="url"]').value;if(!s.context)s.context=s.source.description;s.created=true;s.step=2;record(s,'Preparazione creata');}
  if(verb==='demo-source'){s.source={name:'Rete di quartiere · elenco dimostrativo',description:'Elenco sintetico di servizi a Roma. Include recapiti con formati diversi, un possibile doppione e indirizzi incompleti.',url:''};}
  if(verb==='demo'){
    if(s.rows.length){modal('Sostituire il dataset?',`<p>Le modifiche di questa preparazione saranno sostituite dagli 8 dati sintetici. Puoi esportare prima il lavoro dal menu in alto.</p>`,button('Annulla','close')+button('Sostituisci con esempio','confirm-demo','primary'));return;}
    loadCSV(s,demoCSV,'servizi-quartiere-demo.csv');selected.clear();
  }
  if(verb==='confirm-demo'){loadCSV(s,demoCSV,'servizi-quartiere-demo.csv');selected.clear();$('#dialog').close();}
  if(verb==='download-csv'){download('servizi-quartiere-demo.csv',demoCSV,'text/csv;charset=utf-8');return;}
  if(verb==='apply-mapping'){sheet.commitMapping();toast('Associazioni applicate alle schede.');}
  if(verb==='clear-selection'){selected.clear();render();return;}
  if(verb==='enrich'){const ids=id==='geocoding'?geocodingRows().filter(r=>!selected.size||selected.has(r.id)).map(r=>r.id):targets();enrich(s,ids,id);toast('Proposte simulate generate: confermale una per una.');}
  if(verb==='geo-problem')s.geoProblemFilter=s.geoProblemFilter===id?'':id;
  if(verb==='geo-reset'){s.geoProblemFilter='';s.geoFilter='all';}
  if(verb==='geo-confirm-reliable'){const count=acceptReliablePositions(s,geocodingRows().map(r=>r.id));toast(`${count} posizioni affidabili confermate. Le approssimate restano aperte.`);}
  if(verb==='review-card')reviewID=Number(id);
  if(verb==='review-clear')s.reviewSelection=[];
  if(verb==='review-select-eligible')s.reviewSelection=[...new Set([...(s.reviewSelection||[]),...reviewRows().filter(r=>eligibleForReview(s,r)).map(r=>r.id)])];
  if(verb==='review-ready-preview'){readyPreview=reviewSelection().map(r=>r.id);if(!readyPreview.length)throw Error('Seleziona almeno una scheda sufficientemente completa.');modal('Dichiara pronte le schede selezionate',`<p>${readyPreview.length} ${readyPreview.length===1?'scheda visibile soddisfa':'schede visibili soddisfano'} i criteri del prototipo. Le altre mantengono il loro stato.</p><ul>${reviewSelection().map(r=>`<li>${esc(rowName(r))}</li>`).join('')}</ul>`,button('Annulla','close')+button('Conferma '+readyPreview.length+(readyPreview.length===1?' scheda pronta':' schede pronte'),'review-ready-confirm','primary'));return;}
  if(verb==='review-ready-confirm'){const n=markReadyMany(s,readyPreview);s.reviewSelection=(s.reviewSelection||[]).filter(id=>!readyPreview.includes(id));readyPreview=[];$('#dialog').close();toast(`${n} schede dichiarate pronte. Puoi continuare con le rimanenti.`);}
  if(verb==='accept'&&field==='category'&&s.rows.find(r=>r.id===Number(id))?.taxonomyReceipt)live.assertTaxonomyCurrent(Number(id));
  if(verb==='accept'){acceptEnrichment(s,Number(id),field);}
  if(verb==='scan'){scanDuplicates(s);toast(`${s.pairs.length} possibili doppioni individuati.`);}
  if(verb==='distinct'||verb==='defer')resolvePair(s,Number(id),verb==='distinct'?'distinct':'pending');
  if(verb==='pair-field'){const side=action.split(':')[3];s.pairs[Number(id)].choices??={};s.pairs[Number(id)].choices[field]=side;}
  if(verb==='pair-side'||verb==='pair-fields'){const pair=s.pairs[Number(id)];if(verb==='pair-side'){const choices=Object.fromEntries(Object.keys(fields).map(k=>[k,field]));choices._survivor=field;resolvePair(s,Number(id),'merged',choices);}else resolvePair(s,Number(id),'merged',pair.choices||{});}
  if(verb==='merge'){const p=s.pairs[Number(id)],a=s.rows.find(r=>r.id===p.a),b=s.rows.find(r=>r.id===p.b);modal('Scegli i valori da conservare',`<p>La riga ${p.b} sarà unita nella ${p.a}. Gli originali di entrambe restano leggibili.</p>${Object.entries(fields).filter(([k])=>a.values[k]!==b.values[k]).map(([k,l])=>`<fieldset><legend>${l}</legend><label class="radio"><input type="radio" name="merge-${k}" value="a" ${p.choices?.[k]==='a'?'checked':''} required> Riga ${p.a}: ${esc(a.values[k])||'vuoto'}</label><label class="radio"><input type="radio" name="merge-${k}" value="b" ${p.choices?.[k]==='b'?'checked':''} required> Riga ${p.b}: ${esc(b.values[k])||'vuoto'}</label></fieldset>`).join('')}`,button('Annulla','close')+button('Conferma unione',`confirm-merge:${id}`,'primary'));return;}
  if(verb==='confirm-merge'){const choices={};document.querySelectorAll('[name^="merge-"]:checked').forEach(e=>choices[e.name.slice(6)]=e.value);resolvePair(s,Number(id),'merged',choices);$('#dialog').close();}
  if(verb==='review-next'||verb==='review-prev'){const rows=reviewRows();const index=rows.findIndex(r=>r.id===reviewID)+(verb==='review-next'?1:-1);if(rows[index])reviewID=rows[index].id;}
  if(verb==='summary-filter'){filter=id;s.reviewFilter='all';s.step=8;}
  if(verb==='open-review'){reviewID=Number(id);filter='all';s.reviewFilter='all';s.step=8;}
  if(verb==='ready'){markReady(s,Number(id));toast('Scheda dichiarata pronta. Le altre mantengono il loro stato.');}
  if(verb==='reopen'){s.rows.find(r=>r.id===Number(id)).ready=false;record(s,`Scheda ${id} riaperta`);}
  if(verb==='incomplete'){const r=s.rows.find(r=>r.id===Number(id));r.incomplete=!r.incomplete;r.ready=false;record(s,`Scheda ${id}: flag incompleta ${r.incomplete?'aggiunto':'rimosso'}`);}
  if(verb==='original'){const r=s.rows.find(r=>r.id===Number(id));modal('Dati originali · riga '+id,`<p>${esc(s.filename)} · ${esc(s.source.name)}</p><dl class="original-data">${s.headers.map((h,i)=>`<dt>${esc(h)}</dt><dd>${esc(r.raw[i])||'<em>vuoto</em>'}</dd>`).join('')}</dl>`,button('Chiudi','close','primary'));return;}
  if(verb==='edit'&&field==='address'){await geocoder.openEditor(s.rows.find(r=>r.id===Number(id)));return;}
  if(verb==='edit'){const r=s.rows.find(r=>r.id===Number(id));modal('Modifica scheda · riga '+id,`<p>Le modifiche riaprono la verifica della scheda e gli eventuali controlli dipendenti. L’originale resta conservato.</p>${Object.entries(fields).map(([k,l])=>`<label>${l}<textarea data-edit="${k}" rows="${k==='description'?3:1}">${esc(r.values[k]||'')}</textarea></label>`).join('')}`,button('Annulla','close')+button('Salva modifiche',`save-edit:${id}`,'primary'));setTimeout(()=>document.querySelector(`[data-edit="${field}"]`)?.focus(),0);return;}
  if(verb==='save-edit'){for(const el of document.querySelectorAll('[data-edit]'))editField(s,Number(id),el.dataset.edit,el.value);$('#dialog').close();}
  if(verb==='history'){modal('Cronologia della preparazione',`<ol class="full-history">${s.log.map(l=>`<li><time>${l.time}</time> ${esc(l.text)}</li>`).join('')||'<li>Nessuna operazione.</li>'}</ol>`,button('Chiudi','close'));return;}
  if(verb==='restart'){modal('Ricominciare dal file originale?',`<p>Verranno rimossi trasformazioni, modifiche, associazioni e conferme di questa preparazione. File originale, fonte, contesto, ricette salvate e ricevute IA restano disponibili.</p><p>Puoi esportare il lavoro prima di ricominciare.</p>`,button('Esporta preparazione','export')+button('Annulla','close')+button('Ricomincia dal file originale','confirm-restart','danger'));return;}
  if(verb==='confirm-restart'){await live.beforeRestart();s=restartPreparation(s);selected.clear();filter='all';query='';readyPreview=[];live.preparationChanged();$('#dialog').close();save();render();return;}
  if(verb==='preparation-details'){modal('Stato e cronologia',sidebar());return;}
  if(verb==='menu'){modal('Opzioni della preparazione',`<p>Il lavoro è conservato in questo browser, in uno spazio separato dagli altri prototipi.</p><div class="menu-actions">${button('Esporta preparazione e resoconto','export')}${button('Stato e cronologia','preparation-details')}${button('Opzioni IA','live-options')}${button('Crea una nuova preparazione','reset')}</div>`);return;}
  if(verb==='reset'){modal('Creare una nuova preparazione?',`<p>Questa copia locale verrà svuotata. Esporta la preparazione se vuoi conservarla.</p>`,button('Annulla','close')+button('Svuota e ricomincia','confirm-reset','danger'));return;}
  if(verb==='confirm-reset'){await live.beforeRestart();const registry=s.organizations;s=initialState();s.organizations=registry;live.preparationChanged();selected.clear();filter='all';query='';$('#dialog').close();}
  if(verb==='export'){download('preparazione-community-prototipo.json',JSON.stringify({prototype:true,summary:counts(s),preparationSummary:{completed:s.rows.filter(r=>preparationComplete(s,r)).length,excluded:['geocoding','taxonomy']},preparation:s},null,2),'application/json');return;}
  save();render();
}
/** Bind delegated actions and announce errors without losing the current preparation. */
document.addEventListener('keydown',event=>{
  if(![3,4,12].includes(s.step)||!(event.ctrlKey||event.metaKey)||event.altKey||event.key.toLowerCase()!=='z'||event.defaultPrevented)return;
  if(event.target.closest('input,textarea,select,[contenteditable=true]')||$('#dialog').open)return;
  event.preventDefault();Promise.resolve(action(event.shiftKey?'worksheet-redo':'worksheet-undo')).catch(error=>toast(error.message));
});
document.addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(!el)return;e.preventDefault();Promise.resolve(action(el.dataset.action)).catch(error=>toast(error.message));});
/** Persist form edits immediately; do not replace active text inputs while typing. */
document.addEventListener('input',e=>{if(!storageReady)return;const el=e.target;if(el.dataset.source){const previous=s.source[el.dataset.source];s.source[el.dataset.source]=el.value;if(el.dataset.source==='description'&&(!s.context||s.context===previous))s.context=el.value;save();}if(el.id==='search'){query=el.value;scheduleSearch();}if(el.id==='prep-title'){s.title=el.value;if(s.platformTitle!==undefined)s.platformTitle=el.value;save();}if(el.id==='prep-context'){s.context=el.value;save();}});
/** Handle mapping, row selection and actual browser-local CSV file reading. */
document.addEventListener('change',async e=>{if(!storageReady)return;const el=e.target;try{
  if(checklist.change(el)||relationships.change(el)||preparation.change(el))return;
  if(el.dataset.map!==undefined){sheet.updateMapping(el.dataset.map,el.value);return;}
  if(el.id==='geo-filter'){s.geoFilter=el.value;save();render();}
  if(el.id==='review-filter'){s.reviewFilter=el.value;save();render();}
  if(el.dataset.reviewSelect){const ids=new Set(s.reviewSelection||[]),id=Number(el.dataset.reviewSelect);el.checked?ids.add(id):ids.delete(id);s.reviewSelection=[...ids];save();render();}
  if(el.dataset.select){const id=Number(el.dataset.select);el.checked?selected.add(id):selected.delete(id);render();}
  if(el.id==='select-all'){activeRows().forEach(r=>el.checked?selected.add(r.id):selected.delete(r.id));render();}
  if(el.id==='csv-file'&&el.files[0]){const file=el.files[0];if(file.size>MAX_CSV_BYTES)throw Error('Il limite del prototipo è 2 MB.');const text=await file.text();if(s.rows.length){modal('Sostituire il dataset?',`<p>Il file ${esc(file.name)} sostituirà le righe e le decisioni di questa preparazione.</p>`,button('Annulla','close')+button('Sostituisci CSV','confirm-upload','primary'));const apply=()=>{try{loadCSV(s,text,file.name);selected.clear();save();$('#dialog').close();render();}catch(error){toast(error.message);}};$('#dialog [data-action="confirm-upload"]').addEventListener('click',apply,{once:true});}else{loadCSV(s,text,file.name);selected.clear();save();render();}}
}catch(error){toast(error.message);}});
const schools=createSchoolPreparation({state:()=>s,save,render,modal,toast,esc,button});
const recovery=createSourceRecovery({state:()=>s,save,render,modal,toast,esc,button});
const checklist=createContractChecklist({state:()=>s,rows:activeRows,save,render,esc,button,recover:()=>recovery.open().catch(error=>toast(error.message)),enterScope:()=>{const old={filter,query};filter='all';query='';return old;},leaveScope:old=>{if(old){filter=old.filter;query=old.query;}}});
const taxonomy=createTaxonomyWorkspace({state:()=>s,save,render,modal,toast,esc,button,download});
const relationships=createRelationships({state:()=>s,save,render,modal,toast,esc,button});
const preparation=createPreparationReview({state:()=>s,rows:activeRows,searchQuery:()=>query,clearSearch:()=>{query='';},save,render,modal,toast,esc,button,previewDescriptions:changes=>{s.step=3;sheet.preview(changes,'composition',['description']);}});
const live=createLiveAI({state:()=>s,selected:()=>activeRows().filter(r=>selected.has(r.id)&&!r.mergedInto),save,render,modal,toast,esc,button});
const fieldComposition=createFieldComposition({state:()=>s,save,render,modal,esc,button,toast});
const worksheetChecklist=createWorksheetChecklist({state:()=>contractSheet.gridState(),summaryState:()=>contractWorksheet(s),save,render,toggleView:toggleWorksheetChecklist,esc,button,toast,resetScope:()=>{query='';filter='all';s.sheetUI??={};clearWorksheetFilters(s.sheetUI);clearWorksheetFilters(contractWorksheet(s).sheetUI);}});
const contractSheet=createContractWorksheet({state:()=>s,save,render,modal,button,esc,toast,sheet:()=>sheet,sourceRows:()=>activeRows(),getQuery:()=>query,setQuery:value=>{query=value;}});
const sheet=createSheet({linkedState:()=>contractSheet.linkedState(),mode:()=>contractSheet.mode(),openFieldEdit:(id,key)=>contractSheet.handle(`edit:${id}:${key}`),fieldNote:key=>contractSheet.fieldNote(key),openContractExtraction:(key,ids)=>common.openColumn(key,ids),state:()=>contractSheet.gridState(),rows:()=>contractSheet.rows()??activeRows(),searchQuery:()=>query,clearSearch:()=>{query='';},save,render,modal,backDialog:()=>dismissDialog(true),refreshToolbar:()=>bindToolbarMenus($('.workspace-toolbar')),toast,esc,button,live});
const common=createCommonExtraction({state:()=>s,visibleRows:()=>sheet.visibleRows(),selection:()=>sheet.selectedCells(),cancelHints:()=>live.cancelPendingSuggestions?.(),save,render,modal,toast,esc,button,download});
s.geocoderConnected=true;
const geocoder=createLiveGeocoder({state:()=>s,selectedRows:()=>geocodingRows().filter(r=>selected.has(r.id)),visibleRows:geocodingRows,selectedCells:()=>sheet.scope('normalization'),save,render,modal,toast,esc,button,previewChanges:(changes,kind)=>sheet.preview(changes,kind)});
live.bindSheet(sheet);
render();


async function submitRows(){
 if(!storageReady||s.pendingOperation)return toast('Completa le modifiche prima di inviare.');
 const contract=new Map((s.contractWorksheet?.rows||[]).map(r=>[r.id,r]));
 const rows=[];
 for(const row of s.rows){
  if(row.mergedInto||row.incomplete)continue;
  const edited=contract.get(row.id);
  const fields={...row.values,...Object.fromEntries(Object.entries(edited?.values||{}).filter(([k,v])=>v||edited.manual?.includes(k)))};
  if(!fields.name?.trim()||!fields.address?.trim())continue;
  rows.push({key:KEY+'/'+row.id,ready:!!row.ready&&!issues(s,row).length,fields:{...fields,cat:row.category||fields.category||''},
    evidence:{original:row.evidence,worksheet:edited?.evidence},source:{...s.source,filename:s.filename,original:row.raw,
    geography:row.geo,taxonomy:row.taxonomyReceipt,checks:issues(s,row)}});
 }
 if(!rows.length)return toast('Completa nome e indirizzo di almeno una riga nel foglio.');
 if(!await save())return;
 const form=document.createElement('form'),input=document.createElement('input');
 form.method='post';form.action='/community/anteprima';input.type='hidden';input.name='packet';
 input.value=JSON.stringify({mode:'gruppo',rows,excluded:s.rows.length-rows.length});form.append(input);document.body.append(form);form.submit();
}
