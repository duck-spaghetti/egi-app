import {localFetch as fetch} from '../js/features/community/local-request.js';
const form=document.querySelector('#transfer'), receipt=document.querySelector('#receipt');
const packet=JSON.parse(document.querySelector('#packet').textContent);
form.onsubmit=async event=>{
 event.preventDefault();
 const selected=Array.from(form.querySelectorAll('input:checked'),box=>packet.rows[Number(box.value)]);
 if(!selected.length){receipt.textContent='Seleziona almeno una voce.';return}
 for(const select of form.querySelectorAll('select[data-category]')){
  const row=packet.rows[Number(select.dataset.category)];
  if(selected.includes(row)&&!select.value){receipt.textContent='Scegli la categoria per '+row.fields.name;select.focus();return}
  row.fields.cat=select.value;
 }
 if(packet.mode==='gruppo')for(const row of selected)if(!row.ready)row.confirmedForReview=true;
 const buttons=form.querySelectorAll('button[type=submit]');
 buttons.forEach(b=>b.disabled=true);
 try{
  const response=await fetch('/api/queue/community',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...packet,rows:selected})});
  const result=await response.json();
  if(!response.ok)throw Error(result.detail||'Invio non riuscito');
  receipt.textContent=(packet.mode==='storico'?'Documenti copiati nello storico':'Schede inviate in moderazione')+' · '+result.added+'　Già presenti · '+result.existing;
  form.hidden=true;
 }catch(error){receipt.textContent=error.message;buttons.forEach(b=>b.disabled=false)}
};

const toggle=document.querySelector('#toggle-rows');
if(toggle){
 const boxes=[...form.querySelectorAll('input[type=checkbox]')];
 function count(){
  const n=boxes.filter(b=>b.checked).length;
  document.querySelector('#selection-count').textContent=n+' di '+boxes.length+' selezionate';
  toggle.textContent=n===boxes.length?'Deseleziona tutte':'Seleziona tutte';
 }
 toggle.onclick=()=>{const next=boxes.some(b=>!b.checked);boxes.forEach(b=>b.checked=next);count()};
 form.addEventListener('change',count);count();
}
