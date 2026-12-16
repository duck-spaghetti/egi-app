import {extractField,ENGINE_VERSION} from './extraction-engine.mjs';
/** Source-preserving local preparation, mapping and deterministic transformations. */
export const MAX_PREPARATION_ROWS=500,MAX_CSV_BYTES=2*1024*1024;
/** Current contribution contract, in the order selected by the user. */
export const contributionFields={name:'Nome Servizio',organization:'Nome Organizzazione',description:'Descrizione',address:'Indirizzo',phone:'Contatti',hours:'Orari',declared_offers:'Prestazioni offerte',access:'Indicazioni di accesso',audience:'Destinatari',cost:'Costo',spoken_languages:'Lingue parlate nel servizio',external_id:'Id Esterno'};
/** Retain legacy destinations for stored recipes and data, outside the active contract views. */
export const fields={...contributionFields,original_language:'Lingua originale',delivery_mode:'Modalità di erogazione',cost_state:'Stato costo precedente',cost_note:'Note sul costo precedenti',course:'Corso / attività',scope:'Ambito degli orari'};
export const steps = [['0','Preparazione e fonte'],['1','Fonte'],['2','Carica dati'],['3','Foglio di lavoro'],['4','Normalizzazione'],['5.1','Geocodifica'],['5.2','Tassonomia'],['5.5','Doppioni'],['6','Review'],['7','Resoconto']];
// Keep stored step identities stable while placing mapping after normalization.
steps.push(['4.5','Mapping']);
steps.push(['4.6','Checklist contratto']);
steps.push(['4','Foglio del contratto']);
export const stepOrder=[0,2,3,12,5,6,7,8,9];
/** Reference the M1 worksheet names; coverage is not a declaration of required fields. */
export const contractFields={name:'name',organization:'organization_name',address:'address',phone:'contacts',description:'description',hours:'schedules',access:'conditions',original_language:'original_language',delivery_mode:'delivery_mode',cost_state:'cost_state',cost_note:'cost_note',course:'course',scope:'scope',audience:'conditions',external_id:'external_id',declared_offers:'prototype_declared_offers',cost:'prototype_cost',spoken_languages:'prototype_spoken_languages'};
export const contractLabels={...fields};
export const demoCSV = `denominazione,ente,sede,contatto,dettagli
Sportello Aurora,Rete di quartiere,via delle Betulle 12 Roma,06 0000 0101,"Offerta: Orientamento legale; Orari: Lun 09:00–12:00; Accesso: Su appuntamento"
Scuola Ponte,Associazione Ponte,v. del Glicine 8 Roma,+39 06 0000 0202,"Offerta: Corso di italiano; Orari: Mar e Gio 18:00–20:00; Accesso: Gratuito"
Scuola Ponte,Associazione Ponte,Via del Glicine 8 Roma,06 0000 0299,"Offerta: Corso di italiano; Orari: Mar e Gio 18:00–20:00; Accesso: Gratuito"
Mensa del Borgo,Rete di quartiere,piazza dei Tigli 4 Roma,06 0000 0303,"Offerta: Distribuzione pasti; Orari: Lun–Ven 12:00–14:00; Accesso: Libero"
Centro Ascolto,Associazione Orizzonte,,06 0000 0404,"Offerta: Ascolto e orientamento; Orari: Mer 10:00–13:00; Accesso: Libero"
Ambulatorio Insieme,Associazione Salute,via dei Salici 15 Roma,06 0000 0505,"Offerta: Visite mediche; Orari: Ven 09:00–12:00; Accesso: Su appuntamento"
Docce del Parco,Rete di quartiere,viale del Parco Roma,06 0000 0606,"Offerta: Docce e igiene; Orari: Sab 08:00–11:00; Accesso: Libero"
Laboratorio Nuove Strade,Associazione Ponte,via del Glicine 8 Roma,,"Sportello di orientamento al lavoro. Chiamare 06 0000 0707. Aperto lunedì e mercoledì dalle 9 alle 12."`;

/** Parse quoted CSV; adapted from the retained community-v1 prototype parser. */
export function parseCSV(input) {
  const text = input.replace(/^\uFEFF/,'');
  const first = text.split(/\r?\n/)[0];
  const delimiter = (first.match(/;/g)||[]).length > (first.match(/,/g)||[]).length ? ';' : ',';
  const records=[]; let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++) {
    const c=text[i];
    if(c==='"') { if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted; }
    else if(c===delimiter&&!quoted){row.push(cell);cell='';}
    else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))records.push(row);row=[];cell='';}
    else cell+=c;
  }
  if(quoted)throw Error('Virgolette non chiuse: controlla il CSV.');
  row.push(cell);if(row.some(v=>v.trim()))records.push(row);
  if(records.length<2||records.length>MAX_PREPARATION_ROWS+1)throw Error(`Usa intestazioni e da 1 a ${MAX_PREPARATION_ROWS} righe per questa prova.`);
  const headers=records.shift();
  if(headers.some(h=>!h.trim())||new Set(headers).size!==headers.length)throw Error('Le intestazioni devono essere non vuote e distinte.');
  if(records.some(r=>r.length!==headers.length))throw Error('Numero di colonne incoerente con le intestazioni.');
  return {headers,records};
}

/** Create an independent local preparation, separate from all existing Community caches. */
export function initialState() {
  return {geocoderConnected:true,version:2,step:0,created:false,title:'Servizi di quartiere · prova',context:'',source:{name:'',description:'',url:''},filename:'',headers:[],mapping:{},rows:[],mapped:false,extracted:false,normalized:false,enriched:false,scanned:false,pairs:[],log:[],organizations:[{id:'org-1',name:'Rete di quartiere'},{id:'org-2',name:'Associazione Ponte'}],operations:[],pendingOperation:null,extraFields:[],organizationSuggestions:[]};
}

/** Preserve existing preparations while splitting the old enrichment navigation. */
export function restoreState(stored){const s={...initialState(),...stored};if(stored.version===1&&s.step>=6)s.step++;s.version=2;s.extraFields??=[];for(const r of s.rows)r.values={...Object.fromEntries(Object.keys(fields).map(k=>[k,''])),...r.values};if(s.mapped)s.organizationSuggestions=organizationChanges(s,s.rows.map(r=>r.id));return s;}

/** Suggest known column labels without applying or replacing human decisions. */
export function suggestMapping(headers){const mapping={};
  const synonyms={cost:['costo','costi','tariffe','cost'],spoken_languages:['lingue parlate','lingue parlate nel servizio','lingue_servizio','spoken_languages','service_languages'],name:['denominazione','nome'],organization:['ente','organizzazione'],address:['sede','indirizzo'],phone:['contatto','contatti','telefono','recapiti'],description:['dettagli','descrizione'],hours:['orari'],access:['accesso'],original_language:['lingua','original_language'],delivery_mode:['modalità','delivery_mode'],cost_state:['costo','cost_state'],cost_note:['note costo','cost_note'],course:['corso','course'],scope:['ambito','scope'],audience:['destinatari','pubblico'],declared_offers:['prestazioni dichiarate','prestazioni dichiarate dalla fonte','declared_offers'],external_id:['external_id','external id','id_esterno','id esterno','id_fonte','source_id']};
  for(const [field,keys] of Object.entries(synonyms))mapping[field]=headers.find(h=>keys.includes(h.trim().toLowerCase()))||'';
  return mapping;
}

/** Retain exact source labels and cell text on upload; suggest mappings without applying them. */
export function loadCSV(s,text,filename) {
  const {headers,records}=parseCSV(text);
  delete s.taxonomyWork;delete s.extractionRecipes;delete s.extractionTargets;delete s.commonPreview;delete s.contractWorksheet;delete s.coordinateMapping;delete s.checklistUI;delete s.checklistDrill;delete s.relationshipUI;delete s.relationshipHistory;delete s.sourceRecoveries;s.originalCSV=text;s.headers=headers;s.filename=filename;s.mapping={};s.expandedColumns=[];
  s.mapping=suggestMapping(headers);
  s.mappingDraft=structuredClone(s.mapping);
  s.rows=records.map((raw,i)=>({id:i+1,raw,values:Object.fromEntries(Object.keys(fields).map(key=>[key,''])),evidence:{},manual:[],ready:false,incomplete:false,mergedInto:null,geo:null,category:'',geoAccepted:false,categoryAccepted:false}));
  s.mapped=false;s.extracted=false;s.normalized=false;s.enriched=false;s.scanned=false;s.pairs=[];s.log=[];s.operations=[];s.pendingOperation=null;s.extraFields=[];s.organizationSuggestions=[];s.sheetUI=undefined;s.preparationUI=undefined;delete s.worksheetReady;
  record(s,`Caricato ${filename}: ${s.rows.length} righe`);
}

/** Restart from retained original cells, preserving source context and receipt references. */
export function restartPreparation(previous){
  if(!previous.rows.length)throw Error('Carica prima un file.');
  const next=initialState();
  for(const key of ['created','title','context','source','organizations','aiEnabled','geocoderConnected'])next[key]=structuredClone(previous[key]??next[key]);
  // Older browser preparations retain exact original cell values, though not CSV bytes.
  const csv=previous.originalCSV??[previous.headers,...previous.rows.map(row=>row.raw)].map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\n');
  loadCSV(next,csv,previous.filename);next.step=3;next.aiPreparationId=crypto.randomUUID();
  next.sheetUI={selection:[],source:'raw:'+next.headers[0],mappingMode:false,aiLastBatch:previous.sheetUI?.aiLastBatch};
  record(next,'Preparazione ricominciata dal file originale');return next;
}

/** Append a human-readable local operation record. */
export function record(s,text){s.log.push({text,time:new Date().toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})});}

/** Revoke readiness and dependent checks after a source-bearing edit. */
function invalidate(s,row,field) {
  row.ready=false;
  if(row.preparationChecks?.[field])row.preparationChecks[field].stale=true;
  if(row.preparationCompleted)row.preparationCompleted.stale=true;
  if(row.taxonomyReceipt&&field!=='external_id')row.categoryAccepted=false;
  if(field==='address'){row.geo=null;row.geoAccepted=false;}
  if(field==='organization')row.organizationId=null;
  if(field==='description'){row.category='';row.categoryAccepted=false;}
  if(!['phone','address','hours','external_id'].includes(field)){row.category='';row.categoryAccepted=false;}
  if(['name','address'].includes(field)) {
    s.scanned=false;
    for(const p of s.pairs.filter(p=>p.a===row.id||p.b===row.id)){for(const r of s.rows.filter(r=>r.id===p.a||r.id===p.b)){r.ready=false;r.mergedInto=null;}}
    s.pairs=s.pairs.filter(p=>p.a!==row.id&&p.b!==row.id);
  }
}

/** Apply mappings while preserving manual corrections and the immutable raw input. */
export function applyMapping(s,mapping=s.mapping) {
  const destinations=Object.values(mapping).filter(Boolean);
  // Empty mapping is an explicit, valid choice; source columns remain available.
  const previous=s.mapped?structuredClone(s.mapping):null;
  const changed=!previous||Object.keys(fields).some(field=>(previous[field]||'')!==(mapping[field]||''));
  s.mapping=structuredClone(mapping);s.mappingDraft=structuredClone(mapping);
  for(const r of s.rows)for(const field of Object.keys(fields)) {
    if(previous&&(previous[field]||'')===(mapping[field]||''))continue;
    if(r.manual.includes(field))continue;
    if(previous&&(previous[field]||'')!==(mapping[field]||'')){if(r.preparationChecks?.[field])r.preparationChecks[field].stale=true;if(r.preparationCompleted)r.preparationCompleted.stale=true;}
    const key=s.mapping[field];if(!key&&!previous)continue;const value=key?sourceValue(s,r,{kind:'raw',key}):'';
    if(r.values[field]!==value)invalidate(s,r,field);
    r.values[field]=value;r.evidence[field]=key?{key,value}:null;
  }
  s.mapped=true;if(changed){s.extracted=false;s.normalized=false;s.enriched=false;}
  s.organizationSuggestions=organizationChanges(s,s.rows.map(r=>r.id));
  record(s,'Mappatura applicata; correzioni manuali conservate');
}

/** Interpret bounded prototype instructions while recording unsupported requests explicitly. */
export function extractionRequest(instruction,example=''){
  const patterns={phone:/telefon|recapit|numero|\btel\b/,hours:/orar|apertur|giorni/,access:/access|requisit|prenotaz/,description:/offert|propost|prestaz|servizi/,organization:/organizzaz|\bente\b|associazion/,course:/cors|attività/,audience:/destinatar|pubblico/,cost_state:/cost|gratuit|pagamento/};
  let requested=Object.entries(patterns).filter(([,pattern])=>pattern.test(instruction.toLocaleLowerCase('it'))).map(([key])=>key);
  if(!requested.length)requested=Object.entries(patterns).filter(([,pattern])=>pattern.test(example.toLocaleLowerCase('it'))).map(([key])=>key);
  return {fields:requested,instruction,example};
}

/** Compare available columns and values to the reference field contract, including source hints. */
export function coverage(s){return Object.entries(contractFields).map(([field,contract])=>{
  const key=s.mapping[field];const filled=s.rows.filter(r=>(s.mapped?r.values[field]:key?sourceValue(s,r,{kind:'raw',key}):'')?.trim()).length;
  const hints=[];
  if(!key||filled<s.rows.length)for(const header of s.headers){if(header===key)continue;const count=extractionChanges(s,s.rows.map(r=>r.id),{kind:'raw',key:header},[field]).length;if(count)hints.push({key:header,count});}
  return {field,contract,key,filled,total:s.rows.length,hints};
});}

/** Diagnose missing information separately from formatting that can be normalized. */
export function datasetProblems(s){const problems=[];for(const r of s.rows.filter(r=>!r.mergedInto)){
  if(!r.values.address?.trim())problems.push({id:r.id,field:'address',code:'missing-address',label:'Indirizzo assente',repairable:false});
  else if(civicStatus(r.values.address)==='missing')problems.push({id:r.id,field:'address',code:'no-civic',label:'Indirizzo senza civico',repairable:false});
  if(civicStatus(r.values.address)==='uncertain')problems.push({id:r.id,field:'address',code:'uncertain-civic',label:'Civico da verificare',repairable:false});
  if(!r.values.name?.trim())problems.push({id:r.id,field:'name',code:'missing-name',label:'Nome assente',repairable:false});
  for(const c of cleanupChanges(s,Object.keys(fields).map(field=>({id:r.id,field}))))problems.push({id:r.id,field:c.field,code:'format-'+c.field,label:fields[c.field]+' da uniformare',repairable:true});
}return problems;}

/** Read exactly one chosen original column or consolidated field. */
export function sourceValue(s,row,source) {
  if(source.kind!=='raw')return row.values[source.key]||'';
  if(Object.hasOwn(row.sourceEdits||{},source.key))return row.sourceEdits[source.key];
  const index=s.headers.indexOf(source.key);
  return index>=0?row.raw[index]||'':s.expandedColumns?.find(c=>c.key===source.key)?.values[row.id]??'';
}

/** List source and derived columns together without modifying the uploaded headers. */
export function sourceHeaders(s){
  const result=[],seen=new Set(),children=new Map();
  for(const column of s.expandedColumns||[]){if(!children.has(column.source))children.set(column.source,[]);children.get(column.source).push(column.key);}
  const add=key=>{if(seen.has(key))return;seen.add(key);result.push(key);for(const child of children.get(key)||[])add(child);};
  s.headers.forEach(add);for(const column of s.expandedColumns||[])add(column.key);return result;
}

/** Count actual missing cells, including empty structured containers but retaining false and zero. */
export function emptyCell(value){
  if(typeof value==='string'){const text=value.trim();if(!text)return true;if(!/^(?:[\[{"]|null$|true$|false$|-?\d)/.test(text))return false;try{value=JSON.parse(value);}catch{return false;}}
  const missing=(v,depth)=>v===null||v===undefined||typeof v==='string'&&!v.trim()||depth<16&&typeof v==='object'&&Object.values(v).every(child=>missing(child,depth+1));
  return missing(value,0);
}

/** Recognize completed contact/hour arrays independently of column names or mapping. */
export function structuredKind(value){
  if(typeof value==='string')try{value=JSON.parse(value);}catch{return null;}
  if(!Array.isArray(value)||!value.length)return null;
  if(value.every(item=>item&&['phone','email','website','whatsapp','other'].includes(item.tipo)&&typeof item.value==='string'))return 'contacts';
  if(value.every(item=>item&&['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].includes(item.day)&&typeof item.from==='string'&&typeof item.to==='string'))return 'hours';
  return null;
}

/** Infer candidate recipes from cell contents only; conflicting kinds remain an explicit choice. */
export function recognizeColumn(values,saved=[]){
  const populated=values.filter(value=>!emptyCell(value)),candidates=[];
  if(!populated.length)return {kind:null,reason:'Nessun valore da riconoscere.',candidates,empty:values.length};
  const recipes=[normalizationRecipe('contacts'),normalizationRecipe('hours'),normalizationRecipe('criteria'),...saved.map(validateRecipe)];
  for(const recipe of recipes){
    let recognized=0,issues=0,ready=0;const kind=recipe.kind;
    for(const text of populated){
      let parsed=text;try{parsed=JSON.parse(text);}catch{}
      let signal=structuredKind(parsed)===kind;
      if(kind==='criteria'){
        signal=!!parsed&&typeof parsed==='object'&&!Array.isArray(parsed)&&Object.values(parsed).some(v=>typeof v==='boolean')&&Object.values(parsed).every(v=>typeof v==='boolean'||v===null);
      }else if(kind==='contacts'){
        if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))signal||=[...recipe.phoneKeys,...recipe.emailKeys,...recipe.websiteKeys].some(key=>Object.hasOwn(parsed,key));
        if(typeof parsed==='string')signal||=/@|https?:\/\/|www\.|\b(?:tel(?:efono)?|e-?mail)\b/i.test(parsed);
      }else if(parsed&&typeof parsed==='object'){
        signal||=Array.isArray(parsed)?parsed.some(item=>item&&recipe.dayKeys.some(k=>Object.hasOwn(item,k))&&recipe.startKeys.some(k=>Object.hasOwn(item,k))):Object.keys(parsed).some(k=>Object.keys(recipe.days).some(alias=>alias.toLocaleLowerCase('it')===k.toLocaleLowerCase('it')));
      }else if(typeof parsed==='string')signal||=Object.keys(recipe.days).some(day=>parsed.toLocaleLowerCase('it').split(/[\s,;–—-]+/).includes(day.toLocaleLowerCase('it')))&&/\d{1,2}[:.]\d{2}/.test(parsed);
      if(!signal)continue;
      const result=normalizeCell(text,recipe),output=result.outputs[kind];
      let count=kind==='criteria'?Object.keys(parsed).length:0;if(kind!=='criteria')try{count=JSON.parse(output||'[]').length;}catch{}
      if(count){recognized++;issues+=result.issues.length;if(structuredKind(parsed)===kind&&!result.issues.length&&JSON.stringify(parsed)===output)ready++;}
    }
    if(recognized)candidates.push({kind,recipe,recognized,total:populated.length,issues,ready:ready===populated.length});
  }
  candidates.sort((a,b)=>b.recognized-a.recognized||a.issues-b.issues);
  const best=candidates[0],other=best&&candidates.find(c=>c.kind!==best.kind);
  const ambiguous=!!other;const accepted=best&&!ambiguous&&best.recognized/populated.length>=0.6;
  return {kind:accepted?best.kind:null,recipe:accepted?best.recipe:null,candidates,ambiguous,recognized:best?.recognized||0,total:populated.length,empty:values.length-populated.length,ready:!!accepted&&best.ready,reason:ambiguous?'La colonna contiene più formati differenti.':accepted?`${best.recognized}/${populated.length} valori riconosciuti dai contenuti.`:'Formato non riconosciuto con sufficiente evidenza.'};
}

/** Rank companion lists by exact criterion-key overlap in the same source rows. */
export function criteriaCompanions(s,key,ids,recipe=normalizationRecipe('criteria')){
  validateRecipe(recipe);const candidates=[];
  for(const other of sourceHeaders(s).filter(k=>k!==key)){
    let matches=0,rows=0;
    for(const id of ids){const row=s.rows.find(r=>r.id===id);try{const flags=JSON.parse(sourceValue(s,row,{kind:'raw',key})),details=JSON.parse(sourceValue(s,row,{kind:'raw',key:other}));if(!flags||typeof flags!=='object'||Array.isArray(flags)||!Array.isArray(details))continue;const count=details.filter(item=>item&&typeof item[recipe.detailKey]==='string'&&Object.hasOwn(flags,item[recipe.detailKey])).length;if(count){matches+=count;rows++;}}catch{}}
    if(matches)candidates.push({key:other,matches,rows});
  }
  candidates.sort((a,b)=>Number(!!s.expandedColumns?.find(c=>c.key===b.key)?.retainedEvidence)-Number(!!s.expandedColumns?.find(c=>c.key===a.key)?.retainedEvidence)||b.matches-a.matches);
  if(candidates[0]&&s.expandedColumns?.find(c=>c.key===candidates[0].key)?.retainedEvidence)return {candidates,selected:candidates[0].key};
  return {candidates,selected:candidates.length&&(!candidates[1]||candidates[0].matches>candidates[1].matches)?candidates[0].key:''};
}

/** Keep access/audience separate, retaining populated exceptional destinations and their warnings. */
export function criteriaColumnPlan(s,key,ids,recipe=normalizationRecipe('criteria'),companion){
  const discovered=criteriaCompanions(s,key,ids,recipe),chosen=companion===undefined?discovered.selected:companion;
  const plan=normalizationPlan(s,key,ids,recipe,chosen);
  plan.columns=plan.columns.filter(col=>['access','audience'].includes(col.path)||Object.values(col.values).some(v=>!emptyCell(v)));
  for(const path of ['access','audience'])if(!plan.columns.some(c=>c.path===path))plan.columns.push({path,values:{}});
  plan.companionCandidates=discovered.candidates;plan.companionAmbiguous=!chosen&&discovered.candidates.length>1;return plan;
}

/** Parse a bounded spreadsheet-style formula into a safe syntax tree and explicit dependencies. */
export function compileFormula(formula,headers){
  if(typeof formula!=='string'||formula.length>16000)throw Error('Formula troppo lunga: massimo 16000 caratteri.');
  const text=formula.trim().replace(/^=/,''),tokens=[];let i=0;
  while(i<text.length){const char=text[i];if(/\s/.test(char)){i++;continue;}
    if(tokens.length>4096)throw Error('Formula troppo complessa.');
    if(char==='"'){let value='',closed=false;i++;while(i<text.length){if(text[i]==='"'){if(text[i+1]==='"'){value+='"';i+=2;}else{i++;closed=true;break;}}else value+=text[i++];}if(!closed)throw Error('Testo fra virgolette non chiuso.');tokens.push({type:'literal',value});continue;}
    if(char==='['){const end=text.indexOf(']',i+1);if(end<0)throw Error('Riferimento di colonna non chiuso.');tokens.push({type:'column',value:text.slice(i+1,end)});i=end+1;continue;}
    const number=/^\d+(?:\.\d+)?/.exec(text.slice(i));if(number){const value=Number(number[0]);if(!Number.isFinite(value)||!Number.isSafeInteger(value)&&Number.isInteger(value))throw Error('Numero fuori precisione.');tokens.push({type:'literal',value});i+=number[0].length;continue;}
    const name=/^[A-Za-z_][A-Za-z_0-9.]*/.exec(text.slice(i));if(name){const value=name[0].toUpperCase();tokens.push(value==='VERO'||value==='FALSO'?{type:'literal',value:value==='VERO'}:{type:'function',value});i+=name[0].length;continue;}
    const operator=/^(?:<>|<=|>=|[=&<>();,])/.exec(text.slice(i));if(operator){tokens.push({type:operator[0]===','?';':operator[0]});i+=operator[0].length;continue;}
    throw Error('Simbolo non supportato nella formula: '+char);
  }
  const arities={CONCAT:[1,32],'TESTO.UNISCI':[3,32],SE:[3,3],'SE.ERRORE':[2,2],'VAL.VUOTO':[1,1],UNICI:[1,1],'ANNULLA.SPAZI':[1,1],VALORI:[2,2],COLONNA:[1,1]};
  let cursor=0;const dependencies=new Set(),take=type=>{if(tokens[cursor]?.type!==type)throw Error('Formula incompleta: atteso '+type);return tokens[cursor++];};
  const column=name=>{if(!headers.includes(name))throw Error('Colonna non trovata: '+name);dependencies.add(name);return {type:'column',name};};
  const atom=depth=>{
    if(depth>24)throw Error('Formula troppo annidata: massimo 24 livelli.');const token=tokens[cursor++];if(!token)throw Error('Formula incompleta.');
    if(token.type==='literal')return token;
    if(token.type==='column')return column(token.value);
    if(token.type==='('){const value=expression(depth+1);take(')');return value;}
    if(token.type!=='function'||!Object.hasOwn(arities,token.value))throw Error('Funzione o espressione non supportata: '+(token.value||token.type));
    take('(');const args=[];if(tokens[cursor]?.type!==')'){args.push(expression(depth+1));while(tokens[cursor]?.type===';'){cursor++;args.push(expression(depth+1));}}take(')');
    const [min,max]=arities[token.value];if(args.length<min||args.length>max)throw Error('Numero di argomenti non valido per '+token.value);
    if(token.value==='COLONNA'){if(args[0].type!=='literal'||typeof args[0].value!=='string')throw Error('COLONNA richiede un nome di colonna fra virgolette.');return column(args[0].value);}
    return {type:'call',name:token.value,args};
  };
  const concat=depth=>{let node=atom(depth);while(tokens[cursor]?.type==='&'){cursor++;node={type:'binary',operator:'&',left:node,right:atom(depth)};}return node;};
  const expression=depth=>{const node=concat(depth),operator=tokens[cursor]?.type;if(!['=','<>','<','>','<=','>='].includes(operator))return node;cursor++;return {type:'binary',operator,left:node,right:concat(depth)};};
  const ast=expression(0);if(cursor!==tokens.length)throw Error('Formula non valida vicino a '+(tokens[cursor]?.value||tokens[cursor]?.type));return {ast,columns:[...dependencies],formula};
}

/** Evaluate only the supported formula nodes; there is no JavaScript execution or external lookup. */
export function evaluateFormula(compiled,getColumn){
  let work=0;const flatten=value=>Array.isArray(value)?value.flatMap(flatten):[value];
  const bounded=value=>{if(typeof value==='string'&&value.length>100000||Array.isArray(value)&&value.length>10000)throw Error('Risultato intermedio troppo grande.');return value;};
  const text=value=>bounded(value===null||value===undefined?'':Array.isArray(value)?value.map(text).join(''):typeof value==='object'?JSON.stringify(value):String(value));
  const blank=value=>Array.isArray(value)?value.every(blank):emptyCell(value);
  const compute=node=>{
    if(++work>10000)throw Error('Formula troppo complessa per una riga.');
    if(node.type==='literal')return node.value;if(node.type==='column')return getColumn(node.name);
    if(node.type==='binary'){const a=run(node.left),b=run(node.right);switch(node.operator){case '&':return text(a)+text(b);case '=':return a===b;case '<>':return a!==b;case '<':return a<b;case '>':return a>b;case '<=':return a<=b;case '>=':return a>=b;default:throw Error('Operatore non supportato.');}}
    if(node.name==='SE'){const condition=run(node.args[0]);if(typeof condition!=='boolean')throw Error('SE richiede una condizione booleana, ad esempio VAL.VUOTO o un confronto.');return run(node.args[condition?1:2]);}
    if(node.name==='SE.ERRORE'){try{return run(node.args[0]);}catch{return run(node.args[1]);}}
    const args=node.args.map(run);
    switch(node.name){
      case 'CONCAT':return args.map(text).join('');
      case 'TESTO.UNISCI':if(typeof args[1]!=='boolean')throw Error('TESTO.UNISCI richiede VERO o FALSO come secondo argomento.');return args.slice(2).flatMap(flatten).filter(value=>!args[1]||!blank(value)).map(text).join(text(args[0]));
      case 'VAL.VUOTO':return blank(args[0]);
      case 'UNICI':return [...new Map(flatten(args[0]).map(value=>[JSON.stringify(value),value])).values()];
      case 'ANNULLA.SPAZI':{const clean=value=>text(value).normalize('NFC').trim().replace(/\s+/g,' ');return Array.isArray(args[0])?args[0].map(clean):clean(args[0]);}
      case 'VALORI':{
        if(blank(args[0]))return [];const value=typeof args[0]==='string'?columnJSONObject(args[0],'formula'):args[0],path=args[1];
        if(typeof path!=='string'||!path.startsWith('/')||/~(?![01])/.test(path)||path.split('/').length>9)throw Error('Percorso JSON non valido per VALORI.');
        const parts=path.slice(1).split('/').map(p=>p.replaceAll('~1','/').replaceAll('~0','~'));
        const project=(item,rest)=>{if(++work>10000)throw Error('Campo JSON troppo grande.');if(!rest.length)return item===null||item===undefined?[]:Array.isArray(item)?item:[item];if(Array.isArray(item)&&!/^\d+$/.test(rest[0]))return item.flatMap(child=>project(child,rest));return item&&typeof item==='object'&&Object.hasOwn(item,rest[0])?project(item[rest[0]],rest.slice(1)):[];};return project(value,parts);
      }
      default:throw Error('Funzione non supportata.');
    }
  };
  const run=node=>bounded(compute(node));
  return text(run(compiled.ast));
}

/** Compose a derived text column from explicit source parts or a bounded spreadsheet-style formula. */
export function compositionPlan(s,ids,definition){
  if(definition?.mode==='formula'){
    const compiled=compileFormula(definition.formula,sourceHeaders(s)),keys=compiled.columns.length?compiled.columns:[sourceHeaders(s)[0]],base=columnExpansionPlan(s,keys[0],ids,{mode:'text'}),values={},issues={};
    for(const id of ids){const row=s.rows.find(r=>r.id===id);issues[id]=[];try{values[id]=evaluateFormula(compiled,key=>sourceValue(s,row,{kind:'raw',key}));}catch(error){values[id]='';issues[id].push(error.message);}}
    return {...base,mode:'compose',operation:'composition',columns:[{path:'composed',values}],issues,composition:{version:1,mode:'formula',formula:definition.formula,columns:compiled.columns},dependencies:keys.map(key=>({key,snapshot:expansionSnapshot(s,key,ids)}))};
  }
  if(!definition||!['join','helpinet-summary'].includes(definition.mode)||!Array.isArray(definition.parts)||!definition.parts.length||definition.parts.length>16||typeof definition.separator!=='string'||definition.separator.length>1000||definition.mode==='helpinet-summary'&&definition.parts.length>2)throw Error('Scegli da 1 a 16 campi e un separatore valido.');
  for(const part of definition.parts)if(!part||!sourceHeaders(s).includes(part.key)||['path','prefix','suffix'].some(k=>typeof part[k]!=='string'||part[k].length>2000))throw Error('Campo o formato di composizione non valido.');
  const keys=[...new Set(definition.parts.map(p=>p.key))],base=columnExpansionPlan(s,keys[0],ids,{mode:'text'}),values={},issues={};
  const clean=value=>typeof value==='string'?value.normalize('NFC').trim().replace(/\s+/g,' '):'';
  for(const id of ids){const row=s.rows.find(r=>r.id===id);issues[id]=[];
    if(definition.mode==='helpinet-summary'){
      let names=[];const text=sourceValue(s,row,{kind:'raw',key:definition.parts[0].key});
      if(!emptyCell(text))try{const items=JSON.parse(text);if(!Array.isArray(items))throw Error();names=[...new Set(items.filter(item=>item&&typeof item==='object').map(item=>clean(item.nome)).filter(Boolean))];}catch{issues[id].push('Prestazioni non riconosciute: controlla il valore sorgente.');}
      const kind=definition.parts[1]?clean(sourceValue(s,row,{kind:'raw',key:definition.parts[1].key})):'';
      values[id]=names.length?'La fonte elenca: '+names.join('; ')+'.':kind?'Tipologia dichiarata: '+kind+'.':'';
    }else{
      const pieces=[];
      for(const part of definition.parts){let value=sourceValue(s,row,{kind:'raw',key:part.key});if(emptyCell(value))continue;
        if(part.path)try{value=columnExpansionPlan(s,part.key,[id],{mode:'project',path:part.path}).columns[0].values[id]||'';}catch{issues[id].push('Campo non estraibile: '+part.key+' '+part.path);continue;}
        if(!emptyCell(value))pieces.push(part.prefix+value+part.suffix);
      }
      values[id]=pieces.join(definition.separator);
    }
    if(values[id].length>100000){values[id]='';issues[id].push('Risultato troppo grande: massimo 100000 caratteri per cella.');}
  }
  return {...base,mode:'compose',operation:'composition',columns:[{path:'composed',values}],issues,composition:{version:1,...structuredClone(definition)},dependencies:keys.map(key=>({key,snapshot:expansionSnapshot(s,key,ids)}))};
}

/** Freeze selected source cells, identities and navigation for a local expansion preview. */
function expansionSnapshot(s,key,ids){return JSON.stringify({filename:s.filename,headers:s.headers,step:s.step,rows:s.rows.map(r=>[r.id,r.mergedInto]),cells:ids.map(id=>{const r=s.rows.find(r=>r.id===id);return [id,r?sourceValue(s,r,{kind:'raw',key}):null];})});}

/** Default source-independent recipes; field aliases and criterion assignments are editable. */
export function normalizationRecipe(kind){
  const common={version:1,kind,name:{contacts:'Contatti',hours:'Orari',criteria:'Criteri'}[kind]};
  if(kind==='contacts')return {...common,phoneKeys:['numeri_telefono','telefono','phone','tel'],emailKeys:['email','email_2','mail'],websiteKeys:['sito','website','url']};
  if(kind==='hours')return {...common,startKeys:['inizio','from','opens','start'],endKeys:['fine','to','closes','end'],dayKeys:['day','weekday','giorno'],days:{lun:'monday',lunedì:'monday',monday:'monday',mar:'tuesday',martedì:'tuesday',tuesday:'tuesday',mer:'wednesday',mercoledì:'wednesday',wednesday:'wednesday',gio:'thursday',giovedì:'thursday',thursday:'thursday',ven:'friday',venerdì:'friday',friday:'friday',sab:'saturday',sabato:'saturday',saturday:'saturday',dom:'sunday',domenica:'sunday',sunday:'sunday'}};
  if(kind==='criteria')return {...common,detailKey:'chiave',labelPath:'/nome/it',textPath:'/descrizione/it',assignments:{appuntamento:'access',colloquio_di_ingresso:'access',accesso_su_valutazione:'access',migranti:'audience',migranti_forzati:'audience','lgbtqia+':'audience',dipendenza_da_sostanze:'audience',a_pagamento:'cost',con_contributo:'cost',servizio_online:'delivery','18_50':'audience','cittadino_eu':'audience','cittadino_italiano':'audience','dipendenza':'audience','dipendenza_da_gioco_azzardo':'audience','disabili':'audience','donna':'audience','donna_in_gravidanza':'audience','extracomunitari':'audience','maggiore_età':'audience','minori':'audience','minori_non_accompagnati':'audience','neomaggiorenni':'audience','nuclei_familiari':'audience','nuclei_monogenitoriali':'audience','over_50':'audience','over_65':'audience','senza_documenti':'audience','senza_fissa_dimora':'audience','tossicodipendenti':'audience','uomo':'audience','vittima_di_tortura':'audience','vittima_di_violenza':'audience','codice_fiscale':'access','con_documenti':'access','documento_di_identita':'access','invio_servizi_territoriali':'access','isee_richiesto':'access','italiano_fluente':'access','lingua_italiana':'access','permesso_di_soggiorno':'access','prenotazione_sul_posto':'access','residenza':'access','segnalazione':'access','tesseramento':'access','valutazione_sala_operativa_sociale':'access'}};
  throw Error('Tipo di regola non supportato.');
}

/** Validate a saved recipe before reuse, without evaluating code or regular expressions. */
export function validateRecipe(recipe){
  if(!recipe||recipe.version!==1||!['contacts','hours','criteria'].includes(recipe.kind)||typeof recipe.name!=='string'||!recipe.name.trim()||recipe.name.length>100||JSON.stringify(recipe).length>16000)throw Error('Regola non valida: scegli nome, tipo e versione 1.');
  const arrays=recipe.kind==='contacts'?['phoneKeys','emailKeys','websiteKeys']:recipe.kind==='hours'?['startKeys','endKeys','dayKeys']:[];
  for(const key of arrays)if(!Array.isArray(recipe[key])||!recipe[key].length||recipe[key].length>30||recipe[key].some(v=>typeof v!=='string'||!v||v.length>100))throw Error('Alias non validi: '+key);
  const weekdays=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'];
  if(recipe.kind==='hours'&&(!recipe.days||typeof recipe.days!=='object'||Object.values(recipe.days).some(day=>!weekdays.includes(day))))throw Error('Dizionario dei giorni non valido.');
  if(recipe.kind==='criteria'&&(!recipe.assignments||Array.isArray(recipe.assignments)||typeof recipe.assignments!=='object'||Object.values(recipe.assignments).some(v=>!['access','audience','cost','delivery'].includes(v))||typeof recipe.detailKey!=='string'||!recipe.detailKey||![recipe.labelPath,recipe.textPath].every(p=>typeof p==='string'&&p.startsWith('/')&&p.split('/').length<=9&&!/~(?![01])/.test(p))))throw Error('Dizionario o percorsi dei criteri non validi.');
  return structuredClone(recipe);
}

/** Normalize a single cell conservatively, keeping rejected material in explicit diagnostics. */
export function normalizeCell(text,recipe,detailText=''){
  recipe=validateRecipe(recipe);
  if(recipe.kind==='hours')recipe.days=Object.fromEntries(Object.entries(recipe.days).map(([key,value])=>[key.toLocaleLowerCase('it'),value]));
  const issues=[],outputs={},addIssue=value=>issues.push(String(value)),list=value=>Array.isArray(value)?value:[value];
  if(!text.trim())return {outputs,issues};
  if(['contacts','hours'].includes(recipe.kind)){const {schoolTextExtraction,...profile}=recipe;const result=extractField(text,recipe.kind,profile);return {outputs:{[recipe.kind]:JSON.stringify(result.values)},issues:result.issues,engine:result};}
  let value=text;try{value=JSON.parse(text);}catch{if(/^[\[{]/.test(text.trim()))return {outputs,issues:['JSON non valido: correggi la cella prima di elaborarla.']};}
  if(recipe.kind==='contacts'&&typeof value==='number'&&/^\d+$/.test(text.trim()))value=text;
  const read=(object,keys)=>keys.find(key=>Object.hasOwn(object,key))?object[keys.find(key=>Object.hasOwn(object,key))]:undefined;
  {
   if(!value||Array.isArray(value)||typeof value!=='object')return {outputs,issues:['Occorre un oggetto di flag booleani.']};
    let details=[];if(detailText.trim())try{details=JSON.parse(detailText);if(!Array.isArray(details))throw Error();}catch{return {outputs,issues:['Dettagli criteri non validi: occorre un elenco JSON.']};}
    const path=(object,pointer)=>pointer.slice(1).split('/').reduce((v,k)=>v&&typeof v==='object'&&Object.hasOwn(v,k.replaceAll('~1','/').replaceAll('~0','~'))?v[k.replaceAll('~1','/').replaceAll('~0','~')]:undefined,object);
    const groups={access:[],audience:[],cost:[],delivery:[],unassigned:[]},seen=new Set();
    for(const detail of details){const key=detail?.[recipe.detailKey];if(typeof key!=='string'){addIssue('Dettaglio senza chiave.');continue;}if(seen.has(key))addIssue('Dettagli ripetuti: '+key);seen.add(key);if(value[key]!==true)addIssue('Dettaglio senza flag attivo: '+key);}
    for(const [key,active] of Object.entries(value)){
      if(active!==true){if(active!==false&&active!==null)addIssue('Flag non booleano: '+key);continue;}
      const detail=details.find(d=>d?.[recipe.detailKey]===key),description=detail?path(detail,recipe.textPath):null,label=detail?path(detail,recipe.labelPath):null;
      const text=typeof description==='string'&&description.trim()?description:typeof label==='string'&&label.trim()?label:key;
      const group=Object.hasOwn(recipe.assignments,key)?recipe.assignments[key]:'unassigned';groups[group].push(text);
      if(group==='unassigned')addIssue('Criterio da assegnare: '+key);
      if(!detail)addIssue('Flag senza dettaglio leggibile: '+key);
      else if(text===key)addIssue('Etichetta e descrizione mancanti: '+key);
    }
    for(const [key,items] of Object.entries(groups))outputs[key]=[...new Set(items)].join('\n');
  }
  return {outputs,issues:[...new Set(issues)]};
}

/** Build editable derived outputs, preserving row scope and companion-column provenance. */
export function normalizationPlan(s,key,ids,recipe,companion=''){
  recipe=validateRecipe(recipe);
  const base=columnExpansionPlan(s,key,ids,{mode:'text'}),columns=new Map(),issues={},engineResults={},itinerancy=recipe.kind==='criteria'&&s.headers.includes('itinerante_fonte');
  if(companion&&!sourceHeaders(s).includes(companion))throw Error('Colonna dei dettagli non disponibile.');
  for(const id of ids){const row=s.rows.find(r=>r.id===id),result=normalizeCell(sourceValue(s,row,{kind:'raw',key}),recipe,companion?sourceValue(s,row,{kind:'raw',key:companion}):'');
    if(itinerancy&&sourceValue(s,row,{kind:'raw',key:'itinerante_fonte'})==='true')result.outputs.delivery=[result.outputs.delivery,'Itinerante'].filter(Boolean).join('\n');
    issues[id]=result.issues;if(result.engine)engineResults[id]={...result.engine,input:sourceValue(s,row,{kind:'raw',key}),key};
    for(const [path,value] of Object.entries(result.outputs)){if(!columns.has(path))columns.set(path,{path,values:{}});columns.get(path).values[id]=value;}
  }
  if(!columns.size)columns.set('unrecognized',{path:'unrecognized',values:{}});
  return {...base,mode:'normalize',columns:[...columns.values()],recipe,companion,issues,engineVersion:ENGINE_VERSION,engineResults,dependencies:itinerancy?[{key:'itinerante_fonte',snapshot:expansionSnapshot(s,'itinerante_fonte',ids)}]:[],companionSnapshot:companion?expansionSnapshot(s,companion,ids):null};
}

/** Parse source JSON without silently rounding identifiers or accepting scalar roots. */
function columnJSONObject(text,id){
  let value;try{value=JSON.parse(text,(_key,item)=>{if(typeof item==='number'&&(!Number.isFinite(item)||Number.isInteger(item)&&!Number.isSafeInteger(item)))throw Error('Numero oltre la precisione sicura');return item;});}catch{throw Error(`JSON non valido o numero oltre la precisione sicura alla riga ${id}: nessuna colonna creata. Conserva gli identificativi lunghi come stringhe; per il testo scegli il separatore.`);}
  if(value===null||typeof value!=='object')throw Error(`Riga ${id}: occorre un oggetto JSON o un array.`);
  return value;
}

/** Discover source-independent object paths through arrays with bounded depth and work. */
export function columnJSONPaths(s,key,ids){
  const paths=new Map();let visits=0;
  const visit=(value,path,depth)=>{
    if(++visits>10000||depth>8)throw Error('Struttura troppo grande o annidata: scegli un oggetto più piccolo.');
    if(path&&!paths.has(path)){paths.set(path,{path,example:value===null?'':typeof value==='object'?JSON.stringify(value).slice(0,100):String(value).slice(0,100)});if(paths.size>256)throw Error('Più di 256 campi: scegli un oggetto più piccolo.');}
    if(Array.isArray(value)){for(const child of value)if(child&&typeof child==='object')visit(child,path,depth+1);}
    else if(value&&typeof value==='object')for(const [name,child] of Object.entries(value))visit(child,path+'/'+name.replaceAll('~','~0').replaceAll('/','~1'),depth+1);
  };
  for(const id of ids){const row=s.rows.find(r=>r.id===id),text=row?sourceValue(s,row,{kind:'raw',key}):'';if(text.trim())visit(columnJSONObject(text,id),'',0);}
  return [...paths.values()];
}

/** Apply literal local text rules; no regex language or semantic interpretation is accepted. */
export function transformText(value,operation='spaces',search='',replacement=''){
  if(operation==='trim')return value.trim();
  if(operation==='spaces')return value.trim().replace(/[ \t]+/g,' ');
  if(operation==='replace'&&search)return value.split(search).join(replacement);
  throw Error('Scegli una pulizia valida; per sostituire indica il testo da cercare.');
}

/** Preview bounded JSON, boolean-list and literal-separator transforms without mutation. */
export function columnExpansionPlan(s,key,ids,{mode='json',separator=';',path='',textOperation='spaces',search='',replacement=''}={}){
  if(!sourceHeaders(s).includes(key))throw Error('Colonna sorgente non disponibile.');
  if(!ids.length||ids.length>MAX_PREPARATION_ROWS||new Set(ids).size!==ids.length||ids.some(id=>!s.rows.some(r=>r.id===id&&!r.mergedInto)))throw Error(`Seleziona da 1 a ${MAX_PREPARATION_ROWS} righe visibili distinte.`);
  if(!['json','separator','true-keys','project','text'].includes(mode)||mode==='separator'&&(!separator||separator.length>80))throw Error('Scegli un metodo valido o un separatore letterale non vuoto (massimo 80 caratteri).');
  if(mode==='text')transformText('',textOperation,search,replacement);
  const columns=new Map(),empty=[];
  const put=(path,id,value)=>{if(!columns.has(path))columns.set(path,{path,values:{}});columns.get(path).values[id]=value;if(columns.size>256)throw Error('Più di 256 campi: espandi un oggetto più piccolo.');};
  const scalar=value=>value===null?'':typeof value==='object'?JSON.stringify(value):String(value);
  const walk=(value,path,id,depth=0)=>{
    if(depth>8)throw Error('JSON troppo annidato: massimo 8 livelli.');
    if(value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length){for(const [name,item] of Object.entries(value))walk(item,path+'/'+name.replaceAll('~','~0').replaceAll('/','~1'),id,depth+1);}
    else put(path,id,scalar(value));
  };
  for(const id of ids){const text=sourceValue(s,s.rows.find(r=>r.id===id),{kind:'raw',key});if(!text.trim()){empty.push(id);if(mode!=='text')continue;}
    if(mode==='text'){put('testo',id,transformText(text,textOperation,search,replacement));continue;}
    if(mode!=='separator'){
      const value=columnJSONObject(text,id);
      if(mode==='true-keys'){
        if(Array.isArray(value)||Object.values(value).some(item=>typeof item!=='boolean'&&item!==null))throw Error(`Riga ${id}: scegli un oggetto di soli booleani; per oggetti annidati estrai prima il percorso.`);
        put('chiavi attive',id,Object.keys(value).filter(key=>value[key]===true).sort((a,b)=>a.localeCompare(b,'it')).map(key=>key.replaceAll('_',' ')).join('\n'));
      }else if(mode==='project'){
        if(path&&!path.startsWith('/')||path.split('/').some(part=>/\~(?![01])/.test(part)))throw Error('Usa un percorso JSON come /nome oppure /traduzioni/it.');
        const parts=path?path.slice(1).split('/').map(part=>part.replaceAll('~1','/').replaceAll('~0','~')):[];
        if(parts.length>8)throw Error('Percorso troppo lungo: massimo 8 livelli.');
        const project=(item,rest)=>{
          if(!rest.length)return item===null||item===undefined?[]:[scalar(item)];
          if(Array.isArray(item)&&!/^\d+$/.test(rest[0]))return item.flatMap(child=>project(child,rest));
          return item!==null&&typeof item==='object'&&Object.hasOwn(item,rest[0])?project(item[rest[0]],rest.slice(1)):[];
        };
        const values=project(value,parts);put(path||'valore',id,values.join('\n'));
      }else walk(value,'',id);
    }else text.split(separator).forEach((value,index)=>put(String(index+1),id,value));
  }
  if(!columns.size)throw Error('Le celle selezionate sono tutte vuote.');
  return {key,ids:[...ids],mode,separator,path,textOperation,search,replacement,empty,columns:[...columns.values()],snapshot:expansionSnapshot(s,key,ids)};
}

/** Append confirmed derived columns atomically, preserving raw input and working values. */
export function applyColumnExpansion(s,plan,paths,labels={},overrides={},excluded=[],targets={}){
  if(s.pendingOperation||plan.snapshot!==expansionSnapshot(s,plan.key,plan.ids)||plan.companion&&plan.companionSnapshot!==expansionSnapshot(s,plan.companion,plan.ids)||(plan.dependencies||[]).some(item=>item.snapshot!==expansionSnapshot(s,item.key,plan.ids)))throw Error('Anteprima superata: riapri Espandi colonna.');
  if(!paths.length||paths.length>32||new Set(paths).size!==paths.length)throw Error('Scegli da 1 a 32 colonne distinte.');
  if(excluded.some(id=>!plan.ids.includes(id))||Object.entries(overrides).some(([path,values])=>!plan.columns.some(c=>c.path===path)||Object.entries(values).some(([id,v])=>!plan.ids.includes(Number(id))||typeof v!=='string'||v.length>100000)))throw Error('Correzioni fuori ambito o troppo grandi.');
  const columns=paths.map(path=>{const col=plan.columns.find(c=>c.path===path);if(!col)throw Error('Campo non presente nell’anteprima.');return col;});
  const targetKeys=Object.values(targets).map(t=>t.key);
  if(new Set(targetKeys).size!==targetKeys.length||Object.keys(targets).some(path=>!paths.includes(path)))throw Error('Destinazioni duplicate o fuori ambito.');
  for(const [path,target] of Object.entries(targets)){
    const old=s.expandedColumns?.find(c=>c.key===target.key);
    if(!old||old.source!==plan.key||old.path!==path||target.snapshot!==JSON.stringify(old))throw Error('Destinazione superata o incompatibile: riapri l’anteprima.');
  }
  const names=new Set(sourceHeaders(s));
  const appended=columns.map(col=>{const label=Object.hasOwn(labels,col.path)?labels[col.path]:'';if(typeof label!=='string'||label.length>160)throw Error('Il nome della colonna deve avere al massimo 160 caratteri.');const base=label.trim()||plan.key+' → '+(col.path||'valore');let key=targets[col.path]?.key||base,n=2;if(!targets[col.path])while(names.has(key))key=base+' ('+(n++)+')';names.add(key);const values={...col.values,...overrides[col.path]};for(const id of excluded)delete values[id];return {key,source:plan.key,path:col.path,mode:plan.mode,separator:plan.mode==='separator'?plan.separator:null,projection:plan.mode==='project'?plan.path:null,textRule:plan.mode==='text'?{operation:plan.textOperation,search:plan.search,replacement:plan.replacement}:null,...(plan.issues?{issues:structuredClone(plan.issues)}:{}),...(Object.keys(plan.engineResults||{}).length?{engineVersion:plan.engineVersion,engineResults:structuredClone(plan.engineResults)}:{}),...(plan.recipe?{recipe:structuredClone(plan.recipe),companion:plan.companion,issues:structuredClone(plan.issues)}:{}),...(plan.composition?{composition:structuredClone(plan.composition),inputColumns:plan.composition.columns||plan.dependencies.map(item=>item.key),issues:structuredClone(plan.issues)}:{}),values,manualValues:{...overrides[col.path]},rowIds:plan.ids.filter(id=>!excluded.includes(id))};});
  if((s.expandedColumns?.length||0)+appended.filter(c=>!targets[c.path]).length>64)throw Error('Limite del prototipo: 64 colonne derivate.');
  if(new TextEncoder().encode(JSON.stringify(appended)).length>1000000)throw Error('Espansione troppo grande per il prototipo.');
  const staged=structuredClone(s),results=[];
  for(const col of appended){
    const target=targets[col.path],old=staged.expandedColumns?.find(c=>c.key===target?.key);
    if(!old){staged.expandedColumns??=[];staged.expandedColumns.push(col);results.push(col);continue;}
    for(const id of col.rowIds){
      const row=staged.rows.find(r=>r.id===id),manual=Object.hasOwn(old.manualValues||{},id)||Object.keys(fields).some(field=>staged.mapping[field]===old.key&&row.manual.includes(field));
      if(manual)continue;
      old.values[id]=col.values[id]??'';old.issues??={};old.issues[id]=col.issues?.[id]||[];if(col.engineResults){old.engineResults??={};old.engineResults[id]=col.engineResults[id];old.engineVersion=col.engineVersion;}
      old.rowIds=[...new Set([...old.rowIds,id])];
      if(Object.hasOwn(col.manualValues,id)){old.manualValues??={};old.manualValues[id]=col.manualValues[id];}
      for(const field of Object.keys(fields).filter(field=>staged.mapping[field]===old.key)){
        const value=old.values[id];if(row.values[field]!==value){invalidate(staged,row,field);row.values[field]=value;row.evidence[field]={key:old.key,value};}
      }
    }
    // Keep per-row values and diagnostics; recipe history records the last applied rule.
    old.recipe=col.recipe;old.companion=col.companion;old.composition=col.composition;results.push(old);
  }
  s.expandedColumns=staged.expandedColumns;s.rows=staged.rows;s.pairs=staged.pairs;s.scanned=staged.scanned;
  if(plan.recipe)s.normalized=true;
  record(s,`Espansione locale di ${plan.key}: ${appended.length} colonne, ${plan.ids.length} righe; originali conservati`);
  return results;
}

/** Extract literal source passages from a chosen field; no normalization or enrichment. */
export function extractionChanges(s,ids,source={kind:'raw',key:s.mapping.description},destinations=['description','hours','access']) {
  const changes=[];
  const patterns={description:/Offerta:\s*([^;]+)/i,phone:/(?:telefono\s*:\s*|chiamare\s+|tel\.?\s*)?((?:\+39[ .-]?)?(?:0\d|3\d)[\d .-]{5,17}\d)/i,hours:/(?:Orari:\s*([^;]+)|(?:aperto\s+)?((?:lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica|lun\b|mar\b|mer\b|gio\b|ven\b|sab\b|dom\b)[^;.!?]*\d[^;.!?]*))/i,access:/(?:Accesso:\s*([^;]+)|(su appuntamento|accesso libero|gratuito|prenotazione obbligatoria))/i,organization:/(?:Organizzazione|Ente):\s*([^;.]+)/i,course:/(?:Corso|Attività):\s*([^;]+)/i,audience:/(?:Destinatari|Pubblico):\s*([^;]+)/i,cost_state:/(gratuito|a pagamento)/i};
  for(const r of s.rows.filter(r=>ids.includes(r.id)&&!r.mergedInto))for(const field of destinations) {
    const text=sourceValue(s,r,source),match=text.match(patterns[field]||/(?!)/);
    const quote=(match?.[1]||match?.[2]||'').trim();
    if(quote&&!r.manual.includes(field)&&r.values[field]!==quote)changes.push({id:r.id,field,before:r.values[field]||'',after:quote,source:{...source,value:text},evidence:{key:source.kind==='raw'?source.key:r.evidence[source.key]?.key||source.key,value:text,quote}});
  }
  return changes;
}

/** Suggest name associations without changing or creating registry entries yet. */
export function organizationChanges(s,ids) {
  const normalize=name=>name.trim().replace(/\s+/g,' ').toLocaleLowerCase('it');
  return s.rows.filter(r=>ids.includes(r.id)&&!r.mergedInto).map(r=>{
    let original=r.values.organization||'',evidence=r.evidence.organization,source;
    if(!original.trim())for(let i=0;i<r.raw.length;i++){const text=r.raw[i];const named=text.match(/(?:Organizzazione|Ente):\s*([^;.]+)/i);const known=s.organizations.map(o=>text.match(new RegExp(o.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+'),'i'))).find(Boolean);const quote=named?.[1]?.trim()||known?.[0]||'';if(quote){original=quote;evidence={key:s.headers[i],value:text,quote};source={kind:'raw',key:s.headers[i],value:text};break;}}
    if(!original.trim())return null;
    const match=s.organizations.find(o=>normalize(o.name)===normalize(original));
    return {id:r.id,field:'organization',before:r.values.organization||'',after:match?.name||original,source,organization:match?{id:match.id,name:match.name,create:false}:{name:original,create:true},evidence};
  }).filter(c=>c&&(s.rows.find(r=>r.id===c.id).organizationId!==c.organization.id||c.organization.create));
}

/** Select cleanup changes only for explicit cell coordinates, never expand the selection. */
export function cleanupChanges(s,cells) {
  const ids=[...new Set(cells.map(c=>c.id))],allowed=new Set(cells.map(c=>`${c.id}:${c.field}`));
  return normalizationChanges(s,ids,['spaces','phone','address']).filter(c=>allowed.has(`${c.id}:${c.field}`));
}

/** Preview local formatting rules; phone formatting is an explicit prototype convention. */
export function normalizationChanges(s,ids,rules) {
  const changes=[];
  for(const r of s.rows.filter(r=>ids.includes(r.id)&&!r.mergedInto))for(const [field,original] of Object.entries(r.values)) {
    if(field==='external_id')continue;
    let value=original;
    if(rules.includes('spaces'))value=transformText(value,'spaces');
    if(field==='phone'&&rules.includes('phone')&&value){const compact=value.replace(/[\s().-]/g,'');if(/^(?:\+39|0039)?\d{6,12}$/.test(compact))value=compact.startsWith('0039')?'+'+compact.slice(2):compact.startsWith('+')?compact:'+39'+compact;}
    if(field==='address'&&rules.includes('address'))value=value.replace(/^v\.\s*/i,'Via ').replace(/^via\s+/i,'Via ').replace(/^piazza\s+/i,'Piazza ').replace(/^viale\s+/i,'Viale ');
    if(value!==original)changes.push({id:r.id,field,before:original,after:value,evidence:r.evidence[field]});
  }
  return changes;
}

/** Accept only selected preview changes; originals and provenance stay available. */
export function applyChanges(s,changes,kind) {
  for(const c of changes){const r=s.rows.find(r=>r.id===c.id);if(!r||(r.values[c.field]||'')!==c.before||c.source&&sourceValue(s,r,c.source)!==c.source.value||(c.dependencies||[]).some(d=>r.values[d.field]!==d.value))throw Error('Anteprima superata: rigenerala.');}
  for(const c of changes){const r=s.rows.find(r=>r.id===c.id);invalidate(s,r,c.field);r.values[c.field]=c.after;if(c.evidence)r.evidence[c.field]=c.evidence;if(c.manualEdit&&!r.manual.includes(c.field))r.manual.push(c.field);
    if(c.organization){let org=c.organization.id?s.organizations.find(o=>o.id===c.organization.id):s.organizations.find(o=>o.name.trim().replace(/\s+/g,' ').toLocaleLowerCase('it')===c.organization.name.trim().replace(/\s+/g,' ').toLocaleLowerCase('it'));if(!org){org={id:'org-'+(s.organizations.length+1),name:c.organization.name};s.organizations.push(org);}r.organizationId=org.id;r.values.organization=org.name;}
  }
  s.organizationSuggestions=organizationChanges(s,s.rows.map(r=>r.id));
  s.operations??=[];s.operations.push({kind,time:new Date().toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'}),changes:structuredClone(changes)});
  if(kind==='extraction')s.extracted=true;
  if(kind==='normalization')s.normalized=true;
  record(s,`${kind==='extraction'?'Estrazione':kind==='organizations'?'Associazione organizzazioni':kind==='composition'?'Composizione descrizioni':'Normalizzazione'}: ${changes.length} modifiche accettate`);
}

/** Simulate enrichment deterministically; coordinates deliberately never claim a real location. */
export function enrich(s,ids,kind='both') {
  if(s.geocoderConnected&&kind!=='taxonomy')throw Error('Usa il Geocoder reale per proporre posizioni.');
  for(const r of s.rows.filter(r=>ids.includes(r.id)&&!r.mergedInto)) {
    const address=r.values.address||'';
    if(kind!=='taxonomy'&&!r.geoAccepted)r.geo=address?( /\d/.test(address)?{label:'Posizione dimostrativa · civico riconosciuto',precise:true}:{label:'Indirizzo senza civico · da verificare',precise:false}):null;
    if(kind!=='geocoding'&&!r.categoryAccepted){r.taxonomyContext={fields:structuredClone(r.values),context:s.context,source:structuredClone(s.source)};const d=Object.values(r.values).join(' ').toLowerCase();r.category=/italiano/.test(d)?'Formazione linguistica':/legale/.test(d)?'Supporto legale':/pasti/.test(d)?'Alimentazione':/mediche/.test(d)?'Salute':/docce/.test(d)?'Igiene':/lavoro/.test(d)?'Lavoro':d?'Orientamento sociale':'';}
    r.ready=false;
  }
  s.enriched=true;record(s,`Enrichment simulato su ${ids.length} schede`);
}

/** Bind taxonomy to service content and source context; optional source identity is metadata. */
export function taxonomySnapshot(s,row){return JSON.stringify({values:Object.fromEntries(Object.entries(row.values).filter(([key,value])=>key!=='external_id'&&(key!=='declared_offers'||!emptyCell(value)))),raw:row.raw,context:JSON.stringify({source:s.source,context:s.context})});}

/** Explicitly accept one proposed enrichment; ambiguous locations require a manual decision. */
export function acceptEnrichment(s,id,field) {
  const r=s.rows.find(r=>r.id===id);
  if(field==='geo'&&positionStatus(r,s)!=='reliable')throw Error('La posizione richiede una verifica: lascia la scheda incompleta.');
  if(field==='category'&&!r.category)throw Error('Nessuna categoria proposta.');
  r[field==='geo'?'geoAccepted':'categoryAccepted']=true;r.ready=false;
}

/** Suggest only unambiguous paired original columns; never infer axis order from values. */
export function suggestCoordinateMapping(headers){
  const pick=aliases=>{const found=headers.filter(key=>aliases.includes(key.trim().toLowerCase()));return found.length===1?found[0]:'';};
  return {latitude:pick(['latitudine_fonte','latitudine','latitude','lat']),longitude:pick(['longitudine_fonte','longitudine','longitude','lon','lng'])};
}
/** Keep exact source strings separate from finite geographic numbers. */
function coordinatePair(latitude,longitude){
  const missing=value=>['','null'].includes(String(value??'').trim().toLowerCase());
  if(missing(latitude)&&missing(longitude))return {point:null,issue:'',kind:'missing'};
  if(missing(latitude)||missing(longitude))return {point:null,issue:'Coppia incompleta: servono latitudine e longitudine.',kind:'review'};
  const numeric=value=>typeof value==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())?Number(value.trim()):NaN;
  const lat=numeric(latitude),lon=numeric(longitude);
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return {point:null,issue:'Coordinate non numeriche o fuori intervallo geografico.',kind:'review'};
  if(lat===0&&lon===0)return {point:null,issue:'Coordinate 0,0: posizione da verificare.',kind:'review'};
  return {point:{latitude:lat,longitude:lon},issue:'',kind:'source'};
}
/** Bind source coordinates to their exact cells, native identity and current working address. */
export function sourceCoordinateSnapshot(s,row,mapping){
  mapping=mapping||{};
  return JSON.stringify({id:row.id,mapping,raw:[mapping.latitude,mapping.longitude].map(key=>row.raw[s.headers.indexOf(key)]??''),address:s.mapped?(row.values.address||''):(row.raw[s.headers.indexOf(s.mapping.address||'indirizzo')]||''),identity:row.raw[s.headers.indexOf('id_fonte')]??'',reference:row.raw[s.headers.indexOf('riferimento_originale')]??''});
}
/** Build a fully local, reviewable import without altering values or previous geographic work. */
export function sourceCoordinatePlan(s,mapping=s.coordinateMapping||suggestCoordinateMapping(s.headers)){
  if(!mapping.latitude||!mapping.longitude||mapping.latitude===mapping.longitude||![mapping.latitude,mapping.longitude].every(key=>s.headers.includes(key)))throw Error('Scegli due colonne originali distinte per latitudine e longitudine.');
  const selected={latitude:mapping.latitude,longitude:mapping.longitude};
  const entries=s.rows.filter(row=>!row.mergedInto).map(row=>{
    const raw={latitude:row.raw[s.headers.indexOf(selected.latitude)],longitude:row.raw[s.headers.indexOf(selected.longitude)]},pair=coordinatePair(raw.latitude,raw.longitude),key=s.mapping.address,originalAddress=key&&s.headers.includes(key)?row.raw[s.headers.indexOf(key)]:row.raw[s.headers.indexOf('indirizzo')];
    if(pair.point&&row.values.address&&originalAddress&&row.values.address.trim()!==originalAddress.trim()){pair.issue='Indirizzo di lavoro diverso dalla fonte: verifica la posizione.';pair.kind='review';}
    const observation={...pair,mapping:selected,raw,source:{name:s.source.name,url:row.raw[s.headers.indexOf('fonte_url')]||s.source.url||'',external_id:row.raw[s.headers.indexOf('id_fonte')]||'',captured_at:row.raw[s.headers.indexOf('acquisito_il')]||'',reference:row.raw[s.headers.indexOf('riferimento_originale')]||''},guard:sourceCoordinateSnapshot(s,row,selected)};
    return {id:row.id,observation,previous:JSON.stringify(row.sourcePosition??null),preservedProvider:!!row.geo?.real};
  });
  return {mapping:selected,entries};
}
/** Validate the complete preview before applying additive evidence; repeat imports retain decisions. */
export function applySourceCoordinatePlan(s,plan){
  if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima del foglio.');
  const current=sourceCoordinatePlan(s,plan.mapping);
  if(JSON.stringify(current)!==JSON.stringify(plan))throw Error('Coordinate o schede cambiate: riapri l’anteprima.');
  let changed=0;
  for(const entry of plan.entries){const row=s.rows.find(row=>row.id===entry.id);if(row.sourcePosition){const {review,reviewHistory,...core}=row.sourcePosition;if(JSON.stringify(core)===JSON.stringify(entry.observation))continue;}if(row.sourcePosition)(row.sourcePositionHistory??=[]).push(structuredClone(row.sourcePosition));row.sourcePosition=structuredClone(entry.observation);changed++;}
  s.coordinateMapping={...plan.mapping};if(changed)record(s,`Recuperate coordinate fonte: ${changed} osservazioni; posizioni e conferme precedenti conservate`);return changed;
}
/** A source observation remains usable only for its current cells and address, never by provider precision. */
export function sourcePositionStatus(s,row){
  const observation=row.sourcePosition;if(!observation)return 'missing';
  if(!observation.mapping||observation.mapping.latitude===observation.mapping.longitude||![observation.mapping.latitude,observation.mapping.longitude].every(key=>s.headers.includes(key))||!observation.raw)return 'review';
  if(observation.raw.latitude!==row.raw[s.headers.indexOf(observation.mapping.latitude)]||observation.raw.longitude!==row.raw[s.headers.indexOf(observation.mapping.longitude)])return 'review';
  if(observation.guard!==sourceCoordinateSnapshot(s,row,observation.mapping))return 'review';
  const pair=coordinatePair(observation.raw.latitude,observation.raw.longitude);
  if(!pair.point)return pair.kind;
  if(!observation.point||pair.point.latitude!==observation.point.latitude||pair.point.longitude!==observation.point.longitude)return 'review';
  if(observation.issue&&!(observation.review?.outcome==='use_source'&&observation.review.guard===observation.guard))return 'review';
  return 'source';
}
/** Resolve only missing/problematic positions; available source pairs and reliable candidates need no repeat call. */
export function needsGeocoding(s,row){return !row.mergedInto&&['missing','approximate','review'].includes(positionStatus(row,s));}

/** A shared position is usable only while both explicit links and native donor evidence remain current. */
export function sharedPositionStatus(s,row){
  const observation=row.sharedPosition;if(!observation)return 'missing';
  const donor=s?.rows.find(r=>r.id===observation.donor),link=row.sharedLocation;
  if(!donor||donor.sharedLocation?.guard!==JSON.stringify([donor.values.address,donor.values.external_id])||link?.guard!==JSON.stringify([row.values.address,row.values.external_id])||donor.mergedInto||donor.positionReviewRequested||!link||link.id!==observation.locationId||donor.sharedLocation?.id!==link.id||observation.address!==row.values.address||sourcePositionStatus(s,donor)!=='source'||JSON.stringify(donor.sourcePosition)!==observation.donorProof||JSON.stringify(observation.point)!==JSON.stringify(donor.sourcePosition.point))return 'review';
  const norm=value=>(value||'').toLocaleLowerCase('it').replace(/^v\.\s*/,'via ').replace(/\s+/g,' ').trim();
  if(!norm(row.values.address)||norm(row.values.address)!==norm(donor.values.address))return 'review';
  return 'source';
}

/** Distinguish available source evidence, review work and current provider reliability. */
export function positionStatus(row,s){
  if(row.positionReviewRequested)return 'review';
  if(!row.geo?.real&&row.sharedPosition)return sharedPositionStatus(s,row);
  if(!row.geo?.real&&row.sourcePosition)return sourcePositionStatus(s,row);
  if(!row.geo)return 'missing';
  if(!s?.geocoderConnected)return row.geo.precise?'reliable':'approximate';
  if(!row.geo.real)return 'missing';
  return geocoderReliable(s,row)?'reliable':row.geo.point?'approximate':'missing';
}

/** Freeze every input used by the real Geocoder; inherited fixtures never satisfy it. */
export function geocoderSnapshot(s,row){return JSON.stringify({title:s.title,source:s.source,context:s.context,id:row.id,values:Object.fromEntries(Object.entries(row.values).filter(([key,value])=>key!=='declared_offers'||!emptyCell(value))),manual:row.manual});}

/** Require a current attributable building/entrance candidate and explicit civic evidence. */
export function geocoderReliable(s,row){
  const geo=row.geo,point=geo?.point,result=geo?.result;
  return !!(!row.positionReviewRequested&&geo?.real&&geo.precise&&geo.guard===geocoderSnapshot(s,row)&&point&&result&&
    Number.isFinite(point.latitude)&&Math.abs(point.latitude)<=90&&Number.isFinite(point.longitude)&&Math.abs(point.longitude)<=180&&
    point.id===result.selected&&result.candidates?.some(candidate=>candidate.id===point.id&&candidate.latitude===point.latitude&&candidate.longitude===point.longitude)&&
    ['reliable_candidate','verified_registry'].includes(result.assessment)&&['building','entrance'].includes(point.precision)&&
    result.address?.civic&&Array.isArray(result.address.diagnoses)&&result.address.diagnoses.length===0);
}

/** Confirm only unconfirmed reliable positions in an explicit scope; retries change nothing. */
export function acceptReliablePositions(s,ids){
  const chosen=new Set(ids),rows=s.rows.filter(r=>chosen.has(r.id)&&!r.mergedInto&&positionStatus(r,s)==='reliable'&&!r.geoAccepted);
  for(const row of rows){row.geoAccepted=true;row.ready=false;}
  if(rows.length)record(s,`${rows.length} posizioni affidabili confermate`);
  return rows.length;
}

/** Compare synthetic offering identities within this dataset, never by shared address alone. */
export function scanDuplicates(s) {
  const norm=x=>(x||'').toLowerCase().replace(/^v\.\s*/,'via ').replace(/\s+/g,' ').trim();
  const old=new Map(s.pairs.map(p=>[`${p.a}:${p.b}`,p]));const pairs=[];
  for(let a=0;a<s.rows.length;a++)for(let b=a+1;b<s.rows.length;b++) {
    const x=s.rows[a],y=s.rows[b];
    if(x.values.name&&x.values.address&&norm(x.values.name)===norm(y.values.name)&&norm(x.values.address)===norm(y.values.address))pairs.push(old.get(`${x.id}:${y.id}`)||{a:x.id,b:y.id,decision:'pending'});
  }
  s.pairs=pairs;s.scanned=true;record(s,`Confronto interno: ${pairs.length} possibili doppioni`);
}

/** Keep an explicit decision for a pair; merging requires choosing every differing value. */
export function resolvePair(s,index,decision,choices={}) {
  const p=s.pairs[index];const a=s.rows.find(r=>r.id===p.a),b=s.rows.find(r=>r.id===p.b);
  if(!['distinct','pending','merged'].includes(decision))throw Error('Decisione non valida.');
  const restore=p.decision==='merged'&&p.beforeMerge;
  if(decision==='merged') {
    for(const key of Object.keys(fields))if((restore?restore.a:a).values[key]!== (restore?restore.b:b).values[key]&&!choices[key])throw Error(`Scegli il valore per ${fields[key]}.`);
    if(restore){Object.assign(a,structuredClone(restore.a));Object.assign(b,structuredClone(restore.b));}
    p.beforeMerge??={a:structuredClone(a),b:structuredClone(b)};
    const target=choices._survivor==='b'?b:a,other=target===a?b:a;
    const accepted=Object.fromEntries(Object.keys(fields).map(key=>[key,choices[key]==='b'?b.values[key]:a.values[key]]));
    const proof=Object.fromEntries(Object.keys(fields).map(key=>[key,choices[key]==='b'?b.evidence[key]:a.evidence[key]]));
    if(target.values.address!==accepted.address){target.geo=null;target.geoAccepted=false;}
    if(Object.keys(fields).some(k=>target.values[k]!==accepted[k]&&!['phone','hours','address'].includes(k))){target.category='';target.categoryAccepted=false;}
    target.values=accepted;target.evidence=proof;other.mergedInto=target.id;target.mergedInto=null;
    if(choices.organization)target.organizationId=(choices.organization==='b'?b:a).organizationId;
    p.survivor=target.id;p.choices=structuredClone(choices);
  } else {if(restore){Object.assign(a,structuredClone(restore.a));Object.assign(b,structuredClone(restore.b));}a.mergedInto=null;b.mergedInto=null;}
  p.decision=decision;a.ready=false;b.ready=false;
  for(const row of [a,b]){if(row.preparationChecks?.duplicates)row.preparationChecks.duplicates.stale=true;if(row.preparationCompleted)row.preparationCompleted.stale=true;}
  record(s,`Righe ${p.a} e ${p.b}: ${decision==='distinct'?'mantenute distinte':decision==='merged'?'unite':'confronto rimandato'}`);
}

/** Explain blockers; field requirements are assumptions to validate, not a database contract. */
export function issues(s,r) {
  const out=[];
  if(!r.values.name?.trim())out.push('Nome mancante');
  if(!r.values.address?.trim())out.push('Indirizzo mancante');
  if(!r.geoAccepted||positionStatus(r,s)!=='reliable')out.push(positionStatus(r,s)==='reliable'?'Posizione da confermare':positionStatus(r,s)==='source'?'Coordinate fonte disponibili · verifica geografica separata':'Posizione da risolvere');
  if(!r.categoryAccepted)out.push('Categoria da confermare');
  if(r.taxonomyReceipt&&r.taxonomyGuard!==taxonomySnapshot(s,r))out.push('Tassonomia superata: record o contesto modificati');
  if(!s.scanned)out.push('Confronto doppioni da eseguire');
  if(s.pairs.some(p=>(p.a===r.id||p.b===r.id)&&p.decision==='pending'))out.push('Possibile doppione da risolvere');
  return out;
}

/** Derive one summary bucket while retaining all independent blockers on the card. */
export function status(s,r) {
  if(r.mergedInto)return 'merged';
  if(s.pairs.some(p=>(p.a===r.id||p.b===r.id)&&p.decision==='pending'))return 'conflict';
  if(r.incomplete||s.mapped&&(!r.values.name?.trim()||!r.values.address?.trim()||s.enriched&&positionStatus(r,s)!=='reliable'))return 'incomplete';
  if(r.ready&&!issues(s,r).length)return 'ready';
  return 'todo';
}

/** Readiness always follows an explicit per-card human confirmation. */
export function markReady(s,id) {
  const r=s.rows.find(r=>r.id===id);
  if(r.mergedInto||issues(s,r).length)throw Error('Risolvi i punti aperti prima di dichiarare pronta questa scheda.');
  r.incomplete=false;r.ready=true;record(s,`Scheda ${id} dichiarata pronta`);
}

/** Select sufficiently complete, unresolved-free rows using the existing readiness criteria. */
export function eligibleForReview(s,row){return !row.mergedInto&&!row.ready&&!row.incomplete&&!issues(s,row).length;}

/** Validate a whole explicit selection before marking any row ready, with idempotent replay. */
export function markReadyMany(s,ids){
  const unique=[...new Set(ids)],rows=unique.map(id=>s.rows.find(r=>r.id===id));
  if(!unique.length)throw Error('Seleziona almeno una scheda.');
  if(rows.some(r=>!r||r.mergedInto||r.incomplete||issues(s,r).length))throw Error('La selezione è cambiata o contiene schede con punti aperti. Rivedi il filtro prima di confermare.');
  const pending=rows.filter(r=>!r.ready);
  for(const row of pending)markReady(s,row.id);
  return pending.length;
}

/** Apply a manual edit and revoke dependent decisions only when the value changes. */
export function editField(s,id,field,value) {
  const r=s.rows.find(r=>r.id===id);
  if(r.values[field]===value)return;
  invalidate(s,r,field);r.values[field]=value;
  if(field==='organization')r.organizationId=null;
  if(!r.manual.includes(field))r.manual.push(field);
  record(s,`Scheda ${id}: corretto ${fields[field]}`);
}

/** Count disjoint preparation outcomes, including rows explicitly absorbed by a merge. */
export function counts(s){return s.rows.reduce((all,r)=>{all[status(s,r)]++;return all;},{ready:0,conflict:0,incomplete:0,todo:0,merged:0});}

const civicPattern=String.raw`\d{1,4}(?:\s*(?:bis|ter)|\s*[/\-]\s*(?:\d{1,4}[a-z]?|[a-z])|\s*[a-z])?`;
const civic=new RegExp('^'+civicPattern+'$','i'),civicAndPlace=new RegExp('^'+civicPattern+String.raw`\s+(?:\d{5}\s+)?[a-zà-ü][a-zà-ü .’'()-]*$`,'i');

/** Detect an explicit civic locally; postal codes and digits inside street names do not suffice. */
export function civicStatus(address){
  if(emptyCell(address))return 'missing';
  const text=String(address).trim();
  if(/\b(?:s\.?n\.?c\.?|senza (?:numero|civico))\b/i.test(text))return 'missing';
  const parts=text.split(',').map(v=>v.trim());
  if(parts.slice(1).some(p=>civic.test(p)||civicAndPlace.test(p)))return 'present';
  const street=parts[0];
  if(/\b\d{5}\b/.test(street))return 'uncertain';
  if(/\s\d{1,4}(?:\s*[a-z]|\s*[/\-]\s*(?:\d{1,4}[a-z]?|[a-z])|\s*(?:bis|ter))?$/i.test(street))return 'present';
  if(/\s\d{1,4}[a-z]?(?:\s+Roma|\s+RM)(?:\b|$)/i.test(text))return 'present';
  // A complete comma-delimited place suffix with no civic is a source gap.
  if(parts.length>1&&parts.slice(1).every(p=>/^(?:\d{5}\s+)?[a-zà-ü .'-]+$/i.test(p)))return 'missing';
  if(!/\d/.test(text))return 'missing';
  return 'uncertain';
}

/** Re-evaluate historical local civic warnings without deleting their retained extraction evidence. */
export function currentCivicWarnings(address,messages){
  return civicStatus(address)==='present'?messages.filter(message=>!/^(?:Numero civico (?:assente|non riconosciuto con certezza)|Civico dichiarato assente)/.test(message)):messages;
}
