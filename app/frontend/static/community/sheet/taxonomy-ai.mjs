/** Budgeted AI proposals with literal evidence, immutable inputs and separate human acceptance. */
import {taxonomyWork,taxonomyPlan,taxonomyTerms,applyTaxonomyPlan} from './taxonomy-work.mjs';
import {contractWorksheet} from './contract-worksheet.mjs';
import {sourceValue} from './model.mjs';
const failure=result=>result?.receipt?.error_code==='authentication'?'Autenticazione OpenAI rifiutata: aggiorna la chiave configurata. Nessun suggerimento applicabile.':result?.state&&result.state!=='completed'?'Esito '+result.state+': nessuna ripetizione automatica. Ricevuta conservata.':null;
const text=value=>typeof value==='string'?value:JSON.stringify(value);
const parse=value=>{try{return JSON.parse(value);}catch{return value;}};
export function taxonomyAIInput(s,id){const item=taxonomyPlan(s,{ids:[id]}).items[0];if(!item)throw Error('Scheda non disponibile');
 const row=s.rows.find(row=>row.id===id),contract=contractWorksheet(s).rows.find(row=>row.id===id),record={};
 for(const field of ['name','organization','description','declared_offers','access','audience','cost','spoken_languages'])if(contract.values[field])record['contratto_'+field]=parse(contract.values[field]);
 for(const field of ['bisogno_fonte','tipologia_fonte','prestazioni_fonte'])if(s.headers.includes(field))record['fonte_'+field]=parse(sourceValue(s,row,{kind:'raw',key:field}));
 return {id,record,guard:JSON.stringify([item.guard,taxonomyWork(s).rules,s.source,s.context]),eligible:!item.basis.length&&!taxonomyWork(s).manual[id]&&!taxonomyWork(s).assignments[id]};
}
export function storeTaxonomyAI(s,input,result,experiment){const work=taxonomyWork(s);work.ai??={};const value=result.receipt?.structured_output,inspection=result.receipt?.inspection,problems=[];
 if(failure(result))problems.push(failure(result));else if(!inspection?.schema_valid||!value)problems.push('Risposta non completa o non conforme: nessuna assegnazione applicabile.');
 if(inspection?.rejected?.length||inspection?.missing?.length)problems.push('Il laboratorio ha rilevato evidenze mancanti o non valide.');
 if(value){if(value.taxonomy_version!==work.vocabulary)problems.push('Versione della tassonomia diversa.');for(const proposal of value.proposals||[]){if(!taxonomyTerms.some(term=>term.key===proposal.category))problems.push('Termine fuori catalogo.');if(!proposal.supports?.length)problems.push('Mancano citazioni per un termine.');for(const support of proposal.supports||[])if(!support.quote?.trim()||!Object.hasOwn(input.record,support.field)||!text(input.record[support.field]).includes(support.quote))problems.push('Citazione non riscontrata nel campo indicato.');}}
 work.ai[input.id]={input:structuredClone(input),experiment,result:structuredClone(result),problems:[...new Set(problems)],decision:result.state==='completed'?'pending':'failed',at:new Date().toISOString()};return work.ai[input.id];
}
export function taxonomyAIProblems(s,id){const entry=taxonomyWork(s).ai?.[id];if(!entry)return ['Nessuna proposta'];const current=taxonomyAIInput(s,id),value=entry.result?.receipt?.structured_output,problems=[...(entry.problems||[]),...(failure(entry.result)?[failure(entry.result)]:[])];if(current.guard!==entry.input.guard)problems.push('Scheda o mapping cambiati: rigenera il suggerimento.');if(!current.eligible)problems.push('Una decisione manuale o un mapping protegge questa scheda.');if(value&&(value.status!=='proposed'||!value.proposals?.length))problems.push('Il modello si è astenuto: serve una scelta manuale.');if(value?.proposals?.length&&value.proposals.every(p=>taxonomyTerms.some(t=>t.key===p.category))){const plan=taxonomyPlan(s,{ids:[id],manualTerms:value.proposals.map(p=>p.category),mode:'replace'});problems.push(...plan.items[0].issues);}return [...new Set(problems)];}
export function acceptTaxonomyAI(s,id){const problems=taxonomyAIProblems(s,id);if(problems.length)throw Error(problems.join(' '));const entry=taxonomyWork(s).ai[id],terms=entry.result.receipt.structured_output.proposals.map(p=>p.category),plan=taxonomyPlan(s,{ids:[id],manualTerms:terms,mode:'replace'});applyTaxonomyPlan(s,plan);entry.decision='accepted';entry.confirmedAt=new Date().toISOString();}
/** Own explicit preview/start and read-only review; no request is triggered on render or reload. */
export function createTaxonomyAI({state,save,render,modal,toast,esc,button}){
 let busy=false,queue=[],message='';
 const work=()=>taxonomyWork(state());
 async function api(path,body){const response=await fetch('/taxonomy-ai'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-Community-Token':document.body.dataset.token}:{},...(body?{body:JSON.stringify(body)}:{})});const value=await response.json();if(!response.ok)throw Error(value.error||'IA non disponibile');return value;}
 const label=key=>taxonomyTerms.find(term=>term.key===key)?.label||key;
 function card(id,item){const entry=work().ai?.[id];return entry?`<div class="tax-ai-card">${button('Evidenze IA · '+({accepted:'confermata',rejected:'scartata',pending:'da valutare',failed:'errore',uncertain:'esito incerto',running:'in corso'}[entry.decision]||'richiesta salvata'),'tax-ai-review:'+id,'quiet',busy?'disabled':'')}${entry.problems?.length?'<small>Risposta da verificare</small>':''}</div>`:!item.basis.length&&!work().manual[id]&&!work().assignments[id]?button('Suggerisci con IA','tax-ai-prepare:'+id,'quiet',busy?'disabled':''):'';}
 function review(id){const entry=work().ai?.[id];if(!entry)throw Error('Proposta non disponibile');const value=entry.result?.receipt?.structured_output,problems=entry.decision==='accepted'?[]:taxonomyAIProblems(state(),id),receipt=entry.result?.receipt;
 modal('Suggerimento IA · riga '+id,`<p>Interpretazione da verificare. Le citazioni provano la presenza del testo, non la correttezza semantica della categoria.</p>${(value?.proposals||[]).map(p=>`<section class="tax-ai-evidence"><b>${esc(label(p.category))}</b><p>${esc(p.reason)}</p>${(p.supports||[]).map(support=>`<small>${esc(support.field)}</small><blockquote>${esc(support.quote)}</blockquote>`).join('')}</section>`).join('')}${(value?.limitations||[]).map(v=>`<p class="tax-warning">${esc(v)}</p>`).join('')}${problems.map(v=>`<p class="tax-warning">${esc(v)}</p>`).join('')}<details><summary>Input e ricevuta conservati</summary><pre>${esc(JSON.stringify({input:entry.input.record,experiment:entry.experiment,state:entry.result?.state,usage:receipt?.usage,error_code:receipt?.error_code,inspection:receipt?.inspection,decision:entry.decision},null,2))}</pre></details>`,entry.decision==='accepted'?'<span>Confermata manualmente</span>':button('Scarta suggerimento','tax-ai-reject:'+id,'quiet')+button('Conferma per questa scheda','tax-ai-accept:'+id,'primary',problems.length||entry.decision==='rejected'?'disabled':'')+((entry.result?.state!=='completed'||entry.decision==='rejected')?button('Nuovo suggerimento…','tax-ai-new:'+id,'quiet'):'') ,{wide:true});
 }
 async function prepare(ids,{fresh=false}={}){if(busy)throw Error('Richiesta IA in corso.');if(!ids.length||ids.length>5)throw Error('Scegli da 1 a 5 schede non classificate per volta.');queue=[];busy=true;message='Preparazione del preventivo IA…';render();
 try{for(const id of ids){const input=taxonomyAIInput(state(),id);if(!input.eligible)throw Error('Riga '+id+' protetta da mapping o decisioni già approvate.');const old=work().ai?.[id];if(!fresh&&old?.result&&old.result.state!=='completed')throw Error('Apri la ricevuta e scegli esplicitamente Nuovo suggerimento per un nuovo invio.');if(!fresh&&old?.decision==='pending'&&old.input.guard===input.guard)throw Error('Riga '+id+': valuta prima il suggerimento salvato.');
  const request={mode:'classify',model:'gpt-6-luna',instruction:'Proponi bisogni e prestazioni della scheda del contratto. Usa la tassonomia fornita e citazioni letterali dai campi; non modificare regole o dati. Astieniti nei casi dubbi.',source:'Record Helpinet da classificare',fields:Object.keys(input.record),record:input.record,context:JSON.stringify({source:state().source,context:state().context}),example:'',schema:{}};
  request.schema=(await api('/schema',{fields:request.fields})).schema;
  const key=!fresh&&old?.prepared?.input?.guard===input.guard?old.prepared.key:'tax-ai-'+crypto.randomUUID(),preview=await api('/preview',{request,key});
  work().ai??={};if(fresh&&old){work().aiHistory??=[];work().aiHistory.push(structuredClone(old));}work().ai[id]={...(!fresh?old||{}:{}),input,prepared:{input,request,key,preview},decision:!fresh&&old?.decision||'prepared'};queue.push({id,input,preview});await save();
 }
 const usage=queue[queue.length-1].preview.status,ceiling=queue.reduce((sum,item)=>sum+item.preview.ceiling_microusd,0);
 modal('Controlla i suggerimenti IA',`<p><b>${queue.length} ${queue.length===1?'scheda':'schede'} · ${queue.length} ${queue.length===1?'chiamata':'chiamate'}</b> con GPT-6 Luna. Massimo stimato complessivo: $${(ceiling/1e6).toFixed(6)}.</p><p>Spesa registrata: $${((usage.spent_microusd||0)/1e6).toFixed(6)} · limite già configurato: $${(usage.budget_microusd/1e6).toFixed(2)}. I limiti del laboratorio rimangono invariati.</p><p>Le risposte sono soltanto suggerimenti: conferma manuale per ogni scheda, nessuna nuova regola automatica e nessuna sovrascrittura dei mapping approvati.</p>${queue.map(item=>`<details><summary>Riga ${item.id} · richiesta ed evidenze inviate</summary><pre>${esc(JSON.stringify(item.preview.call_report,null,2))}</pre></details>`).join('')}`,button('Invia '+queue.length+' '+(queue.length===1?'chiamata':'chiamate')+' IA','tax-ai-send','primary'),{wide:true});
 }finally{busy=false;message='';render();}}
 async function handle(action){const [verb,id]=action.split(':');if(!verb.startsWith('tax-ai-'))return false;
 if(verb==='tax-ai-new'){await prepare([+id],{fresh:true});return true;}
 if(verb==='tax-ai-prepare'){await prepare([+id]);return true;}
 if(verb==='tax-ai-selected'){await prepare(work().ui.selection||[]);return true;}
 if(verb==='tax-ai-filter'){work().ui.filter='ai';work().ui.tab='cards';work().ui.page=0;render();return true;}
 if(verb==='tax-ai-review'){review(+id);return true;}
 if(verb==='tax-ai-accept'){acceptTaxonomyAI(state(),+id);document.querySelector('#dialog').close();await save();render();toast('Suggerimento confermato per la sola scheda. Mapping invariati.');return true;}
 if(verb==='tax-ai-reject'){work().ai[+id].decision='rejected';document.querySelector('#dialog').close();await save();render();return true;}
 if(verb==='tax-ai-send'){if(busy)throw Error('Invio già in corso.');busy=true;message='Richieste IA in corso. I risultati rimangono da confermare.';document.querySelector('#dialog').close();const own=[...queue];queue=[];
 try{for(const item of own){const current=taxonomyAIInput(state(),item.id);if(!current.eligible||current.guard!==item.input.guard)throw Error('Dati o mapping cambiati prima dell’invio.');work().ai[item.id].decision='running';await save();render();let result;
  try{result=await api('/run/'+item.preview.id,{});}catch(error){work().ai[item.id].decision='uncertain';work().ai[item.id].problems=[error.message];await save();throw error;}
  storeTaxonomyAI(state(),item.input,result,item.preview.id);await save();if(failure(result)){message=failure(result);toast(message);break;}}
 work().ui.filter='ai';work().ui.tab='cards';render();if(own.length===1)review(own[0].id);if(!message.startsWith('Autenticazione')&&!message.startsWith('Esito')){message='Suggerimenti salvati: richiedono conferma manuale.';toast(message);}
 }finally{busy=false;render();}return true;}
 return true;
 }
 return {card,handle,feedback:()=>message?`<p class="tax-warning" role="status" aria-busy="${busy}">${esc(message)}</p>`:''};
}
