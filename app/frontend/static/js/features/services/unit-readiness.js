import {escapeHtml} from '../../format.js';
import {renderSourceInformation,elementKindLabel} from './source-facts.js';
/** Human assessment of provider results only. The common provider owns every readiness decision. */
const fieldNames={address_1:'via e civico',line1:'via e civico',city:'comune',state_province:'provincia',province:'provincia',postal_code:'CAP',country:'paese',operational_status:'stato operativo',status:'stato operativo',schedule:'orario o periodo',contact:'contatto',address:'indirizzo'};
const flags={schema_valid:'Rappresentazione valida di tutti gli elementi previsti',referentially_closed:'Riferimenti fra oggetti completi',structured_complete:'Informazioni strutturate complete',intended_entry_exportable:'Contenuto previsto esportabile',publication_ready:'Requisiti del profilo soddisfatti'};
const knownField=p=>p.required_field||p.field||(p.path||'').match(/\/fields\/([^/]+)/)?.[1];
export function problemLabel(problem){
 const field=knownField(problem),name=fieldNames[field]||'dato';
 if(['required_value_missing','supported_status_missing'].includes(problem.code)&&['operational_status','status'].includes(field))return 'Manca lo stato operativo del servizio';
 if(problem.code.startsWith('address_'))return 'Indirizzo da completare';
 if(problem.code==='bound_context_retained_unprojected')return 'Fatto del contesto acquisito ma non ancora rappresentato in HSDS';
 if(problem.code==='unresolved_source_fact')return field==='schedule'?'Orario o periodo da chiarire':field==='contact'?'Contatto da verificare':'Valore della fonte da chiarire';
 if(problem.code==='relationship_endpoint_deferred')return 'Collegamento sospeso: un elemento collegato non è ancora esportabile';
 if(problem.code==='owner_object_deferred')return 'Dato conservato: il relativo elemento non è ancora esportabile';
 if(problem.code==='intended_type_not_exported')return 'Un elemento previsto non è stato esportato';
 if(problem.code==='field_not_representable_on_this_export_owner')return 'Dato da collegare all’elemento corretto';
 if(problem.code==='required_value_missing')return 'Manca '+name;
 return 'Informazione da verificare prima dell’esportazione';
}
const count=(n,a,b)=>`${n} ${n===1?a:b}`;
export function renderUnitAssessment(raw){
 const unit=raw.preview_unit,result=raw.preview_readiness,members=[...(raw.preview_members||[]),...(raw.preview_related_members||[])],problems=result.problems||[];
 const facts=members.flatMap(member=>[...(member.facts||[]),...(member.contexts||[]).flatMap(context=>context.facts||[])]);
 const groups=new Map();
 for(const [index,problem]of problems.entries()){
  const key=problem.code==='address_required_components_missing'?JSON.stringify([problem.code,problem.element_id,[...(problem.value_ids||[])].sort()]):JSON.stringify([problemLabel(problem),(problem.missing_fields||problem.required_field&&[problem.required_field]||[]).map(field=>fieldNames[field]||field).sort()]);
  if(!groups.has(key))groups.set(key,[]);groups.get(key).push({index,problem});
 }
 const downstream=new Set(['relationship_endpoint_deferred','owner_object_deferred','intended_type_not_exported']);
 const conversion=new Set(['bound_context_retained_unprojected']);
 const renderGroup=observations=>{
  const problem=observations[0].problem,missing=[...new Set(observations.flatMap(({problem:p})=>p.missing_fields||p.required_field&&[p.required_field]||[]))];
  const ids=new Set(observations.flatMap(o=>o.problem.value_ids||[])),values=[...new Map(facts.filter(fact=>ids.has(fact.occurrence_id)).map(fact=>[fact.occurrence_id,fact])).values()];
  return `<article class="unit-problem"><h4>${escapeHtml(problemLabel(problem))}</h4>${missing.length?`<p>Da integrare: ${missing.map(field=>escapeHtml(fieldNames[field]||field)).join(', ')}.</p>`:''}<small>${count(observations.length,'segnalazione del report','segnalazioni del report')} · ${count(values.length,'valore riferito','valori riferiti')}</small><details><summary>Valori, ambiti e citazioni</summary>${values.map(fact=>`<div><strong>${escapeHtml(fact.label||fact.field)}</strong><p>${escapeHtml(fact.occurrence.value?.text||fact.occurrence.value?.literal||fact.occurrence.value?.formatted||fact.display||(fact.target_labels||[]).map(t=>t.label).join(' · '))}</p><small>${escapeHtml(fact.scope_label)} · ${escapeHtml(fact.occurrence_id)}</small></div>`).join('')}${observations.map(({index})=>`<details data-unit-problem="${index}"><summary>Segnalazione ${index+1}: dettagli ed evidenze integrali</summary><pre></pre></details>`).join('')}</details></article>`;
 };
 const primary=[...groups.values()].filter(g=>!downstream.has(g[0].problem.code)&&!conversion.has(g[0].problem.code)),limits=[...groups.values()].filter(g=>conversion.has(g[0].problem.code)),consequences=[...groups.values()].filter(g=>downstream.has(g[0].problem.code));
 const problemHtml=primary.map(renderGroup).join('')+(limits.length?`<details class="unit-conversion-limits"><summary>Limiti di conversione: fatti contestuali conservati</summary><p>Questi dati sono stati acquisiti e mantengono il proprio ambito. L’esportatore non li ha ancora rappresentati nel grafo HSDS; non sono informazioni mancanti né orari da inventare.</p>${limits.map(renderGroup).join('')}</details>`:'')+(consequences.length?`<details><summary>Conseguenze sui collegamenti e sugli oggetti non ancora esportabili</summary><p>Questi rilievi possono dipendere dai blocchi precedenti: non rappresentano necessariamente altre informazioni da cercare.</p>${consequences.map(renderGroup).join('')}</details>`:'');
 return `<section class="detail-section service-section" id="sec-info"><h3>Unità della fonte: ${escapeHtml(unit.roles.map(elementKindLabel).join(' / '))}</h3><p>${count(unit.offering_count,'offerta proposta contenuta','offerte proposte contenute')} · ${count(result.export_object_count,'oggetto HSDS prodotto','oggetti HSDS prodotti')}. Sono conteggi distinti.</p><h3>${result.ready?'Pronta secondo il report HSDS completo':'Da integrare o verificare'}</h3><p>Esito della versione valutata. Non è un’autorizzazione alla pubblicazione né una verifica operativa della sede.</p>${problems.length?`<h3>${count(primary.length,'tipo di problema principale','tipi di problema principali')} · ${count(problems.length,'segnalazione integrale','segnalazioni integrali')}</h3><p>Le segnalazioni dello stesso tipo sono raggruppate solo per lettura. Ogni valore, ambito e prova resta consultabile.</p>${problemHtml}`:'<p>Nessun blocco segnalato per questa unità nella valutazione completa.</p>'}<details><summary>Esito tecnico della valutazione HSDS per l’unità completa</summary><dl>${Object.entries(flags).map(([field,label])=>`<dt>${label}</dt><dd>${result[field]===true?'Sì':result[field]===false?'No':'Non valutato'}</dd>`).join('')}</dl></details><details data-unit-source-notes><summary>Segnalazioni della fonte (${result.source_diagnostics?.length||0}) · distinte dai blocchi HSDS</summary><p>Avvisi di acquisizione, classificazione o lettura della fonte. Non comportano esclusioni automatiche e non equivalgono a requisiti HSDS mancanti.</p><pre></pre></details><details data-unit-advanced><summary>Oggetti HSDS, copertura e scelte di proiezione integrali</summary><pre></pre></details><details data-unit-related><summary>${count(raw.preview_related_members?.length||0,'altro elemento o contesto conservato','altri elementi e contesti conservati')}</summary><pre></pre></details></section>${renderSourceInformation(raw,{unitMode:true})}`;
}
export function bindUnitInspection(root,raw){
 const bind=(selector,value)=>{const panel=root.querySelector(selector);if(!panel)return;panel.addEventListener('toggle',()=>{if(panel.open&&!panel.dataset.loaded){panel.querySelector('pre').textContent=JSON.stringify(value,null,2);panel.dataset.loaded='1';}});};
 bind('[data-unit-source-notes]',raw.preview_readiness.source_diagnostics||[]);bind('[data-unit-advanced]',raw.preview_readiness);bind('[data-unit-related]',raw.preview_related_members);
 for(const panel of root.querySelectorAll('[data-unit-problem]'))bind(`[data-unit-problem="${panel.dataset.unitProblem}"]`,raw.preview_readiness.problems[Number(panel.dataset.unitProblem)]);
}
