import {readonlySheetAction} from './readonly-policy.mjs';
import {virtualRows} from './virtual-rows.mjs';
import {hasCopiedContact} from './contact-transfer.mjs';
import {contractCellBucket,worksheetBaseColumns,hiddenWorksheetSpecs,visibleWorksheetSpecs,hasWorksheetFilters,clearWorksheetFilters,matchesWorksheetFilters} from './worksheet-scope.mjs';
import {createCommonProposalReader} from './common-extraction.mjs';
import {createSelectionEditor} from './selection-editor.mjs';
import {fieldDiagnosis,columnDiagnosis,diagnosisMatches,diagnosticLabels} from './field-diagnostics.mjs';
import {extractionCoverage,coverageText} from './extraction-coverage.mjs';
/** Full-width worksheet selection, in-cell previews and local organization association. */
import {createQualityReader,qualityLabels,columnLabel,sortSheetRows} from './review-quality.mjs';
import {renderCellValue} from './cell-values.mjs';
import {fields,extractionChanges,cleanupChanges,organizationChanges,applyChanges,sourceValue,sourceHeaders,columnExpansionPlan,columnJSONPaths,applyColumnExpansion,suggestMapping,coverage,contractFields,contractLabels,datasetProblems,extractionRequest,record,applyMapping,editField,normalizationRecipe,validateRecipe,normalizeCell,normalizationPlan,recognizeColumn,emptyCell,criteriaColumnPlan,compositionPlan,civicStatus} from './model.mjs';

/** Bind one worksheet controller to the preparation shared by every guided step. */
export function createSheet({openContractExtraction,state,rows,save,render,modal,backDialog,refreshToolbar,toast,esc,button,live,searchQuery=()=>'',clearSearch=()=>{},mode=()=>'',fieldNote=()=>'',openFieldEdit=null,linkedState=()=>null,readOnly=false}) {
  let quality=createQualityReader(state()),menuColumn=null,menuAnchor=null,filterPreview=null,filterTimer=null,columnPreviewDraft=null;
  let anchor=null,columnAnchor=null,controlContextColumn=null,drag=null,dragged=false,ignoreClick=false,expansion=null,expansionDraft=null,overrides={},excluded=[],compositionDraft=null,expansionTargets={};
  const qa=new URLSearchParams(location.search),ruleKey='egi-community-local-rules-v1'+(qa.has('qa')?'-qa-'+(qa.get('qa')||'').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,64):'');
  let recipes=[];try{if(!readOnly)recipes=JSON.parse(localStorage.getItem(ruleKey)||'[]').map(validateRecipe);}catch{recipes=[];}
  const token=(id,spec)=>JSON.stringify([id,spec]);
  const decode=spec=>({kind:spec.slice(0,spec.indexOf(':')),key:spec.slice(spec.indexOf(':')+1)});
  const s=()=>state();
  const ui=()=>{const u=s().sheetUI??={selection:[],source:s().mapped?'field:description':'raw:'+(s().mapping.description||s().headers[0]||'')};u.instruction??='Estrai i campi scelti conservando le prove. Per i contatti includi tutti i recapiti espliciti; per gli orari distingui lezioni, segreteria e disponibilità telefonica.';u.example??='';u.columnFilters??={};u.mappingMode??=false;s().mappingDraft??=structuredClone(s().mapping);return u;};
  const pending=()=>s().pendingOperation;
  const activePlan=()=>pending()?.columnPlan||expansion;
  const edits=()=>pending()?.columnPlan?pending().overrides:overrides;
  const profiles=new Map(),readCommonProposal=createCommonProposalReader();
  const selected=()=>new Set(ui().selection);
  let renderCache=null;
  const withinRender=(key,read)=>{if(!renderCache)return read();if(!renderCache.has(key))renderCache.set(key,read());return renderCache.get(key);};
  const picked=()=>withinRender('picked',()=>{const visible=visibleSpecs();return ui().selection.map(x=>{const [id,spec]=JSON.parse(x);return {id,spec,...decode(spec)};}).filter(c=>visible.has(c.spec));});
  const active=()=>withinRender('active',()=>sortSheetRows(s(),rows().filter(r=>!r.mergedInto&&matchesFilters(r)),ui().sort));
  /** Exclude hidden columns from selection and operations, without changing their values. */
  const visibleSpecs=()=>withinRender('visibleSpecs',()=>new Set(columns().map(c=>c.spec)));
  const lastOperation=()=>[...(s().operations||[])].reverse().find(o=>['normalization','extraction','organizations','composition'].includes(o.kind));

  /** Include every destination added by the preview while retaining unmapped originals. */
  function baseColumns(){return worksheetBaseColumns(s());}

  /** Rename display labels without changing source keys, mappings or formula dependencies. */
  function allColumns(){return withinRender('allColumns',()=>{const derivedKeys=new Set((s().expandedColumns||[]).map(column=>column.key)),cols=baseColumns().map(col=>{const label=columnLabel(s(),col.spec,col.label),mapped=decode(col.spec).kind==='field'&&derivedKeys.has(col.key);return mapped?{...col,label:columnLabel(s(),'raw:'+col.key,col.key),contractLabel:label}:{...col,label};}),order=ui().columnOrder||[];return cols.sort((a,b)=>{const ia=order.indexOf(a.spec),ib=order.indexOf(b.spec);return (ia<0?Infinity:ia)-(ib<0?Infinity:ib);});});}

  /** Keep collapsed groups out of the working grid while retaining a restoration control. */
  function columns(){return withinRender('columns',readColumns);}
  function readColumns(){
    const hidden=hiddenWorksheetSpecs(ui()),cols=allColumns().filter(c=>!hidden.has(c.spec)),plan=pending()?.columnPlan;
    if(plan){const at=cols.findIndex(c=>c.spec==='raw:'+plan.key||c.spec==='field:'+Object.keys(s().mapping).find(k=>s().mapping[k]===plan.key));const proposed=plan.columns.map((c,i)=>({spec:'preview:'+i,label:pending().labels[c.path]||c.path,key:'Proposta · '+plan.key}));cols.splice(at<0?cols.length:at+1,0,...proposed);}
    return cols;
  }

  /** Analyze one visible column once per render, without reading its label. */
  function profile(col){if(!profiles.has(col.spec)){const values=active().map(row=>sourceValue(s(),row,decode(col.spec)));profiles.set(col.spec,recognizeColumn(values,recipes));}return profiles.get(col.spec);}

  /** Resolve a selected source or a mapped field back to its original/derived column. */
  function sourceKey(col){const spec=decode(col.spec);return spec.kind==='raw'?spec.key:spec.kind==='field'?s().mapping[spec.key]:null;}

  let indexedGrid=null;
  /** Index the current grid once; a full render invalidates every retained DOM reference. */
  function gridNodes(){
    const grid=document.querySelector('.wand-sheet');if(!grid)return null;if(indexedGrid?.grid===grid)return indexedGrid;
    const cells=[...grid.querySelectorAll('.wand-cell')].map(cell=>({cell,hit:cell.querySelector('.cell-hit'),open:cell.querySelector('.sheet-cell-full')}));
    const rowNodes=new Map();for(const row of grid.querySelectorAll('tbody tr')){const control=row.querySelector('[data-sheet-row]');if(control)rowNodes.set(Number(control.dataset.sheetRow),row);}
    indexedGrid={
      grid,cells,rows:rowNodes,
      expanded:cells.find(x=>x.cell.classList.contains('cell-expanded'))?.hit?.dataset.sheetCell,
      byToken:new Map(cells.filter(x=>x.hit).map(x=>[x.hit.dataset.sheetCell,x])),
      headers:[...grid.querySelectorAll('[data-column-spec]')],checks:[...grid.querySelectorAll('[data-sheet-check-row]')],
      painted:new Set(cells.filter(x=>x.hit&&x.cell.classList.contains('cell-selected')).map(x=>x.hit.dataset.sheetCell))
    };
    return indexedGrid;
  }
  /** Show full-value controls only when the rendered cell really overflows. */
  function refreshOverflow(){
    const updates=[];
    for(const {cell,hit,open} of gridNodes()?.cells||[]){
      if(!cell.isConnected)continue;
      if(!hit||!open)continue;
      updates.push([open,!(hit.scrollHeight>hit.clientHeight+1||[...hit.querySelectorAll('.structured-list')].some(el=>el.scrollHeight>el.clientHeight+1))]);
    }
    for(const [open,hidden] of updates)if(open.hidden!==hidden)open.hidden=hidden;
  }
  let overflowFrame=null;
  function scheduleOverflow(){if(overflowFrame!==null)return;overflowFrame=requestAnimationFrame(()=>{overflowFrame=null;refreshOverflow();});}
  window.addEventListener('resize',scheduleOverflow);

  /** Reveal a newly staged result horizontally after the shell restores its existing viewport. */
  function revealPreview(){requestAnimationFrame(()=>requestAnimationFrame(()=>{const grid=document.querySelector('.wand-scroll'),header=grid?.querySelector('.preview-column-header');if(!grid||!header||!pending()?.columnPlan)return;const a=grid.getBoundingClientRect(),b=header.getBoundingClientRect();if(b.right>a.right)grid.scrollLeft+=b.right-a.right+12;else if(b.left<a.left+50)grid.scrollLeft+=b.left-a.left-50;}));}

  /** Change visibility without modifying values or losing a way to restore the last hidden column. */
  function setColumnVisible(spec,visible){
    ui().hiddenColumns=(ui().hiddenColumns||[]).filter(v=>v!==spec);
    if(!visible)ui().hiddenColumns.push(spec);
    else for(const group of ui().columnGroups||[])if(group.collapsed&&group.specs.includes(spec)){group.collapsed=false;ui().hiddenColumns=[...new Set([...ui().hiddenColumns,...group.specs.filter(v=>v!==spec)])];}
    ui().selection=ui().selection.filter(value=>JSON.parse(value)[1]!==spec);delete ui().columnFilters[spec];
    if(!visible&&ui().source===spec)ui().source=columns().find(c=>!c.spec.startsWith('preview:'))?.spec||'';
  }

  /** Keep individual restore actions visible even when every working column has been hidden. */
  function creationTools(){const visible=visibleSpecs(),hidden=allColumns().filter(c=>!visible.has(c.spec));return `<div class="column-creation-tools">${button('Estrai campi · motore comune','common-open','quiet',pending()?'disabled':'')}${button('Copertura estrazione','common-report','quiet')}${s().commonPreview?button('Riprendi anteprima estrazione','common-resume','quiet'):''}${s().headers.includes('orari_livelli_pagina')?button('Prepara campi Scuole Migranti','school-preview','quiet',pending()?'disabled':''):''}${button('Componi colonna dai campi…','sheet-compose','quiet',pending()||live.isBusy()?'disabled':'')}<details><summary>Colonne nascoste (${hidden.length})</summary><div class="restore-columns">${hidden.map(c=>button('Mostra '+esc(c.label),'sheet-show:'+encodeURIComponent(c.spec),'small-button',pending()?'disabled':'')).join('')||'<small>Nessuna colonna nascosta.</small>'}${hidden.length?button('Mostra tutte le colonne','sheet-columns-show','quiet',pending()?'disabled':''):''}</div></details></div>`;}

  /** Offer tools once for the selected column, keeping every other header compact. */
  function contextualTools(){
    const specs=[...new Set(picked().map(c=>c.spec))],col=columns().find(c=>c.spec===(specs.length===1?specs[0]:ui().source));if(!specs.length||!col||![3,4,12].includes(s().step)||pending())return '';
    const key=sourceKey(col);if(!key)return '';const match=profile(col),disabled=live.isBusy()?'disabled':'';
    return `<div class="column-context"><b>${esc(col.label)}</b>${button('Nascondi colonna','sheet-hide:'+encodeURIComponent(col.spec),'quiet',disabled)}${match.kind&&!match.ready?button('✦ Riconosci e formatta','sheet-magic:'+encodeURIComponent(key),'primary',disabled):''}<details data-column-tools ${ui().columnToolsOpen?'open':''}><summary>Altri strumenti per questa colonna</summary><div class="row">${button('Trasforma colonna','sheet-expand:'+encodeURIComponent(key),'small-button',disabled)}${button('Normalizza con una regola…','sheet-normalize:'+encodeURIComponent(key),'small-button',disabled)}${!match.kind?`<small>${esc(match.reason)}</small>`:''}</div></details></div>`;
  }

  /** Manage visibility independently of the original data and mapping. */
  function columnManager(){return `<details class="column-manager"><summary>Colonne e gruppi · ${columns().filter(c=>!c.spec.startsWith('preview:')).length}/${allColumns().length} visibili</summary><p>Nascondere una colonna la esclude dalle nuove selezioni. I valori e le associazioni restano conservati.</p><div class="column-choices">${allColumns().map(c=>`<label><input type="checkbox" data-manage-column="${esc(c.spec)}" ${columns().some(v=>v.spec===c.spec)?'checked':''}>${esc(c.label)}</label>`).join('')}</div><label>Nome del gruppo<input id="column-group-name" maxlength="80" placeholder="Es. Fonte, Recapiti, Criteri"></label>${button('Raggruppa le colonne selezionate nel foglio','sheet-group','quiet',pending()?'disabled':'')}<div class="column-groups">${(ui().columnGroups||[]).map((g,i)=>`<span>${button((g.collapsed?'▸ ':'▾ ')+esc(g.name)+' · '+g.specs.length,'sheet-group-toggle:'+i,'small-button')}${button('Sciogli','sheet-group-remove:'+i,'text-button')}</span>`).join('')}</div>${button('Mostra tutte le colonne','sheet-columns-show','text-button')}</details>`;}

  /** Preview staged associations using the same field renderers as the actual review card. */
  function mappingCard(){
    const row=active().find(r=>r.id===ui().cardRow)||active()[0];if(!row)return '';
    const values=Object.fromEntries(Object.keys(fields).map(key=>[key,row.manual.includes(key)?row.values[key]:s().mappingDraft[key]?sourceValue(s(),row,{kind:'raw',key:s().mappingDraft[key]}):row.values[key]||'']));
    return `<details class="mapping-card-preview" open><summary>Anteprima scheda · associazioni da confermare</summary><label>Riga<select id="mapping-card-row">${active().map(r=>`<option value="${r.id}" ${r.id===row.id?'selected':''}>${r.id} · ${esc(r.values.name||r.raw[0]||'Senza nome')}</option>`).join('')}</select></label><article class="service-card"><h3>${esc(values.name)||'Nome da associare'}</h3><p class="org">${esc(values.organization)}</p><div class="service-description">${esc(values.description)||'Descrizione non disponibile'}</div>${Object.entries(fields).filter(([key])=>!['name','organization','description'].includes(key)&&values[key]).map(([key,label])=>`<div class="card-field"><span>${label}</span><div>${renderCellValue(key,values[key],esc)}</div></div>`).join('')}</article></details>`;
  }

  const presets={names:{mode:'project',path:'/nome',label:'Nomi delle prestazioni'},italian:{mode:'project',path:'/traduzioni/it',label:'Solo traduzione italiana'},requirements:{mode:'true-keys',path:'',label:'Solo requisiti attivi'},accessNames:{mode:'project',path:'/nome/it',label:'Nomi italiani dei requisiti'},accessDescriptions:{mode:'project',path:'/descrizione/it',label:'Descrizioni italiane dei requisiti'}};
  const presetKeys=key=>key==='prestazioni_fonte'?['names']:key==='criteri_accesso_fonte'?['requirements']:key==='criteri_accesso_dettaglio_fonte'?['accessNames','accessDescriptions']:[];
  /** Expose source-specific shortcuts directly in consolidation headers, including mapped fields. */
  function expansionButton(col){
    const spec=decode(col.spec),key=sourceKey(col);
    if(![3,4,12].includes(s().step)||!key||spec.kind==='field'&&ui().source==='raw:'+key||!sourceHeaders(s()).includes(key))return '';
    const match=profile(col);if(!match.kind||match.ready)return '';
    const disabled=pending()||live.isBusy()?'disabled':'';
    return button('✦','sheet-magic:'+encodeURIComponent(key),'column-magic',`${disabled} aria-label="Riconosci e formatta ${esc(col.label)}" title="${esc(match.kind==='hours'?'Orari riconosciuti':match.kind==='criteria'?'Criteri riconosciuti':'Contatti riconosciuti')} · ${esc(match.reason)}"`);
  }
  /** A shortcut selects settings only; the operator still previews and confirms values. */
  function choosePreset(id){const preset=presets[id];if(!preset)throw Error('Scorciatoia non disponibile.');document.querySelector('#expand-mode').value=preset.mode;document.querySelector('#expand-path').value=preset.path;const choice=document.querySelector('#expand-path-choice');if(choice)choice.value=preset.path;updateTransformOptions();}

  /** Respect selected visible source cells, using the visible column only when no cell is selected. */
  function sourceRows(key){const ids=active().map(r=>r.id),chosen=picked().filter(c=>(c.spec==='raw:'+key||c.kind==='field'&&s().mapping[c.key]===key)&&ids.includes(c.id)).map(c=>c.id);return [...new Set(chosen.length?chosen:ids)];}

  /** Stage a content-recognized normalization beside its source, directly in the worksheet. */
  function magic(key){
    if(live.isBusy())throw Error('Attendi il termine dell’operazione in corso.');live.cancelPendingSuggestions?.();
    const ids=sourceRows(key),values=ids.map(id=>sourceValue(s(),s().rows.find(r=>r.id===id),{kind:'raw',key})),match=recognizeColumn(values,recipes);
    if(!match.kind){toast(match.reason+' Puoi scegliere una regola dagli altri strumenti.');return;}
    const plan=match.kind==='criteria'?criteriaColumnPlan(s(),key,ids,match.recipe):normalizationPlan(s(),key,ids,match.recipe),labels=proposalLabels(plan);
    s().pendingOperation={kind:'column-normalization',step:s().step,changes:[],columnPlan:plan,overrides:{},excluded:[],paths:plan.columns.map(c=>c.path),labels,recognition:match.reason};save();render();
  }

  /** Name explicit destinations without merging access, audience and unknown source declarations. */
  function proposalLabels(plan){const labels={contacts:'Contatti normalizzati',hours:'Orari normalizzati',access:'Accesso',audience:'Destinatari',cost:'Costo dichiarato',delivery:'Modalità dichiarata',unassigned:'Criteri da assegnare'};return Object.fromEntries(plan.columns.map(col=>[col.path,labels[col.path]||col.path]));}

  /** Choose exact source parts for either a generic composition or the retained Helpinet summary. */
  function composeForm(){
    const draft=compositionDraft,headers=sourceHeaders(s()),helpinet=draft.mode==='helpinet-summary',formula=draft.mode==='formula';
    const options=value=>`<option value="">Scegli una colonna…</option>${headers.map(key=>`<option value="${esc(key)}" ${key===value?'selected':''}>${esc(key)}</option>`).join('')}`;
    const modeControl=`<label>Come comporre<select id="compose-mode"><option value="formula" ${formula?'selected':''}>Formula</option><option value="join" ${draft.mode==='join'?'selected':''}>Combina campi senza formula</option><option value="helpinet-summary" ${helpinet?'selected':''}>Ricetta di esempio · sintesi Helpinet</option></select></label>`;
    const formulaControl=`<label>Formula<textarea id="compose-formula" rows="6" spellcheck="false" placeholder='=CONCAT([nome];" — ";[tipologia_fonte])'>${esc(draft.formula||'')}</textarea></label><div class="row"><label>Inserisci un campo<select id="compose-source">${options('')}</select></label>${button('Inserisci campo nella formula','sheet-compose-insert','small-button')}${headers.includes('prestazioni_fonte')&&headers.includes('tipologia_fonte')?button('Inserisci esempio Helpinet','sheet-compose-example','quiet'):''}</div><small>Riferimenti: [nome colonna]. Testi fra virgolette. Argomenti separati da ;. Esempio: =TESTO.UNISCI(" · ";VERO;[nome];[ente])</small><details><summary>Funzioni disponibili</summary><p>CONCAT e &amp; uniscono testi. TESTO.UNISCI separa i valori e può saltare i vuoti. SE, SE.ERRORE e VAL.VUOTO gestiscono le alternative. VALORI estrae un percorso JSON; UNICI elimina ripetizioni; ANNULLA.SPAZI uniforma gli spazi. COLONNA("nome") è disponibile per intestazioni contenenti parentesi quadre. Confronti: =, &lt;&gt;, &lt;, &gt;, &lt;=, &gt;=.</p></details>`;
    const partsControl=`${helpinet?'<p>Elenca le prestazioni distinte e usa la tipologia solo se mancano. Questa è una ricetta facoltativa.</p>':'<p>I campi vuoti sono saltati. Ordine, etichette e separatore sono scelti da te.</p>'}<div class="compose-parts">${draft.parts.map((part,i)=>`<fieldset><legend>${helpinet?i===0?'Prestazioni · elenco JSON':'Tipologia · facoltativa':'Campo '+(i+1)}</legend><label>Colonna<select data-compose-part="${i}" data-compose-key="key">${options(part.key)}</select></label>${!helpinet?`<label>Testo prima<input data-compose-part="${i}" data-compose-key="prefix" value="${esc(part.prefix)}"></label><label>Testo dopo<input data-compose-part="${i}" data-compose-key="suffix" value="${esc(part.suffix)}"></label><details><summary>Campo annidato · facoltativo</summary><input data-compose-part="${i}" data-compose-key="path" value="${esc(part.path)}" placeholder="/nome"></details>${draft.parts.length>1?button('Rimuovi campo','sheet-compose-remove:'+i,'text-button'):''}`:''}</fieldset>`).join('')}</div>${!helpinet?button('Aggiungi campo','sheet-compose-add','quiet')+`<label>Separatore fra campi<input id="compose-separator" value="${esc(draft.separator==='\n'?'\\n':draft.separator)}"></label>`:''}`;
    modal('Componi colonna dai campi',`<p>${draft.ids.length} righe visibili. Scegli liberamente quali campi usare; il risultato sarà una nuova colonna.</p><label>Nome nuova colonna<input id="compose-name" maxlength="160" value="${esc(draft.name)}"></label>${modeControl}${formula?formulaControl:partsControl}`,button('Annulla','close')+button('Mostra anteprima nel foglio','sheet-compose-preview','primary'));
  }

  /** Escape a literal field reference without interpreting its text as formula code. */
  function formulaReference(key){return key.includes(']')?'COLONNA("'+key.replaceAll('"','""')+'")':'['+key+']';}

  /** Supply the existing summary as an editable formula example, never as a forced policy. */
  function helpinetFormula(){const offers=formulaReference('prestazioni_fonte'),kind=formulaReference('tipologia_fonte'),names=`ANNULLA.SPAZI(VALORI(${offers};"/nome"))`;return `=SE(VAL.VUOTO(${names});SE(VAL.VUOTO(${kind});"";CONCAT("Tipologia dichiarata: ";ANNULLA.SPAZI(${kind});"."));CONCAT("La fonte elenca: ";TESTO.UNISCI("; ";VERO;UNICI(${names}));"."))`;}

  /** Preserve the composition draft when adding, removing or changing recipe controls. */
  function readComposition(){
    compositionDraft.name=document.querySelector('#compose-name').value;const formula=document.querySelector('#compose-formula');if(formula)compositionDraft.formula=formula.value;
    const separator=document.querySelector('#compose-separator');if(separator)compositionDraft.separator=separator.value==='\\n'?'\n':separator.value;
    for(const input of document.querySelectorAll('[data-compose-part]'))compositionDraft.parts[Number(input.dataset.composePart)][input.dataset.composeKey]=input.value;
  }

  /** Stage composition through the same editable, persistent worksheet preview as magic. */
  function composePreview(){
    readComposition();if(compositionDraft.mode==='helpinet-summary'&&!compositionDraft.parts[0]?.key)throw Error('Scegli la colonna delle prestazioni.');const parts=compositionDraft.parts.filter(part=>part.key),plan=compositionPlan(s(),compositionDraft.ids,{mode:compositionDraft.mode,parts,separator:compositionDraft.separator,formula:compositionDraft.formula}),name=compositionDraft.name.trim()||'Colonna composta';
    s().pendingOperation={kind:'column-composition',step:s().step,changes:[],columnPlan:plan,overrides:{},excluded:[],paths:['composed'],labels:{composed:name},recognition:compositionDraft.mode==='formula'?'Formula sui soli campi scelti.':compositionDraft.mode==='helpinet-summary'?'Sintesi deterministica da prestazioni, con tipologia come ripiego.':'Composizione dai soli campi scelti.'};document.querySelector('#dialog').close();save();render();
  }

  /** Choose a new output or explicitly update a compatible existing derived column. */
  function targetControl(plan,path,targets){
    const candidates=(s().expandedColumns||[]).filter(c=>c.source===plan.key&&c.path===path);
    if(!candidates.length)return '';
    return `<label>Destinazione<select data-expansion-target="${esc(path)}"><option value="">Nuova colonna</option>${candidates.map(c=>`<option value="${esc(c.key)}" ${targets?.[path]?.key===c.key?'selected':''}>Aggiorna ${esc(c.key)}</option>`).join('')}</select></label><small>Solo righe incluse; correzioni manuali conservate.</small>`;
  }
  /** Validate manual structured corrections before any derived column can be created. */
  function validateColumnEdits(plan,paths,ids,corrections){
    for(const path of paths.filter(p=>['contacts','hours'].includes(p)&&plan.recipe))for(const id of ids){
      if(!Object.hasOwn(corrections[path]||{},id))continue;const value=corrections[path][id];let items;
      try{items=JSON.parse(value);if(!Array.isArray(items)||items.some(item=>!item||typeof item!=='object'||Array.isArray(item)||path==='contacts'&&(!item.tipo||!item.value)))throw Error();}catch{throw Error(`Riga ${id}: completa i campi di ${path==='contacts'?'Contatti':'Orari'}, oppure rimuovi la voce.`);}
      const check=normalizeCell(value,normalizationRecipe(path==='contacts'?'contacts':'hours'));if(check.issues.length)throw Error(`Riga ${id}: ${check.issues.join(' · ')}`);
    }
  }

  /** Atomically accept the inline preview while preserving untouched source and working columns. */
  function confirmColumnPreview(){
    const p=pending(),plan=p.columnPlan,ids=plan.ids.filter(id=>!p.excluded.includes(id));if(!ids.length)throw Error('Includi almeno una riga.');
    validateColumnEdits(plan,p.paths,ids,p.overrides);
    const draft={...s(),pendingOperation:null,log:[...s().log]},added=applyColumnExpansion(draft,plan,p.paths,p.labels,p.overrides,p.excluded,p.targets);
    if(p.fromColumnMenu){columnPreviewDraft=null;document.querySelector('#dialog').close();}
    s().rows=draft.rows;s().pairs=draft.pairs;s().scanned=draft.scanned;s().expandedColumns=draft.expandedColumns;s().normalized=draft.normalized;s().log=draft.log;s().pendingOperation=null;save();render();toast(`${added.length} ${added.length===1?'colonna creata':'colonne create'} accanto alla fonte.`);
  }

  /** Keep magic acceptance and cancellation in the sheet beside the proposed columns. */
  function columnPreviewBar(){
    const p=pending(),plan=p.columnPlan,included=plan.ids.length-p.excluded.length,issues=Object.values(plan.issues).reduce((n,v)=>n+v.length,0),kind=plan.recipe?.kind;
    const title=plan.operation==='composition'?'Composizione':{contacts:'Contatti',hours:'Orari',criteria:'Accesso e destinatari'}[kind]||'Colonne';
    const linked=kind==='criteria'?`<label class="criteria-companion">Dettagli collegati<select id="magic-companion"><option value="">Nessuna colonna · conserva i codici</option>${sourceHeaders(s()).filter(key=>key!==plan.key).map(key=>{const score=plan.companionCandidates?.find(c=>c.key===key);return `<option value="${esc(key)}" ${plan.companion===key?'selected':''}>${esc(key)}${score?' · '+score.matches+' chiavi corrispondenti':''}</option>`;}).join('')}</select></label>${plan.companionAmbiguous?'<small class="warning-text">Più colonne di dettagli corrispondono: scegli quella da collegare.</small>':''}`:'';
    return `<div class="sheet-preview-bar column-preview-bar"><div><b>✦ Anteprima nel foglio · ${title}</b><span>${esc(p.recognition)} ${included}/${plan.ids.length} righe incluse${issues?' · '+issues+' segnalazioni da controllare':''}. Modifica le proposte prima di confermare.</span>${linked}<small class="extraction-coverage">${esc(coverageText(extractionCoverage(s(),plan)))}</small></div><div class="row">${p.fromColumnMenu?button('← Indietro','sheet-column-preview-back','quiet'):''}${button('Annulla anteprima','sheet-cancel')}${button('Conferma colonne','sheet-confirm','primary',!included||!p.paths.length?'disabled':'')}</div></div>`;
  }

  /** Start a local operation on visible selected rows, or all visible rows if unselected. */
  function openExpansion(key){
    ui().columnToolsOpen=false;document.querySelector('[data-column-tools]')?.removeAttribute('open');
    if(live.isBusy())throw Error('Attendi il termine dell’operazione in corso.');
    live.cancelPendingSuggestions?.();
    const ids=active().map(r=>r.id),chosen=picked().filter(c=>(c.spec==='raw:'+key||c.kind==='field'&&s().mapping[c.key]===key)&&ids.includes(c.id)).map(c=>c.id);
    expansionTargets={};expansionDraft={key,ids:[...new Set(chosen.length?chosen:ids)]};expansion=null;overrides={};excluded=[];
    const help=presetKeys(key).length?`<details><summary>Esempi facoltativi per questa fonte</summary><div class="row">${presetKeys(key).map(id=>button(presets[id].label,'sheet-expand-preset:'+id,'quiet')).join('')}</div></details>`:'';
    let paths=[],pathError='';try{paths=columnJSONPaths(s(),key,expansionDraft.ids);}catch(error){pathError=error.message;}
    modal('Trasforma colonna',`<p><b>${esc(key)}</b> · ${expansionDraft.ids.length} righe visibili${chosen.length?' selezionate':''}. Elaborazione locale, senza IA.</p><label>Operazione<select id="expand-mode"><option value="json">Separa i campi di un oggetto JSON</option><option value="project">Estrai un campo da oggetti o elenchi</option><option value="true-keys">Elenca le chiavi con valore true</option><option value="separator">Dividi il testo per separatore</option><option value="text">Pulisci o sostituisci testo</option></select></label><div data-transform-options="project" hidden><label>Informazione da estrarre<select id="expand-path-choice"><option value="">Scegli un campo trovato nei dati…</option>${paths.map(item=>`<option value="${esc(item.path)}">${esc(item.path.slice(1).split('/').map(part=>part.replaceAll('~1','/').replaceAll('~0','~')).join(' › '))} · ${esc(item.example)}</option>`).join('')}<option value="__manual__">Inserisci un percorso manualmente…</option></select></label>${pathError?`<p>${esc(pathError)}</p>`:''}<details id="expand-manual"><summary>Percorso manuale · avanzato</summary><label>Percorso<input id="expand-path" placeholder="/nome oppure /traduzioni/it"></label></details><small>Negli elenchi il campo viene letto in ogni elemento. Valori mancanti restano assenti; non viene scelta automaticamente un’altra lingua.</small></div><div data-transform-options="separator" hidden><label>Separatore<input id="expand-separator" value=";" placeholder="; oppure \\n per nuova riga, \\t per tab"></label></div><div data-transform-options="true-keys" hidden><p>Crea una sola lista ordinata con le chiavi effettivamente true. False e valori assenti non diventano affermazioni.</p></div><div data-transform-options="text" hidden><label>Regola<select id="expand-text-operation"><option value="spaces">Togli spazi iniziali/finali e uniforma spazi ripetuti</option><option value="trim">Togli solo spazi iniziali e finali</option><option value="replace">Trova e sostituisci testo letterale</option></select></label><div id="expand-replace-options" hidden><label>Trova<input id="expand-search"></label><label>Sostituisci con<input id="expand-replacement"></label><small>La sostituzione è letterale, distingue maiuscole/minuscole e si applica a tutte le occorrenze.</small></div></div>${help}<p>Il risultato sarà una nuova colonna modificabile nella mappatura. Originali e correzioni manuali restano conservati.</p>`,button('Annulla','close')+button('Mostra anteprima','sheet-expand-preview','primary'));
    updateTransformOptions();
  }

  /** Keep only the controls relevant to the selected generic transformation visible. */
  function updateTransformOptions(){const mode=document.querySelector('#expand-mode')?.value;document.querySelectorAll('[data-transform-options]').forEach(el=>el.hidden=el.dataset.transformOptions!==mode);const replace=document.querySelector('#expand-replace-options');if(replace)replace.hidden=document.querySelector('#expand-text-operation').value!=='replace';}

  /** Enable confirmation only for an explicit, bounded output selection. */
  function updateExpansionSelection(){const count=document.querySelectorAll('[data-expand-index]:checked').length,submit=document.querySelector('[data-action="sheet-expand-confirm"]'),status=document.querySelector('#expand-selection-status');if(submit)submit.disabled=count<1||count>32;if(status)status.textContent=count+(count===1?' colonna selezionata':' colonne selezionate')+(count>32?' · massimo 32 per operazione':'');}

  /** Configure reusable deterministic recipes before any values are produced. */
  function openNormalizer(key){
    openExpansion(key);const options=recipes.map((r,i)=>`<option value="saved:${i}">${esc(r.name)} · salvata</option>`).join('');
    modal('Normalizza colonna',`<p><b>${esc(key)}</b> · ${expansionDraft.ids.length} righe. Le regole lavorano sulla struttura dei valori, indipendentemente dal nome del CSV.</p><label>Regola<select id="normalize-kind"><option value="contacts">Contatti</option><option value="hours">Orari</option><option value="criteria">Criteri e destinatari</option>${options}</select></label><label>Nome della regola<input id="normalize-name" maxlength="100" value="Contatti"></label><label>Colonna con i dettagli dei criteri · facoltativa<select id="normalize-companion"><option value="">Nessuna</option>${sourceHeaders(s()).filter(k=>k!==key).map(k=>`<option>${esc(k)}</option>`).join('')}</select></label><details><summary>Adatta la regola ad altri formati</summary><p>Modifica gli alias dei campi, i giorni o il dizionario dei criteri. Nessun codice viene eseguito.</p><textarea id="normalize-settings" rows="12" spellcheck="false">${esc(JSON.stringify(normalizationRecipe('contacts'),null,2))}</textarea></details><p>I valori non riconosciuti sono segnalati per riga. Nessun orario mancante diventa chiusura; nessun flag false diventa un requisito opposto.</p>`,button('Annulla','close')+button('Mostra anteprima','sheet-normalize-preview','primary'));
  }

  /** Show every output cell, with independent manual edits and row exclusion before application. */
  function previewEditor(col,index,id,value,label){
    const typed=!!activePlan()?.recipe&&['contacts','hours'].includes(col.path);
    const textarea=`<textarea data-expand-value="${index}" data-expand-id="${id}" rows="3" aria-label="Riga ${id}, ${esc(label)}">${esc(value)}</textarea>`;
    if(!typed)return textarea;
    let items;try{items=JSON.parse(value||'[]');if(!Array.isArray(items))throw Error();}catch{return textarea;}
    const choices=col.path==='contacts'?{tipo:[['phone','Telefono'],['email','Email'],['website','Sito web'],['whatsapp','WhatsApp'],['other','Altro']]}:{day:[['monday','Lunedì'],['tuesday','Martedì'],['wednesday','Mercoledì'],['thursday','Giovedì'],['friday','Venerdì'],['saturday','Sabato'],['sunday','Domenica']]};
    const keys=col.path==='contacts'?['tipo','value','label']:['day','from','to','label'],titles={tipo:'Canale',value:'Recapito',label:'Etichetta · facoltativa',day:'Giorno',from:'Dalle',to:'Alle'};
    return `<div class="typed-preview-items">${items.map((item,n)=>`<fieldset><legend>${col.path==='contacts'?'Recapito':'Intervallo'} ${n+1}</legend>${keys.map(key=>`<label>${titles[key]}${choices[key]?`<select data-typed-col="${index}" data-typed-id="${id}" data-typed-item="${n}" data-typed-key="${key}">${choices[key].map(([v,name])=>`<option value="${v}" ${item[key]===v?'selected':''}>${name}</option>`).join('')}</select>`:`<input data-typed-col="${index}" data-typed-id="${id}" data-typed-item="${n}" data-typed-key="${key}" ${['from','to'].includes(key)?'type="time"':''} value="${esc(item[key]||'')}">`}</label>`).join('')}${col.path==='hours'?`<label><input type="checkbox" data-typed-col="${index}" data-typed-id="${id}" data-typed-item="${n}" data-typed-key="end_next_day" ${item.end_next_day?'checked':''}>Termina il giorno successivo</label>`:''}${button('Rimuovi',`sheet-preview-remove:${index}:${id}:${n}`,'text-button')}</fieldset>`).join('')}${button(col.path==='contacts'?'Aggiungi recapito':'Aggiungi intervallo',`sheet-preview-add:${index}:${id}`,'small-button')}</div><details class="preview-json"><summary>Formato strutturato · avanzato</summary>${textarea}</details>`;
  }

  /** Refresh a single typed editor, leaving other row edits and output choices intact. */
  function updateTypedEditor(index,id,items,rebuild=false){
    const col=activePlan().columns[index],value=JSON.stringify(items),corrections=edits();corrections[col.path]??={};corrections[col.path][id]=value;
    const textarea=[...document.querySelectorAll('[data-expand-value]')].find(el=>el.dataset.expandValue===String(index)&&el.dataset.expandId===String(id));if(!textarea)return;
    const cell=textarea.closest('td');
    if(rebuild){const host=textarea.closest('.inline-cell-editor');if(host){host.innerHTML='<summary>Modifica</summary>'+previewEditor(col,index,id,value,col.path);cell.querySelector('[data-expand-render]').innerHTML=renderCellValue(col.path,value,esc);}else cell.innerHTML=previewEditor(col,index,id,value,col.path)+`<div data-expand-render="${index}:${id}">${renderCellValue(col.path,value,esc)}</div>`;}
    else {textarea.value=value;cell.querySelector('[data-expand-render]').innerHTML=renderCellValue(col.path==='contacts'?'phone':col.path,value,esc);}
  }

  /** Build a row-by-row editable preview rather than showing only one sample per output. */
  function renderExpansionPreview(){
    const single=expansion.columns.length===1,labels={contacts:'Contatti',hours:'Orari',access:'Accesso',audience:'Destinatari',cost:'Costo dichiarato',delivery:'Modalità dichiarata',unassigned:'Criteri da assegnare',unrecognized:'Da correggere'};
    const renderValue=(path,value)=>renderCellValue(path==='contacts'?'phone':path,value,esc);
    modal('Anteprima trasformazione',`<p class="extraction-coverage">${esc(coverageText(extractionCoverage(s(),expansion)))}</p><p>${expansion.ids.length} righe · ${expansion.columns.length} ${expansion.columns.length===1?'colonna risultante':'colonne risultanti'}. Modifica i valori prima di creare le colonne. Le correzioni valgono soltanto per questa elaborazione.</p><div class="row">${!single?button('Seleziona tutte','sheet-expand-all','quiet',expansion.columns.length>32?'disabled':'')+button('Deseleziona tutte','sheet-expand-none','quiet'):''}<b id="expand-selection-status" role="status"></b></div><div class="table-scroll expansion-preview"><table style="min-width:${200+expansion.columns.length*320}px"><thead><tr><th>Includi riga / fonte</th>${expansion.columns.map((col,i)=>`<th><label><input type="checkbox" data-expand-index="${i}" aria-label="Crea colonna ${esc(col.path||'valore')}" ${single?'checked':''}>${esc(labels[col.path]||col.path||'Valore')}</label><input data-expand-name="${i}" maxlength="160" aria-label="Nome colonna ${esc(col.path||'valore')}" placeholder="${esc(expansion.key+' → '+(labels[col.path]||col.path||'valore'))}">${targetControl(expansion,col.path,expansionTargets)}</th>`).join('')}</tr></thead><tbody>${expansion.ids.map(id=>`<tr><th><label><input type="checkbox" data-expand-row="${id}" checked>Riga ${id}</label><details><summary>Fonte</summary><pre>${esc(sourceValue(s(),s().rows.find(r=>r.id===id),{kind:'raw',key:expansion.key}))}</pre></details>${(expansion.issues?.[id]||[]).map(issue=>`<p class="warning-text">${esc(issue)}</p>`).join('')}</th>${expansion.columns.map((col,i)=>{const value=col.values[id]??'';return `<td>${previewEditor(col,i,id,value,labels[col.path]||col.path||'valore')}<div data-expand-render="${i}:${id}">${renderValue(col.path,value)||'<em>Vuoto</em>'}</div></td>`;}).join('')}</tr>`).join('')}</tbody></table></div>${expansion.recipe?'<label class="radio"><input type="checkbox" id="normalize-save-rule">Salva questa regola per riutilizzarla anche con altri CSV</label>':''}<p>Le righe escluse o fuori ambito restano vuote nelle nuove colonne. La fonte originale è conservata.</p>`,button('Annulla','close')+button('Crea colonne selezionate','sheet-expand-confirm','primary',single?'':'disabled'));
    updateExpansionSelection();
  }

  /** Preview outputs, preselecting a single result rather than requiring a redundant checkbox. */
  function previewExpansion(){
    const mode=document.querySelector('#expand-mode').value,typed=document.querySelector('#expand-separator').value;
    const separator=typed==='\\n'?'\n':typed==='\\t'?'\t':typed,path=document.querySelector('#expand-path').value.trim();
    if(mode==='project'&&!path)throw Error('Scegli l’informazione da estrarre dall’elenco, oppure inserisci un percorso.');
    expansion=columnExpansionPlan(s(),expansionDraft.key,expansionDraft.ids,{mode,separator,path,textOperation:document.querySelector('#expand-text-operation').value,search:document.querySelector('#expand-search').value,replacement:document.querySelector('#expand-replacement').value});
    const single=expansion.columns.length===1;
    renderExpansionPreview();
    updateExpansionSelection();
  }

  /** Identify exactly which chosen cells feed extraction, cleanup or association. */
  function scope(kind){
    const visible=new Set(active().map(r=>r.id));
    const cells=picked().filter(c=>visible.has(c.id));
    if(kind==='extraction')return cells.filter(c=>c.spec===ui().source);
    if(kind==='organizations')return cells.filter(c=>c.spec==='field:organization');
    return cells.filter(c=>c.kind==='field').map(c=>({id:c.id,field:c.key}));
  }

  /** Render a fixed-size scope summary; no implicit expansion to the entire dataset. */
  function selectionInfo(){const cells=picked(),visible=new Set(active().map(r=>r.id)),hidden=cells.filter(c=>!visible.has(c.id)).length;return {label:cells.length?cells.length+(cells.length===1?' cella selezionata':' celle selezionate'):'Seleziona dove lavorare',help:'Clic: cella · intestazione: colonna · trascina o Maiusc: intervallo · Ctrl/⌘: aggiungi · Apri: valore completo'+(hidden?` · ${hidden} celle fuori filtro escluse dalle operazioni`:'')};}
  function selectionBar(){const info=selectionInfo();return `<div class="wand-selection"><span class="wand-icon">✦</span><div><b data-selection-label>${info.label}</b><details><summary>Aiuto selezione</summary><span data-selection-help>${info.help}</span></details></div>${button('Deseleziona','sheet-clear','quiet',pending()?'disabled':'')}</div>`;}


  /** Keep original values and proposed field associations together in one worksheet. */
  function mapping(){return `<div class="mapping-view-bar"><div class="view-switch row">${button('Foglio · Mapping','sheet-mapping-view',ui().mappingMode?'active':'',pending()?'disabled':'')}${button('Dati consolidati','sheet-working-view',!ui().mappingMode?'active':'',pending()||live.isBusy()?'disabled':'')}</div><span>${ui().mappingMode?'Associa solo le colonne già pronte. Puoi farlo anche dopo le trasformazioni.':'Lavora sulle colonne originali o derivate. Le associazioni EGI sono facoltative.'}</span>${ui().mappingMode?button('Suggerisci associazioni mancanti','sheet-suggest-mapping','quiet',pending()?'disabled':'')+button('Conferma associazioni','apply-mapping','primary',pending()?'disabled':''):''}</div>`;}

  /** Stage a one-to-one association without changing confirmed values or mappings. */
  function updateMapping(key,field){if(pending())throw Error('Conferma o annulla l’anteprima.');for(const target of Object.keys(s().mappingDraft))if(s().mappingDraft[target]===key)s().mappingDraft[target]='';if(field)s().mappingDraft[field]=key;save();render();}

  /** Apply all staged associations and return to the consolidated worksheet. */
  function commitMapping(){applyMapping(s(),s().mappingDraft||s().mapping);ui().mappingMode=false;ui().selection=[];ui().columnFilters={};ui().problemFilter='';}

  /** Render association controls in the column header above its original cell values. */
  function headerMapping(col){if(s().step!==10||!col.spec.startsWith('raw:'))return '';const key=decode(col.spec).key;return `<label class="header-mapping">↓ Campo EGI<select data-map="${esc(key)}" aria-label="Associa ${esc(key)}" ${pending()?'disabled':''}><option value="">Non associare</option>${Object.entries(fields).map(([k,l])=>`<option value="${k}" ${s().mappingDraft[k]===key?'selected':''}>${l}</option>`).join('')}</select></label>`;}

  /** Attach one instruction and an optional example to the chosen source selection. */
  function extractionToolbar(){const source=decode(ui().source);return `<div class="sheet-command instruction-command"><div class="instruction-source"><b>✦ Lavora sulla selezione</b><small>Colonna selezionata: ${esc(source.kind==='field'?fields[source.key]||source.key:source.key)}</small><small>${scope('extraction').length} celle visibili selezionate</small>${button('Seleziona colonna completa','sheet-source-column','small-button',pending()?'disabled':'')}</div><div class="extraction-fields">${live.controls()}</div><div class="row">${button('Estrai','live-prepare','primary',pending()||live.isBusy()?'disabled':'')}${button('Contesto IA','context','quiet')}</div><details class="extraction-options"><summary>Istruzioni ed esempio · facoltativi</summary><label>Istruzioni<textarea id="sheet-instruction" rows="2" ${pending()?'disabled':''}>${esc(ui().instruction)}</textarea></label><label>Primo esempio<textarea id="sheet-example" rows="2" ${pending()?'disabled':''}>${esc(ui().example)}</textarea></label></details><small class="operation-scope">Estrai prepara un preventivo per tutta la selezione. Conferma costo e invio prima di chiamare Luna. Le proposte compaiono in verde e richiedono conferma dei valori.</small></div>`;}


  /** Show pending work directly above the same sheet with explicit accept/cancel. */
  function previewBar(){const p=pending();if(!p)return '';if(p.columnPlan)return columnPreviewBar();const enabled=p.changes.filter(c=>c.included!==false).length;return `<div class="sheet-preview-bar"><div><b>${p.kind==='composition'?'Descrizioni composte · elaborazione locale · ': 'Anteprima nel foglio · '}${enabled} di ${p.changes.length} valori selezionati</b><span>Le celle evidenziate sono proposte da confermare; il verde indica conformità tecnica. I campi senza estratti restano vuoti: nessuna informazione viene inventata.</span>${p.requestedFields?`<div class="proposed-schema">${p.requestedFields.map(k=>`<span>${fields[k]} → ${contractLabels[k]} · ${p.changes.filter(c=>c.field===k).length} valori</span>`).join('')}</div>`:''}</div><div class="row">${button('Includi tutte le proposte visibili','sheet-include-visible','quiet')}${button('Annulla anteprima','sheet-cancel')}${button(enabled?'Conferma '+enabled+(enabled===1?' valore':' valori'):'Conferma solo i campi','sheet-confirm','primary',!enabled&&!p.requestedFields?.length?'disabled':'')}</div></div>`;}

  /** Apply independent header filters and a selected diagnostic to visible rows. */
  function foreignFilters(){return withinRender('foreignFilters',()=>{const other=linkedState();return other&&hasWorksheetFilters(other.sheetUI)?{state:other,rows:new Map(other.rows.map(row=>[row.id,row])),specs:visibleWorksheetSpecs(other),quality:createQualityReader(other)}:null;});}
  function matchesFilters(row,except){
    const other=foreignFilters(),foreignRow=other?.rows.get(row.id);
    if(other&&(!foreignRow||!matchesWorksheetFilters(other,foreignRow)))return false;
    return matchesWorksheetFilters({state:s(),ui:ui(),specs:columns().filter(col=>!col.spec.startsWith('preview:')).map(col=>col.spec),quality},row,{except,candidate:filterPreview?{[filterPreview.spec]:filterPreview.candidate}:undefined});
  }
  /** Place per-column filters in the header beside the selectable column title. */
  function columnFilter(col){const f=ui().columnFilters[col.spec]||{mode:'all',query:''};return button('<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 4h18l-7 8v7l-4 2v-9z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>','sheet-column-filter-open:'+encodeURIComponent(col.spec),'column-filter-button'+(f.mode!=='all'||f.query||f.values?' is-active':''),`aria-label="Filtra ${esc(col.label)}" ${pending()?'disabled':''}`);}
  /** Keep filtered-out selections visible as a count and excluded from all operations. */
  function filterSummary(){const countFilters=Object.entries(ui().columnFilters||{}).filter(([,filter])=>['contract-conforming','contract-empty','problems'].includes(filter.mode)).map(([spec,filter])=>(fields[decode(spec).key]||decode(spec).key)+' · '+({'contract-conforming':'Conformi','contract-empty':'Vuoti',problems:'Problemi'}[filter.mode])).join(' · '),facet=ui().contractFacet,hidden=!searchQuery()&&!hasWorksheetFilters(ui())&&!foreignFilters();return `<div class="sheet-filter-summary" ${hidden?'hidden':''}><span>${foreignFilters()?'Filtri condivisi dall’altra vista · ':''}${countFilters?esc(countFilters)+' · ':''}${facet?esc(fields[facet.key]+' · '+diagnosticLabels[facet.metric])+' · ':''}${ui().qualityFilters?.length?esc(ui().qualityFilters.map(c=>c==='yellow'?'Gialli':'Rossi').join(' o '))+' · ':''}${searchQuery()?'Ricerca «'+esc(searchQuery())+'» · ':''}${active().length} righe visibili su ${s().rows.filter(r=>!r.mergedInto).length}</span>${button('Rimuovi filtri del foglio','sheet-filters-clear','text-button',pending()?'disabled':'')}</div>`;}

  /** Report mapping coverage before data transformation, including where to look for missing fields. */
  function coverageView(){if(!s().rows.length)return '';const snapshot=s().step===10?{...s(),mapped:false,mapping:s().mappingDraft}:s();const items=coverage(snapshot),mapped=items.filter(x=>x.key).length;return `<details class="contract-coverage"><summary>Copertura del contratto · ${mapped} campi mappati su ${items.length} · ${items.filter(x=>!x.filled).length} senza valori</summary><p>Campi EGI: offerta, organizzazione, sede e condizioni. Questa è copertura informativa, non un elenco di campi tutti obbligatori. ${snapshot.mapped?'Valori di lavoro attuali.':'Prima lettura delle associazioni suggerite, da confermare.'}</p><div class="coverage-grid">${items.map(x=>`<div class="coverage-item ${!x.filled?'uncovered':''}"><b>${fields[x.field]}</b><small>EGI · ${contractLabels[x.field]}</small><span>${x.key?'← '+esc(x.key):s().extraFields?.includes(x.field)?'Campo creato, senza colonna diretta':'Nessuna colonna associata'} · ${x.filled}/${x.total} valori</span>${x.hints.length?`<em>Cerca in ${x.hints.map(h=>'«'+esc(h.key)+'» ('+h.count+' indizi)').join(', ')}</em>`:!x.filled?'<em>Nessun indizio riconosciuto nel file</em>':''}</div>`).join('')}</div><p>Posizione e tassonomia saranno prodotte separatamente nei passi 5.1 e 5.2.</p></details>`;}
  /** Diagnose absences before cleanup so formatting is never mistaken for completion. */
  function diagnostics(prefix='sheet-problem',current=ui().problemFilter){const problems=datasetProblems(s()),groups={};for(const p of problems)groups[p.code]??={label:p.label,count:0,repairable:p.repairable},groups[p.code].count++;return `<section class="dataset-diagnostics"><h3>Problemi rilevati nel dataset</h3><p>I dati assenti o incompleti richiedono una fonte o una decisione. La pulizia può uniformare i valori già presenti.</p><div class="diagnostic-groups">${Object.entries(groups).map(([code,g])=>button(`${g.count} · ${g.label}${g.repairable?' · pulibile':' · da completare'}`,`${prefix}:${code}`,current===code?'active':'')).join('')||'<span>Nessun problema riconosciuto dalle verifiche dimostrative.</span>'}</div></section>`;}

  /** Share column status aggregates between full renders and display-only row updates. */
  function columnStatus(col,visible){
    let green=0,blue=0,red=0,yellow=0,neutral=0,plain=0,empty=0;const spec=decode(col.spec),counts={total:visible.length,conforming:0,problems:0,empty:0};
    for(const row of visible){const q=quality.column(row,col.spec);if(q.color==='green')green++;else if(q.color==='blue')blue++;else if(q.color==='red')red++;else if(q.color==='neutral')neutral++;else if(q.color==='plain')plain++;else yellow++;const absent=emptyCell(sourceValue(s(),row,spec));if(absent)empty++;counts[contractCellBucket(sourceValue(s(),row,spec),q.color)]++;}
    return {green,blue,red,neutral,empty,counts,color:!visible.length?'plain':red?'red':yellow?'yellow':blue?'blue':plain?'plain':neutral===visible.length?'neutral':'green',title:(mode()==='contract'?fieldNote(spec.key)+' · ':'')+col.key+' · '+green+'/'+visible.length+' conformi · '+blue+' assenze accettate nelle righe visibili · '+red+' errori · '+neutral+' non applicabili',label:mode()==='contract'?(visible.length-empty)+' valorizzati · '+empty+' vuoti':plain===visible.length?(visible.length?'Vuoti · '+empty+'/'+visible.length:'Nessuna riga'):green+'/'+visible.length+' conformi'+(blue?' · '+blue+' assenze accettate':''),countTitle:green+' conformi · '+blue+' assenze accettate · '+empty+' vuoti su '+visible.length};
  }
  /** Partition visible contract cells without equating technical conformity with human review. */
  function contractColumnCounts(counts,col){
    const modes={conforming:'contract-conforming',problems:'problems',empty:'contract-empty'},labels={total:'Totale',conforming:'Conformi',problems:'Problemi',empty:'Vuoti'},filter=ui().columnFilters[col.spec];
    return Object.entries(labels).map(([key,label])=>{const on=key==='total'?!filter:filter?.mode===modes[key];return button(`<span class="column-count-label">${label}</span><b>${counts[key]}</b>`,`sheet-contract-count:${key}:${encodeURIComponent(col.spec)}`,key==='total'?'column-count-total':'column-count-badge '+key,`data-column-count="${key}" aria-label="Filtra ${esc(col.label)}: ${label}, ${counts[key]} righe" aria-pressed="${on}" title="${key==='total'?'Rimuovi il filtro di questa colonna':'Mostra '+label.toLowerCase()+' di questa colonna. Riclicca per rimuovere.'}" ${pending()?'disabled':''}`);}).join('');
  }
  /** Compare a proposed or just-applied value to its previous value within the destination cell. */
  /** Offer current parser candidates in an empty applied cell without committing or replacing data. */
  function cellProposal(row,spec){
    if(pending())return null;const source=decode(spec),column=s().expandedColumns?.find(col=>col.key===(source.kind==='field'?s().mapping[source.key]:source.key));
    const field=source.kind==='field'?(source.key==='phone'?'contacts':source.key):column?.path;
    if(!['hours','contacts'].includes(field)||!column?.common||!emptyCell(sourceValue(s(),row,source)))return null;
    return withinRender('proposal:'+token(row.id,spec),()=>{try{const value=readCommonProposal(s(),row,column);return emptyCell(value)?null:{field,value,columnKey:column.key};}catch{return null;}});
  }
  let virtualGrid;const virtualHeights=new Map();
  function table(){
    const cols=columns(),visible=active(),chosen=selected(),p=pending(),last=lastOperation(),plan=p?.columnPlan;
    const problemCells=new Set(s().step===4?datasetProblems(s()).map(item=>`${item.id}:${item.field}`):[]),selectedRows=new Set(picked().map(c=>c.id));
    const proposed=(col,id)=>p.overrides[col.path]?.[id]??col.values[id]??'';
    const headers=cols.map(col=>{
      const spec=decode(col.spec);
      if(spec.kind==='preview'){
        const output=plan.columns[Number(spec.key)],ids=plan.ids.filter(id=>!p.excluded.includes(id)),empty=ids.filter(id=>emptyCell(proposed(output,id))).length;
        return `<th class="preview-column-header"><span>✦ Proposta ${plan.columns.length>1?`<input type="checkbox" data-column-path="${esc(output.path)}" ${p.paths.includes(output.path)?'checked':''} aria-label="Crea ${esc(p.labels[output.path])}">`:''}</span><label>Nome nuova colonna<input data-preview-name="${esc(output.path)}" value="${esc(p.labels[output.path])}" maxlength="160"></label>${targetControl(plan,output.path,p.targets)}<small>Vuoti ${empty} / ${ids.length}</small></th>`;
      }
      const derived=spec.kind==='raw'&&!s().headers.includes(spec.key),status=columnStatus(col,visible);
      return `<th data-column-spec="${esc(col.spec)}" data-quality="${status.color}" title="${esc(status.title)}" class="${derived?'derived-column-header':''}"><button draggable="${!p}" title="Trascina per spostare la colonna" class="column-selector ${visible.length&&visible.every(row=>chosen.has(token(row.id,col.spec)))?'column-selected':''}" data-sheet-column="${esc(col.spec)}" ${p?'disabled':''} aria-label="Seleziona colonna ${esc(col.label)}"><span>${esc(col.label)}</span>${col.contractLabel?`<small class="column-source-name">Associata a: ${esc(col.contractLabel)}</small>`:spec.kind==='field'&&s().mapping[spec.key]?`<small class="column-source-name">← ${esc(s().mapping[spec.key])}</small>`:''}${mode()==='contract'?'':`<span class="column-empty-count" title="${esc(status.countTitle)}">${esc(status.label)}</span>`}</button>${button('⋯','sheet-column-menu:'+encodeURIComponent(col.spec),'column-menu-button',`aria-label="Comandi colonna ${esc(col.label)}" ${p?'disabled':''}`)}${button(ui().sort?.spec===col.spec?(ui().sort.direction==='asc'?'↑':'↓'):'↕','sheet-column-sort-menu:'+encodeURIComponent(col.spec),'column-sort-button',`aria-label="Ordina ${esc(col.label)}" ${p?'disabled':''}`)}${headerMapping(col)}${columnFilter(col)}${mode()==='contract'?`<div class="contract-column-counts" aria-label="Conteggi ${esc(col.label)}" title="Righe visibili; i problemi hanno precedenza sui vuoti.">${contractColumnCounts(status.counts,col)}</div>`:''}</th>`;
    }).join('');
    const renderRow=row=>{
      chosen.clear();for(const key of selected())chosen.add(key);
      const rowControl=plan?plan.ids.includes(row.id)?`<input type="checkbox" data-column-row="${row.id}" ${p.excluded.includes(row.id)?'':'checked'} aria-label="Includi proposta riga ${row.id}">`:'':`<input type="checkbox" data-sheet-check-row="${row.id}" ${selectedRows.has(row.id)?'checked':''} ${p?'disabled':''} aria-label="Includi riga ${row.id} nella selezione">`;
      const cells=cols.map(col=>{
        const spec=decode(col.spec);
        if(spec.kind==='preview'){
          if(!plan.ids.includes(row.id))return '<td class="wand-cell outside-preview">Fuori selezione</td>';
          const index=Number(spec.key),output=plan.columns[index],value=proposed(output,row.id),excluded=p.excluded.includes(row.id)||!p.paths.includes(output.path);
          return `<td class="wand-cell proposed-cell ${excluded?'rejected-cell':''}" data-preview-coordinate="${index}:${row.id}"><div data-expand-render="${index}:${row.id}" class="inline-preview-tags">${renderCellValue(output.path,value,esc)||'<i>vuoto</i>'}</div>${!excluded?`<details class="inline-cell-editor"><summary>Modifica</summary>${previewEditor(output,index,row.id,value,p.labels[output.path])}</details>`:'<small>Proposta esclusa</small>'}${(plan.issues[row.id]||[]).map(issue=>`<p class="warning-text">${esc(issue)}</p>`).join('')}</td>`;
        }
        const value=sourceValue(s(),row,spec),change=p?.changes.find(c=>c.id===row.id&&spec.kind==='field'&&c.field===spec.key),applied=!p&&spec.kind==='field'?last?.changes.find(c=>c.id===row.id&&c.field===spec.key&&row.values[c.field]===c.after):null,original=spec.kind==='field'?row.evidence[spec.key]?.value:null;
        const recent=change||applied,q=quality.column(row,col.spec),suggested=cellProposal(row,col.spec);const detailAvailable=spec.kind==='field'||(spec.kind==='raw'&&s().expandedColumns?.some(c=>c.key===spec.key));
        const content=suggested?`<span class="cell-suggested"><small>Proposta da verificare · non ancora applicata</small>${renderCellValue(suggested.field,suggested.value,esc)}</span>`:recent?`${recent.before!==recent.after?`<span class="cell-was">${renderCellValue(spec.key,recent.before,esc)||'vuoto'}</span>`:''}<span class="cell-now">${renderCellValue(spec.key,recent.after,esc)||'vuoto'}</span><span class="cell-tag">${change?'Proposta':'Confermato'}</span>`:`<span class="cell-now">${renderCellValue(spec.key,value,esc)||'<i>vuoto</i>'}</span>${original&&!emptyCell(original)&&original!==value?`<span class="cell-origin">Fonte: ${esc(original)}</span>`:''}`;
        return `<td data-quality="${q.color}" title="${qualityLabels[q.color]} · ${esc(q.reason)} · ${q.reviewed?'Verifica umana attuale':'Verifica umana da eseguire'}" class="wand-cell ${ui().expandedCell===token(row.id,col.spec)?'cell-expanded':''} ${problemCells.has(`${row.id}:${spec.key}`)?'problem-cell':''} ${chosen.has(token(row.id,col.spec))?'cell-selected':''} ${change?(change.included!==false?'proposed-cell':'rejected-cell'):applied?'applied-cell':''}" data-coordinate="${esc(token(row.id,col.spec))}"><button class="cell-hit" data-sheet-cell="${esc(token(row.id,col.spec))}" aria-pressed="${chosen.has(token(row.id,col.spec))}" aria-expanded="${ui().expandedCell===token(row.id,col.spec)}" aria-label="Riga ${row.id}, ${esc(col.label)}: ${esc(change?.after??value)||'vuoto'}" ${p?'disabled':''}>${content}<span class="cell-quality-label">${qualityLabels[q.color]} ${q.reviewed?'✓':'○'}</span>${ui().expandedCell===token(row.id,col.spec)?'<span class="cell-collapse-hint">Clic per ridurre · Esc</span>':''}</button>${suggested?button('Modifica proposta',`common-cell-proposal:${suggested.field}:${row.id}:${encodeURIComponent(suggested.columnKey)}`,'cell-proposal-open'):''}${!p&&detailAvailable&&['red','yellow'].includes(q.color)?button(esc(q.reason),`sheet-cell-diagnostics:${encodeURIComponent(token(row.id,col.spec))}`,'cell-issue-detail '+(q.color==='red'?'issue-error':'issue-warning'),`aria-label="Segnalazioni riga ${row.id}, ${esc(col.label)}"`):''}${!p&&detailAvailable&&['red','yellow'].includes(q.color)?button('✓ Revisiona',`sheet-cell-diagnostics:${encodeURIComponent(token(row.id,col.spec))}`,'cell-reviewed-control',`aria-label="Revisiona ${esc(col.label)} riga ${row.id}"`):''}${!p?button('Apri','sheet-cell-full:'+encodeURIComponent(token(row.id,col.spec)),'sheet-cell-full',`hidden aria-label="Apri valore completo riga ${row.id}, ${esc(col.label)}"`):''}${!p&&mode()!=='pick'?`<span class="cell-quick-actions ${ui().pastedCell===token(row.id,col.spec)?'was-pasted':''}">${button('⧉','sheet-copy-direct:'+encodeURIComponent(token(row.id,col.spec)),'sheet-cell-copy',`aria-label="Copia ${esc(col.label)} riga ${row.id}" title="Copia"`)}${button('⋯','sheet-cell-menu:'+encodeURIComponent(token(row.id,col.spec)),'sheet-cell-actions',`aria-label="Copia, incolla o modifica ${esc(col.label)} riga ${row.id}" title="Azioni cella"`)}</span>`:''}${!p&&mode()!=='pick'&&spec.kind==='field'?button('✎',`edit:${row.id}:${spec.key}`,'sheet-cell-edit',`aria-label="Modifica ${fields[spec.key]} riga ${row.id}"`):''}${change&&p.kind==='composition'?`<details class="inline-cell-editor"><summary>Modifica proposta</summary><label>Descrizione proposta riga ${row.id}<textarea data-description-change="${p.changes.indexOf(change)}" rows="6">${esc(change.after)}</textarea></label></details>`:''}${change?`<label class="proposal-toggle"><input type="checkbox" data-sheet-include="${p.changes.indexOf(change)}" ${change.included!==false?'checked':''} aria-label="Includi proposta riga ${row.id} ${fields[change.field]}">Includi</label>`:''}${!mode()&&spec.kind==='field'&&spec.key==='organization'&&!change?organizationHint(row):''}</td>`;
      }).join('');
      return `<tr><th class="sheet-row-head">${rowControl}<button data-sheet-row="${row.id}" ${p?'disabled':''} aria-label="Seleziona riga ${row.id}">${row.id}</button></th>${cells}</tr>`;
    };
    virtualGrid=virtualRows(visible,renderRow,{columns:cols.length+1,heights:virtualHeights,onChange:()=>{indexedGrid=null;refreshInteraction();scheduleOverflow();}});
    const body=virtualGrid.html;
    return `<div class="table-scroll wand-scroll"><table class="wand-sheet" style="table-layout:fixed;width:${32+cols.reduce((n,col)=>n+(col.spec==='field:description'?340:240),0)}px"><colgroup><col style="width:32px">${cols.map(col=>`<col style="width:${col.spec==='field:description'?340:240}px">`).join('')}</colgroup><thead><tr><th class="sheet-row-head">#</th>${headers}</tr></thead><tbody>${body||`<tr><td colspan="${cols.length+1}" class="empty">Nessuna riga in questo filtro.</td></tr>`}</tbody></table></div>`;
  }

  /** Summarize only the actual most recent accepted operation, apart from the spreadsheet. */
  function report(){const op=lastOperation();if(!op)return '';const groups={};for(const c of op.changes)groups[c.field]=(groups[c.field]||0)+1;return `<section class="operation-report"><div class="row between"><div><h3>Ultima operazione confermata · ${op.time}</h3><p>${op.changes.length} ${op.changes.length===1?'cella':'celle'} in ${new Set(op.changes.map(c=>c.id)).size} ${new Set(op.changes.map(c=>c.id)).size===1?'riga':'righe'} · ${Object.entries(groups).map(([k,n])=>`${fields[k]}: ${n}`).join(' · ')}</p></div><span class="legend-green">Modifiche confermate di questa operazione; verde = conformità tecnica</span></div><details><summary>Dettaglio delle modifiche effettuate</summary><div class="table-scroll"><table><thead><tr><th>Riga</th><th>Campo</th><th>Prima</th><th>Dopo</th></tr></thead><tbody>${op.changes.map(c=>`<tr><td>${c.id}</td><td>${fields[c.field]}</td><td>${esc(c.before)||'vuoto'}</td><td>${esc(c.after)}${c.organization?' · '+(c.organization.create?'creazione nel registro':'associazione al registro'):''}</td></tr>`).join('')}</tbody></table></div></details></section>`;}

  /** Show automatically recognized names without silently creating or associating records. */
  function organizationHint(r){if(r.organizationId)return '<span class="org-linked">↗ Associata al registro</span>';const c=s().organizationSuggestions?.find(c=>c.id===r.id);return c?`<span class="org-recognized">${c.organization.create?'+ Nome nuovo · da creare':'✓ Nome riconosciuto nel registro'} · da confermare</span>`:'';}
  /** Keep a visible review action for automatically recognized associations. */
  function organizationBar(){const n=(s().organizationSuggestions||[]).length;return `<div class="organization-toolbar"><div><b>Riconoscimento automatico delle organizzazioni</b><small>${n} associazioni da confermare · ${s().organizations.length} voci nel registro. I nomi nuovi conservano la forma originale.</small></div>${button('Rivedi riconoscimento','sheet-organizations','',pending()||!n?'disabled':'')}${button('Apri registro','sheet-registry','quiet')}</div>`;}

  /** Compose a consolidation or cleanup view without the old sidebar or rule checklist. */
  function view(cleanup=false){renderCache=new Map();try{return renderView(cleanup);}finally{renderCache=null;}}
  function renderView(cleanup){quality=createQualityReader(s());if(mode()){profiles.clear();scheduleOverflow();return `<div class="worksheet-controls">${columnManager()}</div>${filterSummary()}${table()}`;}if(pending()?.columnPlan&&!document.querySelector('.preview-column-header'))revealPreview();profiles.clear();scheduleOverflow();const mappingMode=s().step===10;return `<div class="worksheet-controls">${mappingMode?`<div class="mapping-view-bar"><span>Associare le colonne alle schede è l’ultimo passaggio dopo le trasformazioni.</span>${button('Suggerisci associazioni mancanti','sheet-suggest-mapping','quiet')}${button('Conferma associazioni','apply-mapping','primary')}</div>`+`<details><summary>Copertura associazioni</summary>${coverageView()}</details>`:selectionBar()}${creationTools()}${columnManager()}${contextualTools()}${!mappingMode&&pending()?.kind!=='composition'?`<details data-assisted ${ui().assistedOpen||live.isBusy()||pending()&&!pending().columnPlan?'open':''}><summary>Estrazione assistita · facoltativa</summary>${extractionToolbar()}${live.inlineStatus()}</details>`:''}${cleanup&&s().mapped?diagnostics()+`<div class="row">${button('Anteprima pulizia campi già associati','sheet-cleanup')}${button('Normalizza indirizzi selezionati','geo-normalize')}</div>`:''}</div>${filterSummary()}${previewBar()}${table()}${mappingMode?`<details><summary>Anteprima scheda e organizzazioni</summary>${mappingCard()}${organizationBar()}</details>`:''}${lastOperation()?`<details><summary>Ultima operazione confermata</summary>${report()}</details>`:''}`;}


  /** Save a persistent preview without changing any underlying cell or registry. */
  function preview(changes,kind,requestedFields){if(!changes.length&&!requestedFields?.length){toast('Nessuna modifica proposta per le celle selezionate.');return;}s().pendingOperation={kind,step:s().step,requestedFields,instruction:ui().instruction,example:ui().example,context:s().context,changes:changes.map(c=>({...c,included:Boolean(c.organization||!c.before||kind==='normalization')}))};save();render();}

  /** Show the registry with searchable entries and explicit manual association controls. */
  function registry(){modal('Registro delle organizzazioni',`<p>Registro locale dimostrativo. Una corrispondenza per nome propone un’associazione; senza corrispondenza, la conferma crea una voce col nome originale.</p><label>Cerca nel registro<input id="registry-search" type="search" placeholder="Nome organizzazione"></label><div id="registry-entries">${s().organizations.map(o=>`<div class="registry-entry" data-org-name="${esc(o.name.toLocaleLowerCase('it'))}"><b>${esc(o.name)}</b><small>${s().rows.filter(r=>r.organizationId===o.id).length} ${s().rows.filter(r=>r.organizationId===o.id).length===1?'scheda associata':'schede associate'}</small>${button('Associa alle celle selezionate',`sheet-link:${o.id}`,'small-button',!scope('organizations').length||pending()?'disabled':'')}</div>`).join('')}</div><p id="registry-no-results" hidden>Nessuna organizzazione corrisponde al nome cercato.</p>`,button('Chiudi','close'));}

  /** Handle toolbar actions, returning false for actions owned by the guided shell. */
  let diagnosticCell;
  function showCellDiagnostics(){
    const [id,spec]=diagnosticCell,row=s().rows.find(r=>r.id===id),review=columnDiagnosis(s(),row,spec);if(!review)throw Error('Nessuna diagnosi disponibile per questa colonna.');
    const messages=(label,items,kind)=>items.length?`<section class="diagnostic-section ${kind}"><h3>${label}</h3><ul>${items.map(message=>`<li>${esc(message)}</li>`).join('')}</ul></section>`:'';
    modal('Segnalazioni · '+esc(fields[review.key]||review.key)+' · riga '+id,`<div class="diagnostic-value">${renderCellValue(review.key,review.value,esc)||'<i>Vuoto</i>'}</div>${messages('Errori di parsing',review.errors,'issue-error')}${messages('Dubbi da verificare',review.ambiguities,'issue-warning')}${messages('Avvisi',review.warnings,'issue-warning')}${review.accepted?'<p class="proposal-resolved">Cella revisionata: segnalazioni verificate da te.</p>':''}${review.errors.length?'<p>Gli errori di parsing richiedono una correzione del dato.</p>':'<p>Puoi accettare gli avvisi se hai verificato che il dato va bene così. La segnalazione originale resta conservata.</p>'}`,button('Chiudi','close')+button('Segna revisionato','sheet-cell-accept-warning','primary',review.errors.length||review.accepted||!review.warnings.length&&!review.ambiguities.length?'disabled':''));
  }
  /** Write a working cell while retaining raw evidence and invalidating mapped review. */
  function writeCell(rowId,spec,value,target=s()){
    if(pending())throw Error('Conferma prima l’anteprima.');
    const row=target.rows.find(row=>row.id===rowId),source=decode(spec);
    if(!row)throw Error('Riga non disponibile.');
    if(source.kind==='field')editField(target,rowId,source.key,value);
    else{row.sourceEdits??={};row.sourceEdits[source.key]=value;for(const [field,key] of Object.entries(target.mapping))if(key===source.key)editField(target,rowId,field,value);const derived=target.expandedColumns?.find(c=>c.key===source.key);if(derived){derived.values[rowId]=value;derived.manualValues??={};derived.manualValues[rowId]=value;}}
  }
  /** Count each row once for a colour present in the displayed working columns. */
  function rowHasColor(row,color){return columns().filter(col=>!col.spec.startsWith('preview:')).some(col=>quality.column(row,col.spec).color===color);}
  function colorFilters(){return `<div class="sheet-color-filters" role="group" aria-label="Filtra per colore">${['yellow','red'].map(color=>{const count=s().rows.filter(row=>!row.mergedInto&&rowHasColor(row,color)).length,label=color==='yellow'?'gialli':'rossi';return button(`<span class="quality-square ${color}" aria-hidden="true"></span><span>${count}</span>`,'sheet-color-filter:'+color,'sheet-color-filter',`aria-label="Righe con valori ${label}: ${count}" aria-pressed="${!!ui().qualityFilters?.includes(color)}" title="${count} righe nell’intero dataset con almeno una cella ${color==='yellow'?'gialla':'rossa'} nelle colonne visibili. Riclicca per disattivare."`);}).join('')}</div>`;}
  /** Freeze selected visible cells in the current row-major display order. */
  function orderedSelection(){const chosen=selected(),cols=columns().filter(col=>!col.spec.startsWith('preview:'));return active().flatMap(row=>cols.filter(col=>chosen.has(token(row.id,col.spec))).map(col=>({id:row.id,spec:col.spec})));}
  function bulkActions(spec){const count=orderedSelection().length;if(!count||!orderedSelection().some(cell=>cell.spec===spec))return '';return `<hr>${button('Copia selezionate · '+count,'selection-copy','quiet','role="menuitem"')}${button('Incolla sulle selezionate','selection-paste','quiet','role="menuitem"')}${button('Modifica selezionati','selection-edit','quiet','role="menuitem"')}${button('Conferma i selezionati','sheet-review-selected','quiet','role="menuitem"')}`;}
  const selectionEditor=createSelectionEditor({selection:orderedSelection,layout:()=>columns().filter(col=>!col.spec.startsWith('preview:')).map(col=>[col.spec,sourceKey(col)]),read:cell=>sourceValue(s(),s().rows.find(row=>row.id===cell.id),decode(cell.spec)),apply:changes=>{
    if(pending())throw Error('Conferma prima l’anteprima.');const next=structuredClone(s());
    const destinations=new Map();for(const cell of changes){const source=decode(cell.spec),key=source.kind==='field'?s().mapping[source.key]||cell.spec:source.key,id=JSON.stringify([cell.id,key]);if(destinations.has(id)&&destinations.get(id)!==cell.value)throw Error('Due celle selezionate rappresentano lo stesso dato con proposte diverse. Seleziona una sola colonna.');destinations.set(id,cell.value);writeCell(cell.id,cell.spec,cell.value,next);}
    Object.assign(s(),next);record(s(),'Modificate '+changes.length+' celle visibili selezionate');save();render();toast(changes.length+' celle aggiornate.');
  },modal,button,esc,toast});
  let selectedReview=null;
  function selectedDiagnostics(){return orderedSelection().map(cell=>({...cell,review:columnDiagnosis(s(),s().rows.find(row=>row.id===cell.id),cell.spec)}));}
  const reviewSignature=items=>JSON.stringify([rowLayout(),items.map(cell=>[cell.id,cell.spec,cell.review?.guard||null])]);
  let rowMenuId=null,rowClipboard=null,rowPaste=null;
  const rowLayout=()=>columns().filter(col=>!col.spec.startsWith('preview:')).map(col=>[col.spec,sourceKey(col)]);
  function rowColumns(){const cols=columns().filter(col=>!col.spec.startsWith('preview:')),mapped=new Set(cols.filter(col=>col.spec.startsWith('field:')).map(sourceKey));return cols.filter(col=>!col.spec.startsWith('raw:')||!mapped.has(sourceKey(col)));}
  function openRowMenu(head,x,y){if(mode()){return;}
    if(pending()||filterPreview)return;const control=head.querySelector('[data-sheet-row]');if(!control)return;rowMenuId=Number(control.dataset.sheetRow);
    document.querySelector('.cell-context-menu')?.remove();const d=document.querySelector('#dialog');if(d.open)d.close();
    const menu=document.createElement('div');menu.className='cell-context-menu row-context-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','Azioni riga '+rowMenuId);
    menu.innerHTML=button('Copia riga','sheet-row-copy','quiet','role="menuitem"')+button('Incolla','sheet-row-paste','quiet',`role="menuitem" ${rowClipboard?'':'disabled'}`)+button('Elimina…','sheet-row-delete','quiet destructive','role="menuitem"');document.body.append(menu);
    menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';menu.querySelector('button').focus();
  }
  let clipboardCell;
  function handle(action){if(readOnly&&!readonlySheetAction(action)){toast('Sola lettura: questa operazione modifica i dati e non è attiva.');return true;}if(selectionEditor.handle(action))return true;const [verb,id]=action.split(':');if(!verb.startsWith('sheet-'))return false;
    if(verb==='sheet-contract-count'){
      if(pending())throw Error('Concludi prima l’anteprima.');
      const [,bucket,encoded]=action.split(':'),spec=decodeURIComponent(encoded||''),modes={conforming:'contract-conforming',problems:'problems',empty:'contract-empty'};
      if(mode()!=='contract'||!columns().some(col=>col.spec===spec)||!['total',...Object.keys(modes)].includes(bucket))return true;
      if(bucket==='total'||ui().columnFilters[spec]?.mode===modes[bucket])delete ui().columnFilters[spec];else ui().columnFilters[spec]={mode:modes[bucket],query:''};
      save();render();return true;
    }
    if(verb==='sheet-review-selected'){
      if(pending()||filterPreview)throw Error('Concludi prima l’anteprima.');document.querySelector('.cell-context-menu')?.remove();const items=selectedDiagnostics(),supported=items.filter(cell=>cell.review?.guard),errors=supported.filter(cell=>cell.review.errors.length);
      if(!supported.length)throw Error('Nessuna cella associata al contratto o derivata da confermare.');selectedReview={signature:reviewSignature(items)};
      modal('Conferma i selezionati',`<p>${supported.length} celle visibili da contrassegnare come revisionate${items.length>supported.length?' · '+(items.length-supported.length)+' celle senza un campo riconosciuto escluse':''}.</p><p>Dubbi e avvisi verificati usciranno dai conteggi attivi. I valori e le segnalazioni originali restano conservati.</p><div class="selection-editor-table"><table><thead><tr><th>Cella</th><th>Valore</th><th>Da confermare</th></tr></thead><tbody>${supported.map(cell=>`<tr><th>Riga ${cell.id}<small>${esc(cell.spec)}</small></th><td>${renderCellValue(cell.review.key,cell.review.value,esc)||'<i>Vuoto</i>'}</td><td>${[...cell.review.errors,...cell.review.ambiguities,...cell.review.warnings].map(message=>'<div>'+esc(message)+'</div>').join('')||'Nessuna segnalazione'}</td></tr>`).join('')}</tbody></table></div>${errors.length?'<p class="warning-text">Correggi prima gli errori di parsing in '+errors.length+' celle.</p>':''}`,button('Annulla','close')+button('Conferma revisione','sheet-review-selected-apply','primary',errors.length?'disabled':''),{wide:true,floating:false});return true;
    }
    if(verb==='sheet-review-selected-apply'){
      const items=selectedDiagnostics();if(pending()||!selectedReview||selectedReview.signature!==reviewSignature(items))throw Error('La selezione o i valori sono cambiati: riapri la conferma.');const supported=items.filter(cell=>cell.review?.guard);if(supported.some(cell=>cell.review.errors.length))throw Error('Correggi prima gli errori di parsing.');
      const next=structuredClone(s());for(const cell of supported){const row=next.rows.find(row=>row.id===cell.id);row.worksheetWarningChecks??={};row.worksheetWarningChecks[cell.review.acceptanceKey||cell.review.key]={guard:cell.review.guard,at:new Date().toISOString()};}Object.assign(s(),next);selectedReview=null;record(s(),'Revisionate '+supported.length+' celle visibili selezionate');document.querySelector('#dialog').close();save();render();toast('Celle selezionate revisionate.');return true;
    }
    if(['sheet-row-copy','sheet-row-paste','sheet-row-delete','sheet-row-delete-confirm'].includes(verb)){
      if(pending()||filterPreview||live.isBusy())throw Error('Concludi prima l’operazione aperta.');
      const row=s().rows.find(row=>row.id===rowMenuId);if(!row)throw Error('Riapri il menu della riga.');document.querySelector('.cell-context-menu')?.remove();
      if(verb==='sheet-row-copy'){
        const cols=rowColumns();rowClipboard={layout:JSON.stringify(rowLayout()),cells:cols.map(col=>({spec:col.spec,label:col.label,value:sourceValue(s(),row,decode(col.spec))}))};
        const text=rowClipboard.cells.map(cell=>/[\t\r\n"]/.test(cell.value)?'"'+cell.value.replaceAll('"','""')+'"':cell.value).join('\t');
        navigator.clipboard.writeText(text).then(()=>toast('Riga copiata.')).catch(()=>toast('Riga copiata negli appunti del prototipo.'));return true;
      }
      if(verb==='sheet-row-paste'){
        if(!rowClipboard)throw Error('Copia prima una riga.');if(rowClipboard.layout!==JSON.stringify(rowLayout()))throw Error('Le colonne sono cambiate: ricopia la riga.');
        rowPaste={id:row.id,layout:rowClipboard.layout,before:rowClipboard.cells.map(cell=>sourceValue(s(),row,decode(cell.spec))),cells:structuredClone(rowClipboard.cells)};
        modal('Incolla sulla riga '+row.id,`<p>Sostituisci i valori nelle colonne visibili. Le altre colonne e gli originali restano conservati.</p><div class="selection-editor-table"><table><thead><tr><th>Colonna</th><th>Prima</th><th>Dopo</th></tr></thead><tbody>${rowPaste.cells.map((cell,index)=>`<tr><th>${esc(cell.label)}</th><td><pre class="selection-original">${esc(rowPaste.before[index])||'Vuoto'}</pre></td><td><pre class="selection-original">${esc(cell.value)||'Vuoto'}</pre></td></tr>`).join('')}</tbody></table></div>`,button('Annulla','close')+button('Conferma incolla','sheet-row-paste-confirm','primary'),{wide:true,floating:false});return true;
      }
      if(verb==='sheet-row-delete'){modal('Elimina riga '+row.id+'?',`<p>La riga viene rimossa dal foglio e conservata tra le righe eliminate della preparazione. Puoi ripristinarla con Annulla durante questa sessione.</p>`,button('Annulla','close')+button('Elimina riga','sheet-row-delete-confirm','destructive'),{floating:false});return true;}
      const index=s().rows.indexOf(row);s().deletedRows??=[];s().deletedRows.push({index,row:structuredClone(row),deletedAt:new Date().toISOString()});s().rows.splice(index,1);s().pairs=s().pairs.filter(pair=>pair.a!==row.id&&pair.b!==row.id);s().scanned=false;ui().selection=ui().selection.filter(cell=>JSON.parse(cell)[0]!==row.id);record(s(),'Eliminata riga '+row.id+' · originale conservato');document.querySelector('#dialog').close();save();render();return true;
    }
    if(verb==='sheet-row-paste-confirm'){
      if(!rowPaste||pending()||live.isBusy()||rowPaste.layout!==JSON.stringify(rowLayout()))throw Error('Anteprima superata: ricopia la riga.');
      const row=s().rows.find(row=>row.id===rowPaste.id);if(!row||rowPaste.cells.some((cell,index)=>sourceValue(s(),row,decode(cell.spec))!==rowPaste.before[index]))throw Error('La riga è cambiata: riapri Incolla.');
      const next=structuredClone(s());for(const cell of rowPaste.cells)writeCell(row.id,cell.spec,cell.value,next);Object.assign(s(),next);record(s(),'Incollata riga '+row.id+' · '+rowPaste.cells.length+' colonne visibili');rowPaste=null;document.querySelector('#dialog').close();save();render();return true;
    }
    if(verb==='sheet-color-filter'){if(!['yellow','red'].includes(id))return true;const colors=ui().qualityFilters||[];ui().qualityFilters=colors.includes(id)?colors.filter(c=>c!==id):[...colors,id];save();render();return true;}
    if(verb==='sheet-copy-direct'){clipboardCell=JSON.parse(decodeURIComponent(id));return handle('sheet-copy-cell');}
    if(verb==='sheet-cell-menu'){const cell=document.querySelector(`[data-coordinate="${CSS.escape(decodeURIComponent(id))}"]`);if(cell){const rect=cell.getBoundingClientRect();openClipboardMenu(cell,rect.left+20,rect.bottom-30);}return true;}
    if(verb==='sheet-edit-cell'&&mode()==='contract'&&openFieldEdit){document.querySelector('.cell-context-menu')?.remove();const [id,spec]=clipboardCell;openFieldEdit(id,decode(spec).key);return true;}
    if(verb==='sheet-edit-cell'){document.querySelector('.cell-context-menu')?.remove();const [rowId,spec]=clipboardCell||[],row=s().rows.find(r=>r.id===rowId);if(!row)throw Error('Riapri il menu della cella.');modal('Modifica cella · riga '+rowId,`<label>Valore<textarea id="cell-working-value" rows="6">${esc(sourceValue(s(),row,decode(spec)))}</textarea></label>`,button('Annulla','close')+button('Salva','sheet-save-cell','primary'));return true;}
    if(verb==='sheet-save-cell'){writeCell(...clipboardCell,document.querySelector('#cell-working-value').value);document.querySelector('#dialog').close();save();render();return true;}
    if(verb==='sheet-column-add-before'||verb==='sheet-column-add-after'){
      const current=columns().filter(col=>!col.spec.startsWith('preview:')),at=current.findIndex(col=>col.spec===menuColumn);if(at<0||verb.endsWith('before')&&at===0||verb.endsWith('after')&&at===current.length-1)throw Error('Posizione non disponibile.');
      let number=1;while(sourceHeaders(s()).includes('Nuova colonna '+number))number++;
      const order=allColumns().map(col=>col.spec),index=order.indexOf(menuColumn),plan=compositionPlan(s(),s().rows.filter(row=>!row.mergedInto).map(row=>row.id),{mode:'formula',formula:'=""'}),[column]=applyColumnExpansion(s(),plan,['composed'],{composed:'Nuova colonna '+number});
      order.splice(index+(verb.endsWith('after')?1:0),0,'raw:'+column.key);ui().columnOrder=order;document.querySelector('#dialog').close();save();render();toast('Colonna aggiunta.');return true;
    }
    if(verb==='sheet-review-cell'){document.querySelector('.cell-context-menu')?.remove();diagnosticCell=clipboardCell;showCellDiagnostics();return true;}
    if(verb==='sheet-cell-diagnostics'){diagnosticCell=JSON.parse(decodeURIComponent(id));showCellDiagnostics();return true;}
    if(verb==='sheet-cell-accept-warning'){const [rowId,spec]=diagnosticCell,row=s().rows.find(r=>r.id===rowId),review=columnDiagnosis(s(),row,spec);if(!review||review.errors.length)throw Error('Correggi prima gli errori di parsing.');row.worksheetWarningChecks??={};row.worksheetWarningChecks[review.acceptanceKey||review.key+(review.part?'.'+review.part:'')]={guard:review.guard,at:new Date().toISOString()};document.querySelector('#dialog').close();save();render();return true;}
    if(verb==='sheet-copy-cell'||verb==='sheet-paste-cell'){
      document.querySelector('.cell-context-menu')?.remove();
      const [rowId,spec]=clipboardCell||[],row=s().rows.find(r=>r.id===rowId);if(!row)throw Error('Riapri il menu della cella.');const source=decode(spec);
      (async()=>{try{if(verb==='sheet-copy-cell'){await navigator.clipboard.writeText(sourceValue(s(),row,source));toast('Valore copiato.');}else{const value=await navigator.clipboard.readText();if(pending())throw Error('Conferma prima l’anteprima.');writeCell(rowId,spec,value);ui().pastedCell=token(rowId,spec);save();render();toast('Valore incollato.');}document.querySelector('#dialog').close();}catch{modal('Appunti non disponibili','<label>Usa ⌘/Ctrl+C per copiare oppure ⌘/Ctrl+V per incollare qui<textarea id="clipboard-fallback" rows="6">'+esc(sourceValue(s(),row,source))+'</textarea></label>',button('Annulla','close')+(verb==='sheet-paste-cell'?button('Applica alla cella','sheet-paste-fallback','primary'):''));}})();return true;
    }
    if(verb==='sheet-paste-fallback'){const [rowId,spec]=clipboardCell;writeCell(rowId,spec,document.querySelector('#clipboard-fallback').value);ui().pastedCell=token(rowId,spec);document.querySelector('#dialog').close();save();render();return true;}
    if(verb==='sheet-registry'){registry();return true;}
    if(verb==='sheet-column-apply'){confirmColumnPreview();return true;}
    if(verb==='sheet-column-cancel')return handle('sheet-cancel');
    if(verb==='sheet-cancel'){columnPreviewDraft=null;s().pendingOperation=null;document.querySelector('#dialog').close();save();render();return true;}
    if(verb==='sheet-column-preview-back'){if(document.querySelector('#dialog').open){backDialog();return true;}columnPreviewDraft=structuredClone(pending());menuColumn=allColumns().find(c=>sourceKey(c)===pending().columnPlan.key)?.spec||'raw:'+pending().columnPlan.key;s().pendingOperation=null;save();render();setColumnAnchor();extractColumn();return true;}
    if(verb==='sheet-include-visible'){
      const p=pending();if(!p||p.columnPlan)throw Error('Apri un’anteprima di valori.');
      const visibleIds=new Set(active().map(row=>row.id)),visibleFields=new Set(columns().filter(col=>col.spec.startsWith('field:')).map(col=>decode(col.spec).key));
      for(const change of p.changes)if(visibleIds.has(change.id)&&visibleFields.has(change.field)&&!s().rows.find(row=>row.id===change.id).manual.includes(change.field))change.included=true;
      save();render();return true;
    }
    if(verb==='sheet-confirm'){const p=pending();if(!p)return true;if(p.columnPlan){confirmColumnPreview();return true;}const changes=p.changes.filter(c=>c.included!==false);if(!changes.length&&!p.requestedFields?.length)throw Error('Seleziona almeno una proposta.');if(changes.length)applyChanges(s(),changes,p.kind);s().extraFields=[...new Set([...(s().extraFields||[]),...(p.requestedFields||[])])];if(!changes.length)record(s(),'Confermata struttura dei campi senza valori estratti');s().pendingOperation=null;save();render();toast(`${changes.length} proposte confermate nel foglio.`);return true;}
    if(verb==='sheet-preview-add'||verb==='sheet-preview-remove'){
      if(!activePlan())throw Error('Riapri l’anteprima.');const index=Number(id),rowId=Number(action.split(':')[2]),col=activePlan().columns[index];
      const items=JSON.parse(edits()[col.path]?.[rowId]??col.values[rowId]??'[]');
      if(verb==='sheet-preview-add')items.push(col.path==='contacts'?{tipo:'phone',value:''}:{day:'monday',from:'',to:''});else items.splice(Number(action.split(':')[3]),1);
      updateTypedEditor(index,rowId,items,true);if(pending()?.columnPlan)save();return true;
    }
    if(pending())throw Error('Conferma o annulla prima l’anteprima nel foglio.');
    if(verb==='sheet-column-menu'){columnMenu(decodeURIComponent(id));return true;}
    if(verb==='sheet-column-sort-menu'){const spec=decodeURIComponent(id),old=ui().sort;ui().sort=old?.spec===spec?(old.direction==='asc'?{spec,direction:'desc'}:null):{spec,direction:'asc'};save();refreshRowView();return true;}
    if(verb==='sheet-column-filter-open'){document.querySelector('#dialog').close();menuColumn=decodeURIComponent(id);setColumnAnchor();showFilter();return true;}
    if(verb.startsWith('sheet-column-')){
      if(live.isBusy())throw Error('Attendi il termine dell’operazione.');
      const col=allColumns().find(c=>c.spec===menuColumn);if(!col)throw Error('Riapri il menu della colonna');
      if(verb==='sheet-column-sort'){ui().sort=id==='original'?null:{spec:menuColumn,direction:id==='desc'?'desc':'asc'};document.querySelector('#dialog').close();save();refreshRowView();return true;}
      if(verb==='sheet-column-hide'){setColumnVisible(menuColumn,false);document.querySelector('#dialog').close();save();render();return true;}
      if(verb==='sheet-column-delete'){modal('Elimina '+esc(col.label)+'?',`<p>La colonna verrà rimossa dal foglio e le sue associazioni verranno scollegate. Il file originale resta conservato.</p>`,button('Annulla','close')+button('Elimina colonna','sheet-column-delete-confirm','destructive'));return true;}
      if(verb==='sheet-column-delete-confirm'){
        const source=sourceKey(col),mapping={...s().mapping};for(const [field,key] of Object.entries(mapping))if(key===source)mapping[field]='';if(s().mapped)applyMapping(s(),mapping);else{s().mapping=mapping;s().mappingDraft={...mapping};}
        ui().deletedColumns=[...new Set([...(ui().deletedColumns||[]),menuColumn,'raw:'+source])];ui().deletedSourceKeys=[...new Set([...(ui().deletedSourceKeys||[]),source])];setColumnVisible(menuColumn,false);if(ui().sort?.spec===menuColumn)ui().sort=null;document.querySelector('#dialog').close();save();render();return true;
      }
      if(verb==='sheet-column-filter'){showFilter();return true;}
      if(verb==='sheet-column-unique'){showUniqueValues();return true;}
      if(verb==='sheet-column-filter-confirm'){const replaced=filterPreview.grid!==document.querySelector('.wand-sheet');clearTimeout(filterTimer);ui().columnFilters[menuColumn]={...filterPreview.candidate};filterPreview=null;unlockFilterControls();document.querySelector('#dialog').close();save();if(replaced)render();else refreshRowView();return true;}
      if(verb==='sheet-column-move'){const others=allColumns().filter(c=>c.spec!==menuColumn);modal('Sposta · '+esc(col.label),`<label>Posizione<select id="column-move-side"><option value="before">Prima di</option><option value="after">Dopo</option></select></label><label>Colonna<select id="column-move-target">${others.map(c=>`<option value="${esc(c.spec)}">${esc(c.label)}</option>`).join('')}</select></label>`,button('Indietro','sheet-column-menu:'+encodeURIComponent(menuColumn))+button('Sposta','sheet-column-move-confirm','primary'));return true;}
      if(verb==='sheet-column-move-confirm'){const target=document.querySelector('#column-move-target').value,after=document.querySelector('#column-move-side').value==='after',order=allColumns().map(c=>c.spec).filter(spec=>spec!==menuColumn),index=order.indexOf(target);if(index<0)throw Error('Scegli una colonna di destinazione');order.splice(index+(after?1:0),0,menuColumn);ui().columnOrder=order;document.querySelector('#dialog').close();save();render();return true;}
      if(verb==='sheet-column-rename'){modal('Rinomina · '+esc(col.label),`<label>Etichetta della colonna<input id="column-display-name" maxlength="160" value="${esc(col.label)}"></label><p>La chiave originale, le associazioni e le formule restano conservate.</p>`,button('Annulla','close')+button('Salva nome','sheet-column-rename-confirm','primary'));return true;}
      if(verb==='sheet-column-rename-confirm'){const name=document.querySelector('#column-display-name').value.trim();if(!name)throw Error('Inserisci un nome per la colonna');ui().columnLabels??={};ui().columnLabels[menuColumn]=name;document.querySelector('#dialog').close();}
      if(verb==='sheet-column-extract'){const key=sourceKey(col);if(!key)throw Error('Associa il campo a una colonna prima di estrarre.');openContractExtraction(key,active().map(r=>r.id));return true;}
      if(verb==='sheet-column-extract-continue'){
        const kind=document.querySelector('#column-extract-kind').value,key=sourceKey(col),ids=active().map(r=>r.id);
        ui().source=menuColumn;ui().selection=ids.map(id=>token(id,menuColumn));
        if(kind==='generic'){openExpansion(key);return true;}
        live.cancelPendingSuggestions?.();const recipe=normalizationRecipe(kind),plan=kind==='criteria'?criteriaColumnPlan(s(),key,ids,recipe):normalizationPlan(s(),key,ids,recipe);
        const old=columnPreviewDraft,compatible=old&&JSON.stringify(old.columnPlan)===JSON.stringify(plan);
        s().pendingOperation=compatible?structuredClone(old):{kind:'column-normalization',step:s().step,changes:[],columnPlan:plan,overrides:{},excluded:[],paths:plan.columns.map(c=>c.path),labels:proposalLabels(plan)};
        s().pendingOperation.fromColumnMenu=true;save();render();showExtractionPreview();return true;
      }
      save();render();return true;
    }
    if(verb==='sheet-hide'||verb==='sheet-show'){setColumnVisible(decodeURIComponent(id),verb==='sheet-show');save();render();return true;}
    if(verb==='sheet-compose'){
      if(live.isBusy())throw Error('Attendi il termine dell’operazione in corso.');live.cancelPendingSuggestions?.();
      const selectedIds=[...new Set(picked().map(c=>c.id))],ids=active().map(r=>r.id).filter(id=>!selectedIds.length||selectedIds.includes(id)),key=sourceKey(columns().find(c=>c.spec===ui().source)||columns()[0]||{spec:'raw:'+sourceHeaders(s())[0]});
      compositionDraft={ids,name:'Colonna composta',mode:'formula',formula:'='+formulaReference(key||sourceHeaders(s())[0]),separator:'\n',parts:[{key:key||sourceHeaders(s())[0],path:'',prefix:'',suffix:''}]};composeForm();return true;
    }
    if(verb==='sheet-compose-preview'){composePreview();return true;}
    if(verb==='sheet-compose-add'){readComposition();if(compositionDraft.parts.length>=16)throw Error('Massimo 16 campi.');compositionDraft.parts.push({key:'',path:'',prefix:'',suffix:''});composeForm();return true;}
    if(verb==='sheet-compose-remove'){readComposition();if(compositionDraft.parts.length>1)compositionDraft.parts.splice(Number(id),1);composeForm();return true;}
    if(verb==='sheet-compose-example'){readComposition();compositionDraft.mode='formula';compositionDraft.formula=helpinetFormula();composeForm();return true;}
    if(verb==='sheet-compose-insert'){
      const input=document.querySelector('#compose-formula'),key=document.querySelector('#compose-source').value;if(!key)throw Error('Scegli la colonna da inserire.');const a=input.selectionStart,b=input.selectionEnd,reference=formulaReference(key);input.value=input.value.slice(0,a)+reference+input.value.slice(b);input.focus();input.setSelectionRange(a+reference.length,a+reference.length);readComposition();return true;
    }
    if(verb==='sheet-magic'){magic(decodeURIComponent(id));return true;}
    if(verb==='sheet-cell-full'){
      const [rowId,spec]=JSON.parse(decodeURIComponent(id)),row=s().rows.find(r=>r.id===rowId);
      const value=sourceValue(s(),row,decode(spec));
      modal('Valore completo · riga '+rowId,`<div class="full-cell-value">${renderCellValue(decode(spec).key,value,esc)||'<i>vuoto</i>'}</div><details><summary>Valore conservato</summary><pre>${esc(value)}</pre></details>`,button('Chiudi','close'));return true;
    }
    if(verb==='sheet-normalize'){openNormalizer(decodeURIComponent(id));return true;}
    if(verb==='sheet-normalize-preview'){
      const recipe=JSON.parse(document.querySelector('#normalize-settings').value);recipe.name=document.querySelector('#normalize-name').value.trim();
      expansion=normalizationPlan(s(),expansionDraft.key,expansionDraft.ids,recipe,document.querySelector('#normalize-companion').value);overrides={};excluded=[];renderExpansionPreview();return true;
    }
    if(verb==='sheet-expand'){openExpansion(decodeURIComponent(id));return true;}
    if(verb==='sheet-expand-shortcut'){openExpansion(decodeURIComponent(id));choosePreset(action.split(':')[2]);return true;}
    if(verb==='sheet-expand-preset'){choosePreset(id);return true;}
    if(verb==='sheet-expand-all'||verb==='sheet-expand-none'){document.querySelectorAll('[data-expand-index]').forEach(el=>el.checked=verb==='sheet-expand-all');updateExpansionSelection();return true;}
    if(verb==='sheet-expand-preview'){previewExpansion();return true;}
    if(verb==='sheet-expand-confirm'){
      if(!expansion||live.isBusy())throw Error('Riapri l’anteprima al termine dell’operazione in corso.');
      if(JSON.stringify(expansionDraft.ids.filter(id=>active().some(r=>r.id===id)))!==JSON.stringify(expansion.ids))throw Error('Ambito cambiato: riapri Espandi colonna.');
      const paths=[...document.querySelectorAll('[data-expand-index]:checked')].map(el=>expansion.columns[Number(el.dataset.expandIndex)].path);
      const labels=Object.fromEntries([...document.querySelectorAll('[data-expand-name]')].map(el=>[expansion.columns[Number(el.dataset.expandName)].path,el.value]));
      const selectedRows=[...document.querySelectorAll('[data-expand-row]:checked')].map(el=>Number(el.dataset.expandRow));if(!selectedRows.length)throw Error('Includi almeno una riga.');
      excluded=expansion.ids.filter(id=>!selectedRows.includes(id));
      validateColumnEdits(expansion,paths,selectedRows,overrides);
      const saveRule=document.querySelector('#normalize-save-rule')?.checked;
      const added=applyColumnExpansion(s(),expansion,paths,labels,overrides,excluded,expansionTargets);
      if(saveRule){const recipe=validateRecipe(expansion.recipe);recipes=[...recipes.filter(r=>r.name!==recipe.name),recipe].slice(-40);try{localStorage.setItem(ruleKey,JSON.stringify(recipes));}catch{toast('Colonne create; salvataggio della regola non disponibile.');}}
      expansion=null;expansionDraft=null;save();document.querySelector('#dialog').close();render();toast(`${added.length}${added.length===1?' colonna derivata creata.':' colonne derivate create.'} Associa la colonna dalla checklist del foglio.`);return true;
    }
    if(verb==='sheet-suggest-mapping'){const suggestions=suggestMapping(sourceHeaders(s()));for(const [field,key] of Object.entries(suggestions))if(key&&!s().mappingDraft[field]&&!Object.values(s().mappingDraft).includes(key))s().mappingDraft[field]=key;}
    if(verb==='sheet-filters-clear'){clearSearch();clearWorksheetFilters(ui());const other=linkedState();if(other?.sheetUI)clearWorksheetFilters(other.sheetUI);save();render();return true;}
    if(verb==='sheet-problem')ui().problemFilter=ui().problemFilter===id?'':id;
    if(verb==='sheet-mapping-view'){s().step=10;ui().mappingMode=true;ui().selection=[];ui().columnFilters={};ui().problemFilter='';}
    if(verb==='sheet-group'){
      const specs=[...new Set(picked().map(c=>c.spec))],name=document.querySelector('#column-group-name').value.trim();if(!name||specs.length<2)throw Error('Seleziona almeno due colonne nel foglio e scegli un nome.');
      ui().columnGroups??=[];if(ui().columnGroups.length>=20)throw Error('Massimo 20 gruppi.');if(ui().columnGroups.some(g=>g.specs.some(spec=>specs.includes(spec))))throw Error('Una colonna appartiene già a un gruppo: sciogli prima il gruppo.');ui().columnGroups.push({name,specs,collapsed:false});
    }
    if(verb==='sheet-group-toggle'){const group=ui().columnGroups?.[Number(id)];if(group){group.collapsed=!group.collapsed;for(const spec of group.specs)delete ui().columnFilters[spec];ui().selection=ui().selection.filter(v=>!group.specs.includes(JSON.parse(v)[1]));}}
    if(verb==='sheet-group-remove')ui().columnGroups?.splice(Number(id),1);
    if(verb==='sheet-columns-restore'){ui().deletedColumns=[];ui().deletedSourceKeys=[];ui().hiddenColumns=[];document.querySelector('#dialog').close();save();render();return true;}
    if(verb==='sheet-columns-show'){document.querySelector('#dialog').close();ui().hiddenColumns=[];for(const g of ui().columnGroups||[])g.collapsed=false;}
    if(verb==='sheet-working-view'){ui().mappingMode=false;ui().selection=[];ui().columnFilters={};ui().problemFilter='';}
    if(verb==='sheet-clear'){ui().selection=[];selectionUpdated();return true;}
    if(verb==='sheet-source-column'){ui().selection=active().map(r=>token(r.id,ui().source));selectionUpdated();return true;}
    if(verb==='sheet-org-column')ui().selection=active().map(r=>token(r.id,'field:organization'));
    if(verb==='sheet-extract'){const cells=scope('extraction');if(!cells.length)throw Error('Seleziona le celle del campo da analizzare o usa «Seleziona questa colonna».');const request=extractionRequest(ui().instruction,ui().example);if(!request.fields.length)throw Error('La simulazione non riconosce il dato richiesto. Prova telefono, orari, accesso, offerta, organizzazione, corso, destinatari o costo.');preview(extractionChanges(s(),cells.map(c=>c.id),decode(ui().source),request.fields),'extraction',request.fields);return true;}
    if(verb==='sheet-cleanup'){const cells=scope('normalization').filter(c=>c.field!=='address');if(!cells.length)throw Error('Seleziona celle diverse da Indirizzo; per gli indirizzi usa la normalizzazione del Geocoder.');preview(cleanupChanges(s(),cells),'normalization');return true;}
    if(verb==='sheet-organizations'){const cells=scope('organizations');const ids=cells.length?cells.map(c=>c.id):active().map(r=>r.id);preview(organizationChanges(s(),ids),'organizations');return true;}
    if(verb==='sheet-link'){const org=s().organizations.find(o=>o.id===id);const changes=scope('organizations').map(c=>{const r=s().rows.find(r=>r.id===c.id);return {id:r.id,field:'organization',before:r.values.organization,after:org.name,organization:{...org,create:false},evidence:r.evidence.organization};});if(!changes.length)throw Error('Seleziona prima le celle Organizzazione.');document.querySelector('#dialog').close();preview(changes,'organizations');return true;}
    save();render();return true;
  }

  /** Open the same column commands from right click, keyboard or the visible menu button. */
  function columnMenu(spec){
    if(filterPreview)throw Error('Applica o annulla prima il filtro.');
    if(pending()||live.isBusy())throw Error('Conferma l’anteprima o attendi il termine dell’operazione.');
    const col=allColumns().find(c=>c.spec===spec);if(!col)throw Error('Colonna non disponibile');
    if(menuColumn!==spec)columnPreviewDraft=null;document.querySelector('#dialog').close();menuColumn=spec;setColumnAnchor();
    if(mode()){
      const actions=mode()==='contract'?button('Compila…','contract-fill:'+decode(spec).key,'quiet')+button('Segna pronto / riapri','sheet-ready:'+decode(spec).key,'quiet'):button('Usa questa colonna','contract-use-column:'+encodeURIComponent(spec),'quiet');
      modal(esc(col.label),`<div class="column-actions" role="menu">${actions}${button('Filtra…','sheet-column-filter','quiet')}${button('Ordina…','sheet-column-sort-menu:'+encodeURIComponent(spec),'quiet')}${mode()==='contract'?bulkActions(spec):''}</div>`,button('Chiudi','close'),{floating:true,anchor:menuAnchor});return;
    }
    modal(esc(col.label),`<div class="column-actions" role="menu" aria-label="Comandi della colonna">${[['Filtra…','sheet-column-filter'],['Rinomina…','sheet-column-rename'],['Sposta colonna…','sheet-column-move'],['Estrai…','sheet-column-extract'],...(columns().findIndex(c=>c.spec===spec)>0?[['Aggiungi colonna prima','sheet-column-add-before']]:[]),...(columns().findIndex(c=>c.spec===spec)<columns().length-1?[['Aggiungi colonna dopo','sheet-column-add-after']]:[]),['Nascondi colonna','sheet-column-hide'],['Elimina…','sheet-column-delete'],...(ui().hiddenColumns?.length?[['Mostra colonne nascoste','sheet-columns-show']]:[]),...(ui().deletedColumns?.length?[['Ripristina colonne eliminate','sheet-columns-restore']]:[])].map(([label,action])=>button(label,action,action==='sheet-column-delete'?'quiet destructive':'quiet','role="menuitem"')).join('')}${bulkActions(spec)}</div>`,button('Chiudi','close'),{floating:true,anchor:menuAnchor});
    document.querySelector('.column-actions button')?.focus();
  }
  /** Ask what to obtain, reporting recognizer coverage without treating guesses as data. */
  function extractColumn(){
    const col=allColumns().find(c=>c.spec===menuColumn),key=sourceKey(col),ids=active().map(row=>row.id);
    if(!key)throw Error('Associa il campo a una colonna prima di estrarre.');
    const match=recognizeColumn(ids.map(id=>sourceValue(s(),s().rows.find(r=>r.id===id),{kind:'raw',key})),recipes);
    modal('Estrai da · '+esc(col.label),`<p>${ids.length} righe visibili. ${esc(match.reason)}</p>${match.candidates.map(c=>`<p>${{contacts:'Contatti',hours:'Orari',criteria:'Criteri e destinatari'}[c.kind]}: ${c.recognized}/${c.total} valori riconosciuti · ${c.issues} segnalazioni</p>`).join('')}<label>Quali informazioni vuoi ottenere?<select id="column-extract-kind">${[['contacts','Contatti'],['hours','Orari'],['criteria','Criteri e destinatari'],['generic','Altra trasformazione: campi JSON, elenchi, testo o separatori']].map(([kind,label])=>`<option value="${kind}" ${(columnPreviewDraft?.columnPlan.key===key?columnPreviewDraft.columnPlan.recipe?.kind:match.kind||'generic')===kind?'selected':''}>${label}</option>`).join('')}</select></label><p>Operazione locale. I risultati saranno proposti in anteprima; valori originali e correzioni restano conservati.</p>`,button('Annulla','close')+button('Motore comune · più campi e colonne','common-open','quiet')+button('Mostra anteprima','sheet-column-extract-continue','primary'));
  }
  /** Position non-modal tools beside the actual header, including after a right click. */
  function setColumnAnchor(){const header=[...document.querySelectorAll('[data-column-spec]')].find(el=>el.dataset.columnSpec===menuColumn);const rect=header?.getBoundingClientRect();menuAnchor={left:Math.max(8,rect?.left||12),top:rect?.bottom||150};}
  function showSort(){const col=allColumns().find(c=>c.spec===menuColumn);modal('Ordina · '+esc(col.label),`<div class="column-actions" role="menu" aria-label="Ordinamento">${[['Crescente','asc'],['Decrescente','desc'],['Ordine originale','original']].map(([label,direction])=>button(label,'sheet-column-sort:'+direction,'quiet','role="menuitem"')).join('')}</div>`,button('Chiudi','close'),{floating:true,anchor:menuAnchor});}
  /** Preview text AND status together without touching persisted filters until Apply. */
  /** Count exact working strings in the scope constrained by the other columns. */
  function uniqueValues(){const values=new Map(),list=rows().filter(r=>!r.mergedInto&&matchesFilters(r,menuColumn));let empty=0;for(const row of list){const value=sourceValue(s(),row,decode(menuColumn));if(emptyCell(value))empty++;values.set(value,(values.get(value)||0)+1);}return {values,total:list.length,empty,distinct:[...values.keys()].filter(v=>!emptyCell(v)).length};}
  function uniqueFilterButton(){const u=uniqueValues();return button('Univoci · '+u.distinct+' / '+u.total+' · '+u.empty+' vuoti','sheet-column-unique','unique-filter-button');}
  function showUniqueValues(){
    const {values}=uniqueValues(),chosen=new Set(filterPreview.candidate.values||[...values.keys()]),dialog=document.createElement('dialog');dialog.className='unique-values-dialog';
    dialog.innerHTML='<div class="dialog-heading"><h2>Valori univoci</h2><button type="button" data-unique-close aria-label="Chiudi valori univoci">×</button></div><input type="search" placeholder="Cerca un valore…" aria-label="Cerca nei valori univoci"><div class="unique-value-actions"><button type="button" data-unique-all>Seleziona tutti</button><button type="button" data-unique-none>Deseleziona tutti</button></div><div class="unique-value-list">'+[...values].sort(([a],[b])=>a.localeCompare(b,'it')).map(([v,n],i)=>'<label data-unique-index="'+i+'"><input type="checkbox" '+(chosen.has(v)?'checked':'')+'><span>'+esc(emptyCell(v)?'Vuoto':v)+'</span><small>'+n+'</small></label>').join('')+'</div><div class="dialog-actions"><button type="button" data-unique-close>Annulla</button><button type="button" data-unique-apply class="primary">Usa selezione</button></div>';
    const entries=[...values].sort(([a],[b])=>a.localeCompare(b,'it')),labels=[...dialog.querySelectorAll('[data-unique-index]')];
    dialog.addEventListener('input',event=>{if(event.target.type==='search')for(const el of labels)el.hidden=!entries[+el.dataset.uniqueIndex][0].toLocaleLowerCase('it').includes(event.target.value.toLocaleLowerCase('it'));});
    dialog.addEventListener('click',event=>{if(event.target.closest('[data-unique-close]'))dialog.close();if(event.target.closest('[data-unique-all],[data-unique-none]'))for(const el of labels)if(!el.hidden)el.querySelector('input').checked=event.target.hasAttribute('data-unique-all');if(event.target.closest('[data-unique-apply]')){filterPreview.candidate.values=labels.filter(el=>el.querySelector('input').checked).map(el=>entries[+el.dataset.uniqueIndex][0]);filterPreview.rendered=true;refreshRowView();refreshFilterCount();const quick=document.querySelector('#column-filter-value');if(quick)quick.value=filterPreview.candidate.values.length===1?String(filterPreview.quickValues.indexOf(filterPreview.candidate.values[0])):'all';dialog.close();}});
    dialog.addEventListener('close',()=>dialog.remove());document.body.append(dialog);dialog.showModal();
  }
  function showFilter(){
    const col=allColumns().find(c=>c.spec===menuColumn),candidate={mode:'all',query:'',...ui().columnFilters[menuColumn]};
    filterPreview={spec:menuColumn,candidate,grid:document.querySelector('.wand-sheet'),quickValues:[...uniqueValues().values.keys()]};
    modal('Filtra · '+esc(col.label),`<label>Testo da cercare<input id="column-filter-query" value="${esc(candidate.query)}" autocomplete="off"></label><label>Stato o contenuto<select id="column-filter-mode">${[['all','Tutti gli stati'],['empty','Valori assenti'],['filled','Valori presenti'],['contains','Contiene testo'],['exact','Valore esatto'],['problems','Solo problemi'],...(s().contractDraft?[['contract-empty','Vuoti senza segnalazioni'],['contract-conforming','Valorizzati senza problemi']]:[]),...(sourceKey(col)==='address'||decode(menuColumn).key==='address'?[['no-civic','Senza numero civico'],['uncertain-civic','Civico incerto']]:[]),['quality:green','Conformi'],['quality:blue','Assenze accettate'],['quality:neutral','Non applicabili'],['quality:yellow','Da completare'],['quality:red','Errori']].map(([mode,label])=>`<option value="${mode}" ${candidate.mode===mode?'selected':''}>${label}</option>`).join('')}</select></label><label>Valore della colonna<select id="column-filter-value"><option value="all">Tutti i valori</option>${filterPreview.quickValues.map((value,index)=>`<option value="${index}" ${candidate.values?.length===1&&candidate.values[0]===value?'selected':''}>${esc(emptyCell(value)?'Vuoto':value)}</option>`).join('')}</select></label>${uniqueFilterButton()}<p id="column-filter-count" role="status"></p><small>Anteprima sul foglio. Applica per conservare il filtro; Annulla o Indietro ripristinano il precedente.</small>`,button('Annulla','close')+button('Applica filtro','sheet-column-filter-confirm','primary'),{floating:true,anchor:menuAnchor});
    lockFilterControls();refreshFilterCount();document.querySelector('#column-filter-query').focus();
  }
  const filterControls=new Map();
  /** Lock existing controls without replacing an unchanged grid; restore original states, including retained detached rows. */
  function lockFilterControls(){for(const node of document.querySelectorAll('main button,main input,main select,main textarea,.stepper button')){filterControls.set(node,node.disabled);node.disabled=true;}}
  function unlockFilterControls(){for(const [node,disabled] of filterControls)node.disabled=disabled;filterControls.clear();}
  function refreshFilterCount(){const label=document.querySelector('#column-filter-count');if(label)label.textContent=active().length+' / '+rows().filter(row=>!row.mergedInto).length+' righe visibili';}
  /** Keep the full editable sheet preview and a bounded before/after sample in the floating panel. */
  function showExtractionPreview(){
    const p=pending(),plan=p.columnPlan;
    modal('Anteprima estrazione',`<div class="column-dialog-preview"><p>${plan.ids.length} righe · nessun valore ancora applicato.</p><p class="extraction-coverage">${esc(coverageText(extractionCoverage(s(),plan)))}</p><div class="column-preview-samples">${plan.ids.slice(0,8).map(id=>{const row=s().rows.find(r=>r.id===id);return `<section><b>Riga ${id}</b><details><summary>Prima · fonte</summary><pre>${esc(sourceValue(s(),row,{kind:'raw',key:plan.key}))}</pre></details>${plan.columns.map(col=>`<div><small>${esc(p.labels[col.path])}</small>${renderCellValue(col.path,p.overrides[col.path]?.[id]??col.values[id]??'',esc)||'<em>Assente</em>'}</div>`).join('')}${(plan.issues[id]||[]).map(issue=>`<small class="warning-text">${esc(issue)}</small>`).join('')}</section>`;}).join('')}</div><small>Primi ${Math.min(8,plan.ids.length)} risultati; tutte le righe sono modificabili nell’anteprima sul foglio.</small></div>`,button('Annulla','sheet-column-cancel')+button('Applica estrazione','sheet-column-apply','primary'),{floating:true,anchor:menuAnchor});
  }
  document.addEventListener('dialog-dismissing',event=>{
    clearTimeout(filterTimer);
    if(filterPreview){const changed=filterPreview.rendered,replaced=filterPreview.grid!==document.querySelector('.wand-sheet');filterPreview=null;unlockFilterControls();if(replaced)render();else if(changed)refreshRowView();}
    if(pending()?.fromColumnMenu){columnPreviewDraft=event.detail.back?structuredClone(pending()):null;s().pendingOperation=null;save();render();}
  });
  document.addEventListener('input',event=>{if(event.target.id!=='column-filter-query'||!filterPreview)return;filterPreview.candidate.query=event.target.value;clearTimeout(filterTimer);filterTimer=setTimeout(()=>{if(filterPreview){filterPreview.rendered=true;refreshRowView();refreshFilterCount();}},70);});
  document.addEventListener('change',event=>{if(event.target.id!=='column-filter-value'||!filterPreview)return;const value=event.target.value;if(value==='all')delete filterPreview.candidate.values;else filterPreview.candidate.values=[filterPreview.quickValues[Number(value)]];filterPreview.rendered=true;refreshRowView();refreshFilterCount();});
  document.addEventListener('change',event=>{if(event.target.id!=='column-filter-mode'||!filterPreview)return;filterPreview.candidate.mode=event.target.value;filterPreview.rendered=true;refreshRowView();refreshFilterCount();});
  document.addEventListener('worksheet-reveal-field',event=>{requestAnimationFrame(()=>{const mapped=s().mapping[event.detail.key],header=[...document.querySelectorAll('[data-column-spec]')].find(node=>node.dataset.columnSpec==='field:'+event.detail.key)||(mapped?[...document.querySelectorAll('[data-column-spec]')].find(node=>node.dataset.columnSpec==='raw:'+mapped):null),grid=document.querySelector('.wand-scroll');if(header&&grid){const a=header.getBoundingClientRect(),b=grid.getBoundingClientRect();grid.scrollLeft+=a.left-b.left-42;}});});
  document.addEventListener('worksheet-transform',event=>openExpansion(event.detail.key));
  function openClipboardMenu(cell,x,y){
    if(mode()==='pick'){columnMenu(JSON.parse(cell.dataset.coordinate)[1]);return;}
    if(pending()||filterPreview)return;clipboardCell=JSON.parse(cell.dataset.coordinate);document.querySelector('.cell-context-menu')?.remove();
    const dialog=document.querySelector('#dialog');if(dialog.open)dialog.close();
    const menu=document.createElement('div');menu.className='cell-context-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','Azioni cella');menu.innerHTML=button('Copia','sheet-copy-cell','quiet','role="menuitem"')+button('Incolla','sheet-paste-cell','quiet','role="menuitem"')+button('Modifica','sheet-edit-cell','quiet','role="menuitem"')+(columnDiagnosis(s(),s().rows.find(row=>row.id===clipboardCell[0]),clipboardCell[1])?button('Segna revisionato…','sheet-review-cell','quiet','role="menuitem"'):'')+(mode()==='contract'&&clipboardCell[1]==='field:phone'&&hasCopiedContact()?button('Incolla recapito','contract-paste-contact:'+clipboardCell[0],'quiet','role="menuitem"'):'')+bulkActions(clipboardCell[1]);document.body.append(menu);menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';menu.querySelector('button').focus();
  }
  document.addEventListener('pointerdown',event=>{if(event.button!==2)return;const head=event.target.closest('tbody .sheet-row-head');if(head&&[3,4,10,12].includes(s().step)){event.preventDefault();openRowMenu(head,event.clientX,event.clientY);return;}const cell=event.target.closest('.wand-cell[data-coordinate]');if(cell&&[3,4,10,12].includes(s().step)){event.preventDefault();openClipboardMenu(cell,event.clientX,event.clientY);}},{capture:true});
  document.addEventListener('contextmenu',event=>{
    const column=event.target.closest('[data-sheet-column]');if(event.ctrlKey&&column&&[3,4,12].includes(s().step)&&!pending()&&!filterPreview){event.preventDefault();event.stopPropagation();selectColumn(column.dataset.sheetColumn,event);controlContextColumn=column.dataset.sheetColumn;return;}
    const head=event.target.closest('tbody .sheet-row-head');if(head&&[3,4,10,12].includes(s().step)){event.preventDefault();event.stopPropagation();openRowMenu(head,event.clientX,event.clientY);return;}
    const cell=event.target.closest('.wand-cell[data-coordinate]');if(cell&&[3,4,10,12].includes(s().step)){event.preventDefault();event.stopPropagation();openClipboardMenu(cell,event.clientX,event.clientY);return;}
    const header=event.target.closest('.wand-sheet th[data-column-spec]');if(!header||![3,4,10,12].includes(s().step))return;event.preventDefault();try{columnMenu(header.dataset.columnSpec);}catch(error){toast(error.message);}
  },{capture:true});
  document.addEventListener('pointerdown',event=>{controlContextColumn=null;if(event.button===0&&!event.target.closest('.cell-context-menu'))document.querySelector('.cell-context-menu')?.remove();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelector('.cell-context-menu')?.remove();const cell=event.target.closest('.wand-cell[data-coordinate]');if(cell&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')){event.preventDefault();const rect=cell.getBoundingClientRect();openClipboardMenu(cell,rect.left+10,rect.top+10);}});
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented)return;
    const head=event.target.closest('tbody .sheet-row-head');if(head&&(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')){event.preventDefault();const rect=head.getBoundingClientRect();openRowMenu(head,rect.left+10,rect.bottom);return;}
    if(event.key==='Escape'&&!document.querySelector('#dialog').open&&ui().expandedCell){delete ui().expandedCell;save();refreshInteraction();return;}
    const menu=event.target.closest('.column-actions');if(menu&&['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault();const items=[...menu.querySelectorAll('button')],at=items.indexOf(event.target),next=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowDown'?1:-1)+items.length)%items.length;items[next].focus();
    }
    if((event.key==='ContextMenu'||event.shiftKey&&event.key==='F10')&&event.target.closest('.wand-sheet th[data-column-spec]')){
      event.preventDefault();try{columnMenu(event.target.closest('th').dataset.columnSpec);}catch(error){toast(error.message);}
    }
  });

  /** Compute a rectangular selection from the current visible row and column order. */
  function rectangle(a,b){const cols=columns().map(c=>c.spec),ids=active().map(r=>r.id),ai=ids.indexOf(a[0]),bi=ids.indexOf(b[0]),aj=cols.indexOf(a[1]),bj=cols.indexOf(b[1]);if(Math.min(ai,bi,aj,bj)<0)return [];const cells=[];for(let i=Math.min(ai,bi);i<=Math.max(ai,bi);i++)for(let j=Math.min(aj,bj);j<=Math.max(aj,bj);j++)cells.push(token(ids[i],cols[j]));return cells;}

  /** Paint drag feedback without replacing nodes while the pointer is held down. */
  function paint(){const nodes=gridNodes();if(!nodes)return;const chosen=selected();for(const key of new Set([...nodes.painted,...chosen])){const on=chosen.has(key);if(nodes.painted.has(key)===on)continue;const item=nodes.byToken.get(key);if(item){item.cell.classList.toggle('cell-selected',on);item.hit.setAttribute('aria-pressed',String(on));}}nodes.painted=chosen;}


  /** Refresh selection and expansion without invalidating data/quality caches or replacing the grid. */
  function refreshInteraction(){
    const nodes=gridNodes(),grid=nodes?.grid,headers=nodes?.headers||[];
    if(!grid||headers.map(n=>n.dataset.columnSpec).join('\n')!==columns().map(c=>c.spec).join('\n')){render();return;}
    const chosen=selected(),rowIds=new Set(),byColumn=new Map(),visible=active(),visibleIds=new Set(visible.map(r=>r.id));
    for(const item of chosen){const [id,spec]=JSON.parse(item);rowIds.add(id);if(visibleIds.has(id))byColumn.set(spec,(byColumn.get(spec)||0)+1);}
    paint();let resized=false;
    for(const item of [nodes.byToken.get(nodes.expanded),nodes.byToken.get(ui().expandedCell)]){
      if(!item)continue;const {cell,hit}=item,expanded=hit.dataset.sheetCell===ui().expandedCell;
      if(cell.classList.contains('cell-expanded')===expanded)continue;
      resized=true;cell.classList.toggle('cell-expanded',expanded);hit.setAttribute('aria-expanded',String(expanded));
      if(expanded){const hint=document.createElement('span');hint.className='cell-collapse-hint';hint.textContent='Clic per ridurre · Esc';hit.append(hint);}else hit.querySelector('.cell-collapse-hint')?.remove();
    }
    nodes.expanded=ui().expandedCell;
    for(const checkbox of nodes.checks)checkbox.checked=rowIds.has(Number(checkbox.dataset.sheetCheckRow));
    for(const header of headers)header.querySelector('[data-sheet-column]')?.classList.toggle('column-selected',visible.length>0&&byColumn.get(header.dataset.columnSpec)===visible.length);
    const info=selectionInfo();if(document.querySelector('[data-selection-label]'))document.querySelector('[data-selection-label]').textContent=info.label;if(document.querySelector('[data-selection-help]'))document.querySelector('[data-selection-help]').textContent=info.help;
    const template=document.createElement('template');template.innerHTML=document.querySelector('.wand-selection')?contextualTools():'';const context=document.querySelector('.column-context');
    if(context)context.replaceWith(template.content);else document.querySelector('.wand-selection')?.after(template.content);
    const extraction=document.querySelector('.instruction-command');if(extraction){template.innerHTML=extractionToolbar();extraction.replaceWith(template.content);}
    refreshToolbar?.();if(resized)scheduleOverflow();
  }
  /** Reorder/detach retained rows for display-only changes; data-changing renders still rebuild the grid. */
  function refreshRowView(){
    if(virtualGrid?.enabled){render();return;}
    const nodes=gridNodes(),cols=columns(),visible=active();
    if(!nodes||pending()||![3,4,12].includes(s().step)||nodes.headers.map(n=>n.dataset.columnSpec).join('\n')!==cols.map(c=>c.spec).join('\n')||visible.some(row=>!nodes.rows.has(row.id))){render();return;}
    const scroll=nodes.grid.closest('.wand-scroll'),left=scroll.scrollLeft,top=scroll.scrollTop,body=nodes.grid.tBodies[0],wanted=new Set(visible.map(row=>nodes.rows.get(row.id)));
    // Leave matching rows in place; detach only excluded rows and restore missing ones in order.
    for(const node of [...body.children])if(!wanted.has(node))node.remove();
    let cursor=body.firstElementChild;
    for(const row of visible){const node=nodes.rows.get(row.id);if(node===cursor)cursor=cursor.nextElementSibling;else body.insertBefore(node,cursor);}
    if(!visible.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=cols.length+1;cell.className='empty';cell.textContent='Nessuna riga in questo filtro.';row.append(cell);body.append(row);}
    cols.forEach((col,i)=>{
      const status=columnStatus(col,visible),header=nodes.headers[i];header.dataset.quality=status.color;header.title=status.title;
      const count=header.querySelector('.column-empty-count');if(count){count.textContent=status.label;count.title=status.countTitle;}const counts=header.querySelector('.contract-column-counts');if(counts)counts.innerHTML=contractColumnCounts(status.counts,col);
      const control=header.querySelector('.column-filter-button'),filter=ui().columnFilters[col.spec]||{mode:'all',query:''},on=filter.mode!=='all'||!!filter.query||!!filter.values;control.classList.toggle('is-active',on);const sort=header.querySelector('.column-sort-button');sort.textContent=ui().sort?.spec===col.spec?(ui().sort.direction==='asc'?'↑':'↓'):'↕';header.setAttribute('aria-sort',ui().sort?.spec===col.spec?(ui().sort.direction==='asc'?'ascending':'descending'):'none');
    });
    profiles.clear();const template=document.createElement('template');template.innerHTML=filterSummary();const summary=document.querySelector('.sheet-filter-summary'),nextSummary=template.content.firstElementChild;if(summary){summary.hidden=nextSummary.hidden;if(summary.innerHTML!==nextSummary.innerHTML)summary.replaceChildren(...nextSummary.childNodes);}else document.querySelector('.toolbar-contextual')?.append(template.content);
    refreshInteraction();scroll.scrollLeft=left;scroll.scrollTop=top;scheduleOverflow();
    if(filterPreview)for(const node of document.querySelectorAll('main button,main input,main select,main textarea,.stepper button')){if(!filterControls.has(node))filterControls.set(node,node.disabled);node.disabled=true;}
  }
  /** Reuse unchanged cell/quality results across search-only refreshes. */
  function refreshSearch(){renderCache=new Map();try{refreshRowView();}finally{renderCache=null;}}
  function selectionUpdated(){save();if(s().step===3&&!mode())live.selectionChanged();refreshInteraction();}


  /** Select entire displayed columns with an independent, stable column range anchor. */
  function selectColumn(spec,event){
    const ids=active().map(row=>row.id),specs=columns().filter(col=>!col.spec.startsWith('preview:')).map(col=>col.spec),view=mode()||'source';
    const anchored=columnAnchor?.view===view&&specs.includes(columnAnchor.spec),range=event.shiftKey&&anchored;
    const first=range?specs.indexOf(columnAnchor.spec):specs.indexOf(spec),last=specs.indexOf(spec),targets=specs.slice(Math.min(first,last),Math.max(first,last)+1);
    const additive=event.ctrlKey||event.metaKey||mode()==='pick'&&!event.shiftKey,chosen=additive?selected():new Set();
    const remove=!range&&additive&&ids.length>0&&ids.every(id=>chosen.has(token(id,spec)));
    for(const id of ids)for(const column of targets){const value=token(id,column);if(remove)chosen.delete(value);else chosen.add(value);}
    if(!range)columnAnchor={spec,view};ui().source=spec;ui().selection=[...chosen];selectionUpdated();
  }
  /** Support click, additive selection, range selection and column/row headers. */
  /** Treat the full table cell as the selection target, while preserving embedded controls. */
  function selectionHit(target){
    if(target.closest('[data-action],input,select,textarea,details,label,a'))return null;
    return target.closest('[data-sheet-cell]')||target.closest('.wand-cell[data-coordinate]')?.querySelector('[data-sheet-cell]');
  }
  document.addEventListener('click',event=>{if(event.target.closest('[data-action]'))return;if(![3,4,12].includes(s().step)||pending()||filterPreview)return;const cell=selectionHit(event.target),col=event.target.closest('[data-sheet-column]'),row=event.target.closest('[data-sheet-row]');if(!cell&&!col&&!row)return;
    if(ignoreClick){ignoreClick=false;return;}
    if(col){if(Date.now()<suppressHeaderClickUntil)return;if(controlContextColumn===col.dataset.sheetColumn&&event.detail>0){controlContextColumn=null;return;}selectColumn(col.dataset.sheetColumn,event);return;}
    const additive=mode()==='pick'||event.ctrlKey||event.metaKey;let values=[];
    if(cell){if(!additive&&!event.shiftKey){const clipped=cell.scrollHeight>cell.clientHeight+1||[...cell.querySelectorAll('.structured-list')].some(el=>el.scrollHeight>el.clientHeight+1);if(ui().expandedCell===cell.dataset.sheetCell)delete ui().expandedCell;else if(clipped)ui().expandedCell=cell.dataset.sheetCell;}const here=JSON.parse(cell.dataset.sheetCell);if(event.shiftKey&&anchor)values=rectangle(anchor,here);else{values=[cell.dataset.sheetCell];anchor=here;}if(s().step===3)ui().source=here[1];}
    if(row)values=columns().map(c=>token(Number(row.dataset.sheetRow),c.spec));
    const chosen=additive?selected():new Set();for(const value of values){if(additive&&chosen.has(value))chosen.delete(value);else chosen.add(value);}ui().selection=[...chosen];selectionUpdated();
  });

  let headerDrag=null,suppressHeaderClickUntil=0;
  /** Native header dragging changes only the persisted column order, never cell data. */
  function clearHeaderDrag(){headerDrag=null;document.querySelectorAll('.column-dragging,.column-drop-before,.column-drop-after').forEach(node=>node.classList.remove('column-dragging','column-drop-before','column-drop-after'));}
  document.addEventListener('pointerdown',event=>{if(event.target.closest('[data-sheet-column]'))suppressHeaderClickUntil=0;});
  document.addEventListener('dragstart',event=>{
    const header=event.target.closest('[data-sheet-column]');if(!header)return;
    if(pending()||filterPreview||event.shiftKey||event.ctrlKey||event.metaKey){event.preventDefault();return;}
    headerDrag=header.dataset.sheetColumn;drag=null;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('application/x-egi-column',headerDrag);header.closest('th').classList.add('column-dragging');
  });
  document.addEventListener('dragover',event=>{
    if(!headerDrag)return;const target=event.target.closest('th[data-column-spec]');if(!target||target.dataset.columnSpec===headerDrag)return;
    event.preventDefault();event.dataTransfer.dropEffect='move';document.querySelectorAll('.column-drop-before,.column-drop-after').forEach(node=>node.classList.remove('column-drop-before','column-drop-after'));
    const rect=target.getBoundingClientRect();target.classList.add(event.clientX<rect.left+rect.width/2?'column-drop-before':'column-drop-after');
  });
  document.addEventListener('drop',event=>{
    if(!headerDrag)return;const target=event.target.closest('th[data-column-spec]'),source=headerDrag;
    event.preventDefault();if(!target||target.dataset.columnSpec===source){clearHeaderDrag();return;}
    const rect=target.getBoundingClientRect(),after=event.clientX>=rect.left+rect.width/2,order=allColumns().map(col=>col.spec).filter(spec=>spec!==source),index=order.indexOf(target.dataset.columnSpec);
    clearHeaderDrag();if(index<0)return;order.splice(index+(after?1:0),0,source);ui().columnOrder=order;suppressHeaderClickUntil=Date.now()+250;save();render();
  });
  document.addEventListener('dragend',clearHeaderDrag);
  /** Drag a rectangular range while preserving browser text selection outside the sheet. */
  document.addEventListener('pointerdown',event=>{const cell=selectionHit(event.target);if(!cell||pending()||filterPreview||event.button!==0)return;drag=JSON.parse(cell.dataset.sheetCell);dragged=false;});
  document.addEventListener('pointerover',event=>{const cell=selectionHit(event.target);if(!drag||!cell||pending())return;const here=JSON.parse(cell.dataset.sheetCell);if(token(...here)===token(...drag))return;dragged=true;ui().selection=rectangle(drag,here);paint();});
  document.addEventListener('pointerup',()=>{if(!drag)return;if(dragged){anchor=drag;if(s().step===3)ui().source=drag[1];ignoreClick=true;setTimeout(()=>{ignoreClick=false;},0);selectionUpdated();}drag=null;dragged=false;});

  /** Keep selected source, targets and per-cell proposal choices in local state. */
  document.addEventListener('input',event=>{const el=event.target;if(el.dataset.descriptionChange!==undefined&&pending()?.kind==='composition'){const c=pending().changes[Number(el.dataset.descriptionChange)];c.after=el.value;c.manualEdit=true;save();}});
  document.addEventListener('change',event=>{const el=event.target;if(el.id==='expand-mode'||el.id==='expand-text-operation'){updateTransformOptions();return;}if(el.id==='expand-path-choice'){const manual=el.value==='__manual__';document.querySelector('#expand-path').value=manual?'':el.value;document.querySelector('#expand-manual').open=manual;return;}if(el.dataset.expandIndex!==undefined){updateExpansionSelection();return;}if(el.dataset.colFilter!==undefined){ui().columnFilters[el.dataset.colFilter]={mode:el.value,query:''};save();render();if(!mode())live.selectionChanged();}if(el.dataset.sheetCheckRow){const id=Number(el.dataset.sheetCheckRow),chosen=selected();if(el.checked)columns().forEach(c=>chosen.add(token(id,c.spec)));else for(const value of chosen)if(JSON.parse(value)[0]===id)chosen.delete(value);ui().selection=[...chosen];selectionUpdated();}if(el.id==='sheet-source'){ui().source=el.value;save();render();}if(el.dataset.output){ui().outputs=el.checked?[...new Set([...ui().outputs,el.dataset.output])]:ui().outputs.filter(k=>k!==el.dataset.output);save();}if(el.dataset.sheetInclude!==undefined&&pending()){pending().changes[Number(el.dataset.sheetInclude)].included=el.checked;save();render();}});
  document.addEventListener('input',event=>{const el=event.target;if(['sheet-instruction','sheet-example'].includes(el.id)){ui()[el.id==='sheet-instruction'?'instruction':'example']=el.value;save();return;}if(el.dataset.colQuery!==undefined){const key=el.dataset.colQuery,pos=el.selectionStart;ui().columnFilters[key].query=el.value;save();render();const input=[...document.querySelectorAll('[data-col-query]')].find(x=>x.dataset.colQuery===key);input.focus({preventScroll:true});input.setSelectionRange(pos,pos);if(!mode())live.selectionChanged();return;}if(event.target.id!=='registry-search')return;const q=event.target.value.toLocaleLowerCase('it');let n=0;document.querySelectorAll('[data-org-name]').forEach(el=>{el.hidden=!el.dataset.orgName.includes(q);if(!el.hidden)n++;});document.querySelector('#registry-no-results').hidden=!!n;});
  /** Keep preview edits local, and select a stored recipe without binding it to a source header. */
  document.addEventListener('toggle',event=>{if(event.target.matches?.('[data-assisted]')){ui().assistedOpen=event.target.open;save();}if(event.target.matches?.('[data-column-tools]')){ui().columnToolsOpen=event.target.open;save();}},{capture:true});
  document.addEventListener('input',event=>{
    const el=event.target;
    if(el.dataset.previewName!==undefined&&pending()?.columnPlan){pending().labels[el.dataset.previewName]=el.value;save();return;}
    if(el.dataset.typedCol!==undefined&&activePlan()){const index=Number(el.dataset.typedCol),id=Number(el.dataset.typedId),col=activePlan().columns[index],items=JSON.parse(edits()[col.path]?.[id]??col.values[id]??'[]');items[Number(el.dataset.typedItem)][el.dataset.typedKey]=el.type==='checkbox'?el.checked:el.value;updateTypedEditor(index,id,items);if(pending()?.columnPlan)save();return;}
    if(el.dataset.expandValue===undefined||!activePlan())return;
    const col=activePlan().columns[Number(el.dataset.expandValue)],id=Number(el.dataset.expandId),corrections=edits();corrections[col.path]??={};corrections[col.path][id]=el.value;
    const target=[...document.querySelectorAll('[data-expand-render]')].find(v=>v.dataset.expandRender===`${el.dataset.expandValue}:${id}`);
    if(target)target.innerHTML=renderCellValue(col.path==='contacts'?'phone':col.path,el.value,esc)||'<em>Vuoto</em>';
    if(activePlan().recipe&&['contacts','hours'].includes(col.path)){
      const typed=el.closest('td').querySelector('.typed-preview-items');if(typed){typed.hidden=true;el.closest('details').open=true;}
    }
    if(pending()?.columnPlan)save();
  });
  /** Persist column visibility and update the normalizer form using validated recipes. */
  document.addEventListener('change',event=>{
    const el=event.target;
    if(el.dataset.expansionTarget!==undefined){
      const path=el.dataset.expansionTarget,targets=pending()?.columnPlan?(pending().targets??={}):expansionTargets;
      if(el.value){const col=s().expandedColumns.find(c=>c.key===el.value);targets[path]={key:col.key,snapshot:JSON.stringify(col)};}else delete targets[path];
      if(pending()?.columnPlan)save();return;
    }
    if(el.id==='compose-mode'){
      readComposition();compositionDraft.mode=el.value;
      if(el.value==='helpinet-summary')compositionDraft.parts=['prestazioni_fonte','tipologia_fonte'].map(key=>({key:sourceHeaders(s()).includes(key)?key:'',path:'',prefix:'',suffix:''}));
      composeForm();return;
    }
    if(el.id==='magic-companion'&&pending()?.columnPlan?.recipe?.kind==='criteria'){
      const p=pending(),old=p.columnPlan,plan=criteriaColumnPlan(s(),old.key,old.ids,old.recipe,el.value);p.columnPlan=plan;p.labels={...proposalLabels(plan),...p.labels};p.paths=plan.columns.map(c=>c.path);save();render();return;
    }
    if(el.dataset.columnPath!==undefined&&pending()?.columnPlan){const p=pending(),path=el.dataset.columnPath;p.paths=p.paths.filter(v=>v!==path);if(el.checked)p.paths.push(path);save();render();return;}
    if(el.dataset.columnRow!==undefined&&pending()?.columnPlan){const id=Number(el.dataset.columnRow);pending().excluded=pending().excluded.filter(v=>v!==id);if(!el.checked)pending().excluded.push(id);save();render();return;}
    if(el.id==='mapping-card-row'){ui().cardRow=Number(el.value);save();render();}
    if(el.id==='normalize-kind'){
      const recipe=el.value.startsWith('saved:')?recipes[Number(el.value.slice(6))]:normalizationRecipe(el.value);
      document.querySelector('#normalize-settings').value=JSON.stringify(recipe,null,2);document.querySelector('#normalize-name').value=recipe.name;
    }
    if(el.dataset.manageColumn!==undefined){
      if(pending()){el.checked=!el.checked;toast('Conferma o annulla prima l’anteprima.');return;}
      setColumnVisible(el.dataset.manageColumn,el.checked);save();render();
    }
  });
  let horizontalObserver;
  /** Keep a mouse-draggable horizontal rail at the viewport bottom, aligned to the grid. */
  function bindHorizontalScrollbar(){
    virtualGrid?.bind(document.querySelector('.wand-sheet tbody'));
    horizontalObserver?.disconnect();document.querySelector('.worksheet-horizontal-rail')?.remove();const grid=document.querySelector('.worksheet .wand-scroll');if(!grid)return;
    const rail=document.createElement('div');rail.className='worksheet-horizontal-rail';rail.innerHTML='<input type="range" min="0" value="0" step="1" aria-label="Scorrimento orizzontale del foglio">';document.body.append(rail);const slider=rail.querySelector('input');
    const update=()=>{if(!grid.isConnected)return;const rect=grid.getBoundingClientRect(),width=Math.min(rect.width,innerWidth-Math.max(0,rect.left)),max=Math.max(0,grid.scrollWidth-grid.clientWidth);rail.style.left=Math.max(0,rect.left)+'px';rail.style.width=Math.max(0,width)+'px';rail.hidden=max<1||rect.bottom<0||rect.top>innerHeight;slider.max=String(max);slider.value=String(grid.scrollLeft);slider.style.setProperty('--scroll-thumb',Math.max(28,width*grid.clientWidth/grid.scrollWidth)+'px');slider.setAttribute('aria-valuetext',Math.round(grid.scrollLeft)+' di '+max);};
    slider.addEventListener('input',()=>{grid.scrollLeft=+slider.value;});grid.addEventListener('scroll',update,{passive:true});horizontalObserver=new ResizeObserver(update);horizontalObserver.observe(grid);horizontalObserver.observe(grid.querySelector('table'));requestAnimationFrame(update);
  }
  return {ensureRow:id=>virtualGrid?.ensure(id),refreshSearch,layoutChanged:scheduleOverflow,colorFilters,bindHorizontalScrollbar,selectedCells:()=>{const ids=new Set(active().map(r=>r.id));return picked().filter(c=>ids.has(c.id));},visibleRows:()=>active(),releaseGrid:()=>{virtualGrid?.disconnect();indexedGrid=null;profiles.clear();quality=createQualityReader(s());},isFiltering:()=>!!filterPreview,view,handle,coverageView,mapping,diagnostics,updateMapping,commitMapping,scope,preview,source:()=>decode(ui().source)};
}
