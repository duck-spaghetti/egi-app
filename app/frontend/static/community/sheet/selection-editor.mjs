/** Ordered visible-cell clipboard and transactional editing with synchronized text cursors. */
export function createSelectionEditor({selection,layout,read,apply,modal,button,esc,toast}){
  let copied=null,draft=null,undo=[],redo=[];
  const coordinates=()=>selection().map(({id,spec})=>({id,spec}));
  const signature=entries=>JSON.stringify([layout(),entries.map(cell=>[cell.id,cell.spec,read(cell)])]);
  const quote=value=>/[\t\r\n"]/.test(value)?'"'+value.replaceAll('"','""')+'"':value;
  function capture(){const cells=coordinates();if(!cells.length)throw Error('Seleziona prima le celle visibili da modificare.');if(cells.length>5000)throw Error('Seleziona al massimo 5000 celle per operazione.');return cells;}
  function shape(cells){const groups=[];for(const cell of cells){if(groups.at(-1)?.id!==cell.id)groups.push({id:cell.id,cols:[]});groups.at(-1).cols.push(cell.spec);}return groups.map(group=>group.cols);}
  function guard(){if(!draft||signature(draft.cells)!==draft.guard||JSON.stringify(coordinates())!==JSON.stringify(draft.cells))throw Error('Dati, ordine o selezione cambiati: riapri Modifica selezionati.');}
  function paint(){
    const area=document.querySelector('#selection-editor-rows');if(!area)return;
    area.innerHTML=draft.cells.map((cell,index)=>{const item=draft.items[index],start=Math.min(item.anchor,item.cursor),end=Math.max(item.anchor,item.cursor);return `<tr><th>Riga ${cell.id}<small>${esc(cell.label||cell.spec)}</small></th><td><pre class="selection-original">${esc(read(cell))||'<i>Vuoto</i>'}</pre></td><td><textarea class="selection-direct-value" data-selection-value="${index}" aria-label="Proposta riga ${cell.id}, ${esc(cell.spec)}" rows="${Math.min(6,Math.max(1,item.value.split('\n').length))}">${esc(item.value)}</textarea><pre class="selection-cursor-value" data-selection-cursor="${index}" tabindex="0" role="button" aria-label="Modifica proposta riga ${cell.id}">${esc(item.value.slice(0,start))}<mark>${esc(item.value.slice(start,end))}</mark><span class="selection-caret" aria-hidden="true"></span>${esc(item.value.slice(end))}</pre></td></tr>`;}).join('');
    const count=document.querySelector('#selection-changed');if(count)count.textContent=draft.items.filter((item,index)=>item.value!==read(draft.cells[index])).length+' celle modificate';
  }
  function remember(){undo.push(structuredClone(draft.items));if(undo.length>30)undo.shift();redo=[];}
  function replace(text){remember();for(const item of draft.items){const a=Math.min(item.anchor,item.cursor),b=Math.max(item.anchor,item.cursor);item.value=item.value.slice(0,a)+text+item.value.slice(b);item.cursor=item.anchor=a+text.length;}paint();}
  function move(item,direction,word){
    let at=item.cursor;if(!word)return Math.max(0,Math.min(item.value.length,at+direction));
    if(direction<0){while(at>0&&!/[\p{L}\p{N}_]/u.test(item.value[at-1]))at--;while(at>0&&/[\p{L}\p{N}_]/u.test(item.value[at-1]))at--;}
    else{while(at<item.value.length&&/[\p{L}\p{N}_]/u.test(item.value[at]))at++;while(at<item.value.length&&!/[\p{L}\p{N}_]/u.test(item.value[at]))at++;}return at;
  }
  function edit(){
    document.querySelector('.cell-context-menu')?.remove();
    const cells=capture();draft={cells,guard:signature(cells),items:cells.map(cell=>{const value=read(cell);return {value,cursor:value.length,anchor:value.length};})};undo=[];redo=[];
    modal('Modifica selezionati',`<p>${cells.length} celle visibili · un cursore per cella. Le modifiche si applicano solo con Salva.</p><div class="selection-fill"><label>Stesso valore per tutte<input id="selection-fill-value" placeholder="Es. Ministero dell’istruzione e del merito"></label>${button('Imposta valore','selection-fill','quiet')}</div><div class="row">${button('Inizio','selection-start','quiet')}${button('Fine','selection-end','quiet')}${button('Seleziona tutto il testo','selection-all','quiet')}${button('Annulla modifica','selection-undo','quiet')}${button('Ripeti','selection-redo','quiet')}</div><label>Scrivi per tutti i cursori<textarea id="selection-command" rows="2" spellcheck="false" placeholder="Digita qui, oppure usa ← →, Ctrl+← → per parola, Maiusc per selezionare, Home e Fine."></textarea></label><div class="selection-editor-table"><table><thead><tr><th>Cella</th><th>Prima</th><th>Proposta · cursori sincronizzati</th></tr></thead><tbody id="selection-editor-rows"></tbody></table></div><p id="selection-changed" role="status"></p>`,button('Annulla','close')+button('Salva celle selezionate','selection-save','primary'),{wide:true,floating:false});paint();document.querySelector('#selection-command').focus();
  }
  async function copy(){
    const cells=capture(),values=cells.map(read),groups=[];for(let i=0;i<cells.length;i++){if(groups.at(-1)?.id!==cells[i].id)groups.push({id:cells[i].id,values:[]});groups.at(-1).values.push(values[i]);}
    const text=groups.map(group=>group.values.map(quote).join('\t')).join('\n');copied={values,text,layout:JSON.stringify(layout()),shape:shape(cells)};
    try{await navigator.clipboard.writeText(text);toast(cells.length+' celle copiate.');}catch{toast(cells.length+' celle copiate negli appunti del prototipo.');}
  }
  async function paste(){
    const cells=capture();if(!copied)throw Error('Usa prima Copia selezionate: serve una serie con ordine delle colonne noto.');
    if(copied.layout!==JSON.stringify(layout()))throw Error('L’ordine o l’associazione delle colonne è cambiato dopo la copia. Ricopia la serie.');
    if(cells.length!==copied.values.length)throw Error(`La serie contiene ${copied.values.length} celle; ne hai selezionate ${cells.length}. Le lunghezze devono coincidere.`);
    const targetShape=shape(cells),sourceShape=copied.shape;if(targetShape.length!==sourceShape.length||targetShape.some((row,index)=>row.length!==sourceShape[index].length))throw Error('La selezione deve avere lo stesso numero di righe e celle per riga della serie copiata.');
    let internal=false;try{if(await navigator.clipboard.readText()!==copied.text)throw Error('Gli appunti sono cambiati. Ricopia le celle con Copia selezionate.');}catch(error){if(error.message.startsWith('Gli appunti'))throw error;internal=true;}
    draft={cells,guard:signature(cells),items:copied.values.map(value=>({value,cursor:value.length,anchor:value.length}))};
    modal('Incolla sulle selezionate',`<p>${cells.length} celle · ordine per righe e colonne del foglio.${internal?' Uso della serie conservata negli appunti del prototipo.':''}</p><div class="selection-editor-table"><table><thead><tr><th>Cella</th><th>Prima</th><th>Dopo</th></tr></thead><tbody id="selection-editor-rows"></tbody></table></div><p id="selection-changed"></p>`,button('Annulla','close')+button('Conferma incolla','selection-save','primary'),{wide:true,floating:false});paint();
  }
  function handle(action){
    if(action==='selection-edit'){edit();return true;}
    if(action==='selection-copy'||action==='selection-paste'){document.querySelector('.cell-context-menu')?.remove();(action==='selection-copy'?copy():paste()).catch(error=>toast(error.message));return true;}
    if(!action.startsWith('selection-'))return false;
    if(!draft)throw Error('Riapri la modifica della selezione.');
    if(action==='selection-save'){guard();if(draft.items.some(item=>item.value.length>100000))throw Error('Massimo 100000 caratteri per cella.');apply(draft.cells.map((cell,index)=>({...cell,value:draft.items[index].value})));document.querySelector('#dialog').close();draft=null;return true;}
    if(action==='selection-fill'){const value=document.querySelector('#selection-fill-value').value;remember();for(const item of draft.items){item.value=value;item.anchor=item.cursor=value.length;}}
    if(action==='selection-undo'&&undo.length){redo.push(structuredClone(draft.items));draft.items=undo.pop();}
    if(action==='selection-redo'&&redo.length){undo.push(structuredClone(draft.items));draft.items=redo.pop();}
    if(['selection-start','selection-end','selection-all'].includes(action))for(const item of draft.items){item.cursor=action==='selection-start'?0:item.value.length;item.anchor=action==='selection-all'?0:item.cursor;}
    paint();document.querySelector('#selection-command')?.focus();return true;
  }
  document.addEventListener('input',event=>{const e=event.target;if(e.dataset.selectionValue===undefined||!draft)return;remember();const item=draft.items[+e.dataset.selectionValue];item.value=e.value;item.anchor=e.selectionStart;item.cursor=e.selectionEnd;const count=document.querySelector('#selection-changed');if(count)count.textContent=draft.items.filter((item,index)=>item.value!==read(draft.cells[index])).length+' celle modificate';});
  document.addEventListener('focusin',event=>{if(event.target.id==='selection-command'){paint();document.querySelector('.selection-editor-table')?.classList.add('selection-multicursor');}if(event.target.dataset.selectionValue!==undefined)document.querySelector('.selection-editor-table')?.classList.remove('selection-multicursor');});
  document.addEventListener('focusout',event=>{const e=event.target;if(e.dataset.selectionValue===undefined||!draft)return;const item=draft.items[+e.dataset.selectionValue];item.anchor=e.selectionStart;item.cursor=e.selectionEnd;});
  document.addEventListener('click',event=>{const index=event.target.closest('[data-selection-cursor]')?.dataset.selectionCursor;if(index===undefined||!draft)return;document.querySelector('.selection-editor-table')?.classList.remove('selection-multicursor');const input=document.querySelector(`[data-selection-value="${index}"]`);input.focus();const item=draft.items[+index];input.setSelectionRange(Math.min(item.anchor,item.cursor),Math.max(item.anchor,item.cursor));});
  document.addEventListener('keydown',event=>{
    if(event.target.id!=='selection-command'||!draft||event.isComposing)return;
    const modifier=event.ctrlKey||event.metaKey,key=event.key;
    if(modifier&&key.toLowerCase()==='z'){event.preventDefault();handle(event.shiftKey?'selection-redo':'selection-undo');return;}
    if(modifier&&key.toLowerCase()==='a'){event.preventDefault();handle('selection-all');return;}
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(key)){
      event.preventDefault();for(const item of draft.items){const left=key==='ArrowLeft',right=key==='ArrowRight',range=item.anchor!==item.cursor;if(key==='Home'||key==='ArrowUp'||event.metaKey&&left)item.cursor=0;else if(key==='End'||key==='ArrowDown'||event.metaKey&&right)item.cursor=item.value.length;else if(!event.shiftKey&&range&&!modifier)item.cursor=left?Math.min(item.anchor,item.cursor):Math.max(item.anchor,item.cursor);else item.cursor=move(item,left?-1:1,modifier||event.altKey);if(!event.shiftKey)item.anchor=item.cursor;}paint();return;
    }
    if(key==='Backspace'||key==='Delete'){event.preventDefault();remember();for(const item of draft.items){if(item.anchor===item.cursor)item.anchor=move(item,key==='Backspace'?-1:1,modifier||event.altKey);const a=Math.min(item.anchor,item.cursor),b=Math.max(item.anchor,item.cursor);item.value=item.value.slice(0,a)+item.value.slice(b);item.anchor=item.cursor=a;}paint();}
  });
  document.addEventListener('beforeinput',event=>{if(event.target.id!=='selection-command'||!draft||event.isComposing)return;if(event.inputType==='insertText'||event.inputType==='insertLineBreak'||event.inputType==='insertParagraph'){event.preventDefault();replace(event.data??'\n');}});
  document.addEventListener('compositionend',event=>{if(event.target.id==='selection-command'&&draft){replace(event.data||'');event.target.value='';}});
  document.addEventListener('paste',event=>{if(event.target.id!=='selection-command'||!draft)return;event.preventDefault();replace(event.clipboardData.getData('text/plain'));});
  return {handle};
}
