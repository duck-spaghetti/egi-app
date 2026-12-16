import {createPreparationStorage} from './sheet/storage.mjs';
import {initialState,loadCSV,applyMapping} from './sheet/model.mjs';
const single=document.querySelector('#single'),msg=document.querySelector('#entry-message');
if(single){
 const drafts=JSON.parse(document.querySelector('#old-drafts').textContent);
 const restore=fields=>{for(const element of single.elements)if(element.name)element.value=fields[element.name]||''};
 const key='egi-community-single-v1';
 restore(JSON.parse(localStorage.getItem(key)||'{}'));
 document.querySelector('#previous')?.addEventListener('change',e=>restore(drafts[e.target.value]||{}));
 function store(){
  const fields=Object.fromEntries(new FormData(single));
  localStorage.setItem(key,JSON.stringify(fields));msg.textContent='Bozza salvata in questo browser.';
  return fields;
 }
 document.querySelector('#save-single').onclick=store;
 single.onsubmit=e=>{
  e.preventDefault();
  const {text,...fields}=store();
  const form=document.createElement('form'),input=document.createElement('input');
  form.method='post';form.action='/community/anteprima';input.name='packet';input.type='hidden';
  input.value=JSON.stringify({mode:'singolo',rows:[{key:'singolo/'+[fields.name,fields.address,fields.org].join(' · '),fields,source:text}]});
  form.append(input);document.body.append(form);form.submit();
 };
}else{
 const storage=createPreparationStorage(),prefix='egi-community-ai-connected-v1-qa-';
 const indexKey='egi-community-sheets-v1';
 for(const item of JSON.parse(localStorage.getItem(indexKey)||'[]')){
  const link=document.createElement('a');link.className='line';link.href='/community/foglio?qa='+encodeURIComponent(item.id);
  link.textContent=item.title+' · '+item.count+' righe · Riprendi →';document.querySelector('#local-sheets').append(link);
 }
 document.querySelector('#new-sheet').onsubmit=async e=>{
  e.preventDefault();
  const form=e.target,file=form.querySelector('[type=file]').files[0];
  const state=initialState(),id=crypto.randomUUID();
  try{
   state.title=state.platformTitle=form.elements.title.value;state.created=true;
   loadCSV(state,await file.text(),file.name);applyMapping(state);state.step=3;
   await storage.save(prefix+id,prefix.replace('connected-v1','connected-organizations-v1')+id,state);
   const index=JSON.parse(localStorage.getItem(indexKey)||'[]');
   localStorage.setItem(indexKey,JSON.stringify([{id,title:state.title,count:state.rows.length},...index]));
   location.assign('/community/foglio?qa='+id);
  }catch(error){msg.textContent=error.message}
 };
}
