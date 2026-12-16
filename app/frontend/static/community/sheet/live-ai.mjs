/** Connect explicit prototype decisions to the lab's bounded, durable AI operations. */
import {fields,sourceValue,taxonomySnapshot,loadCSV} from './model.mjs';
const stringify=value=>JSON.stringify(value);
const format=field=>field==='phone'?'contacts':field==='hours'?'schedules':'text';
const parse=value=>{try{return /^[\[{]/.test(value)?JSON.parse(value):value;}catch{return value;}};

/** Explain saved outcomes using receipt facts; incomplete JSON never becomes record data. */
export function batchResultText(quote){
 const summary=quote.summary||{},failure=summary.failures?.[0];
 let text=`Piano ${quote.state==='completed'?'completato':quote.state==='stopped'?'fermato':quote.state}: ${summary.records_returned||0}/${quote.records} record restituiti.`;
 if(failure){const labels={incomplete:'Risposta incompleta',uncertain:'Esito incerto',refused:'Rifiuto del modello',invalid_schema:'Risposta non conforme allo schema'};text+=' '+(labels[failure.state]||'Esito '+failure.state)+'.';if(failure.output_limit_observed)text+=` Limite di uscita raggiunto: ${failure.output_tokens}/${failure.output_limit} token.`;}
 if(summary.cancelled_calls)text+=` ${summary.cancelled_calls} richieste non inviate; prenotazioni rilasciate.`;
 if(summary.estimated_spent_microusd>0)text+=` Costo stimato dagli usi effettivi: $${(summary.estimated_spent_microusd/1000000).toFixed(6)}.`;
 if(summary.unknown_cost_calls)text+=` ${summary.unknown_cost_calls} costi non disponibili: prenotazione conservata.`;
 return text+' Ricevute conservate. Nessuna ripetizione automatica.';
}

/** Own selection snapshots, stale guards and proposals behind one prototype controller. */
export function createLiveAI({state,selected,save,render,modal,toast,esc,button}){
 let estimateTimer,estimateGeneration=0,requestEstimate=null,usageSummary=null,lastUsage=null,lastUsageUnknown=false,estimateError='',batchBusy=false;
 let dispatchEpoch=0;
 let draftRevision=0,fieldText='',sheet,timer,generation=0,inflight=false,preparing=false,hint=null,chosen=[],message='',plan=null,operation=null;
 const s=()=>state();
 const context=()=>stringify({source:s().source,context:s().context});
 const scope=()=>sheet.scope('extraction').map(c=>{const row=s().rows.find(r=>r.id===c.id);return {id:c.id,source:sourceValue(s(),row,sheet.source())};});
 const signature=()=>stringify({preparation:s().aiPreparationId,step:s().step,source:sheet.source(),records:scope(),context:context()});
 const extractionSignature=(names=chosen)=>stringify({selection:signature(),fields:names,instruction:s().sheetUI?.instruction||'',example:s().sheetUI?.example||''});
 const resolveFields=text=>{const aliases=Object.fromEntries(Object.entries(fields).filter(([key])=>key!=='declared_offers').flatMap(([key,label])=>[[key.toLocaleLowerCase('it'),key],[label.toLocaleLowerCase('it'),key]]));Object.assign(aliases,{contatti:'phone',telefono:'phone',orari:'hours',descrizione:'description',indirizzo:'address'});const tokens=text.split(/[,;\n]/).map(value=>value.trim()).filter(Boolean);const unknown=tokens.filter(value=>!aliases[value.toLocaleLowerCase('it')]);if(unknown.length)throw Error('Campi non riconosciuti: '+unknown.join(', ')+'. Usa uno dei campi suggeriti o del foglio.');return [...new Set(tokens.map(value=>aliases[value.toLocaleLowerCase('it')]))];};
 const mapping=names=>Object.fromEntries(names.map(name=>[name,format(name)]));
 const base=(mode,source,names)=>({mode,model:'gpt-6-luna',instruction:'',source,fields:names,context:context(),example:'',schema:{}});

 /** Call only same-origin lab routes; never expose provider credentials to the browser. */
 async function api(path,body){
  if(body&&(path==='/auto-suggest'||path.startsWith('/run/')||/\/(start|next)$/.test(path)))enabled();
  const response=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Lab-Token':document.body.dataset.token},body:JSON.stringify(body)}:{});
  const value=await response.json();if(!response.ok)throw Error(response.status===403?'Sessione del banco scaduta dopo il riavvio: salva e ricarica la pagina. Nessun invio effettuato.':value.error||'Operazione IA non disponibile');return value;
 }
 /** Describe the same bounded extraction request for both estimates and dispatch. */
 function extractionRequest(){
  const names=resolveFields(fieldText),rows=scope();
  if(!names.length)throw Error('Indica almeno un campo da estrarre.');
  if(!rows.length||rows.length>100)throw Error('Seleziona da 1 a 100 righe visibili.');
  const mode='batch',body=base(mode,'Gruppo selezionato',names);
  body.output_formats=mapping(names);if(mode==='batch')body.records=rows.map(row=>({id:String(row.id),source:row.source}));
  body.instruction=s().sheetUI?.instruction||'Estrai i campi scelti con prove letterali.';body.example=s().sheetUI?.example||'';
  return {body,rows};
 }
 /** Show real reported usage separately from heuristic future input and output limits. */
 const dollars=value=>'$'+(value/1000000).toFixed(6);
 /** Display cost ranges rather than inventing the model's future output length. */
 function quoteMarkup(quote){const t=quote.tokens,c=quote.cost,available=quote.status.budget_microusd-quote.status.held_microusd;return `<p><b>${quote.records} righe · ${quote.planned_calls} chiamate</b> a Luna.</p><p>Ingresso stimato: circa ${t.input_approx} token (${t.input_low}–${t.input_high}) · ${dollars(c.input_estimate_microusd)}. Uscita: fino a ${t.output_limit} token · fino a ${dollars(c.output_limit_microusd)}.</p><p><b>Intervallo di costo orientativo: ${dollars(c.range_low_microusd)}–${dollars(c.range_high_microusd)}</b>. Il minimo rappresenta il solo ingresso stimato; l’uscita effettiva non è prevedibile.</p><p>Prenotazione massima prudenziale: <b>${dollars(quote.ceiling_microusd)}</b> · budget residuo attuale (dopo eventuali prenotazioni): ${dollars(available)} su ${dollars(quote.status.budget_microusd)}.</p><small>Stima senza tokenizer, nessuna garanzia né sconto cache presunto. Include schema, esempi e contesto ripetuti in ogni chiamata. Prezzi e limiti congelati sono visibili nei dettagli.</small>`;}
 function tokenMarkup(){const total=usageSummary?.tokens;return `<div class="cost-overview"><span><small>Spesa stimata finora · intero banco</small><strong>${Number.isFinite(usageSummary?.spent_microusd)?dollars(usageSummary.spent_microusd):'Non disponibile'}</strong>${usageSummary?.unknown_cost_calls?`<small>${usageSummary.unknown_cost_calls} costi non disponibili</small>`:''}</span><span><small>Impegnato / budget</small><strong>${usageSummary?dollars(usageSummary.held_microusd)+' / '+dollars(usageSummary.budget_microusd):'…'}</strong></span><span><small>Prossima selezione</small><strong>${s().step===3&&requestEstimate?dollars(requestEstimate.cost.range_low_microusd)+'–'+dollars(requestEstimate.cost.range_high_microusd):'Da stimare'}</strong><small>${s().step===3&&requestEstimate?requestEstimate.records+' righe · '+requestEstimate.planned_calls+' chiamate':esc(estimateError||'Seleziona i dati e indica i campi')}</small></span></div>${s().step===3&&requestEstimate?`<details id="cost-details"><summary>Token e preventivo</summary>${quoteMarkup(requestEstimate)}</details><details id="prompt-details"><summary>Dettagli del prompt · richiesta completa</summary><pre>${esc(JSON.stringify(requestEstimate.children.map(child=>child.call_report),null,2))}</pre></details>`:''}<details id="usage-details"><summary>Consumi e ricevute</summary>${total?`<p>Token effettivi del banco: ${total.input.toLocaleString('it-IT')} ingresso · ${total.output.toLocaleString('it-IT')} uscita${total.unknown_calls?' · '+total.unknown_calls+' consumi non disponibili':''}.</p>`:''}${lastUsage?`<p>Ultima chiamata: ${lastUsage.input_tokens} ingresso · ${lastUsage.output_tokens} uscita.</p>`:lastUsageUnknown?'<p>Ultima chiamata: consumo non disponibile.</p>':''}<p>Importi in USD, stimati dalle ricevute: non sono una fattura. L’impegnato include prenotazioni e margini prudenziali.</p><a href="/" target="_blank" rel="noopener">Apri richieste, ricevute e budget</a></details>`;}
 /** Preserve open disclosures during a free accounting refresh. */
 function paintTokens(){const host=document.querySelector('#live-token-info');if(host){const open=[...host.querySelectorAll('details[open]')].map(el=>el.id);host.innerHTML=tokenMarkup();for(const id of open){const detail=host.querySelector('#'+id);if(detail)detail.open=true;}}}
 /** Announce actual progress without replacing the operator's active input. */
 function feedback(){const busy=inflight||preparing;return `<div class="request-feedback ${busy?'is-busy':''}" role="status" aria-live="polite" aria-busy="${busy}">${busy?'<span class="request-spinner" aria-hidden="true"></span>':''}<span>${esc(message||(busy?'Richiesta in elaborazione…':'Nessuna richiesta in corso.'))}</span></div>`;}
 function paintFeedback(){for(const host of document.querySelectorAll('#live-feedback,#live-inline-feedback'))host.innerHTML=feedback();}
 /** Refresh cumulative accounting from the local ledger, never from a model request. */
 async function refreshUsage(){try{usageSummary=await api('/usage');if(requestEstimate)requestEstimate={...requestEstimate,status:usageSummary};paintTokens();}catch{}}
 /** Debounce free estimates and reject responses for superseded input snapshots. */
 function queueEstimate(){
  clearTimeout(estimateTimer);requestEstimate=null;estimateError='';const own=++estimateGeneration;paintTokens();
  if(s().step!==3||s().pendingOperation||inflight||preparing)return;
  estimateTimer=setTimeout(async()=>{try{const {body}=extractionRequest(),frozen=stringify(body);const result=await api('/extraction/estimate',body);if(own!==estimateGeneration||stringify(extractionRequest().body)!==frozen)return;requestEstimate=result;paintTokens();}catch(error){if(own===estimateGeneration){estimateError=error.message;paintTokens();}}},450);
 }
 /** Require one preparation-level decision before automatic external suggestions can occur. */
 function enabled(){if(!s().aiEnabled)throw Error('Abilita prima IA reale per questa preparazione.');}
 /** Persist editable target choices independently of generated values or paid work. */
 function rememberFields(){s().sheetUI??={};s().sheetUI.aiFields=fieldText;save();}
 /** Keep a manually edited field list focused when an asynchronous hint finishes. */
 function renderHints(){const input=document.querySelector('#live-fields-input'),focused=document.activeElement===input,range=focused?[input.selectionStart,input.selectionEnd]:null;render();if(focused){const next=document.querySelector('#live-fields-input');next?.focus({preventScroll:true});if(next&&range)next.setSelectionRange(...range);}}
 /** Debounce explicit selection events; render/reload alone never schedules requests. */
 function selectionChanged(){
  clearTimeout(timer);const current=++generation,selectionDraft=draftRevision;hint=null;chosen=[];fieldText='';plan=null;queueEstimate();if(s().sheetUI)delete s().sheetUI.aiHint;rememberFields();
  if(!s().aiEnabled||s().sheetUI?.mappingMode||s().step!==3||s().pendingOperation||!scope().length)return;
  message='Suggerimenti in preparazione sulla selezione visibile…';render();
  timer=setTimeout(async()=>{
   if(current!==generation||inflight||preparing||!s().aiEnabled||s().pendingOperation||s().step!==3)return;
   const frozen=signature(),draft=selectionDraft,cells=scope();
   if(!cells.length)return;
   const samples=[...new Set(cells.map(c=>c.source).filter(v=>v.trim()))].slice(0,3);
   const perSample=Math.floor((800-Math.max(0,samples.length-1)*5)/Math.max(1,samples.length));
   const source=samples.map(value=>value.slice(0,perSample)).join('\n---\n');
   if(!source.trim()){message='Le celle selezionate sono vuote.';render();return;}
   inflight=true;message='Richiesta di suggerimenti inviata · in elaborazione…';paintFeedback();
   try{
    const rows=cells.map(cell=>s().rows.find(row=>row.id===cell.id));
    const names=Object.keys(fields).filter(field=>!['external_id','declared_offers'].includes(field)&&(sheet.source().kind==='field'&&field===sheet.source().key||rows.some(row=>!row.values[field]?.trim())));
    const body=base('suggest',source,names);
    body.output_formats=mapping(names);body.instruction='Elenca solo i campi estraibili dal testo campionato, fra quelli ammessi.';
    body.schema=(await api('/schema',body)).schema;
    if(current!==generation||frozen!==signature()||!s().aiEnabled)return;
    const result=await api('/auto-suggest',body);
    if(current!==generation||frozen!==signature()||!s().aiEnabled)return;
    const inspection=result.result?.receipt?.inspection;
    hint={sample:samples.length,total:cells.length,characters:source.length,signature:frozen,fields:result.fields.filter(key=>Object.hasOwn(fields,key)),experiment_id:result.experiment_id};if(draft===draftRevision){chosen=[...hint.fields];fieldText=chosen.map(key=>fields[key]).join(', ');}
    s().sheetUI.aiHint=hint;rememberFields();queueEstimate();if(result.result?.receipt?.usage)lastUsage=result.result.receipt.usage;refreshUsage();
    message=result.local?'Suggerimento locale · nessuna chiamata IA.':'Luna · suggerimento sul campione, non estrazione né verifica di completezza.';
    if(result.result&&result.result.state!=='completed')message='Suggerimento non disponibile: '+result.result.state+'. Nessuna ripetizione automatica.';
    if(inspection&&!inspection.schema_valid)message='Risposta non conforme: nessun campo suggerito.';
   }catch(error){if(current===generation)message=error.message;}
   finally{inflight=false;if(current===generation){renderHints();queueEstimate();}else render();}
  },1200);
 }
 /** Render an editable field list with model-derived suggestions as optional hints. */
 function controls(){return `<label>Campi da estrarre<input id="live-fields-input" type="text" value="${esc(fieldText)}" ${preparing||batchBusy||s().pendingOperation?'disabled':''} placeholder="Indirizzo, Contatti, Orari, Descrizione" autocomplete="off"></label><div class="live-field-hints"><small>${hint?`Campione ${hint.sample||'fino a 3'} di ${hint.total||scope().length} celle, testi abbreviati (${hint.characters||'fino a 800'} caratteri). Suggeriti:`:'I suggerimenti appariranno dopo la selezione della colonna. I campi sono sempre compilabili a mano.'}</small>${hint?.fields.map(key=>button(esc(fields[key]),'live-add:'+key,'small-button',inflight||s().pendingOperation?'disabled':'')).join('')||''}</div>`;}
 /** Keep execution status and consent beside the single extraction command. */
 function panel(){return `<section class="ai-cost-strip live-ai-panel" aria-label="Spesa e preventivo"><div id="live-feedback">${feedback()}</div><div id="live-token-info" class="live-token-info">${tokenMarkup()}</div><div class="cost-actions">${s().sheetUI?.aiLastBatch?button('Resoconto ultimo piano','live-batch-result','quiet'):''}${s().sheetUI?.aiBatch?button('Rivedi / riprendi piano','live-batch-review','quiet')+button('Ferma richieste rimanenti','live-batch-cancel','quiet'):''}</div></section>`;}

 /** Freeze a bounded request, presenting its exact schema/input/cost before dispatch. */
 async function prepare(body,guard,kind,confirm=true){
  enabled();const epoch=dispatchEpoch;body.schema=(await api('/schema',body)).schema;if(epoch!==dispatchEpoch)throw Error('Preparazione IA interrotta.');
  const key='connected-'+crypto.randomUUID();
  const preview=await api('/preview',{request:body,key});
  if(epoch!==dispatchEpoch)throw Error('Preparazione IA interrotta.');
  if(guard()!==operation.guard)throw Error('Gli input sono cambiati: prepara una nuova richiesta.');
  plan={preview,body,guard,kind};message='Preventivo pronto · invio in attesa di conferma.';
  if(!confirm){requestEstimate={tokens:preview.token_estimate,ceiling_microusd:preview.ceiling_microusd};return;}
  modal('Controlla la richiesta IA',`<p>Una chiamata a GPT-6 Luna · massimo stimato $${(preview.ceiling_microusd/1000000).toFixed(6)} · nessun retry.</p>${preview.token_estimate?`<p>Stima ingresso: circa ${preview.token_estimate.input_approx} token (${preview.token_estimate.input_low}–${preview.token_estimate.input_high}, orientativi); uscita massima ${preview.token_estimate.output_limit} token.</p><details><summary>Ripartizione dell’input in byte</summary><pre>${esc(JSON.stringify(preview.token_estimate.input_parts_bytes,null,2))}</pre></details>`:''}<p>La risposta crea solo proposte. Le confermerai separatamente nel foglio o nella tassonomia.</p><details><summary>Dettagli del prompt · richiesta completa</summary><pre>${esc(JSON.stringify(preview.call_report,null,2))}</pre></details>`,button('Annulla','close')+button('Invia una chiamata reale','live-send','primary'));
 }
 /** Reject acceptance if source, visible selection or preparation context has changed. */
 function assertExtractionCurrent(){if(s().pendingOperation?.aiGuard&&extractionSignature(s().pendingOperation.requestedFields)!==s().pendingOperation.aiGuard)throw Error('Selezione, filtro o contesto cambiati: annulla e rigenera la proposta.');}
 /** Bind taxonomy confirmation to all current original/consolidated record inputs. */
 function taxonomySignature(row){return taxonomySnapshot(s(),row);}
 /** Reject stale taxonomy without altering a previously accepted human decision. */
 function assertTaxonomyCurrent(id){const row=s().rows.find(r=>r.id===id);if(row.taxonomyGuard!==taxonomySignature(row))throw Error('Scheda o contesto cambiati: rigenera la proposta tassonomica.');}
 /** Stage validated extraction cells with evidence and conservative inclusion defaults. */
 function stageExtraction(receipt){
  const body=plan.body,inspection=receipt.inspection;
  if(!inspection?.schema_valid)throw Error('Risposta non conforme: nessuna proposta applicabile.');
  const outputs=body.mode==='batch'?inspection.records.map(item=>({id:item.id,inspection:item.inspection})):[{id:String(operation.rows[0].id),inspection}];
  const changes=[];let unsupported=0;
  for(const output of outputs){
   const row=s().rows.find(r=>String(r.id)===output.id);if(!row)continue;
   const validated=output.inspection;
   for(const field of body.fields){
    const value=validated.canonical_output?.[field];
    if(value===null||value===undefined||Array.isArray(value)&&!value.length||row.manual.includes(field))continue;
    const paths=Array.isArray(value)?value.map((_,i)=>'/'+field+'/'+i):['/'+field];
    const evidence=paths.map(path=>validated.verified.find(item=>item.field===path));
    if(evidence.some(item=>!item)){unsupported++;continue;}
    const after=typeof value==='string'?value:JSON.stringify(value);
    if(after===(row.values[field]||''))continue;
    changes.push({id:row.id,field,before:row.values[field]||'',after,
      source:{...operation.source,value:sourceValue(s(),row,operation.source)},
      evidence:{key:operation.source.key,value:operation.rows.find(r=>r.id===row.id).source,
        quotes:evidence.map(item=>item.quote),providerValue:value,experiment_id:plan.preview.id}});
   }
  }
  sheet.preview(changes,'extraction',body.fields);
  if(s().pendingOperation){s().pendingOperation.aiGuard=operation.guard;s().pendingOperation.aiReceipt={id:plan.preview.id,inspection};save();render();}
  toast(`${changes.length} valori proposti; ${unsupported} campi senza prove sufficienti. Nessun dato applicato.`);
 }
 /** Recover a plan explicitly; a reload never dispatches paid work. */
 function restoreBatch(){const saved=s().sheetUI?.aiBatch;if(!saved)throw Error('Nessun piano da recuperare.');operation=saved.operation;plan={body:saved.body,preview:{id:saved.id},guard:extractionSignature,kind:'extraction'};if(extractionSignature(saved.body.fields)!==operation.guard)throw Error('Selezione o contesto cambiati. Ferma il piano rimasto; le ricevute sono conservate.');return saved;}
 /** Present every actual frozen input and schema before the spending decision. */
 function showBatch(quote){restoreBatch();const remaining=quote.children.filter(c=>c.state==='prepared'||c.state==='reserved').length,insufficient=quote.state==='prepared'&&(quote.ceiling_microusd>quote.status.budget_microusd-quote.status.held_microusd||quote.status.calls+quote.planned_calls>quote.status.max_calls);modal('Preventivo estrazione completa',quoteMarkup(quote)+`${insufficient?'<p><b>Budget o posti insufficienti per l’intero piano: annulla e riduci la selezione.</b></p>':''}<p>${remaining} richieste ancora da inviare · stato ${esc(quote.state)}. Nessun retry automatico. Esiti incerti fermano il piano; le prove già ottenute restano disponibili.</p><details><summary>Input, schema, prezzi e limiti effettivi per ogni chiamata</summary><pre>${esc(JSON.stringify(quote.children.map(c=>c.call_report),null,2))}</pre></details>`,button('Chiudi senza inviare','close')+button('Ferma piano','live-batch-cancel')+button(quote.state==='prepared'?'Conferma costo e invia il piano':'Riprendi / recupera risultati','live-batch-send','primary',insufficient||quote.state==='stopped'&&remaining?'disabled':''));}
 /** Combine only completed, independently inspected records into one green preview. */
 function stageBatch(quote){const dispatched=[...quote.children].reverse().find(c=>!['prepared','reserved','cancelled'].includes(c.state));if(dispatched){lastUsage=dispatched.receipt?.usage||null;lastUsageUnknown=!lastUsage;}if(requestEstimate)requestEstimate={...requestEstimate,status:quote.status};const records=quote.children.flatMap(c=>c.state==='completed'&&c.receipt?.inspection?.schema_valid?c.receipt.inspection.records:[]);if(records.length)stageExtraction({inspection:{schema_valid:true,records}});message=batchResultText(quote);s().sheetUI.aiLastBatch={id:quote.id,message};save();}
 /** Run sequential children only after explicit confirmation; admission/rate errors pause. */
 async function sendBatch(){const saved=restoreBatch(),epoch=dispatchEpoch;enabled();document.querySelector('#dialog').close();message='Richiesta inviata · piano in elaborazione…';inflight=true;batchBusy=true;render();try{let quote=await api('/extraction/'+saved.id);if(epoch!==dispatchEpoch)throw Error('Invio interrotto dalla disattivazione IA.');if(quote.state==='prepared')quote=await api('/extraction/'+saved.id+'/start',{});while(quote.state==='active'){restoreBatch();enabled();if(epoch!==dispatchEpoch)throw Error('Invio interrotto dalla disattivazione IA.');message=`Richiesta inviata · gruppo ${Math.min(quote.children.filter(c=>c.state==='completed').length+1,quote.planned_calls)}/${quote.planned_calls} in elaborazione…`;render();quote=await api('/extraction/'+saved.id+'/next',{});message=`Elaborate ${quote.children.filter(c=>c.state==='completed').length}/${quote.planned_calls} chiamate; nessun retry.`;render();}if(epoch!==dispatchEpoch)throw Error('Piano fermato; risultati disponibili nelle ricevute.');restoreBatch();stageBatch(quote);delete s().sheetUI.aiBatch;save();}catch(error){if(epoch!==dispatchEpoch||!s().aiEnabled||!s().sheetUI?.aiBatch||extractionSignature(saved.body.fields)!==saved.operation.guard){try{const stopped=await api('/extraction/'+saved.id+'/cancel',{});s().sheetUI.aiLastBatch={id:saved.id,message:batchResultText(stopped)};delete s().sheetUI.aiBatch;save();}catch{}message=error.message+' Piano superato: richiesto lo stop dei gruppi non inviati; ricevute conservate.';}else message=error.message+' Piano conservato: usa Rivedi / riprendi, oppure ferma le richieste rimanenti.';toast(message);}finally{inflight=false;batchBusy=false;refreshUsage();render();}}
 /** Route only live-operation actions, preserving the copied prototype's existing decisions. */
 async function handle(action){
  const [verb,argument]=action.split(':');
  if(verb==='sheet-confirm'){assertExtractionCurrent();return false;}
  if(!verb.startsWith('live-'))return false;
  if((inflight||preparing)&&!['live-toggle','live-batch-cancel','live-accounting'].includes(verb))throw Error('Attendi la richiesta IA in corso.');
  if(verb==='live-accounting'){await refreshUsage();modal('Spesa e ricevute IA',panel(),button('Chiudi','close'));return true;}
  if(verb==='live-batch-result'){const id=s().sheetUI?.aiLastBatch?.id;if(!id)throw Error('Nessun resoconto salvato.');const quote=await api('/extraction/'+id);modal('Resoconto del piano IA',`<p>${esc(batchResultText(quote))}</p><p>Una risposta incompleta non produce dati utilizzabili. Per riprovare prepara un nuovo preventivo: puoi ridurre campi o righe. La spesa già sostenuta resta nel budget totale.</p><details><summary>Esiti e consumi per richiesta</summary><pre>${esc(JSON.stringify({summary:quote.summary,requests:quote.children.map(c=>({id:c.id,state:c.state,usage:c.receipt?.usage,output_limit:c.call_report.execution.max_output,cost:c.receipt?.estimated_cost_microusd}))},null,2))}</pre></details>`,button('Chiudi','close'));return true;}
  if(verb==='live-batch-review'){const saved=restoreBatch();showBatch(await api('/extraction/'+saved.id));return true;}
  if(verb==='live-batch-send'){await sendBatch();return true;}
  if(verb==='live-batch-cancel'){const saved=s().sheetUI?.aiBatch;if(saved){const quote=await api('/extraction/'+saved.id+'/cancel',{});if(!batchBusy){try{restoreBatch();stageBatch(quote);}catch{}delete s().sheetUI.aiBatch;save();}}document.querySelector('#dialog').close();message='Richieste non avviate annullate; chiamate già inviate e ricevute conservate.';render();return true;}
  if(verb==='live-load-real'&&s().rows.length){modal('Sostituire il dataset della copia collegata?', '<p>Esporta prima il lavoro se vuoi conservarlo. Saranno caricati due campioni reali di archivio Scuolemigranti.</p>',button('Annulla','close')+button('Carica i due campioni','live-replace-real','primary'));return true;}
  if(verb==='live-load-real'||verb==='live-replace-real'){
   const presets=await api('/presets');
   const cases=presets.examples.filter(example=>['real-s09','real-s05'].includes(example.id));
   const csv='nome,descrizione\n'+cases.map(example=>[example.text.split('\n')[0],example.text].map(value=>'"'+value.replaceAll('"','""')+'"').join(',')).join('\n');
   loadCSV(s(),csv,'scuolemigranti-campioni-reali.csv');
   s().source={name:'Scuolemigranti · campioni reali di archivio',description:'Due sedi della rete di scuole di italiano per migranti. Dati conservati il 22 novembre 2026, non verificati come attuali.',url:''};
   generation++;hint=null;chosen=[];save();document.querySelector('#dialog').close();render();return true;
  }
  if(verb==='live-add'){if(!Object.hasOwn(fields,argument))throw Error('Campo non riconosciuto');chosen=resolveFields(fieldText);chosen=[...new Set([...chosen,argument])];fieldText=chosen.map(key=>fields[key]).join(', ');rememberFields();plan=null;queueEstimate();render();return true;}
  if(verb==='live-options'){
   modal('Opzioni IA',`<p>${s().aiEnabled?'IA abilitata per questa preparazione. Selezionare una colonna può avviare suggerimenti automatici.':'Abilita l’IA per usare estrazione e tassonomia. Le trasformazioni locali restano sempre disponibili.'}</p><p>Ogni estrazione richiede preventivo e conferma dell’invio. Suggerimenti automatici limitati e separati; nessuna ripetizione automatica.</p>`,button('Chiudi','close')+button(s().aiEnabled?'Disabilita IA reale':'Abilita IA reale','live-toggle','quiet'));return true;
  }
  if(verb==='live-toggle'){
   if(s().aiEnabled){
    s().aiEnabled=false;dispatchEpoch++;clearTimeout(timer);generation++;
    message='IA disattivata. Le richieste già inviate conservano esiti e costi; nessun nuovo invio.';
    save();document.querySelector('#dialog').close();render();
    const saved=s().sheetUI?.aiBatch;
    if(saved)try{const quote=await api('/extraction/'+saved.id+'/cancel',{});s().sheetUI.aiLastBatch={id:saved.id,message:batchResultText(quote)};if(!batchBusy)delete s().sheetUI.aiBatch;save();}catch(error){message+=' Stop del piano non confermato: '+error.message;toast(message);}
    refreshUsage();render();return true;
   }
   const limits=await api('/status');
   modal('Abilita IA reale per questa preparazione',`<p>Selezionare una colonna potrà inviare un campione visibile a OpenAI per suggerire i campi. Estrazione e tassonomia richiedono una successiva conferma di invio.</p><p>Luna · ${limits.max_auto_calls} suggerimenti automatici / $0,01, dentro il limite condiviso di ${limits.max_calls} chiamate / $0,10 totali. Nessuna modifica automatica ai dati. Geocoder reale e pulizia locale hanno comandi separati.</p>`,button('Annulla','close')+button('Abilita per questa preparazione','live-enable','primary'));return true;
  }
  if(verb==='live-enable'){s().aiEnabled=true;s().aiPreparationId??=crypto.randomUUID();save();document.querySelector('#dialog').close();render();toast('IA reale abilitata. Seleziona la colonna da analizzare.');return true;}
  if(verb==='live-prepare'){
   enabled();const epoch=dispatchEpoch;if(inflight)throw Error('Attendi il suggerimento in corso.');
   chosen=resolveFields(fieldText);
   const {body,rows}=extractionRequest();
   clearTimeout(timer);clearTimeout(estimateTimer);estimateGeneration++;generation++;
   operation={kind:'extraction',guard:extractionSignature(),rows:structuredClone(rows),source:sheet.source()};
   message='Preparazione del preventivo · nessuna chiamata al modello…';preparing=true;render();
   try{if(s().sheetUI?.aiBatch)throw Error('Rivedi o ferma prima il piano precedente.');const preview=await api('/extraction/preview',{request:body,key:'batch-'+crypto.randomUUID()});if(epoch!==dispatchEpoch){await api('/extraction/'+preview.id+'/cancel',{});throw Error('Piano annullato: IA disattivata durante il preventivo.');}if(extractionSignature()!==operation.guard)throw Error('Selezione cambiata: prepara un nuovo piano.');s().sheetUI.aiBatch={id:preview.id,operation:structuredClone(operation),body};save();message='Preventivo pronto · invio in attesa di conferma.';showBatch(preview);}
   catch(error){message='Preventivo non disponibile: '+error.message;throw error;}finally{preparing=false;render();}
   return true;
  }
  if(verb==='live-classify'){
   enabled();const rows=selected();if(rows.length!==1)throw Error('Seleziona una sola scheda visibile da classificare.');
   const row=rows[0];if(row.categoryAccepted)throw Error('La categoria è già confermata: conserva la decisione o modifica esplicitamente la scheda prima di una nuova proposta.');if(!row.values.name?.trim())throw Error('Consolida prima il nome della scheda.');
   const record=Object.fromEntries(Object.entries(row.values).map(([field,value])=>[field,parse(value)]));
   record.originals=Object.fromEntries(s().headers.map((header,i)=>[header,row.raw[i]]));
   const body=base('classify','Record completo',Object.keys(record));body.record=record;
   body.instruction='Classifica questo record consolidato contro il catalogo fornito; cita i campi originali e segnala le interpretazioni sostenute solo dal contesto.';
   operation={kind:'classify',guard:taxonomySignature(row),id:row.id};
   preparing=true;message='Preparazione del preventivo tassonomia…';render();try{await prepare(body,()=>taxonomySignature(row),'classify');}finally{preparing=false;render();}return true;
  }
  if(verb==='live-send'){
   enabled();if(!plan||plan.guard()!==operation.guard)throw Error('Anteprima superata: prepara una nuova richiesta.');
   const currentPlan=plan,currentOperation=operation,epoch=dispatchEpoch;document.querySelector('#dialog').close();
   message='Chiamata reale in corso; nessuna ripetizione automatica.';inflight=true;render();
   try{
    const result=await api('/run/'+currentPlan.preview.id,{});
    if(epoch!==dispatchEpoch||currentPlan.guard()!==currentOperation.guard||!s().aiEnabled)throw Error('Risultato conservato nel banco ma superato nel prototipo.');
    lastUsage=result.receipt?.usage||null;lastUsageUnknown=!lastUsage;refreshUsage();
    if(result.state!=='completed')throw Error('Esito '+result.state+': ricevuta nel banco. Nessuna ripetizione automatica.');
    if(currentPlan.kind==='extraction')stageExtraction(result.receipt);
    else{
     const receipt=result.receipt,inspection=receipt.inspection;
     if(!inspection?.schema_valid||inspection.rejected.length||inspection.missing.length)throw Error('Classificazione senza prove sufficienti: consulta la ricevuta nel banco.');
     const row=s().rows.find(r=>r.id===currentOperation.id),value=receipt.structured_output;
     const terms=currentPlan.preview.call_report.input.taxonomy.terms;
     row.taxonomyContext={fields:structuredClone(row.values),context:s().context,source:structuredClone(s().source)};
     row.taxonomyReceipt={...value,proposals:value.proposals.map(proposal=>({...proposal,label:terms.find(term=>term.key===proposal.category)?.label||proposal.category})),experiment_id:currentPlan.preview.id,inspection};
     row.taxonomyGuard=currentOperation.guard;row.category=value.proposals.map(p=>terms.find(t=>t.key===p.category)?.label||p.category).join(' · ');
     row.categoryAccepted=false;row.ready=false;save();render();toast(row.category?'Proposta tassonomica pronta: richiede conferma.':'Il modello si è astenuto: leggi le limitazioni.');
    }
   message='Richiesta completata · proposte da confermare.';
   }catch(error){message='Richiesta conclusa con un problema: '+error.message;throw error;}finally{inflight=false;plan=null;refreshUsage();render();}
   return true;
  }
  return true;
 }
 /** Release only unsent reservations before replacing the local preparation. */
 async function beforeRestart(){
  if(inflight||preparing||batchBusy)throw Error('Disattiva IA e attendi la richiesta già inviata prima di ricominciare.');
  clearTimeout(timer);clearTimeout(estimateTimer);generation++;estimateGeneration++;dispatchEpoch++;
  const saved=s().sheetUI?.aiBatch;
  if(saved){const quote=await api('/extraction/'+saved.id+'/cancel',{});s().sheetUI.aiLastBatch={id:saved.id,message:batchResultText(quote)};delete s().sheetUI.aiBatch;save();}
 }
 /** Clear controller drafts after reset without touching the ledger or rule library. */
 function preparationChanged(){hint=null;chosen=[];fieldText='';plan=null;operation=null;requestEstimate=null;message='Preparazione ricominciata. Ricevute e budget conservati.';}
 message=s().sheetUI?.aiLastBatch?.message||'';fieldText=s().sheetUI?.aiFields||'';try{chosen=resolveFields(fieldText);}catch{chosen=[];}
 refreshUsage();
 document.addEventListener('input',event=>{if(['sheet-instruction','sheet-example'].includes(event.target.id))queueEstimate();if(event.target.id==='live-fields-input'){fieldText=event.target.value;draftRevision++;rememberFields();plan=null;try{chosen=resolveFields(fieldText);}catch{chosen=[];}queueEstimate();}});
 return {inlineStatus:()=>`<div id="live-inline-feedback">${feedback()}</div>`,beforeRestart,preparationChanged,bindSheet:value=>{sheet=value;const stored=s().sheetUI?.aiHint;if(stored?.signature===signature())hint=stored;queueEstimate();},handle,panel,controls,isBusy:()=>inflight||preparing||batchBusy,cancelPendingSuggestions:()=>{clearTimeout(timer);generation++;},selectionChanged,assertTaxonomyCurrent,taxonomyCurrent:id=>{const row=s().rows.find(r=>r.id===id);return !row.taxonomyReceipt||row.taxonomyGuard===taxonomySignature(row);}};
}
