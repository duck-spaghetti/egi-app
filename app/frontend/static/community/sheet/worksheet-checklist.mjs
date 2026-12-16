import {ENGINE_VERSION} from './extraction-engine.mjs';
/** Compact worksheet checklist and explicit, evidence-bound field sign-offs. */
import {contributionFields as fields,emptyCell,sourceHeaders,applyMapping} from './model.mjs';
import {checkSnapshot,fieldProblems} from './preparation.mjs';
import {fieldDiagnosis,fieldAssociated,diagnosisMatches,diagnosticLabels} from './field-diagnostics.mjs';

const children={phone:[['phone','Telefoni'],['email','Email'],['website','Siti web'],['whatsapp','WhatsApp']],hours:[['day','Giorni'],['from','Inizio'],['to','Fine']]};
const list=value=>{try{const result=JSON.parse(value);return Array.isArray(result)?result:[];}catch{return [];}};
const fieldValue=(row,key,part)=>!part?row.values[key]||'':list(row.values[key]).filter(item=>key!=='phone'||item.tipo===part).map(item=>key==='phone'?item.value:item[part]).filter(Boolean).join('\n');

/** Bind sign-off to current field inputs; an empty value may be explicitly ready. */
export function readinessSignature(s,key,part=''){
  const text=JSON.stringify([s.filename,s.rows.filter(r=>!r.mergedInto).map(r=>[r.id,fieldValue(r,key,part),checkSnapshot(s,r,key),r.sourceEdits||null])]);
  let first=2166136261,second=5381;for(let i=0;i<text.length;i++){first=Math.imul(first^text.charCodeAt(i),16777619);second=Math.imul(second,33)^text.charCodeAt(i);}return text.length+':'+(first>>>0).toString(16)+':'+(second>>>0).toString(16);
}
export function fieldSignedOff(s,key,part=''){return s.worksheetReady?.[key+(part?'.'+part:'')]===readinessSignature(s,key,part);}

/** Share existing validators and engine diagnostics without equating green with ready. */
export function worksheetFieldCounts(s,key,part=''){
  const rows=s.rows.filter(r=>!r.mergedInto),associated=fieldAssociated(s,key),counts={total:rows.length,associated,valid:0,absent:0,ambiguous:0,warning:0,error:0};
  if(associated)for(const row of rows){const review=fieldDiagnosis(s,row,key,part);for(const metric of ['valid','absent','ambiguous','warning','error'])if(diagnosisMatches(review,metric))counts[metric]++;}
  return counts;
}

export function createWorksheetChecklist({state,summaryState=state,save,render,esc,button,resetScope=()=>{},toast=()=>{},toggleView=render}){
  const ui=()=>state().sheetUI??={};
  function item(key,label,part=''){
    const counts=worksheetFieldCounts(summaryState(),key,part),ready=fieldSignedOff(summaryState(),key,part),id=key+(part?'.'+part:''),nested=!part&&children[key];
    const metrics=counts.associated?['valid','absent','ambiguous','warning','error'].map(metric=>button(`${counts[metric]}<span>${{valid:'valori',absent:'assenti',ambiguous:'dubbi',warning:'avvisi',error:'errori'}[metric]}</span>`,`sheet-metric:${id}:${metric}`,`check-count ${metric==='valid'?'clear':metric==='absent'?(counts.absent?'missing':'clear'):metric==='error'&&counts.error?'errors':['ambiguous','warning'].includes(metric)&&counts[metric]?'ambiguous':''}`,`title="${esc(diagnosticLabels[metric])}: ${counts[metric]} righe su ${counts.total}" aria-label="Filtra ${esc(label)}: ${esc(diagnosticLabels[metric])}, ${counts[metric]} righe"`)).join(''):'<span class="check-unmapped">Da associare</span>';
    const line=`<div class="worksheet-check-line"><span class="worksheet-check-name">${esc(label)}${ready?'<small class="field-ready-label">Pronto</small>':''}</span>${metrics}${button(ready?'✓':'',`sheet-ready:${id}`,`field-signoff ${ready?'signed':''}`,`aria-label="${ready?'Riapri':'Segna pronto'} ${esc(label)}" aria-pressed="${ready}" title="${ready?'Pronto: raccolta e verifica concluse':'Segna pronto: dato validato oppure vuoto'}"`)}</div>`;
    if(part)return `<div class="worksheet-check-field">${line}</div>`;
    if(state().contractDraft)return `<details class="worksheet-check-field" ${ui().checkExpanded?.includes(key)?'open':''} data-check-expand="${key}"><summary>${line}</summary><div class="worksheet-subfields">${button('Compila…','contract-fill:'+key,'quiet')}${nested?nested.map(([part,label])=>item(key,label,part)).join(''):''}</div></details>`;
    return `<details class="worksheet-check-field" ${ui().checkExpanded?.includes(key)?'open':''} data-check-expand="${key}"><summary>${line}</summary>${nested?`<div class="worksheet-subfields">${nested.map(([part,label])=>item(key,label,part)).join('')}</div>`:''}</details>`;
  }

  function view(){return `<aside class="worksheet-checklist" aria-label="Checklist dei campi del contratto"><header><h2>Checklist</h2>${button('×','sheet-checklist-toggle','square','aria-label="Chiudi checklist"')}</header><p class="checklist-caption">Intero dataset · Conteggi sui valori del contratto, in entrambe le viste. Pronto = verifica conclusa, anche se vuoto.</p><details class="checklist-status-help"><summary>Dubbi o avvisi?</summary><p><b>Dubbi:</b> più interpretazioni possibili, ad esempio un trattino tra giorni.</p><p><b>Avvisi:</b> dati incompleti o parti della fonte da verificare, ad esempio civico assente o testo non estratto.</p><p>I valori vuoti o non ancora associati restano neutri. Gli errori di parsing vanno corretti; Conferma i selezionati risolve dubbi e avvisi verificati.</p></details><div class="worksheet-check-items">${Object.entries(fields).map(([key,label])=>item(key,label)).join('')}</div></aside>`;}
  function handle(action){
    if(action==='sheet-checklist-toggle'){ui().checklistOpen=!ui().checklistOpen;save();toggleView();return true;}
    if(action.startsWith('sheet-metric:')){const [,id,metric]=action.split(':'),[key,part='']=id.split('.');resetScope();const summary=summaryState();summary.sheetUI??={};summary.sheetUI.contractFacet={key,part,metric};save();render();document.dispatchEvent(new CustomEvent('worksheet-reveal-field',{detail:{key}}));return true;}
    if(!action.startsWith('sheet-ready:'))return false;
    const id=action.slice(12),[key,part='']=id.split('.');if(!Object.hasOwn(fields,key))return true;
    const summary=summaryState();summary.worksheetReady??={};if(fieldSignedOff(summary,key,part))delete summary.worksheetReady[id];else summary.worksheetReady[id]=readinessSignature(summary,key,part);
    const ready=fieldSignedOff(summary,key,part);save();render();toast((part?children[key]?.find(item=>item[0]===part)?.[1]||part:fields[key])+(ready?' pronto · verifica conclusa, anche per i valori vuoti.':' riaperto per la lavorazione.'));return true;
  }
  document.addEventListener('change',event=>{const key=event.target.dataset.checkMap;if(!key)return;if(state().pendingOperation){event.target.value=state().mapping[key]||'';return;}const mapping=state().mapped?{...state().mapping}:Object.fromEntries(Object.keys(fields).map(field=>[field,'']));mapping[key]=event.target.value;applyMapping(state(),mapping);ui().checkExpanded??=[];if(!ui().checkExpanded.includes(key))ui().checkExpanded.push(key);save();render();});
  document.addEventListener('toggle',event=>{const key=event.target.dataset?.checkExpand;if(!key)return;ui().checkExpanded??=[];ui().checkExpanded=ui().checkExpanded.filter(k=>k!==key);if(event.target.open)ui().checkExpanded.push(key);save();},{capture:true});
  let resize;
  document.addEventListener('pointerdown',event=>{if(!event.target.matches('[data-checklist-resize]'))return;resize={target:event.target};event.target.setPointerCapture(event.pointerId);event.preventDefault();});
  document.addEventListener('pointermove',event=>{if(!resize)return;const layout=document.querySelector('.worksheet-split'),rect=layout.getBoundingClientRect(),width=Math.max(280,Math.min(rect.width-260,rect.right-event.clientX));layout.style.setProperty('--checklist-width',width+'px');ui().checklistWidth=width;});
  document.addEventListener('pointerup',()=>{if(resize){resize=null;save();}});
  document.addEventListener('keydown',event=>{if(!event.target.matches('[data-checklist-resize]')||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const layout=document.querySelector('.worksheet-split'),max=layout.clientWidth-260;ui().checklistWidth=Math.max(280,Math.min(max,(ui().checklistWidth||layout.clientWidth/3)+(event.key==='ArrowLeft'?20:-20)));layout.style.setProperty('--checklist-width',ui().checklistWidth+'px');save();});
  return {view,handle};
}
