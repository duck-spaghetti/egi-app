/** Visual composition of ordered text/column pieces, fallbacks and optional conditions. */
import {fields,sourceHeaders,sourceValue,suggestMapping,compositionPlan,applyColumnExpansion,applyMapping,emptyCell} from './model.mjs';

const literal=value=>'"'+String(value).replaceAll('"','""')+'"';
const reference=key=>'COLONNA('+literal(key)+')';

export function createFieldComposition({state,save,render,modal,esc,button,toast}){
  let draft,plan,guard;
  const s=()=>state();
  const snapshot=()=>JSON.stringify([s().filename,s().rows.map(row=>[row.id,row.raw,row.sourceEdits,row.values,row.manual,row.mergedInto]),s().expandedColumns,s().mapping]);
  const piece=(kind='column',value='')=>({kind,value});
  function readForm(){
    for(const input of document.querySelectorAll('[data-compose-property]'))draft[input.dataset.composeProperty]=input.type==='checkbox'?input.checked:input.value;
    for(const input of document.querySelectorAll('[data-compose-piece]'))draft[input.dataset.composeBranch][+input.dataset.composePiece][input.dataset.composeKey]=input.value;
  }
  function options(selected,blank=false){return (blank?'<option value="">Tutte le righe</option>':'')+sourceHeaders(s()).map(key=>`<option value="${esc(key)}" ${key===selected?'selected':''}>${esc(key)}</option>`).join('');}
  function branchForm(branch,title){
    const mode=branch+'Mode';
    return `<fieldset class="composition-branch"><legend>${title}</legend><label>Come ottenere il valore<select data-compose-property="${mode}"><option value="join" ${draft[mode]==='join'?'selected':''}>Unisci testi e colonne</option><option value="first" ${draft[mode]==='first'?'selected':''}>Primo valore non vuoto</option></select></label>${draft[mode]==='join'?`<label>Separatore<input data-compose-property="${branch}Separator" value="${esc(draft[branch+'Separator'])}" placeholder="Nessuno"></label>`:'<small>Usa il primo valore disponibile, dall’alto verso il basso. Gli altri sono alternative.</small>'}<div class="composition-pieces">${draft[branch].map((item,index)=>`<div class="composition-piece"><select aria-label="Tipo elemento ${index+1}" data-compose-branch="${branch}" data-compose-piece="${index}" data-compose-key="kind"><option value="column" ${item.kind==='column'?'selected':''}>Colonna</option><option value="text" ${item.kind==='text'?'selected':''}>Testo</option></select>${item.kind==='column'?`<select aria-label="Colonna elemento ${index+1}" data-compose-branch="${branch}" data-compose-piece="${index}" data-compose-key="value">${options(item.value)}</select>`:`<input aria-label="Testo elemento ${index+1}" data-compose-branch="${branch}" data-compose-piece="${index}" data-compose-key="value" value="${esc(item.value)}" placeholder="Scrivi un testo">`}${button('↑',`field-piece-up:${branch}:${index}`,'square',`aria-label="Sposta su elemento ${index+1}" ${index===0?'disabled':''}`)}${button('×',`field-piece-remove:${branch}:${index}`,'square',`aria-label="Rimuovi elemento ${index+1}"`)}</div>`).join('')}</div>${button('+ Colonna',`field-piece-add:${branch}:column`,'quiet')}${button('+ Testo',`field-piece-add:${branch}:text`,'quiet')}</fieldset>`;
  }
  function form(){
    const values=draft.condition?[...new Set(s().rows.filter(row=>!row.mergedInto).map(row=>sourceValue(s(),row,{kind:'raw',key:draft.condition})))]:[];
    modal('Componi',`<div class="composition-inputs"><label>Nome nuova colonna<input data-compose-property="name" value="${esc(draft.name)}"></label><label>Applica a<select data-compose-property="condition">${options(draft.condition,true)}</select></label></div>${draft.condition?`<div class="composition-inputs"><label>Condizione<select data-compose-property="operator">${[['equals','È uguale a'],['different','È diverso da'],['empty','È vuoto'],['filled','È valorizzato']].map(([key,label])=>`<option value="${key}" ${draft.operator===key?'selected':''}>${label}</option>`).join('')}</select></label>${['equals','different'].includes(draft.operator)?`<label>Valore<select data-compose-property="equals">${values.map(value=>`<option value="${esc(value)}" ${draft.equals===value?'selected':''}>${esc(value||'Vuoto')}</option>`).join('')}</select></label>`:''}</div>`:''}<div class="composition-branches">${branchForm('then',draft.condition?'Quando la condizione è vera':'Risultato')}${draft.condition?branchForm('else','Altrimenti'):''}</div><label class="radio"><input type="checkbox" data-compose-property="associate" ${draft.associate?'checked':''}>Associa il risultato a ${esc(fields[draft.field])}</label><small>${draft.ids.length} righe dell’intero dataset. Originali e correzioni manuali conservati. Per Organizzazione si compone il nome, senza creare o associare entità.</small>`,button('Annulla','close')+button('Mostra anteprima','field-composition-preview','primary'),{wide:true,floating:false});
  }
  function expression(branch){
    const items=draft[branch].map(item=>item.kind==='column'?reference(item.value):literal(item.value));
    if(!items.length)return literal('');
    if(draft[branch+'Mode']==='first')return items.reduceRight((rest,item)=>`SE(VAL.VUOTO(${item});${rest};${item})`,literal(''));
    return items.length===1?items[0]:`TESTO.UNISCI(${literal(draft[branch+'Separator'])};VERO;${items.join(';')})`;
  }
  function conditionExpression(){
    const col=reference(draft.condition);
    if(draft.operator==='empty')return `VAL.VUOTO(${col})`;
    if(draft.operator==='filled')return `VAL.VUOTO(${col})=FALSO`;
    return `${col}${draft.operator==='different'?'<>':'='}${literal(draft.equals)}`;
  }
  function chosenBranch(row){
    if(!draft.condition)return 'then';const value=sourceValue(s(),row,{kind:'raw',key:draft.condition});
    const matches=draft.operator==='empty'?emptyCell(value):draft.operator==='filled'?!emptyCell(value):draft.operator==='different'?value!==draft.equals:value===draft.equals;
    return matches?'then':'else';
  }
  function preview(){
    readForm();if(!draft.name.trim())throw Error('Indica il nome della nuova colonna.');
    const formula='='+(draft.condition?`SE(${conditionExpression()};${expression('then')};${expression('else')})`:expression('then'));
    plan=compositionPlan(s(),draft.ids,{mode:'formula',formula});guard=snapshot();
    modal('Anteprima · '+esc(draft.name),`<p>${draft.ids.length} righe · ${draft.associate?'crea e associa a '+esc(fields[draft.field]):'crea una nuova colonna'}.</p><div class="extraction-comparison"><table><thead><tr><th>Riga</th><th>Valori utilizzati</th><th>Risultato</th></tr></thead><tbody>${draft.ids.map(id=>{const row=s().rows.find(row=>row.id===id),branch=chosenBranch(row);let items=draft[branch];if(draft[branch+'Mode']==='first')items=[items.find(item=>!emptyCell(item.kind==='column'?sourceValue(s(),row,{kind:'raw',key:item.value}):item.value))].filter(Boolean);return `<tr><td>${id}${draft.condition?`<small>${branch==='then'?'Condizione vera':'Altrimenti'}</small>`:''}</td><td>${items.map(item=>`<div>${item.kind==='column'?`<b>${esc(item.value)}</b>: ${esc(sourceValue(s(),row,{kind:'raw',key:item.value}))}`:esc(item.value)}</div>`).join('')||'<i>Vuoto</i>'}</td><td>${esc(plan.columns[0].values[id])||'<i>Vuoto</i>'}${(plan.issues[id]||[]).map(issue=>`<small class="warning-text">${esc(issue)}</small>`).join('')}</td></tr>`;}).join('')}</tbody></table></div>`,button('Modifica','field-composition-back')+button('Annulla','close')+button(draft.associate?'Crea e associa':'Crea colonna','field-composition-apply','primary'),{wide:true,floating:false});
  }
  function handle(action){
    const [verb,key,index]=action.split(':');
    if(verb==='field-compose'){
      if(s().pendingOperation)throw Error('Conferma prima l’anteprima nel foglio.');
      const headers=sourceHeaders(s()),base=s().mapping[key]||suggestMapping(headers)[key]||headers[0];let number=1;while(headers.includes('Nuova colonna '+number))number++;
      draft={field:key,ids:s().rows.filter(row=>!row.mergedInto).map(row=>row.id),name:'Nuova colonna '+number,condition:'',operator:'equals',equals:'',thenMode:'join',thenSeparator:'',then:[piece('column',base)],elseMode:'join',elseSeparator:'',else:[piece('column',base)],associate:true};form();return true;
    }
    if(verb.startsWith('field-piece-')){
      readForm();if(verb==='field-piece-add'){if(draft[key].length>=12)throw Error('Massimo 12 elementi per risultato.');draft[key].push(piece(index,index==='column'?sourceHeaders(s())[0]:''));}
      if(verb==='field-piece-remove')draft[key].splice(+index,1);
      if(verb==='field-piece-up'&&+index>0)[draft[key][+index-1],draft[key][+index]]=[draft[key][+index],draft[key][+index-1]];
      form();return true;
    }
    if(verb==='field-composition-preview'){preview();return true;}
    if(verb==='field-composition-back'){form();return true;}
    if(verb==='field-composition-apply'){
      if(!plan||snapshot()!==guard)throw Error('Dati cambiati: rigenera l’anteprima.');if(Object.values(plan.issues).some(issues=>issues.length))throw Error('Correggi gli errori della composizione.');
      const next=structuredClone(s()),[column]=applyColumnExpansion(next,plan,['composed'],{composed:draft.name});
      if(draft.associate){const mapping=next.mapped?{...next.mapping}:Object.fromEntries(Object.keys(fields).map(field=>[field,'']));mapping[draft.field]=column.key;applyMapping(next,mapping);}
      Object.assign(s(),next);document.querySelector('#dialog').close();save();render();toast('Colonna composta'+(draft.associate?' e associata.':'.'));plan=null;return true;
    }
    return false;
  }
  document.addEventListener('change',event=>{
    const e=event.target;if(!e.matches('[data-compose-property],[data-compose-piece]'))return;readForm();
    if(e.dataset.composeProperty==='condition')draft.equals=draft.condition?sourceValue(s(),s().rows.find(row=>!row.mergedInto),{kind:'raw',key:draft.condition}):'';
    if(e.dataset.composeKey==='kind')draft[e.dataset.composeBranch][+e.dataset.composePiece].value=e.value==='column'?sourceHeaders(s())[0]:'';
    if(['condition','operator','thenMode','elseMode'].includes(e.dataset.composeProperty)||e.dataset.composeKey==='kind')form();
  });
  return {handle};
}
