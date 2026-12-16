/** Compact review UI for source gaps, extended descriptions and preparation completion. */
import {fields,emptyCell,sourceValue,sourceHeaders,suggestMapping} from './model.mjs';
import {createQualityReader,qualityLabels,reviewColumns} from './review-quality.mjs';
import {renderCellValue} from './cell-values.mjs';
import {preparationRecap,preparationFieldProgress,preparationFields,checkLabels,fieldCheck,fieldProblems,reviewPlan,applyReviewPlan,preparationProblems,preparationSnapshot,preparationComplete,completePreparations,descriptionChanges} from './preparation.mjs';

/** Own preparation controls while the shell retains navigation and publication review. */
export function createPreparationReview({state,rows,save,render,modal,toast,esc,button,previewDescriptions}){
  const s=()=>state(),ui=()=>s().preparationUI??={selection:[],filter:'all',row:1};
  let plan=null,completion=null,quality;
  const qualityReader=()=>quality??=createQualityReader(s());
  const scope=()=>ui().scope||'all';
  const name=row=>row.values.name||row.raw[0]||('Riga '+row.id);
  const rowQuality=row=>qualityReader().summary(row,scope());
  const all=()=>rows().filter(r=>!r.mergedInto);
  const base=()=>all().filter(r=>ui().filter==='all'||ui().filter==='complete'&&preparationComplete(s(),r)||ui().filter==='eligible'&&!preparationComplete(s(),r)&&!preparationProblems(s(),r).length||ui().filter==='open'&&preparationProblems(s(),r).length);
  const visible=()=>base().filter(row=>!ui().facet||preparationFieldProgress(s(),row,ui().facet.key)[ui().facet.metric]).filter(row=>{const q=rowQuality(row),filter=ui().qualityFilter||'all';return filter==='all'||filter==='problems'&&['yellow','red'].includes(q.color)||filter==='unreviewed'&&!q.reviewed||filter===q.color;});
  const selected=()=>visible().filter(r=>ui().selection.includes(r.id));
  const close=()=>document.querySelector('#dialog').close();
  /** Describe colour and human acceptance without treating either as publication readiness. */
  function mark(q,label=''){return `<span class="quality-mark quality-${q.color}" title="${esc(q.reason)}" aria-label="${esc(label?label+' · ':'')}${qualityLabels[q.color]} · ${esc(q.reason)}">${q.color==='green'?'●':q.color==='blue'?'◆':q.color==='red'?'!':q.color==='neutral'?'—':'◐'}</span><span class="human-mark" title="${q.reviewed?'Verifica umana attuale':'Verifica umana da eseguire'}">${q.reviewed?'✓':'○'}</span>`;}
  /** Follow a derived column back to retained source cells without replacing the originals. */
  function originals(row,key){
    const source=s().mapping[key]||suggestMapping(s().headers)[key],keys=new Set(),seen=new Set();
    function collect(key){if(!key||seen.has(key))return;seen.add(key);if(s().headers.includes(key)){keys.add(key);return;}const col=s().expandedColumns?.find(c=>c.key===key);if(col){collect(col.source);for(const input of col.inputColumns||[])collect(input);if(col.companion)collect(col.companion);}}
    collect(source);
    for(const dependency of row.evidence[key]?.dependencies||[])collect(s().mapping[dependency.field]);
    return [...keys].map(key=>`<div class="original-field"><small>${esc(key)}</small><div>${renderCellValue(key,row.raw[s().headers.indexOf(key)],esc)||'<em>Assente nella fonte</em>'}</div></div>`).join('')||'<em>Nessuna colonna originale associata</em>';
  }
  /** Compare working fields and their original evidence, keeping notes and controls in context. */
  function card(row){
    const focus=scope(),focusKey=focus.startsWith('field:')?focus.slice(6):null;
    const keys=focusKey?[focusKey,...Object.keys(preparationFields).filter(key=>key!==focusKey)]:Object.keys(preparationFields);
    return `<div class="review-comparison"><header><h2>${esc(name(row))}</h2><p>Riga ${row.id} · ${esc(s().source.name)}</p></header><header><h3>Informazioni originali</h3><p>${esc(s().filename)}</p></header>${focus.startsWith('raw:')?`<section class="comparison-pair focused-field"><div><b>${esc(reviewColumns(s()).find(c=>c.spec===focus)?.label||focus.slice(4))}</b>${mark(rowQuality(row))}<div>${renderCellValue(focus.slice(4),sourceValue(s(),row,{kind:'raw',key:focus.slice(4)}),esc)||'Assente'}</div></div><div><p>Colonna selezionata: il valore originale completo rimane disponibile sotto.</p></div></section>`:''}${keys.map(key=>{
      const special=['provenance','duplicates'].includes(key),check=fieldCheck(s(),row,key),problems=fieldProblems(s(),row,key),q=special?{color:problems.length?'yellow':'green',reason:problems.join(' · ')||'Controllo disponibile',reviewed:check.current}:qualityReader().field(row,key);
      const value=key==='provenance'?s().filename:key==='duplicates'?(s().scanned?'Confronto eseguito':'Confronto da eseguire'):row.values[key];
      return `<section class="comparison-pair ${key===focusKey?'focused-field':''}" data-review-field="${key}"><div><div class="comparison-label"><b>${esc(preparationFields[key])}</b>${mark(q)}</div><div class="review-field-value">${renderCellValue(key,value,esc)||'<em>Non disponibile</em>'}</div><small>${esc(q.reason)}</small>${check.saved?`<p class="review-note">${check.current?'':'Da riesaminare · '}${esc(checkLabels[check.saved.outcome])}: ${esc(check.saved.note)}</p>${check.saved.history?.length?`<details><summary>Note precedenti (${check.saved.history.length})</summary>${check.saved.history.map(h=>`<p>${esc(checkLabels[h.outcome])}: ${esc(h.note)}</p>`).join('')}</details>`:''}`:''}<div class="row">${!special?button('Modifica',`edit:${row.id}:${key}`,'text-button'):''}${button('Registra esito',`prep-field:${row.id}:${key}`,'text-button')}</div></div><div>${key==='provenance'?`<p>${esc(s().filename)} · ${s().headers.length} colonne conservate</p>`:key==='duplicates'?'<p>Confronto tra i nomi e gli indirizzi delle righe; decisioni conservate.</p>':originals(row,key)}</div></section>`;
    }).join('')}</div><details class="review-all-originals"><summary>Tutti gli originali · riga ${row.id}</summary><dl>${s().headers.map((key,i)=>`<dt>${esc(key)}</dt><dd>${renderCellValue(key,row.raw[i],esc)||'<em>Assente</em>'}</dd>`).join('')}</dl></details>`;
  }
  /** Alternate roster and cards while sharing one scope, row selection and quality reader. */
  function view(){
    quality=createQualityReader(s());
    const list=visible(),picked=selected(),row=list.find(r=>r.id===ui().row)||list[0],cards=ui().view==='cards';
    if(row)ui().row=row.id;
    const counts={green:0,blue:0,yellow:0,red:0,neutral:0};for(const r of list)counts[rowQuality(r).color]++;
    if(!cards)requestAnimationFrame(()=>{const el=document.querySelector('.review-list-scroll');if(el)el.scrollTop=ui().listScroll||0;});
    if(cards)requestAnimationFrame(()=>{const nav=document.querySelector('.review-dot-nav'),dot=nav?.querySelector('[aria-current="true"]');if(!dot)return;const a=nav.getBoundingClientRect(),b=dot.getBoundingClientRect();if(b.bottom>a.bottom)nav.scrollTop+=b.bottom-a.bottom+4;else if(b.top<a.top)nav.scrollTop-=a.top-b.top+4;});
    return `<section class="preparation-review"><div class="row review-browser-controls"><div role="group" aria-label="Vista revisione">${button('Lista','prep-view:list',cards?'quiet':'primary',`aria-pressed="${!cards}"`)}${button('Schede','prep-view:cards',cards?'primary':'quiet',`aria-pressed="${cards}"`)}</div><label>Stato per<select id="prep-scope"><option value="all">Tutti i campi</option>${reviewColumns(s()).map(col=>`<option value="${esc(col.spec)}" ${scope()===col.spec?'selected':''}>${esc(col.label)}</option>`).join('')}</select></label><label>Mostra<select id="prep-quality-filter">${[['all','Tutti gli stati'],['problems','Solo problemi'],['red','Errori'],['yellow','Da completare'],['green','Conformi'],['blue','Assenze accettate'],['neutral','Non applicabili'],['unreviewed','Senza verifica umana']].map(([key,label])=>`<option value="${key}" ${(ui().qualityFilter||'all')===key?'selected':''}>${label}</option>`).join('')}</select></label><span>${list.length} record · ${counts.green} conformi · ${counts.blue} con assenze accettate · ${counts.yellow} da completare · ${counts.red} errori</span></div><div class="row quality-legend"><span class="quality-green">● Conforme</span><span class="quality-blue">◆ Assenza accettata</span><span class="quality-neutral">— Non applicabile</span><span class="quality-yellow">◐ Da completare</span><span class="quality-red">! Errore</span><span>✓ Verifica umana attuale · ○ Da verificare</span><span>Geocoding e tassonomia esclusi.</span></div>${cards?'<details class="review-card-tools"><summary>Selezione, controlli e completamento</summary>':''}<div class="row">${button('Riepilogo revisione','prep-recap','quiet')}${ui().facet?button('Rimuovi filtro colonna · '+esc(fields[ui().facet.key]),'prep-facet-clear','quiet'):''}<label>Filtro preparazione<select id="prep-filter">${[['all','Tutte'],['open','Da verificare'],['eligible','Confermabili'],['complete','Completate']].map(([k,l])=>`<option value="${k}" ${ui().filter===k?'selected':''}>${l}</option>`).join('')}</select></label>${button('Seleziona righe visibili ('+list.length+')','prep-select','',!list.length?'disabled':'')}${button('Deseleziona','prep-clear','quiet')}<b>${picked.length} selezionate nel filtro</b></div><div class="row">${button('Registra controlli sulle selezionate','prep-bulk','',!picked.length?'disabled':'')}${button('Componi descrizioni delle selezionate','prep-descriptions','',!picked.length?'disabled':'')}${button('Completa preparazioni selezionate','prep-complete','primary',!picked.length?'disabled':'')}</div>${cards?'</details>':''}${cards?`<nav class="review-dot-nav" aria-label="Navigazione record">${list.map(r=>{const q=rowQuality(r);return button(String(r.id),`prep-row:${r.id}`,`review-dot quality-${q.color}`,`data-review-dot="${r.id}" title="Riga ${r.id} · ${esc(name(r))} · ${qualityLabels[q.color]} · ${esc(q.reason)}" aria-label="Apri riga ${r.id}: ${esc(name(r))}, ${qualityLabels[q.color]}" aria-current="${row?.id===r.id?'true':'false'}"`);}).join('')}</nav><div class="row review-card-navigation">${button('← Precedente','prep-prev','quiet',!row||list.indexOf(row)===0?'disabled':'')}${row?`<b>Riga ${row.id} · ${list.indexOf(row)+1} di ${list.length}</b>`:'<b>Nessun record nel filtro</b>'}${button('Successiva →','prep-next','quiet',!row||list.indexOf(row)===list.length-1?'disabled':'')}<small>Alt + ← / →</small></div>${row?card(row):'<p class="empty">Nessun record nel filtro. Cambia campo o stato.</p>'}`:`<div class="table-scroll review-list-scroll"><table class="review-quality-list"><thead><tr><th>✓</th><th>Servizio</th><th>Stato dei campi</th><th>Revisione</th></tr></thead><tbody>${list.map(r=>{const completed=preparationComplete(s(),r),problems=preparationProblems(s(),r),q=rowQuality(r);return `<tr data-review-record="${r.id}" ${ui().row===r.id?'aria-current="true"':''}><td><input type="checkbox" data-prep-select="${r.id}" aria-label="Seleziona preparazione riga ${r.id}" ${picked.some(p=>p.id===r.id)?'checked':''}></td><td>${button(r.id+' · '+esc(name(r)),`prep-row:${r.id}`,'text-button')}</td><td><div class="review-field-markers">${scope()==='all'?Object.entries(fields).map(([key,label])=>{const field=qualityReader().field(r,key);return button(`${esc(label)} ${field.reviewed?'✓':'○'}`,`prep-focus:${r.id}:${key}`,`field-marker quality-${field.color}`,`data-review-status="${key}" data-quality="${field.color}" title="${esc(field.reason)}" aria-label="Riga ${r.id}, ${label}: ${qualityLabels[field.color]}, ${field.reviewed?'verificato':'da verificare'}"`);}).join(''):`${mark(q)}<span>${esc(q.reason)}</span>`}</div></td><td>${completed?'Preparazione completata':problems.length?problems.length+' controlli aperti':'Confermabile'}${r.preparationCompleted&&!completed?'<small>Conferma precedente da riesaminare</small>':''}</td></tr>`;}).join('')||'<tr><td colspan="4">Nessuna riga nel filtro</td></tr>'}</tbody></table></div>`}</section>`;
  }
  /** Open the column recap on demand, preserving the worksheet viewport. */
  function recap(){
    const rows=base(),metrics={source:'Fonte presente',parsed:'Elaborati integralmente',partial:'Da elaborare / parziali',errors:'Errori',ready:'Pronti',gaps:'Lacune accettate',needs:'Da completare'};
    modal('Riepilogo revisione',`<p>${rows.length} righe nel filtro di revisione. Elaborazione e verifica sono due dimensioni distinte: i loro conteggi si sovrappongono.</p><p>Elaborato integralmente: valore disponibile e senza errori rilevati. Per la descrizione: composta e aggiornata. Pronto: controllo esplicito attuale; può includere una lacuna accettata. I vuoti non contano come parsing riuscito.</p><div class="recap-scroll"><table class="preparation-recap"><thead><tr><th>Colonna</th>${Object.values(metrics).map(label=>`<th>${label}</th>`).join('')}</tr></thead><tbody>${preparationRecap(s(),rows).map(col=>`<tr data-recap-column="${col.key}"><th>${esc(col.label)}</th>${Object.keys(metrics).map(metric=>`<td>${button(String(col.counts[metric].length),`prep-facet:${col.key}:${metric}`,'text-button',`aria-label="${esc(col.label)} · ${esc(metrics[metric])}: ${col.counts[metric].length}"`)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`,button('Chiudi','close'));
  }
  /** Ask for an explicit item/outcome before preparing a frozen bulk decision. */
  function reviewForm(ids,key='present'){
    plan={ids,key};
    modal('Registra i controlli della preparazione',`<p>${ids.length} righe: ${ids.join(', ')}. Solo queste righe sono incluse.</p><label>Campo da controllare<select id="prep-check-key"><option value="present" ${key==='present'?'selected':''}>Tutti i campi presenti e controlli di provenienza/confronto</option><option value="missing">Tutti i campi assenti</option>${Object.entries(preparationFields).map(([k,l])=>`<option value="${k}" ${key===k?'selected':''}>${esc(l)}</option>`).join('')}</select></label><label>Esito<select id="prep-check-outcome">${Object.entries(checkLabels).map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}</select></label><label>Nota sulla fonte<textarea id="prep-check-note" maxlength="2000" rows="3" placeholder="Obbligatoria per assenze e discordanze; non modifica i dati"></textarea></label>`,button('Annulla','close')+button('Controlla ambito e risultati','prep-check-preview','primary'));
  }
  /** Handle only preparation actions, never provider dispatch or publication decisions. */
  function handle(action){
    const [verb,id,key]=action.split(':');if(!verb.startsWith('prep-'))return false;
    quality=createQualityReader(s());
    if(['prep-view','prep-row','prep-focus'].includes(verb)){const el=document.querySelector('.review-list-scroll');if(el)ui().listScroll=el.scrollTop;}
    if(verb==='prep-view')ui().view=id==='cards'?'cards':'list';
    if(verb==='prep-focus'){ui().row=Number(id);ui().scope='field:'+key;ui().qualityFilter='all';ui().view='cards';}
    if(verb==='prep-prev'||verb==='prep-next'){const list=visible(),at=list.findIndex(r=>r.id===ui().row),next=list[at+(verb==='prep-next'?1:-1)];if(next)ui().row=next.id;}
    if(verb==='prep-recap'){recap();return true;}
    if(verb==='prep-facet'){if(!Object.hasOwn(fields,id)||!['source','parsed','partial','errors','ready','gaps','needs'].includes(key))throw Error('Filtro non valido');ui().facet={key:id,metric:key};close();}
    if(verb==='prep-facet-clear')delete ui().facet;
    if(verb==='prep-select')ui().selection=visible().map(r=>r.id);
    if(verb==='prep-clear')ui().selection=[];
    if(verb==='prep-row'){if(!visible().some(r=>r.id===Number(id)))throw Error('La riga non è nel filtro corrente');ui().row=Number(id);ui().view='cards';}
    if(verb==='prep-field'){reviewForm([Number(id)],key);return true;}
    if(verb==='prep-bulk'){reviewForm(selected().map(r=>r.id));return true;}
    if(verb==='prep-check-preview'){
      const key=document.querySelector('#prep-check-key').value,outcome=document.querySelector('#prep-check-outcome').value,note=document.querySelector('#prep-check-note').value;
      plan=reviewPlan(s(),plan.ids,key,outcome,note);
      modal('Conferma i controlli esaminati',`<p>${plan.pairs.length} controlli applicabili su ${new Set(plan.pairs.map(p=>p.id)).size} righe. Esito: ${esc(checkLabels[outcome])}.</p><p>${esc(note)}</p><details open><summary>Ambito esatto</summary>${plan.ids.map(id=>`<p>Riga ${id}: ${plan.pairs.filter(p=>p.id===id).map(p=>esc(preparationFields[p.key])).join(', ')||'nessun controllo applicabile'}</p>`).join('')}</details>${plan.skipped.length?`<details open><summary>Non applicati (${plan.skipped.length})</summary>${plan.skipped.map(p=>`<p>Riga ${p.id}, ${esc(preparationFields[p.key])}: ${esc(p.reason)}</p>`).join('')}</details>`:''}`,button('Annulla','close')+button('Conferma controlli','prep-check-confirm','primary',!plan.pairs.length?'disabled':''));return true;
    }
    if(verb==='prep-check-confirm'){applyReviewPlan(s(),plan);close();toast('Controlli registrati; la conferma finale resta esplicita.');}
    if(verb==='prep-descriptions'){
      if(!s().mapped)throw Error('Conferma prima le associazioni, incluse le prestazioni');
      const chosen=selected(),changes=descriptionChanges(s(),chosen.map(r=>r.id));
      if(!changes.length)throw Error('Nessuna nuova descrizione: controlla prestazioni, condizioni e correzioni manuali');
      previewDescriptions(changes);return true;
    }
    if(verb==='prep-complete'){
      const picked=selected();completion=picked.map(r=>({id:r.id,snapshot:preparationSnapshot(s(),r)}));
      const blocked=picked.flatMap(r=>preparationProblems(s(),r).map(reason=>({id:r.id,reason})));
      modal('Conferma completamento della preparazione',`<p>${picked.length} righe selezionate: ${picked.map(r=>r.id).join(', ')}. Geocoding e tassonomia rimangono esclusi.</p>${blocked.length?`<p>La selezione contiene controlli aperti: nessuna riga sarà completata.</p><ul>${blocked.map(p=>`<li>Riga ${p.id}: ${esc(p.reason)}</li>`).join('')}</ul>`:'<p>Tutti i controlli sono attuali. Le lacune accettate restano visibili nella checklist.</p>'}`,button('Annulla','close')+button('Conferma preparazioni completate','prep-complete-confirm','primary',blocked.length||!picked.length?'disabled':''));return true;
    }
    if(verb==='prep-complete-confirm'){completePreparations(s(),completion);close();toast(`${completion.length} preparazioni completate.`);}
    save();render();if(['prep-prev','prep-next'].includes(verb))document.querySelector(`[data-review-dot="${ui().row}"]`)?.focus({preventScroll:true});return true;
  }
  /** Persist a visible-only selection; hidden selections never enter an operation. */
  function change(el){
    quality=createQualityReader(s());
    if(el.id==='prep-scope')ui().scope=reviewColumns(s()).some(c=>c.spec===el.value)?el.value:'all';
    else if(el.id==='prep-quality-filter')ui().qualityFilter=el.value;
    else if(el.id==='prep-filter'){ui().filter=el.value;delete ui().facet;}
    else if(el.dataset.prepSelect){const id=Number(el.dataset.prepSelect),ids=new Set(ui().selection);el.checked?ids.add(id):ids.delete(id);ui().selection=[...ids];}
    else return false;
    save();render();return true;
  }
  document.addEventListener('keydown',event=>{if(s().step!==8||s().reviewMode==='publication'||ui().view!=='cards'||!event.altKey||!['ArrowLeft','ArrowRight'].includes(event.key)||event.target.closest('input,textarea,select,[contenteditable],dialog'))return;event.preventDefault();handle(event.key==='ArrowLeft'?'prep-prev':'prep-next');});
  return {view,handle,change};
}
