/** Additive recovery of typed criterion companions, exact source identity joins and guarded previews. */
import {normalizationPlan,normalizationRecipe,applyColumnExpansion,record} from './model.mjs';
const correctedKey='Dettagli criteri · JSON fonte conservata';
const raw=(s,row,key)=>row.raw[s.headers.indexOf(key)]||'';
const ordered=value=>JSON.stringify(Object.entries(value||{}).sort(([a],[b])=>a.localeCompare(b)));
const snapshot=s=>JSON.stringify([s.filename,s.headers,s.rows,s.mapping,s.expandedColumns,s.pendingOperation]);

/** Refuse duplicate/missing IDs or changed boolean evidence before proposing a repair. */
export function criterionRecoveryPlan(s,evidence){
  if(s.pendingOperation)throw Error('Conferma o annulla prima l’anteprima');
  if(!['id_fonte','criteri_accesso_fonte','criteri_accesso_dettaglio_fonte'].every(key=>s.headers.includes(key)))throw Error('Mancano gli identificativi e i criteri Helpinet');
  const byId=new Map(evidence.records.map(item=>[item.external_key,item]));
  if(byId.size!==evidence.records.length||!evidence.sha256)throw Error('Evidenza fonte non univoca');
  const seen=new Set(),entries=s.rows.filter(r=>!r.mergedInto).map(row=>{
    const id=raw(s,row,'id_fonte'),item=byId.get(id);if(!id||seen.has(id)||!item||!Array.isArray(item.details))throw Error('Identità fonte assente o duplicata: '+id);seen.add(id);
    let flags;try{flags=JSON.parse(raw(s,row,'criteri_accesso_fonte'));}catch{throw Error('Flag originali non leggibili: '+id);}
    if(ordered(flags)!==ordered(item.flags))throw Error('Criteri fonte diversi per '+id+': nessuna correzione applicata');
    const after=JSON.stringify(item.details),before=raw(s,row,'criteri_accesso_dettaglio_fonte');let equal=false;try{equal=JSON.stringify(JSON.parse(before))===after;}catch{}
    return {id:row.id,externalId:id,before,after,changed:!equal};
  });
  const trial=structuredClone(s);trial.expandedColumns??=[];
  const existing=trial.expandedColumns.find(c=>c.key===correctedKey);
  if(existing&&!existing.retainedEvidence)throw Error('Esiste una colonna omonima non appartenente al recupero');
  const col={key:correctedKey,source:'criteri_accesso_dettaglio_fonte',path:'typed-details',mode:'retained-json',values:Object.fromEntries(entries.map(e=>[e.id,e.after])),manualValues:{},rowIds:entries.map(e=>e.id),retainedEvidence:{source:evidence.source,sha256:evidence.sha256}};
  if(existing)Object.assign(existing,col);else trial.expandedColumns.push(col);
  const transformations=[];
  // Update only the already existing criteria outputs, preserving IDs, manual cells and human decisions.
  for(const column of trial.expandedColumns.filter(c=>c.recipe?.kind==='criteria'&&c.source==='criteri_accesso_fonte')){
    const plan=normalizationPlan(trial,column.source,entries.map(e=>e.id),column.recipe,correctedKey);
    if(!plan.columns.some(c=>c.path===column.path))continue;
    transformations.push({key:column.key,path:column.path});
    applyColumnExpansion(trial,plan,[column.path],{}, {},[],{[column.path]:{key:column.key,snapshot:JSON.stringify(column)}});
  }
  const changes=trial.rows.flatMap(row=>Object.keys(row.values).filter(key=>row.values[key]!==s.rows.find(r=>r.id===row.id).values[key]).map(key=>({id:row.id,key,before:s.rows.find(r=>r.id===row.id).values[key],after:row.values[key]})));
  return {snapshot:snapshot(s),entries,transformations,changes,trial,evidence:{source:evidence.source,sha256:evidence.sha256}};
}

/** Apply the reviewed additive state only while every source, manual edit and annotation is unchanged. */
export function applyCriterionRecovery(s,plan){
  if(s.pendingOperation||snapshot(s)!==plan.snapshot)throw Error('Anteprima superata: rigenera il recupero');
  s.expandedColumns=plan.trial.expandedColumns;s.rows=plan.trial.rows;s.pairs=plan.trial.pairs;s.scanned=plan.trial.scanned;
  s.sourceRecoveries??=[];s.sourceRecoveries.push({kind:'criteria',evidence:plan.evidence,ids:plan.entries.map(e=>e.id),changed:plan.changes.map(c=>({id:c.id,key:c.key})),at:new Date().toISOString()});
  record(s,`Recupero dettagli fonte: ${plan.entries.filter(e=>e.changed).length} righe, ${plan.changes.length} valori aggiornati; originali conservati`);
}

/** Preview retained evidence in the existing compact dialog; importing is always explicit. */
export function createSourceRecovery({state,save,render,modal,esc,button,toast}){
  let plan;
  async function open(){
    const owner=state(),response=await fetch('/community/foglio/criteri-helpinet',{cache:'no-store'});
    if(!response.ok)throw Error('Fonte Helpinet non disponibile o diversa dalla copia verificata.');
    const evidence=await response.json();
    if(state()!==owner)throw Error('Preparazione cambiata');plan=criterionRecoveryPlan(owner,evidence);
    modal('Anteprima recupero dettagli Helpinet',`<p>${plan.entries.length} identità esatte · ${plan.entries.filter(e=>e.changed).length} dettagli da recuperare · ${plan.changes.length} valori di lavoro modificati.</p><p>Nuova colonna JSON dalla fonte conservata. Aggiorna soltanto le colonne criteri già derivate; correzioni manuali e altri campi restano conservati. Descrizioni dipendenti e controlli dei soli campi cambiati richiederanno revisione.</p><details><summary>Provenienza</summary><p>${esc(evidence.source)}</p><code>${evidence.sha256}</code></details><div class="column-preview-samples">${plan.changes.slice(0,8).map(c=>`<section><b>Riga ${c.id} · ${esc(c.key)}</b><p>Prima: ${esc(c.before)}</p><p>Dopo: ${esc(c.after)}</p></section>`).join('')||'<p>Nessun valore di lavoro da aggiornare; il recupero aggiunge soltanto l’evidenza strutturata.</p>'}</div>`,button('Annulla','close')+button('Applica recupero','source-recovery-apply','primary'),{floating:true});
  }
  function handle(action){if(action!=='source-recovery-apply')return false;applyCriterionRecovery(state(),plan);document.querySelector('#dialog').close();save();render();toast('Dettagli recuperati; rivedi i soli campi modificati.');return true;}
  return {open,handle};
}
